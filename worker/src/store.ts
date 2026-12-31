import { Prisma, PrismaClient } from '@prisma/client';
import type { CheckInput, CheckResult, JudgeOutcome } from '@leetkob/shared';
import { selectPassSample } from './sampling';

export const MAX_ATTEMPTS = 3;
export const LEASE_MS = 120000;
/**
 * Distinct attempt range for `spend_reservations` on constraint rechecks (PA#6 section 5.2):
 * `1000 + 10 * constraint_rechecks.seq + attempt` never collides with submission attempts (1..3).
 */
export function recheckReservationAttempt(seq: number, attempt: number): number {
  return 1000 + 10 * seq + attempt;
}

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
  limits: { cpuSeconds: number; wallSeconds: number; memoryMb: number };
  labCostCapUsd: number | null;
  /** Revision of each constraint when claimed, compared at `finish()` (PA#6 section 5.3). */
  constraintRevisions: Record<string, number>;
}

export interface RecheckLease {
  recheckId: string;
  seq: number;
  submissionId: string;
  constraintId: string;
  revision: number;
  attempt: number;
}

export interface ClaimedRecheck extends RecheckLease {
  labId: string;
  labCostCapUsd: number | null;
  input: CheckInput;
}

export interface SpendRequest {
  lease: Lease;
  labId: string;
  labCapUsd: number;
}

/** Only this repository touches Prisma; checker and judge receive no DB client or identity. */
export class SubmissionStore {
  constructor(
    readonly db: PrismaClient,
    readonly reservationUsd: number = 0.02
  ) {
    if (!Number.isFinite(reservationUsd) || reservationUsd < 0) {
      throw new Error('Invalid worker reservation amount');
    }
  }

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
      // Lock only the claimed submission row (pa5-interfaces.md 6): multiple workers
      // may judge different submissions of the same DRAFT lab concurrently.
      const rows = await tx.$queryRaw<{ id: string; labId: string }[]>`
        SELECT s.id, s."labId" FROM submissions s JOIN labs l ON l.id = s."labId"
        WHERE s.status = 'QUEUED' AND s.attempts < 3 AND l.status = 'DRAFT'
        ORDER BY s."createdAt", s.id LIMIT 1 FOR UPDATE OF s SKIP LOCKED`;
      if (!rows.length) return null;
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
              cpuSeconds: true,
              memoryMb: true,
              costCapUsd: true,
              tests: {
                orderBy: { position: 'asc' },
                select: { input: true, expectedOutput: true }
              },
              constraints: {
                orderBy: { code: 'asc' },
                select: { id: true, code: true, text: true, revision: true }
              }
            }
          }
        }
      });
      const constraintRevisions: Record<string, number> = {};
      for (const c of job.lab.constraints) {
        constraintRevisions[c.id] = c.revision;
      }
      return {
        submissionId: job.id,
        labId: job.labId,
        attempt: job.attempts,
        queuedAt: job.createdAt,
        traceparent: job.traceparent,
        input: {
          code: job.code,
          statement: job.lab.statement,
          constraints: job.lab.constraints.map(({ id, code, text }) => ({
            id,
            code,
            text
          }))
        },
        tests: job.lab.tests,
        limits: {
          cpuSeconds: job.lab.cpuSeconds,
          wallSeconds: job.lab.cpuSeconds * 3,
          memoryMb: job.lab.memoryMb
        },
        labCostCapUsd: job.lab.costCapUsd,
        constraintRevisions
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
   * Reserves an upper-bound model spend before calling the checker (pa5-interfaces.md 6).
   * Locks the lab row briefly, sums committed ModelCall rows and still-open reservations,
   * and stores a reservation only if another call fits within `labCapUsd`.
   */
  async reserveSpend({ lease, labId, labCapUsd }: SpendRequest): Promise<number> {
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM labs WHERE id = ${labId} FOR UPDATE`;
      const [recorded, reserved] = await Promise.all([
        tx.modelCall.aggregate({
          where: { submission: { labId } },
          _sum: { costUsd: true }
        }),
        tx.spendReservation.aggregate({
          where: {
            labId,
            settledAt: null,
            NOT: { submissionId: lease.submissionId, attempt: lease.attempt }
          },
          _sum: { amountUsd: true }
        })
      ]);
      const effectiveSpent =
        (recorded._sum.costUsd ?? 0) + (reserved._sum.amountUsd ?? 0);
      if (
        effectiveSpent < labCapUsd &&
        effectiveSpent + this.reservationUsd <= labCapUsd + 1e-12
      ) {
        await tx.spendReservation.upsert({
          where: {
            submissionId_attempt: {
              submissionId: lease.submissionId,
              attempt: lease.attempt
            }
          },
          create: {
            submissionId: lease.submissionId,
            attempt: lease.attempt,
            labId,
            amountUsd: this.reservationUsd,
            settledAt: null
          },
          update: {
            labId,
            amountUsd: this.reservationUsd,
            settledAt: null
          }
        });
        return effectiveSpent;
      }
      return Math.max(effectiveSpent, labCapUsd);
    });
  }

  async finish(
    lease: Lease,
    outcome: JudgeOutcome,
    checks: CheckResult,
    seed: string,
    constraintRevisions?: Record<string, number>
  ): Promise<boolean> {
    return this.db.$transaction(async (tx) => {
      const target = await tx.submission.findUnique({
        where: { id: lease.submissionId },
        select: { labId: true }
      });
      if (!target) return false;
      const labId = target.labId;
      // PA#6 section 5.3 lock order: acquire lab row lock FIRST, then submission row lock,
      // matching constraint edits/deletions to prevent deadlocks.
      await tx.$queryRaw`SELECT id FROM labs WHERE id = ${labId} FOR UPDATE`;
      const rows = await tx.$queryRaw<{ id: string; labId: string }[]>`
        SELECT id, "labId" FROM submissions WHERE id = ${lease.submissionId} AND attempts = ${lease.attempt}
          AND status = 'RUNNING' AND "lockedAt" >= clock_timestamp() - interval '2 minutes'
        FOR UPDATE`;
      if (!rows.length) return false;

      if (checks.verdicts.length > 0) {
        const currentConstraints = await tx.constraint.findMany({
          where: { labId },
          select: { id: true, revision: true }
        });
        const revisionById = new Map(currentConstraints.map((c) => [c.id, c.revision]));

        for (const verdict of checks.verdicts) {
          const claimedRevision = constraintRevisions?.[verdict.constraintId];
          const currentRevision = revisionById.get(verdict.constraintId);
          // Only omit constraints that existed when claimed and were deleted mid-flight.
          if (currentRevision === undefined && claimedRevision !== undefined) continue;

          const key = {
            submissionId: lease.submissionId,
            constraintId: verdict.constraintId
          };
          const editedInFlight =
            claimedRevision !== undefined &&
            currentRevision !== undefined &&
            currentRevision !== claimedRevision;

          if (editedInFlight) {
            await resetWaitingVerdict(
              tx,
              lease.submissionId,
              verdict.constraintId,
              'constraint changed'
            );
            await tx.constraintRecheck.upsert({
              where: {
                submissionId_constraintId_revision: {
                  submissionId: lease.submissionId,
                  constraintId: verdict.constraintId,
                  revision: currentRevision
                }
              },
              create: {
                submissionId: lease.submissionId,
                constraintId: verdict.constraintId,
                revision: currentRevision,
                status: 'QUEUED'
              },
              update: {}
            });
          } else {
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
        }
      }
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
      await tx.spendReservation.updateMany({
        where: {
          submissionId: lease.submissionId,
          attempt: lease.attempt,
          settledAt: null
        },
        data: { settledAt: new Date() }
      });
      await tx.submission.update({
        where: { id: lease.submissionId },
        data: {
          result: outcome.result,
          testsPassed: outcome.testsPassed,
          testsTotal: outcome.testsTotal,
          testResults: outcome.testResults as unknown as Prisma.InputJsonValue,
          compileOutput: outcome.compileOutput,
          durationMs: outcome.durationMs,
          status: 'JUDGED',
          judgedAt: new Date(),
          lockedAt: null,
          lastError: null
        }
      });
      // After the status: this submission may now be its student's counted one.
      await refreshPassSample(tx, labId, seed);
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

  async recoverExpiredRechecks(): Promise<RecheckLease[]> {
    const expired = await this.db.$queryRaw<{ id: string; labId: string }[]>`
      SELECT r.id, s."labId"
      FROM constraint_rechecks r
      JOIN submissions s ON s.id = r."submissionId"
      WHERE r.status = 'RUNNING'
        AND (r."lockedAt" IS NULL OR r."lockedAt" < clock_timestamp() - interval '2 minutes')`;
    const recovered: RecheckLease[] = [];
    for (const item of expired) {
      const done = await this.db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM labs WHERE id = ${item.labId} FOR UPDATE`;
        const rows = await tx.$queryRaw<
          {
            id: string;
            seq: number;
            submissionId: string;
            constraintId: string;
            revision: number;
            attempts: number;
          }[]
        >`
          SELECT id, seq, "submissionId", "constraintId", revision, attempts
          FROM constraint_rechecks
          WHERE id = ${item.id}
            AND status = 'RUNNING'
            AND ("lockedAt" IS NULL OR "lockedAt" < clock_timestamp() - interval '2 minutes')
          FOR UPDATE SKIP LOCKED`;
        if (!rows.length) return null;
        const row = rows[0];
        // pa5-interfaces.md section 6 rule 5: keep open spend reservations on expired attempts
        // because the provider call may already have incurred cost.
        const exhausted = row.attempts >= MAX_ATTEMPTS;
        await tx.constraintRecheck.update({
          where: { id: row.id },
          data: {
            status: exhausted ? 'FAILED' : 'QUEUED',
            lockedAt: null,
            lastError: 'LEASE_EXPIRED',
            finishedAt: exhausted ? new Date() : null
          }
        });
        if (exhausted) {
          await markVerdictRecheckFailed(
            tx,
            row.submissionId,
            row.constraintId,
            row.revision
          );
        }
        return {
          recheckId: row.id,
          seq: row.seq,
          submissionId: row.submissionId,
          constraintId: row.constraintId,
          revision: row.revision,
          attempt: row.attempts
        };
      });
      if (done) recovered.push(done);
    }
    return recovered;
  }

  async claimRecheck(): Promise<ClaimedRecheck | null> {
    return this.db.$transaction(async (tx) => {
      // PA#6 section 5.2: only claim rechecks when no submission is QUEUED.
      const queuedSubmissions = await tx.$queryRaw<{ id: string }[]>`
        SELECT s.id FROM submissions s JOIN labs l ON l.id = s."labId"
        WHERE s.status = 'QUEUED' AND s.attempts < 3 AND l.status = 'DRAFT'
        LIMIT 1`;
      if (queuedSubmissions.length) return null;

      // Drop queued rechecks of superseded constraint revisions straight to DONE so we never
      // waste a model call on a revision whose verdict would be discarded in finishRecheck().
      await tx.$executeRaw`
        UPDATE constraint_rechecks
        SET status = 'DONE'::"RecheckStatus", "lockedAt" = NULL, "finishedAt" = clock_timestamp()
        WHERE id IN (
          SELECT r.id
          FROM constraint_rechecks r
          JOIN constraints c ON c.id = r."constraintId"
          WHERE r.status = 'QUEUED' AND r.revision <> c.revision
          FOR UPDATE OF r SKIP LOCKED
        )`;

      const rows = await tx.$queryRaw<{ id: string }[]>`
        SELECT r.id
        FROM constraint_rechecks r
        JOIN constraints c ON c.id = r."constraintId"
        JOIN submissions s ON s.id = r."submissionId"
        JOIN labs l ON l.id = s."labId"
        WHERE r.status = 'QUEUED' AND r.attempts < 3 AND r.revision = c.revision AND l.status = 'DRAFT'
        ORDER BY r.seq ASC
        LIMIT 1
        FOR UPDATE OF r SKIP LOCKED`;
      if (!rows.length) return null;

      await tx.$executeRaw`
        UPDATE constraint_rechecks
        SET status = 'RUNNING', attempts = attempts + 1, "lockedAt" = clock_timestamp(), "lastError" = NULL
        WHERE id = ${rows[0].id}`;

      const row = await tx.constraintRecheck.findUniqueOrThrow({
        where: { id: rows[0].id },
        select: {
          id: true,
          seq: true,
          submissionId: true,
          constraintId: true,
          revision: true,
          attempts: true,
          submission: {
            select: {
              code: true,
              labId: true,
              lab: { select: { statement: true, costCapUsd: true } }
            }
          },
          constraint: { select: { id: true, code: true, text: true } }
        }
      });

      return {
        recheckId: row.id,
        seq: row.seq,
        submissionId: row.submissionId,
        constraintId: row.constraintId,
        revision: row.revision,
        attempt: row.attempts,
        labId: row.submission.labId,
        labCostCapUsd: row.submission.lab.costCapUsd,
        input: {
          code: row.submission.code,
          statement: row.submission.lab.statement,
          constraints: [row.constraint]
        }
      };
    });
  }

  async heartbeatRecheck(lease: RecheckLease): Promise<boolean> {
    const count = await this.db.$executeRaw`
      UPDATE constraint_rechecks SET "lockedAt" = clock_timestamp()
      WHERE id = ${lease.recheckId} AND attempts = ${lease.attempt} AND status = 'RUNNING'
        AND "lockedAt" >= clock_timestamp() - interval '2 minutes'`;
    return count === 1;
  }

  async finishRecheck(
    lease: RecheckLease,
    checks: CheckResult,
    seed: string
  ): Promise<boolean> {
    return this.db.$transaction(async (tx) => {
      const target = await tx.constraintRecheck.findUnique({
        where: { id: lease.recheckId },
        select: { submission: { select: { labId: true } } }
      });
      if (!target) return false;
      const labId = target.submission.labId;
      await tx.$queryRaw`SELECT id FROM labs WHERE id = ${labId} FOR UPDATE`;
      const rows = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM constraint_rechecks
        WHERE id = ${lease.recheckId} AND attempts = ${lease.attempt} AND status = 'RUNNING'
          AND "lockedAt" >= clock_timestamp() - interval '2 minutes'
        FOR UPDATE`;
      if (!rows.length) return false;

      await tx.spendReservation.updateMany({
        where: {
          submissionId: lease.submissionId,
          attempt: recheckReservationAttempt(lease.seq, lease.attempt),
          settledAt: null
        },
        data: { settledAt: new Date() }
      });

      for (const call of checks.calls) {
        const recorded = call.requestId
          ? await tx.modelCall.findFirst({
              where: {
                submissionId: lease.submissionId,
                provider: call.provider,
                requestId: call.requestId
              }
            })
          : null;
        if (!recorded) {
          await tx.modelCall.create({
            data: { submissionId: lease.submissionId, ...call }
          });
        }
      }

      const currentConstraint = await tx.constraint.findUnique({
        where: { id: lease.constraintId },
        select: { revision: true }
      });
      if (currentConstraint && currentConstraint.revision === lease.revision) {
        const verdict = checks.verdicts.find(
          (v) => v.constraintId === lease.constraintId
        );
        if (verdict) {
          const key = {
            submissionId: lease.submissionId,
            constraintId: lease.constraintId
          };
          const automatic = {
            verdict: verdict.verdict,
            source: verdict.source,
            evidence: verdict.evidence as unknown as Prisma.InputJsonValue,
            reason: verdict.reason,
            isSampled: false,
            isReviewed: false,
            decision: null,
            reviewNote: null,
            reviewedById: null,
            reviewedAt: null
          };
          await tx.constraintVerdict.upsert({
            where: { submissionId_constraintId: key },
            create: { ...key, ...automatic },
            update: automatic
          });
          await refreshPassSample(tx, labId, seed);
        }
      }

      await tx.constraintRecheck.update({
        where: { id: lease.recheckId },
        data: {
          status: 'DONE',
          lockedAt: null,
          finishedAt: new Date(),
          lastError: null
        }
      });
      return true;
    });
  }

  async failRecheck(lease: RecheckLease, reason: string): Promise<boolean> {
    return this.db.$transaction(async (tx) => {
      const target = await tx.constraintRecheck.findUnique({
        where: { id: lease.recheckId },
        select: { submission: { select: { labId: true } } }
      });
      if (!target) return false;
      const labId = target.submission.labId;
      await tx.$queryRaw`SELECT id FROM labs WHERE id = ${labId} FOR UPDATE`;
      const rows = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM constraint_rechecks
        WHERE id = ${lease.recheckId} AND attempts = ${lease.attempt} AND status = 'RUNNING'
        FOR UPDATE`;
      if (!rows.length) return false;

      // pa5-interfaces.md section 6 rule 5: keep open spend reservations when a recheck fails
      // because the provider call may already have incurred cost; only finishRecheck settles it.
      const exhausted = lease.attempt >= MAX_ATTEMPTS;
      await tx.constraintRecheck.update({
        where: { id: lease.recheckId },
        data: {
          status: exhausted ? 'FAILED' : 'QUEUED',
          lockedAt: null,
          lastError: reason,
          finishedAt: exhausted ? new Date() : null
        }
      });
      if (exhausted) {
        await markVerdictRecheckFailed(
          tx,
          lease.submissionId,
          lease.constraintId,
          lease.revision
        );
      }
      return true;
    });
  }

  async processResampleRequests(seed: string): Promise<number> {
    const requested = await this.db.lab.findMany({
      where: { status: 'DRAFT', resampleRequestedAt: { not: null } },
      select: { id: true },
      orderBy: { resampleRequestedAt: 'asc' }
    });
    let processed = 0;
    for (const lab of requested) {
      const didRun = await this.db.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM labs
          WHERE id = ${lab.id} AND status = 'DRAFT' AND "resampleRequestedAt" IS NOT NULL
          FOR UPDATE SKIP LOCKED`;
        if (!rows.length) return false;
        await refreshPassSample(tx, lab.id, seed);
        await tx.$executeRaw`UPDATE labs SET "resampleRequestedAt" = NULL WHERE id = ${lab.id}`;
        return true;
      });
      if (didRun) processed++;
    }
    return processed;
  }
}

async function resetWaitingVerdict(
  tx: Prisma.TransactionClient,
  submissionId: string,
  constraintId: string,
  reason: string
): Promise<void> {
  const key = { submissionId, constraintId };
  const waiting = {
    verdict: 'UNSURE' as const,
    source: 'GUARDRAIL' as const,
    evidence: [] as unknown as Prisma.InputJsonValue,
    reason,
    isSampled: false,
    isReviewed: false,
    decision: null,
    reviewNote: null,
    reviewedById: null,
    reviewedAt: null
  };
  await tx.constraintVerdict.upsert({
    where: { submissionId_constraintId: key },
    create: { ...key, ...waiting },
    update: waiting
  });
}

async function markVerdictRecheckFailed(
  tx: Prisma.TransactionClient,
  submissionId: string,
  constraintId: string,
  revision: number
): Promise<void> {
  const current = await tx.constraint.findUnique({
    where: { id: constraintId },
    select: { revision: true }
  });
  if (!current || current.revision !== revision) return;
  await resetWaitingVerdict(tx, submissionId, constraintId, 'recheck failed');
}

/**
 * Redraw the PASS audit sample of a lab (src/sampling.ts): ceil(10%) of the PASS verdicts of
 * its counted submissions (each student's last judged one, FAQ-02; same rule as
 * backend/src/services/counted.service.ts), ranked by the server seed. Runs inside the transaction that writes a submission's verdicts,
 * with the lab row locked, so two workers finishing submissions of the same lab cannot draw
 * from different snapshots. Reviewed sampled verdicts are never unsampled.
 */
export async function refreshPassSample(
  tx: Prisma.TransactionClient,
  labId: string,
  seed: string
): Promise<void> {
  await tx.$queryRaw`SELECT id FROM labs WHERE id = ${labId} FOR UPDATE`;
  const counted = await tx.$queryRaw<{ id: string }[]>`
    SELECT DISTINCT ON ("studentId") id FROM submissions
    WHERE "labId" = ${labId} AND status = 'JUDGED'
    ORDER BY "studentId", "createdAt" DESC, id DESC`;
  const passes = await tx.constraintVerdict.findMany({
    where: { verdict: 'PASS', submissionId: { in: counted.map((c) => c.id) } },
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
