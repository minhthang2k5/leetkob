import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import app from '../../src/app';
import { prisma } from '../../src/utils/prisma';
import { SEED_DATA } from '../../prisma/seed';
import { TEST_TOKENS } from '../helpers/test-tokens';
import { disconnectTestDatabase, resetTestDatabase } from '../helpers/test-db';
import { expectProblem } from '../helpers/problem';

// docs/contract/pa3-interfaces.md, B.7 (results) and B.4 (stats / mine on lab summaries).
const { users, classes } = SEED_DATA;
const PEER_TOKEN = 'token-results-peer';
const OUTSIDER_TOKEN = 'token-results-outsider';
const UNKNOWN_ID = '9b2f1c4e-6a3d-4f8b-9c1e-2d5a7b8c9d0e';
const as = (token: string) => ({ Authorization: `Bearer ${token}` });
const at = (minute: number) => new Date(Date.UTC(2026, 10, 29, 8, minute));
const CODE = '#include <algorithm>\nint main() {\n  std::sort(a, a + n);\n}\n';

interface Setup {
  labId: string;
  c: Record<'C1' | 'C2', string>;
  peerId: string;
  /** the fixture student's counted submission (the last judged one) */
  counted: string;
  v: Record<'C1' | 'C2', string>;
}

/**
 * Class A lab with C1 (deduct 3) and C2 (deduct 5). The fixture student has an old
 * ACCEPTED submission, a newer ACCEPTED one (counted: C1 VIOLATION, C2 UNSURE) and a
 * newest FAILED one, which never counts. The peer is enrolled and never submits. The lab
 * is past its deadline.
 */
async function setup(): Promise<Setup> {
  const peer = await prisma.user.create({
    data: { name: 'An Peer', role: 'STUDENT', token: PEER_TOKEN }
  });
  await prisma.classStudent.create({
    data: { classId: classes.classA.id, userId: peer.id }
  });
  await prisma.user.create({
    data: { name: 'Outsider', role: 'STUDENT', token: OUTSIDER_TOKEN }
  });

  const lab = await prisma.lab.create({
    data: {
      classId: classes.classA.id,
      title: 'Results lab',
      statement: 'Sort numbers.',
      dueAt: at(5),
      constraints: {
        create: [
          { code: 'C1', text: 'Do not use `std::sort`.', deduction: 3, kind: 'BAN_LIST' },
          { code: 'C2', text: 'Implement merge sort.', deduction: 5, kind: 'SEMANTIC' }
        ]
      }
    },
    include: { constraints: true }
  });
  const c = Object.fromEntries(lab.constraints.map((x) => [x.code, x.id])) as Setup['c'];
  const judged = (result: 'ACCEPTED', minute: number) => ({
    labId: lab.id,
    studentId: users.student.id,
    code: CODE,
    status: 'JUDGED' as const,
    result,
    createdAt: at(minute),
    judgedAt: at(minute)
  });

  const old = await prisma.submission.create({ data: judged('ACCEPTED', 1) });
  await prisma.constraintVerdict.createMany({
    data: [
      { submissionId: old.id, constraintId: c.C1, verdict: 'PASS', source: 'HARD_RULE' },
      { submissionId: old.id, constraintId: c.C2, verdict: 'PASS', source: 'MODEL' }
    ]
  });
  const counted = await prisma.submission.create({ data: judged('ACCEPTED', 2) });
  const v1 = await prisma.constraintVerdict.create({
    data: {
      submissionId: counted.id,
      constraintId: c.C1,
      verdict: 'VIOLATION',
      source: 'HARD_RULE',
      evidence: [{ line: 3, text: '  std::sort(a, a + n);' }],
      reason: 'std::sort called'
    }
  });
  const v2 = await prisma.constraintVerdict.create({
    data: {
      submissionId: counted.id,
      constraintId: c.C2,
      verdict: 'UNSURE',
      source: 'GUARDRAIL',
      reason: 'timeout'
    }
  });
  await prisma.submission.create({
    data: { ...judged('ACCEPTED', 3), status: 'FAILED', result: null }
  });

  return {
    labId: lab.id,
    c,
    peerId: peer.id,
    counted: counted.id,
    v: { C1: v1.id, C2: v2.id }
  };
}

const results = (labId: string, token = TEST_TOKENS.TA_CLASS_A) =>
  request(app).get(`/v1/labs/${labId}/results`).set(as(token));
const review = (
  verdictId: string,
  decision: string,
  note?: string,
  evidence?: { line: number; text: string }[]
) =>
  request(app)
    .post(`/v1/verdicts/${verdictId}/review`)
    .set(as(TEST_TOKENS.TA_CLASS_A))
    .send({ decision, note, ...(evidence !== undefined ? { evidence } : {}) });
const publish = (labId: string) =>
  request(app).post(`/v1/labs/${labId}/publish`).set(as(TEST_TOKENS.TA_CLASS_A));

describe('Results contract (B.7)', () => {
  let s: Setup;

  beforeEach(async () => {
    await resetTestDatabase();
    s = await setup();
  });

  afterAll(async () => {
    await disconnectTestDatabase();
  });

  it('RS-01: staff preview before publish lists every enrolled student, by name', async () => {
    const res = await results(s.labId);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      labId: s.labId,
      labStatus: 'DRAFT',
      publishedAt: null
    });
    expect(res.body.items.map((i: { studentName: string }) => i.studentName)).toEqual([
      'An Peer',
      users.student.name
    ]);
    const mine = res.body.items[1];
    expect(mine).toMatchObject({
      status: 'SCORED',
      submissionId: s.counted,
      // Contract B.7: a verdict still needing review is PENDING_REVIEW and deducts nothing.
      totalDeduction: 0,
      score: 10
    });
    // C1 is a violation but still unreviewed: in the preview it is pending, not deducted.
    expect(mine.constraints.map((r: { outcome: string }) => r.outcome)).toEqual([
      'PENDING_REVIEW',
      'PENDING_REVIEW'
    ]);
  });

  it('RS-02: a student gets 409 results-not-published before publish', async () => {
    const res = await results(s.labId, TEST_TOKENS.STUDENT);
    expectProblem(
      res,
      409,
      'results-not-published',
      'RESULTS_NOT_PUBLISHED',
      `/v1/labs/${s.labId}/results`
    );
  });

  it('RS-03: after review and publish a student sees only their own final result', async () => {
    await review(s.v.C1, 'CONFIRMED', 'std::sort on line 3');
    await review(s.v.C2, 'OVERRIDDEN_PASS', 'recursive merge sort, the model timed out');
    expect((await publish(s.labId)).status).toBe(200);

    const res = await results(s.labId, TEST_TOKENS.STUDENT);

    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(1);
    const [me] = res.body.items;
    expect(me).toMatchObject({
      studentId: users.student.id,
      status: 'SCORED',
      submissionId: s.counted,
      totalDeduction: 3,
      score: 7
    });
    expect(me.constraints).toEqual([
      {
        constraintId: s.c.C1,
        code: 'C1',
        text: 'Do not use `std::sort`.',
        deduction: 3,
        outcome: 'VIOLATION',
        deducted: 3,
        evidence: [{ line: 3, text: '  std::sort(a, a + n);' }],
        note: 'std::sort on line 3',
        reason: 'std::sort on line 3',
        appeal: null
      },
      {
        constraintId: s.c.C2,
        code: 'C2',
        text: 'Implement merge sort.',
        deduction: 5,
        outcome: 'PASS',
        deducted: 0,
        evidence: [],
        // pa5-interfaces.md section 3 (FAQ-08): no note or reason without a deduction.
        note: null,
        reason: null,
        appeal: null
      }
    ]);
    // The model's own verdict, source and reason never reach the student.
    expect(JSON.stringify(res.body)).not.toMatch(
      /UNSURE|GUARDRAIL|HARD_RULE|timeout"|std::sort called|"changes"/
    );
  });

  it('RS-04: the counted submission is the last judged one; a FAILED one is skipped', async () => {
    const res = await results(s.labId);
    const mine = res.body.items.find(
      (i: { studentId: string }) => i.studentId === users.student.id
    );
    expect(mine.submissionId).toBe(s.counted);
    expect(mine.submittedAt).toBe(at(2).toISOString());
  });

  it('RS-04b: a later WRONG_ANSWER counts instead of an earlier ACCEPTED one (FAQ-02)', async () => {
    const wrong = await prisma.submission.create({
      data: {
        labId: s.labId,
        studentId: users.student.id,
        code: CODE,
        status: 'JUDGED',
        result: 'WRONG_ANSWER',
        createdAt: at(4),
        judgedAt: at(4)
      }
    });
    // Its predecessor's unreviewed verdicts no longer matter, so publish goes through.
    expect((await publish(s.labId)).status).toBe(200);

    const [me] = (await results(s.labId, TEST_TOKENS.STUDENT)).body.items;
    expect(me).toMatchObject({
      status: 'NO_ACCEPTED_SUBMISSION',
      submissionId: wrong.id,
      submittedAt: at(4).toISOString(),
      score: 0,
      totalDeduction: 0,
      constraints: [],
      markChanges: []
    });
  });

  it('RS-05: a student with no ACCEPTED submission scores 0 (FAQ-04)', async () => {
    const res = await results(s.labId);
    const peer = res.body.items.find(
      (i: { studentId: string }) => i.studentId === s.peerId
    );
    expect(peer).toEqual({
      studentId: s.peerId,
      studentName: 'An Peer',
      status: 'NO_ACCEPTED_SUBMISSION',
      submissionId: null,
      submittedAt: null,
      score: 0,
      totalDeduction: 0,
      constraints: [],
      markChanges: []
    });
  });

  it('RS-06: the score never goes below 0', async () => {
    await prisma.constraint.update({ where: { id: s.c.C1 }, data: { deduction: 8 } });
    await review(s.v.C1, 'CONFIRMED');
    await review(s.v.C2, 'OVERRIDDEN_VIOLATION', undefined, [
      { line: 3, text: '  std::sort(a, a + n);' }
    ]);

    const mine = (await results(s.labId)).body.items[1];
    expect(mine).toMatchObject({ totalDeduction: 13, score: 0 });
  });

  it('RS-07: 400, 404, then 403 for the wrong class or a student not enrolled', async () => {
    const bad = await results('nope');
    expectProblem(
      bad,
      400,
      'invalid-request',
      'INVALID_REQUEST',
      '/v1/labs/nope/results'
    );
    const unknown = await results(UNKNOWN_ID);
    expectProblem(
      unknown,
      404,
      'not-found',
      'LAB_NOT_FOUND',
      `/v1/labs/${UNKNOWN_ID}/results`
    );
    for (const token of [TEST_TOKENS.TA_CLASS_B, OUTSIDER_TOKEN]) {
      expectProblem(
        await results(s.labId, token),
        403,
        'forbidden',
        'FORBIDDEN',
        `/v1/labs/${s.labId}/results`
      );
    }
  });
});

describe('Lab card data (B.4 stats / mine)', () => {
  let s: Setup;

  beforeEach(async () => {
    await resetTestDatabase();
    s = await setup();
  });

  afterAll(async () => {
    await disconnectTestDatabase();
  });

  const card = async (token: string) => {
    const res = await request(app)
      .get(`/v1/classes/${classes.classA.id}/labs`)
      .set(as(token));
    expect(res.status).toBe(200);
    return res.body.find((l: { id: string }) => l.id === s.labId);
  };

  it('LS-01: staff get stats whose pending count matches publish', async () => {
    const lab = await card(TEST_TOKENS.TA_CLASS_A);
    expect(lab.stats).toEqual({
      submissions: 3,
      studentsSubmitted: 1,
      students: 2, // the fixture student and the peer
      constraints: 2,
      requiredReviews: 2, // C1 VIOLATION and C2 UNSURE of the counted submission
      reviewedRequired: 0
    });
    expect(lab).not.toHaveProperty('mine');

    await review(s.v.C1, 'CONFIRMED');
    expect((await card(TEST_TOKENS.ADMIN)).stats.reviewedRequired).toBe(1);
  });

  it('LS-02: a student gets their own counts, and a score only after publish', async () => {
    const before = await card(TEST_TOKENS.STUDENT);
    expect(before.mine).toEqual({ submissions: 3, constraints: 2, score: null });
    expect(before).not.toHaveProperty('stats');

    await review(s.v.C1, 'CONFIRMED');
    await review(s.v.C2, 'OVERRIDDEN_PASS');
    await publish(s.labId);

    expect((await card(TEST_TOKENS.STUDENT)).mine.score).toBe(7);
  });
});
