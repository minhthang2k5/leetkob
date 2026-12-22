import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { checkSubmission, FakeJudge } from '@leetkob/checker';
import { createWorker, SubmissionStore } from '../src';
import { accepted, deferred, graph, reset, submission } from './helpers';

const db = new PrismaClient();
const other = new PrismaClient();

beforeEach(() => reset(db));
afterAll(async () => {
  await db.$disconnect();
  await other.$disconnect();
});

const options = { seed: 'b4-parallel-seed' };

describe('B4 parallel lab judging and spend reservations (pa5-interfaces.md 6)', () => {
  it('judges two submissions of the same lab concurrently without duplicate judging', async () => {
    const fixture = await graph(db);
    const s1 = await submission(db, fixture, 'int main() { return 1; }');
    const s2 = await submission(db, fixture, 'int main() { return 2; }');

    let inFlight = 0;
    let maxInFlight = 0;
    const bothEntered = deferred<void>();
    const release = deferred<void>();
    const seen = new Set<string>();

    const judge = vi.fn(async (code: string) => {
      seen.add(code);
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      if (inFlight === 2) bothEntered.resolve();
      await release.promise;
      inFlight -= 1;
      return accepted;
    });

    const w1 = createWorker(new SubmissionStore(db), { judge, checkSubmission }, options);
    const w2 = createWorker(
      new SubmissionStore(other),
      { judge, checkSubmission },
      options
    );

    const p1 = w1.runOnce();
    const p2 = w2.runOnce();
    await bothEntered.promise;
    release.resolve();

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1.kind).toBe('judged');
    expect(r2.kind).toBe('judged');
    expect(maxInFlight).toBe(2);
    expect(seen.size).toBe(2);
    expect(judge).toHaveBeenCalledTimes(2);
    expect(
      await db.submission.count({
        where: { id: { in: [s1.id, s2.id] }, status: 'JUDGED' }
      })
    ).toBe(2);
  });

  it('caps concurrent model calls via reservations so parallel workers cannot overspend labCapUsd', async () => {
    const fixture = await graph(db);
    await db.constraint.create({
      data: {
        labId: fixture.lab.id,
        code: 'C2',
        text: 'Implement merge sort recursively.',
        deduction: 3,
        kind: 'SEMANTIC'
      }
    });
    const rows = await Promise.all(
      Array.from({ length: 4 }, (_, i) =>
        submission(db, fixture, `int f${i}() { return 0; }`)
      )
    );

    const model = new FakeJudge({ mode: 'valid' });
    const semanticJudge = {
      judge: vi.fn(async (...args: Parameters<FakeJudge['judge']>) => {
        const reply = await model.judge(...args);
        return {
          ...reply,
          call: {
            ...reply.call,
            requestId: `parallel-cap-${model.callsCount}`,
            costUsd: 0.015
          }
        };
      })
    };

    const workers = [db, other, db, other].map((client) =>
      createWorker(
        new SubmissionStore(client, 0.02),
        { judge: async () => accepted, checkSubmission },
        {
          ...options,
          labCapUsd: 0.04,
          checkOptions: { modelOff: false, judge: semanticJudge }
        }
      )
    );

    const results = await Promise.all(workers.map((w) => w.runOnce()));
    expect(results.every((r) => r.kind === 'judged')).toBe(true);
    // Two reservations fit (0.02 + 0.02 <= 0.04); the other two become UNSURE with 0 model calls.
    expect(semanticJudge.judge).toHaveBeenCalledTimes(2);
    expect(
      await db.modelCall.count({ where: { submission: { labId: fixture.lab.id } } })
    ).toBe(2);

    const c2Verdicts = await db.constraintVerdict.findMany({
      where: {
        submissionId: { in: rows.map((r) => r.id) },
        constraint: { code: 'C2' }
      }
    });
    expect(c2Verdicts.filter((v) => v.verdict === 'PASS')).toHaveLength(2);
    const capped = c2Verdicts.filter((v) => v.verdict === 'UNSURE');
    expect(capped).toHaveLength(2);
    for (const v of capped) {
      expect(v.source).toBe('GUARDRAIL');
      expect(v.reason).toBe('lab cost cap reached');
    }
    expect(
      await db.spendReservation.count({
        where: { labId: fixture.lab.id, settledAt: null }
      })
    ).toBe(0);
  });

  it('keeps an open reservation counting as spent when an attempt fails after reserving', async () => {
    const fixture = await graph(db);
    await db.constraint.create({
      data: {
        labId: fixture.lab.id,
        code: 'C2',
        text: 'Implement merge sort recursively.',
        deduction: 3,
        kind: 'SEMANTIC'
      }
    });
    const failedSub = await submission(db, fixture, 'int main() { return 1; }');
    const nextSub = await submission(db, fixture, 'int main() { return 2; }');

    const store = new SubmissionStore(db, 0.02);
    const failingWorker = createWorker(
      store,
      {
        judge: async () => accepted,
        checkSubmission: async () => {
          throw new Error('simulated crash after reserveSpend');
        }
      },
      { ...options, labCapUsd: 0.025 }
    );
    expect((await failingWorker.runOnce()).kind).toBe('retry');

    const openRes = await db.spendReservation.findUniqueOrThrow({
      where: { submissionId_attempt: { submissionId: failedSub.id, attempt: 1 } }
    });
    expect(openRes.settledAt).toBeNull();
    expect(openRes.amountUsd).toBe(0.02);

    // Move failedSub out of QUEUED so nextSub is claimed next; open reservation (0.02)
    // plus another 0.02 reservation exceeds 0.025, so semantic check is blocked.
    await db.submission.update({
      where: { id: failedSub.id },
      data: { status: 'FAILED' }
    });
    const semanticJudge = { judge: vi.fn() };
    const nextWorker = createWorker(
      store,
      { judge: async () => accepted, checkSubmission },
      {
        ...options,
        labCapUsd: 0.025,
        checkOptions: { modelOff: false, judge: semanticJudge }
      }
    );
    expect((await nextWorker.runOnce()).kind).toBe('judged');
    expect(semanticJudge.judge).not.toHaveBeenCalled();

    const verdict = await db.constraintVerdict.findFirstOrThrow({
      where: { submissionId: nextSub.id, constraint: { code: 'C2' } }
    });
    expect(verdict).toMatchObject({
      verdict: 'UNSURE',
      source: 'GUARDRAIL',
      reason: 'lab cost cap reached'
    });
  });
});
