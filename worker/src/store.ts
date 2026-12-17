import { Prisma, PrismaClient } from '@prisma/client';
import type { CheckInput, CheckResult, JudgeOutcome } from '@leetkob/shared';
import { selectPassSample } from './sampling';

export const MAX_ATTEMPTS = 3;
export const LEASE_MS = 120000;

export interface Lease {
  submissionId: string;
  attempt: number;
}

export interface ClaimedJob extends Lease {
  labId: string;
  /** When the submission was queued, and the trace to continue (pa5-interfaces.md 7.2) */
  queuedAt: Date;
  traceparent: string | null;
  input: CheckInput;
  tests: { input: string; expectedOutput: string }[];
}

export interface SpendRequest {
  lease: Lease;
  labId: string;
  labCapUsd: number;
}

/** Only this repository touches Prisma; checker and judge receive no DB client or identity. */
export class SubmissionStore {
  constructor(readonly db: PrismaClient) {}

  async recoverExpired(): Promise<Lease[]> {
    return this.db.$queryRaw<Lease[]>`
      UPDATE submissions SET
        status = CASE WHEN attempts >= 3 THEN 'FAILED'::"SubmissionStatus" ELSE 'QUEUED'::"SubmissionStatus" END,
        "lockedAt" = NULL, "lastError" = 'LEASE_EXPIRED',
        "judgedAt" = CASE WHEN attempts >= 3 THEN clock_timestamp() ELSE NULL END
      WHERE id IN (
        SELECT id FROM submissions
        WHERE status = 'RUNNING' AND ("lockedAt" IS NULL OR "lockedAt" < clock_timestamp() - interval '2 minutes')
        FOR UPDATE SKIP LOCKED
      )
      RETURNING id AS "submissionId", attempts AS attempt`;
  }

  async claim(): Promise<ClaimedJob | null> {
    return this.db.$transaction(async (tx) => {
      // Lock both job and lab briefly. At most one healthy RUNNING attempt per lab;
      // this also serializes cost snapshots without a long transaction around model calls.
      const rows = await tx.$queryRaw<{ id: string; labId: string }[]>`
        SELECT s.id, s."labId" FROM submissions s JOIN labs l ON l.id = s."labId"
        WHERE s.status = 'QUEUED' AND s.attempts < 3 AND l.status = 'DRAFT'
          AND NOT EXISTS (SELECT 1 FROM submissions active WHERE active."labId" = s."labId" AND active.status = 'RUNNING')
        ORDER BY s."createdAt", s.id LIMIT 1 FOR UPDATE OF l, s SKIP LOCKED`;
      if (!rows.length) return null;
      // A fresh READ COMMITTED snapshot after acquiring the lab lock closes the
      // window where another claimant committed during the SELECT above.
      if (
        await tx.submission.count({ where: { labId: rows[0].labId, status: 'RUNNING' } })
      )
        return null;
      await tx.$executeRaw`UPDATE submissions SET status = 'RUNNING', attempts = attempts + 1,
        "lockedAt" = clock_timestamp(), "lastError" = NULL WHERE id = ${rows[0].id}`;
      const job = await tx.submission.findUniqueOrThrow({
        where: { id: rows[0].id },
        select: {
          id: true,
          labId: true,
          attempts: true,
          createdAt: true,
          traceparent: true,
          code: true,
          lab: {
            select: {
              statement: true,
              tests: {
                orderBy: { position: 'asc' },
                select: { input: true, expectedOutput: true }
              },
              constraints: {
                orderBy: { code: 'asc' },
                select: { id: true, code: true, text: true }
              }
            }
          }
        }
      });
      return {
        submissionId: job.id,
        labId: job.labId,
        attempt: job.attempts,
        queuedAt: job.createdAt,
        traceparent: job.traceparent,
        input: {
          code: job.code,
          statement: job.lab.statement,
          constraints: job.lab.constraints
        },
        tests: job.lab.tests
      };
    });
  }

  async heartbeat(lease: Lease): Promise<boolean> {
    const count = await this.db.$executeRaw`
      UPDATE submissions SET "lockedAt" = clock_timestamp()
      WHERE id = ${lease.submissionId} AND attempts = ${lease.attempt} AND status = 'RUNNING'
        AND "lockedAt" >= clock_timestamp() - interval '2 minutes'`;
    return count === 1;
  }

  async ownsLease(lease: Lease): Promise<boolean> {
    const rows = await this.db.$queryRaw<{ id: string }[]>`
      SELECT id FROM submissions WHERE id = ${lease.submissionId} AND attempts = ${lease.attempt}
        AND status = 'RUNNING' AND "lockedAt" >= clock_timestamp() - interval '2 minutes'`;
    return rows.length === 1;
  }

  async labSpend(labId: string): Promise<number> {
    const total = await this.db.modelCall.aggregate({
      where: { submission: { labId } },
      _sum: { costUsd: true }
    });
    return total._sum.costUsd ?? 0;
  }

  /**
   * The lab's spend to give the checker before a model call (pa5-interfaces.md, section 6).
   * For now the recorded spend, which is exact while a lab is judged one submission at a
   * time. B4 stores a reservation here before it allows several at once.
   */
  async reserveSpend({ labId }: SpendRequest): Promise<number> {
    return this.labSpend(labId);
  }

  async finish(
    lease: Lease,
    outcome: JudgeOutcome,
    checks: CheckResult,
    seed: string
  ): Promise<boolean> {
    return this.db.$transaction(async (tx) => {
      // Take the row lock before changing any child rows. Stale attempts write nothing.
      const rows = await tx.$queryRaw<{ id: string; labId: string }[]>`
        SELECT id, "labId" FROM submissions WHERE id = ${lease.submissionId} AND attempts = ${lease.attempt}
          AND status = 'RUNNING' AND "lockedAt" >= clock_timestamp() - interval '2 minutes'
        FOR UPDATE`;
      if (!rows.length) return false;
      const labId = rows[0].labId;
      for (const verdict of checks.verdicts) {
        const key = {
          submissionId: lease.submissionId,
          constraintId: verdict.constraintId
        };
        const automatic = {
          verdict: verdict.verdict,
          source: verdict.source,
          evidence: verdict.evidence as unknown as Prisma.InputJsonValue,
          reason: verdict.reason,
          // The lab-wide PASS sample is redrawn below, after every verdict is written.
          isSampled: false
        };
        await tx.constraintVerdict.upsert({
          where: { submissionId_constraintId: key },
          create: { ...key, ...automatic },
          update: {}
        });
        // Review may commit while the upsert waits for its row lock. Recheck the
        // review flag in the write itself, never with a read-then-update decision.
        await tx.constraintVerdict.updateMany({
          where: { ...key, isReviewed: false },
          data: automatic
        });
      }
      await refreshPassSample(tx, labId, seed);
      for (const call of checks.calls) {
        // Provider ids identify a response already recorded, not an instruction to call again.
        const recorded = call.requestId
          ? await tx.modelCall.findFirst({
              where: {
                submissionId: lease.submissionId,
                provider: call.provider,
                requestId: call.requestId
              }
            })
          : null;
        if (!recorded)
          await tx.modelCall.create({
            data: { submissionId: lease.submissionId, ...call }
          });
      }
      await tx.submission.update({
        where: { id: lease.submissionId },
        data: {
          ...outcome,
          status: 'JUDGED',
          judgedAt: new Date(),
          lockedAt: null,
          lastError: null
        }
      });
      return true;
    });
  }

  async fail(lease: Lease, reason: string): Promise<boolean> {
    // reason is a worker-owned code, never exception.message or student output.
    const result = await this.db.submission.updateMany({
      where: { id: lease.submissionId, attempts: lease.attempt, status: 'RUNNING' },
      data: {
        status: lease.attempt >= MAX_ATTEMPTS ? 'FAILED' : 'QUEUED',
        lockedAt: null,
        lastError: reason,
        judgedAt: lease.attempt >= MAX_ATTEMPTS ? new Date() : null
      }
    });
    return result.count === 1;
  }
}

/**
 * Redraw the PASS audit sample of a lab (src/sampling.ts): ceil(10%) of its PASS verdicts,
 * ranked by the server seed. Runs inside the transaction that writes a submission's verdicts,
 * with the lab row locked, so two workers finishing submissions of the same lab cannot draw
 * from different snapshots. Reviewed sampled verdicts are never unsampled.
 */
export async function refreshPassSample(
  tx: Prisma.TransactionClient,
  labId: string,
  seed: string
): Promise<void> {
  await tx.$queryRaw`SELECT id FROM labs WHERE id = ${labId} FOR UPDATE`;
  const passes = await tx.constraintVerdict.findMany({
    where: { verdict: 'PASS', submission: { labId } },
    select: {
      id: true,
      submissionId: true,
      constraintId: true,
      isSampled: true,
      isReviewed: true
    }
  });
  const { add, remove } = selectPassSample(seed, labId, passes);
  if (add.length) {
    await tx.constraintVerdict.updateMany({
      where: { id: { in: add }, verdict: 'PASS' },
      data: { isSampled: true }
    });
  }
  if (remove.length) {
    await tx.constraintVerdict.updateMany({
      where: { id: { in: remove }, isReviewed: false },
      data: { isSampled: false }
    });
  }
}
