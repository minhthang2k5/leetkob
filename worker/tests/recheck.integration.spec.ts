import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaClient } from '@prisma/client';
import type { CheckResult } from '@leetkob/shared';
import {
  createWorker,
  recheckReservationAttempt,
  rankedPassSample,
  SubmissionStore
} from '../src';
import {
  accepted,
  anotherStudent,
  deferred,
  fakeChecker,
  graph,
  reset,
  submission
} from './helpers';

const db = new PrismaClient();
const store = new SubmissionStore(db);
const options = { seed: 'fixture-recheck-seed' };

beforeEach(() => reset(db));
afterAll(() => db.$disconnect());

describe('PA#6 constraint recheck worker and resample (FAQ-07, sections 5.2–5.4)', () => {
  it('claims rechecks only when no submission is QUEUED, skips sandbox, checks only the edited constraint, and redraws PASS sample', async () => {
    const fixture = await graph(db);
    const c1 = fixture.lab.constraints[0];
    const c2 = await db.constraint.create({
      data: {
        labId: fixture.lab.id,
        code: 'C2',
        text: 'Use recursion cleanly.',
        deduction: 2,
        kind: 'SEMANTIC'
      }
    });

    const first = await submission(db, fixture, 'int main() { return 0; }');
    const judgeMock = vi.fn(async () => accepted);
    const worker = createWorker(
      store,
      { judge: judgeMock, checkSubmission: fakeChecker },
      options
    );
    expect((await worker.runOnce()).kind).toBe('judged');
    expect(judgeMock).toHaveBeenCalledTimes(1);

    // Simulate an API constraint edit on C2 while leaving C1 unchanged.
    await db.constraint.update({
      where: { id: c2.id },
      data: { revision: 2, text: 'Must call recursive helper.', updatedAt: new Date() }
    });
    await db.constraintVerdict.update({
      where: {
        submissionId_constraintId: { submissionId: first.id, constraintId: c2.id }
      },
      data: {
        verdict: 'UNSURE',
        source: 'GUARDRAIL',
        reason: 'constraint changed',
        evidence: [],
        isSampled: false,
        isReviewed: false
      }
    });
    const recheckRow = await db.constraintRecheck.create({
      data: {
        submissionId: first.id,
        constraintId: c2.id,
        revision: 2,
        status: 'QUEUED'
      }
    });

    // Queue a newer submission too: submissions have priority over rechecks.
    const peer = await anotherStudent(db);
    await db.classStudent.create({
      data: { classId: fixture.cls.id, userId: peer.id }
    });
    const queuedSub = await submission(db, fixture, '// peer', peer.id);

    const checkSpy = vi.fn(fakeChecker);
    const prioritizedWorker = createWorker(
      store,
      { judge: judgeMock, checkSubmission: checkSpy },
      options
    );
    expect((await prioritizedWorker.runOnce()).kind).toBe('judged');
    expect(judgeMock).toHaveBeenCalledTimes(2);
    expect(
      await db.submission.findUniqueOrThrow({ where: { id: queuedSub.id } })
    ).toMatchObject({ status: 'JUDGED' });

    // No QUEUED submissions remain -> now claim & run the recheck without calling judge().
    const step = await prioritizedWorker.runOnce();
    expect(step).toEqual({ kind: 'rechecked', recheckId: recheckRow.id });
    expect(judgeMock).toHaveBeenCalledTimes(2);

    // checkSubmission received ONLY the edited constraint (c2), never c1.
    const lastCheckInput = checkSpy.mock.calls.at(-1)![0];
    expect(lastCheckInput.constraints).toEqual([
      { id: c2.id, code: 'C2', text: 'Must call recursive helper.' }
    ]);

    expect(
      await db.constraintRecheck.findUniqueOrThrow({ where: { id: recheckRow.id } })
    ).toMatchObject({ status: 'DONE', attempts: 1, lastError: null });
    expect(
      await db.constraintVerdict.findUniqueOrThrow({
        where: {
          submissionId_constraintId: { submissionId: first.id, constraintId: c2.id }
        }
      })
    ).toMatchObject({ verdict: 'PASS', source: 'HARD_RULE', reason: null });

    // PASS sample is redrawn to match seed across all 4 PASS verdicts (2 students x 2 constraints).
    const allPass = await db.constraintVerdict.findMany({
      where: { verdict: 'PASS' },
      select: {
        id: true,
        submissionId: true,
        constraintId: true,
        isSampled: true,
        isReviewed: true
      }
    });
    expect(allPass).toHaveLength(4);
    const expectedSample = rankedPassSample(options.seed, fixture.lab.id, allPass);
    expect(new Set(allPass.filter((v) => v.isSampled).map((v) => v.id))).toEqual(
      expectedSample
    );
    // C1 verdict on first submission was preserved cleanly.
    expect(
      await db.constraintVerdict.findUniqueOrThrow({
        where: {
          submissionId_constraintId: { submissionId: first.id, constraintId: c1.id }
        }
      })
    ).toMatchObject({ verdict: 'PASS' });
  });

  it('reserves spend with 1000 + 10*seq + attempt, enforces min lab cost cap, and settles reservation', async () => {
    const fixture = await graph(db);
    await db.lab.update({ where: { id: fixture.lab.id }, data: { costCapUsd: 0 } });
    const semantic = await db.constraint.create({
      data: {
        labId: fixture.lab.id,
        code: 'C2',
        text: 'Use recursion.',
        deduction: 2,
        kind: 'SEMANTIC'
      }
    });
    const row = await submission(db, fixture);
    await db.submission.update({
      where: { id: row.id },
      data: { status: 'JUDGED', result: 'ACCEPTED', judgedAt: new Date() }
    });
    await db.constraint.update({ where: { id: semantic.id }, data: { revision: 2 } });
    const recheck = await db.constraintRecheck.create({
      data: {
        submissionId: row.id,
        constraintId: semantic.id,
        revision: 2,
        status: 'QUEUED'
      }
    });

    const reserveSpy = vi.spyOn(store, 'reserveSpend');
    const checkerSpy = vi.fn(fakeChecker);
    const worker = createWorker(
      store,
      { judge: async () => accepted, checkSubmission: checkerSpy },
      { ...options, labCapUsd: 3 }
    );
    expect((await worker.runOnce()).kind).toBe('rechecked');
    expect(reserveSpy).toHaveBeenCalledWith({
      lease: { submissionId: row.id, attempt: recheckReservationAttempt(recheck.seq, 1) },
      labId: fixture.lab.id,
      labCapUsd: 0
    });
    expect(checkerSpy.mock.calls[0][1]).toMatchObject({ labCapUsd: 0, labSpentUsd: 0 });
    reserveSpy.mockRestore();

    // Now test reservation creation + settlement when lab cap allows spending.
    await db.lab.update({ where: { id: fixture.lab.id }, data: { costCapUsd: 2 } });
    await db.constraint.update({ where: { id: semantic.id }, data: { revision: 3 } });
    const recheck2 = await db.constraintRecheck.create({
      data: {
        submissionId: row.id,
        constraintId: semantic.id,
        revision: 3,
        status: 'QUEUED'
      }
    });
    const worker2 = createWorker(
      store,
      {
        judge: async () => accepted,
        checkSubmission: async (input, opts) => {
          const base = await fakeChecker(input, opts);
          base.calls = [
            {
              provider: 'fake',
              model: 'test-model',
              requestId: 'recheck-req-1',
              inputTokens: 10,
              outputTokens: 5,
              ms: 12,
              costUsd: 0.01,
              status: 'OK',
              prompt: 'p'
            }
          ];
          return base;
        }
      },
      { ...options, labCapUsd: 3 }
    );
    expect((await worker2.runOnce()).kind).toBe('rechecked');
    const reservation = await db.spendReservation.findUniqueOrThrow({
      where: {
        submissionId_attempt: {
          submissionId: row.id,
          attempt: recheckReservationAttempt(recheck2.seq, 1)
        }
      }
    });
    expect(reservation.settledAt).toBeInstanceOf(Date);
    expect(await db.modelCall.count({ where: { submissionId: row.id } })).toBe(1);
  });

  it('drops stale recheck verdict when constraint revision advances mid-flight', async () => {
    const fixture = await graph(db);
    const c1 = fixture.lab.constraints[0];
    const row = await submission(db, fixture);
    await db.submission.update({
      where: { id: row.id },
      data: { status: 'JUDGED', result: 'ACCEPTED', judgedAt: new Date() }
    });
    await db.constraint.update({ where: { id: c1.id }, data: { revision: 2 } });
    await db.constraintVerdict.create({
      data: {
        submissionId: row.id,
        constraintId: c1.id,
        verdict: 'UNSURE',
        source: 'GUARDRAIL',
        reason: 'constraint changed'
      }
    });
    const r2 = await db.constraintRecheck.create({
      data: { submissionId: row.id, constraintId: c1.id, revision: 2, status: 'QUEUED' }
    });

    const gate = deferred<CheckResult>();
    const worker = createWorker(
      store,
      { judge: async () => accepted, checkSubmission: () => gate.promise },
      options
    );
    const inFlight = worker.runOnce();
    // Wait until rev 2 recheck is RUNNING, then simulate another TA edit -> rev 3.
    await vi.waitFor(async () => {
      const rowState = await db.constraintRecheck.findUniqueOrThrow({
        where: { id: r2.id }
      });
      expect(rowState.status).toBe('RUNNING');
    });
    await db.constraint.update({ where: { id: c1.id }, data: { revision: 3 } });
    await db.constraintRecheck.create({
      data: { submissionId: row.id, constraintId: c1.id, revision: 3, status: 'QUEUED' }
    });

    gate.resolve({
      verdicts: [
        {
          constraintId: c1.id,
          constraintCode: 'C1',
          verdict: 'VIOLATION',
          source: 'HARD_RULE',
          evidence: [],
          reason: null
        }
      ],
      calls: []
    });
    expect(await inFlight).toEqual({ kind: 'rechecked', recheckId: r2.id });

    // Stale VIOLATION from rev 2 was dropped; verdict stayed UNSURE ('constraint changed') for rev 3.
    expect(
      await db.constraintRecheck.findUniqueOrThrow({ where: { id: r2.id } })
    ).toMatchObject({ status: 'DONE' });
    expect(
      await db.constraintVerdict.findUniqueOrThrow({
        where: {
          submissionId_constraintId: { submissionId: row.id, constraintId: c1.id }
        }
      })
    ).toMatchObject({ verdict: 'UNSURE', reason: 'constraint changed' });
  });

  it('marks FAILED with verdict reason "recheck failed" after 3 attempts or 3 expired leases', async () => {
    const fixture = await graph(db);
    const c1 = fixture.lab.constraints[0];
    const subA = await submission(db, fixture, 'int main(){return 1;}');
    const subB = await submission(db, fixture, 'int main(){return 2;}');
    for (const s of [subA, subB]) {
      await db.submission.update({
        where: { id: s.id },
        data: { status: 'JUDGED', result: 'ACCEPTED', judgedAt: new Date() }
      });
      await db.constraintVerdict.create({
        data: {
          submissionId: s.id,
          constraintId: c1.id,
          verdict: 'UNSURE',
          source: 'GUARDRAIL',
          reason: 'constraint changed'
        }
      });
    }
    await db.constraint.update({ where: { id: c1.id }, data: { revision: 2 } });
    const fail3Times = await db.constraintRecheck.create({
      data: { submissionId: subA.id, constraintId: c1.id, revision: 2, status: 'QUEUED' }
    });
    const expired3rd = await db.constraintRecheck.create({
      data: {
        submissionId: subB.id,
        constraintId: c1.id,
        revision: 2,
        status: 'RUNNING',
        attempts: 3,
        lockedAt: new Date(Date.now() - 125_000)
      }
    });

    // Recover expired 3rd attempt first; then exhaust all 3 attempts on subA.
    const worker = createWorker(
      store,
      {
        judge: async () => accepted,
        checkSubmission: async () => {
          throw new Error('checker down');
        }
      },
      options
    );
    expect((await worker.runOnce()).kind).toBe('recheck_retry'); // attempt 1 on subA
    expect(
      await db.constraintRecheck.findUniqueOrThrow({ where: { id: expired3rd.id } })
    ).toMatchObject({ status: 'FAILED', lastError: 'LEASE_EXPIRED' });
    expect(
      await db.constraintVerdict.findUniqueOrThrow({
        where: {
          submissionId_constraintId: { submissionId: subB.id, constraintId: c1.id }
        }
      })
    ).toMatchObject({ verdict: 'UNSURE', source: 'GUARDRAIL', reason: 'recheck failed' });

    expect((await worker.runOnce()).kind).toBe('recheck_retry'); // attempt 2
    expect((await worker.runOnce()).kind).toBe('recheck_failed'); // attempt 3
    expect(
      await db.constraintRecheck.findUniqueOrThrow({ where: { id: fail3Times.id } })
    ).toMatchObject({ status: 'FAILED', attempts: 3, lastError: 'CHECKER_FAILURE' });
    expect(
      await db.constraintVerdict.findUniqueOrThrow({
        where: {
          submissionId_constraintId: { submissionId: subA.id, constraintId: c1.id }
        }
      })
    ).toMatchObject({ verdict: 'UNSURE', source: 'GUARDRAIL', reason: 'recheck failed' });
    expect((await worker.runOnce()).kind).toBe('idle');
  });

  it('detects mid-flight constraint edit and deletion in finish(), queueing recheck for the edited constraint', async () => {
    const fixture = await graph(db);
    const c1 = fixture.lab.constraints[0];
    const c2 = await db.constraint.create({
      data: {
        labId: fixture.lab.id,
        code: 'C2',
        text: 'Do not use `qsort`.',
        deduction: 2,
        kind: 'BAN_LIST'
      }
    });
    const row = await submission(db, fixture);
    const claimed = (await store.claim())!;
    expect(claimed.constraintRevisions).toEqual({ [c1.id]: 1, [c2.id]: 1 });
    expect(Object.keys(claimed.input.constraints[0]).sort()).toEqual([
      'code',
      'id',
      'text'
    ]);

    // While judging is in flight: edit C1 (revision 1 -> 2) and delete C2.
    await db.constraint.update({
      where: { id: c1.id },
      data: { revision: 2, text: 'Do not call `std::sort`.', updatedAt: new Date() }
    });
    await db.constraint.delete({ where: { id: c2.id } });

    const finished = await store.finish(
      { submissionId: claimed.submissionId, attempt: claimed.attempt },
      accepted,
      {
        verdicts: [
          {
            constraintId: c1.id,
            constraintCode: 'C1',
            verdict: 'PASS',
            source: 'HARD_RULE',
            evidence: [],
            reason: null
          },
          {
            constraintId: c2.id,
            constraintCode: 'C2',
            verdict: 'PASS',
            source: 'HARD_RULE',
            evidence: [],
            reason: null
          }
        ],
        calls: []
      },
      options.seed,
      claimed.constraintRevisions
    );
    expect(finished).toBe(true);

    // Deleted constraint omitted; edited constraint marked waiting + queued for recheck at rev 2.
    const verdicts = await db.constraintVerdict.findMany({
      where: { submissionId: row.id }
    });
    expect(verdicts).toHaveLength(1);
    expect(verdicts[0]).toMatchObject({
      constraintId: c1.id,
      verdict: 'UNSURE',
      source: 'GUARDRAIL',
      reason: 'constraint changed',
      isReviewed: false,
      isSampled: false
    });
    const queuedRecheck = await db.constraintRecheck.findUniqueOrThrow({
      where: {
        submissionId_constraintId_revision: {
          submissionId: row.id,
          constraintId: c1.id,
          revision: 2
        }
      }
    });
    expect(queuedRecheck.status).toBe('QUEUED');

    // Subsequent worker pass processes the queued recheck cleanly.
    const worker = createWorker(
      store,
      { judge: async () => accepted, checkSubmission: fakeChecker },
      options
    );
    expect(await worker.runOnce()).toEqual({
      kind: 'rechecked',
      recheckId: queuedRecheck.id
    });
    expect(
      await db.constraintVerdict.findUniqueOrThrow({
        where: {
          submissionId_constraintId: { submissionId: row.id, constraintId: c1.id }
        }
      })
    ).toMatchObject({ verdict: 'PASS', reason: null });
  });

  it('redraws PASS sample and clears labs.resampleRequestedAt', async () => {
    const fixture = await graph(db);
    const c1 = fixture.lab.constraints[0];
    const s1 = await submission(db, fixture);
    await db.submission.update({
      where: { id: s1.id },
      data: { status: 'JUDGED', result: 'ACCEPTED', judgedAt: new Date() }
    });
    await db.constraintVerdict.create({
      data: {
        submissionId: s1.id,
        constraintId: c1.id,
        verdict: 'PASS',
        source: 'HARD_RULE',
        isSampled: false
      }
    });
    await db.lab.update({
      where: { id: fixture.lab.id },
      data: { resampleRequestedAt: new Date() }
    });

    const worker = createWorker(
      store,
      { judge: async () => accepted, checkSubmission: fakeChecker },
      options
    );
    expect(await worker.runOnce()).toEqual({ kind: 'resampled', count: 1 });
    expect(
      await db.lab.findUniqueOrThrow({ where: { id: fixture.lab.id } })
    ).toMatchObject({ resampleRequestedAt: null });
    expect(
      await db.constraintVerdict.findUniqueOrThrow({
        where: { submissionId_constraintId: { submissionId: s1.id, constraintId: c1.id } }
      })
    ).toMatchObject({ isSampled: true });
    expect((await worker.runOnce()).kind).toBe('idle');
  });

  it('keeps open spend reservations unsettled when a recheck fails or expires (pa5-interfaces.md 6)', async () => {
    const fixture = await graph(db);
    const c1 = fixture.lab.constraints[0];
    const row = await submission(db, fixture);
    await db.submission.update({
      where: { id: row.id },
      data: { status: 'JUDGED', result: 'ACCEPTED', judgedAt: new Date() }
    });
    await db.constraint.update({ where: { id: c1.id }, data: { revision: 2 } });
    const recheck = await db.constraintRecheck.create({
      data: { submissionId: row.id, constraintId: c1.id, revision: 2, status: 'QUEUED' }
    });

    // Fail attempt 1 after reserveSpend ($0.02 reserved with labCapUsd = $0.03).
    const failWorker = createWorker(
      store,
      {
        judge: async () => accepted,
        checkSubmission: async () => {
          throw new Error('simulated crash after model call');
        }
      },
      { ...options, labCapUsd: 0.03 }
    );
    expect((await failWorker.runOnce()).kind).toBe('recheck_retry');
    const openAfterFail = await db.spendReservation.findMany({
      where: { labId: fixture.lab.id, settledAt: null }
    });
    expect(openAfterFail).toHaveLength(1);
    expect(openAfterFail[0].attempt).toBe(recheckReservationAttempt(recheck.seq, 1));

    // Attempt 2 sees the unsettled reservation ($0.02 + $0.02 > $0.03) -> labSpentUsd >= labCapUsd.
    const seenOpts: unknown[] = [];
    const retryWorker = createWorker(
      store,
      {
        judge: async () => accepted,
        checkSubmission: async (input, opts) => {
          seenOpts.push(opts);
          return fakeChecker(input, opts);
        }
      },
      { ...options, labCapUsd: 0.03 }
    );
    expect((await retryWorker.runOnce()).kind).toBe('rechecked');
    expect(seenOpts[0]).toMatchObject({ labCapUsd: 0.03, labSpentUsd: 0.03 });

    // Expired RUNNING recheck also keeps its open reservation unsettled after recovery.
    await db.constraint.update({ where: { id: c1.id }, data: { revision: 3 } });
    const expired = await db.constraintRecheck.create({
      data: {
        submissionId: row.id,
        constraintId: c1.id,
        revision: 3,
        status: 'RUNNING',
        attempts: 1,
        lockedAt: new Date(Date.now() - 125_000)
      }
    });
    const expAttempt = recheckReservationAttempt(expired.seq, 1);
    await db.spendReservation.create({
      data: {
        submissionId: row.id,
        attempt: expAttempt,
        labId: fixture.lab.id,
        amountUsd: 0.02,
        settledAt: null
      }
    });
    await store.recoverExpiredRechecks();
    const expReservation = await db.spendReservation.findUniqueOrThrow({
      where: { submissionId_attempt: { submissionId: row.id, attempt: expAttempt } }
    });
    expect(expReservation.settledAt).toBeNull();
  });

  it('marks queued stale-revision rechecks DONE directly in claimRecheck without calling checker', async () => {
    const fixture = await graph(db);
    const c1 = fixture.lab.constraints[0];
    const row = await submission(db, fixture);
    await db.submission.update({
      where: { id: row.id },
      data: { status: 'JUDGED', result: 'ACCEPTED', judgedAt: new Date() }
    });
    // Constraint is already at revision 3, while an old revision 2 recheck was requeued.
    await db.constraint.update({ where: { id: c1.id }, data: { revision: 3 } });
    const stale = await db.constraintRecheck.create({
      data: {
        submissionId: row.id,
        constraintId: c1.id,
        revision: 2,
        status: 'QUEUED',
        attempts: 1
      }
    });
    const fresh = await db.constraintRecheck.create({
      data: {
        submissionId: row.id,
        constraintId: c1.id,
        revision: 3,
        status: 'QUEUED'
      }
    });

    const checkSpy = vi.fn(fakeChecker);
    const worker = createWorker(
      store,
      { judge: async () => accepted, checkSubmission: checkSpy },
      options
    );
    expect(await worker.runOnce()).toEqual({ kind: 'rechecked', recheckId: fresh.id });
    expect(checkSpy).toHaveBeenCalledTimes(1);

    const staleAfter = await db.constraintRecheck.findUniqueOrThrow({
      where: { id: stale.id }
    });
    expect(staleAfter).toMatchObject({ status: 'DONE', attempts: 1 });
    expect(staleAfter.finishedAt).toBeInstanceOf(Date);
    expect((await worker.runOnce()).kind).toBe('idle');
  });
});
