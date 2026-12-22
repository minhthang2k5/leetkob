import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import app from '../../src/app';
import { prisma } from '../../src/utils/prisma';
import { SEED_DATA } from '../../prisma/seed';
import { TEST_TOKENS } from '../helpers/test-tokens';
import { disconnectTestDatabase, resetTestDatabase } from '../helpers/test-db';
import { expectProblem, pointers } from '../helpers/problem';

// docs/contract/pa5-interfaces.md, section 2 (appeals) and section 3 (marks after publish).
const { users, classes } = SEED_DATA;
const PEER_TOKEN = 'token-appeals-peer';
const UNKNOWN_ID = '9b2f1c4e-6a3d-4f8b-9c1e-2d5a7b8c9d0e';
const DAY = 24 * 60 * 60 * 1000;
const as = (token: string) => ({ Authorization: `Bearer ${token}` });
const at = (minute: number) => new Date(Date.UTC(2026, 11, 1, 8, minute));
const CODE = '#include <algorithm>\nint main() {\n  std::sort(a, a + n);\n}\n';

interface Setup {
  labId: string;
  c: Record<'C1' | 'C2' | 'C3', string>;
  /** the fixture student's counted submission: C1 and C3 deduct, mark 10 - 3 - 2 = 5 */
  counted: string;
  /** an older ACCEPTED submission of the same student, not counted */
  old: string;
  /** the peer's counted submission: C1 deducts */
  peerCounted: string;
}

/**
 * Class A lab with C1 (deduct 3), C2 (deduct 5), C3 (deduct 2). Every verdict is
 * reviewed, so the lab is ready to publish. Publish is set directly, to control
 * publishedAt.
 */
async function setup(): Promise<Setup> {
  const peer = await prisma.user.create({
    data: { name: 'An Peer', role: 'STUDENT', token: PEER_TOKEN }
  });
  await prisma.classStudent.create({
    data: { classId: classes.classA.id, userId: peer.id }
  });

  const lab = await prisma.lab.create({
    data: {
      classId: classes.classA.id,
      title: 'Appeals lab',
      statement: 'Sort numbers.',
      constraints: {
        create: [
          { code: 'C1', text: 'Do not use `std::sort`.', deduction: 3, kind: 'BAN_LIST' },
          { code: 'C2', text: 'Implement merge sort.', deduction: 5, kind: 'SEMANTIC' },
          { code: 'C3', text: 'No global arrays.', deduction: 2, kind: 'SEMANTIC' }
        ]
      }
    },
    include: { constraints: true }
  });
  const c = Object.fromEntries(lab.constraints.map((x) => [x.code, x.id])) as Setup['c'];

  const judged = async (
    studentId: string,
    minute: number,
    outcomes: Record<'C1' | 'C2' | 'C3', 'PASS' | 'VIOLATION'>
  ) => {
    const sub = await prisma.submission.create({
      data: {
        labId: lab.id,
        studentId,
        code: CODE,
        status: 'JUDGED',
        result: 'ACCEPTED',
        createdAt: at(minute),
        judgedAt: at(minute)
      }
    });
    await prisma.constraintVerdict.createMany({
      data: (['C1', 'C2', 'C3'] as const).map((code) => ({
        submissionId: sub.id,
        constraintId: c[code],
        verdict: outcomes[code],
        source: code === 'C1' ? ('HARD_RULE' as const) : ('MODEL' as const),
        evidence:
          outcomes[code] === 'VIOLATION'
            ? [{ line: 3, text: '  std::sort(a, a + n);' }]
            : [],
        reason: outcomes[code] === 'VIOLATION' ? `${code} broken` : null,
        isReviewed: outcomes[code] === 'VIOLATION',
        decision: outcomes[code] === 'VIOLATION' ? ('CONFIRMED' as const) : null
      }))
    });
    return sub.id;
  };

  const old = await judged(users.student.id, 1, {
    C1: 'PASS',
    C2: 'PASS',
    C3: 'VIOLATION'
  });
  const counted = await judged(users.student.id, 2, {
    C1: 'VIOLATION',
    C2: 'PASS',
    C3: 'VIOLATION'
  });
  const peerCounted = await judged(peer.id, 3, {
    C1: 'VIOLATION',
    C2: 'PASS',
    C3: 'PASS'
  });

  return { labId: lab.id, c, counted, old, peerCounted };
}

const publishAt = (labId: string, publishedAt: Date) =>
  prisma.lab.update({ where: { id: labId }, data: { status: 'PUBLISHED', publishedAt } });

const appeal = (
  submissionId: string,
  body: unknown,
  token: string = TEST_TOKENS.STUDENT
) =>
  request(app)
    .post(`/v1/submissions/${submissionId}/appeals`)
    .set(as(token))
    .send(body as object);
const listAppeals = (labId: string, token: string = TEST_TOKENS.TA_CLASS_A) =>
  request(app).get(`/v1/labs/${labId}/appeals`).set(as(token));
const decide = (
  appealId: string,
  body: unknown,
  token: string = TEST_TOKENS.TA_CLASS_A
) =>
  request(app)
    .post(`/v1/appeals/${appealId}/decision`)
    .set(as(token))
    .send(body as object);
const adjust = (
  submissionId: string,
  body: unknown,
  token: string = TEST_TOKENS.TA_CLASS_A
) =>
  request(app)
    .post(`/v1/submissions/${submissionId}/mark-adjustments`)
    .set(as(token))
    .send(body as object);
const results = (labId: string, token: string = TEST_TOKENS.TA_CLASS_A) =>
  request(app).get(`/v1/labs/${labId}/results`).set(as(token));
const resultOf = async (labId: string, studentId: string, token?: string) => {
  const res = await results(labId, token);
  expect(res.status).toBe(200);
  return res.body.items.find((i: { studentId: string }) => i.studentId === studentId);
};

const EXPLAIN = 'I wrote the merge sort myself, see lines 8 to 30.';

describe('Appeals and marks after publish (pa5-interfaces.md sections 2, 3)', () => {
  let s: Setup;

  beforeEach(async () => {
    await resetTestDatabase();
    s = await setup();
  });

  afterAll(async () => {
    await disconnectTestDatabase();
  });

  describe('POST /v1/submissions/{id}/appeals', () => {
    beforeEach(async () => {
      await publishAt(s.labId, new Date(Date.now() - DAY));
    });

    it('AP-01: the student appeals a deduction of their counted submission -> 201 Appeal', async () => {
      const res = await appeal(s.counted, { constraintId: s.c.C1, explanation: EXPLAIN });

      expect(res.status).toBe(201);
      expect(res.body).toEqual({
        id: expect.any(String),
        labId: s.labId,
        submissionId: s.counted,
        constraintId: s.c.C1,
        constraintCode: 'C1',
        status: 'PENDING',
        explanation: EXPLAIN,
        createdAt: expect.any(String),
        reason: null,
        decidedAt: null
      });
      // Names are for staff only.
      expect(res.body).not.toHaveProperty('studentName');
      expect(res.body).not.toHaveProperty('decidedBy');
    });

    it('AP-02: 400 for a bad body or a bad submission id', async () => {
      const bad = await appeal(s.counted, { constraintId: 'nope', explanation: '   ' });
      expectProblem(
        bad,
        400,
        'invalid-request',
        'INVALID_REQUEST',
        `/v1/submissions/${s.counted}/appeals`
      );
      expect(pointers(bad)).toEqual(['/constraintId', '/explanation']);

      const long = await appeal(s.counted, {
        constraintId: s.c.C1,
        explanation: 'x'.repeat(2_001)
      });
      expect(long.status).toBe(400);
      expect(pointers(long)).toEqual(['/explanation']);

      const exact = await appeal(s.counted, {
        constraintId: s.c.C1,
        explanation: 'x'.repeat(2_000)
      });
      expect(exact.status).toBe(201);

      const badId = await appeal('not-a-uuid', {
        constraintId: s.c.C1,
        explanation: EXPLAIN
      });
      expect(badId.status).toBe(400);
    });

    it('AP-03: 403 for a TA or an admin, even of the class', async () => {
      for (const token of [TEST_TOKENS.TA_CLASS_A, TEST_TOKENS.ADMIN]) {
        const res = await appeal(
          s.counted,
          { constraintId: s.c.C1, explanation: EXPLAIN },
          token
        );
        expectProblem(
          res,
          403,
          'forbidden',
          'FORBIDDEN',
          `/v1/submissions/${s.counted}/appeals`
        );
      }
    });

    it("AP-04: 404 for a missing submission and for another student's one alike", async () => {
      const missing = await appeal(UNKNOWN_ID, {
        constraintId: s.c.C1,
        explanation: EXPLAIN
      });
      expectProblem(
        missing,
        404,
        'submission-not-found',
        'SUBMISSION_NOT_FOUND',
        `/v1/submissions/${UNKNOWN_ID}/appeals`
      );
      const other = await appeal(s.peerCounted, {
        constraintId: s.c.C1,
        explanation: EXPLAIN
      });
      expectProblem(
        other,
        404,
        'submission-not-found',
        'SUBMISSION_NOT_FOUND',
        `/v1/submissions/${s.peerCounted}/appeals`
      );
    });

    it('AP-05: 409 results-not-published before publish', async () => {
      await prisma.lab.update({
        where: { id: s.labId },
        data: { status: 'DRAFT', publishedAt: null }
      });
      const res = await appeal(s.counted, { constraintId: s.c.C1, explanation: EXPLAIN });
      expectProblem(
        res,
        409,
        'results-not-published',
        'RESULTS_NOT_PUBLISHED',
        `/v1/submissions/${s.counted}/appeals`
      );
    });

    it('AP-06: 409 not-appealable for no deduction, a submission not counted, or an unknown constraint', async () => {
      const cases: [string, string][] = [
        [s.counted, s.c.C2], // PASS: nothing taken off
        [s.old, s.c.C3], // a deduction, but on a submission that does not count
        [s.counted, UNKNOWN_ID] // no such constraint in this lab
      ];
      for (const [submissionId, constraintId] of cases) {
        const res = await appeal(submissionId, { constraintId, explanation: EXPLAIN });
        expectProblem(
          res,
          409,
          'not-appealable',
          'NOT_APPEALABLE',
          `/v1/submissions/${submissionId}/appeals`
        );
      }
    });

    it('AP-07: 409 appeal-exists for a second appeal, also after a rejection', async () => {
      const first = await appeal(s.counted, {
        constraintId: s.c.C1,
        explanation: EXPLAIN
      });
      expect(first.status).toBe(201);

      const again = await appeal(s.counted, {
        constraintId: s.c.C1,
        explanation: 'Again.'
      });
      expectProblem(
        again,
        409,
        'appeal-exists',
        'APPEAL_EXISTS',
        `/v1/submissions/${s.counted}/appeals`
      );

      await decide(first.body.id, {
        decision: 'REJECTED',
        reason: 'Line 3 calls std::sort.'
      });
      const afterReject = await appeal(s.counted, {
        constraintId: s.c.C1,
        explanation: 'Again.'
      });
      expect(afterReject.status).toBe(409);
      expect(afterReject.body.code).toBe('APPEAL_EXISTS');

      // Another deduction of the same submission is a separate appeal.
      const other = await appeal(s.counted, {
        constraintId: s.c.C3,
        explanation: EXPLAIN
      });
      expect(other.status).toBe(201);
    });

    it('AP-08: 409 appeal-window-closed more than 7 days after publish', async () => {
      await publishAt(s.labId, new Date(Date.now() - 7 * DAY - 60_000));
      const late = await appeal(s.counted, {
        constraintId: s.c.C1,
        explanation: EXPLAIN
      });
      expectProblem(
        late,
        409,
        'appeal-window-closed',
        'APPEAL_WINDOW_CLOSED',
        `/v1/submissions/${s.counted}/appeals`
      );

      await publishAt(s.labId, new Date(Date.now() - 7 * DAY + 60_000));
      const inTime = await appeal(s.counted, {
        constraintId: s.c.C1,
        explanation: EXPLAIN
      });
      expect(inTime.status).toBe(201);
    });

    it('AP-09: checks run in order: an existing appeal answers before a closed window', async () => {
      await appeal(s.counted, { constraintId: s.c.C1, explanation: EXPLAIN });
      await publishAt(s.labId, new Date(Date.now() - 30 * DAY));
      const res = await appeal(s.counted, { constraintId: s.c.C1, explanation: EXPLAIN });
      expect(res.body.code).toBe('APPEAL_EXISTS');
    });

    it('AP-10: two appeals on one deduction at once -> exactly one is stored', async () => {
      const [a, b] = await Promise.all([
        appeal(s.counted, { constraintId: s.c.C1, explanation: EXPLAIN }),
        appeal(s.counted, { constraintId: s.c.C1, explanation: EXPLAIN })
      ]);
      expect([a.status, b.status].sort()).toEqual([201, 409]);
      expect(await prisma.appeal.count()).toBe(1);
    });
  });

  describe('GET /v1/labs/{labId}/appeals', () => {
    it('AL-01: empty before publish', async () => {
      const res = await listAppeals(s.labId);
      expect(res.status).toBe(200);
      expect(res.body).toEqual([]);
    });

    it('AL-02: staff see every appeal, newest first, with names; a student sees only their own', async () => {
      await publishAt(s.labId, new Date(Date.now() - DAY));
      const mine = await appeal(s.counted, {
        constraintId: s.c.C1,
        explanation: EXPLAIN
      });
      const peers = await appeal(
        s.peerCounted,
        { constraintId: s.c.C1, explanation: 'Peer appeal.' },
        PEER_TOKEN
      );

      const staff = await listAppeals(s.labId);
      expect(staff.status).toBe(200);
      expect(staff.body.map((a: { id: string }) => a.id)).toEqual([
        peers.body.id,
        mine.body.id
      ]);
      expect(staff.body[1]).toMatchObject({
        studentName: 'Student Charlie',
        decidedBy: null
      });

      const admin = await listAppeals(s.labId, TEST_TOKENS.ADMIN);
      expect(admin.body).toHaveLength(2);

      const student = await listAppeals(s.labId, TEST_TOKENS.STUDENT);
      expect(student.status).toBe(200);
      expect(student.body.map((a: { id: string }) => a.id)).toEqual([mine.body.id]);
      expect(student.body[0]).not.toHaveProperty('studentName');
    });

    it('AL-03: 400 bad id, 404 unknown lab, 403 TA of another class', async () => {
      expect((await listAppeals('bad-id')).status).toBe(400);
      expectProblem(
        await listAppeals(UNKNOWN_ID),
        404,
        'not-found',
        'LAB_NOT_FOUND',
        `/v1/labs/${UNKNOWN_ID}/appeals`
      );
      expectProblem(
        await listAppeals(s.labId, TEST_TOKENS.TA_CLASS_B),
        403,
        'forbidden',
        'FORBIDDEN',
        `/v1/labs/${s.labId}/appeals`
      );
    });
  });

  describe('POST /v1/appeals/{id}/decision', () => {
    let appealId: string;

    beforeEach(async () => {
      await publishAt(s.labId, new Date(Date.now() - DAY));
      const res = await appeal(s.counted, { constraintId: s.c.C1, explanation: EXPLAIN });
      appealId = res.body.id;
    });

    it('AD-01: rejecting keeps the mark and shows the TA reason to the student', async () => {
      const res = await decide(appealId, {
        decision: 'REJECTED',
        reason: 'Line 3 calls std::sort.'
      });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        id: appealId,
        status: 'REJECTED',
        reason: 'Line 3 calls std::sort.',
        decidedAt: expect.any(String),
        decidedBy: 'TA Alice (Class A)',
        studentName: 'Student Charlie'
      });
      expect(await prisma.markChange.count()).toBe(0);

      const me = await resultOf(s.labId, users.student.id, TEST_TOKENS.STUDENT);
      expect(me.score).toBe(5);
      const c1 = me.constraints.find((r: { code: string }) => r.code === 'C1');
      expect(c1).toMatchObject({ outcome: 'VIOLATION', deducted: 3 });
      expect(c1.appeal).toMatchObject({
        status: 'REJECTED',
        reason: 'Line 3 calls std::sort.'
      });
      expect(c1.appeal).not.toHaveProperty('decidedBy');
    });

    it('AD-02: accepting removes the deduction and logs a MarkChange with the reason', async () => {
      const res = await decide(appealId, {
        decision: 'ACCEPTED',
        reason: 'Your own merge sort.'
      });
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('ACCEPTED');

      const staff = await resultOf(s.labId, users.student.id);
      expect(staff.score).toBe(8);
      expect(staff.totalDeduction).toBe(2);
      const c1 = staff.constraints.find((r: { code: string }) => r.code === 'C1');
      expect(c1).toMatchObject({
        outcome: 'PASS',
        deducted: 0,
        evidence: [],
        note: null,
        reason: null,
        appeal: { id: appealId, status: 'ACCEPTED' }
      });
      expect(staff.markChanges).toEqual([
        {
          id: expect.any(String),
          kind: 'APPEAL_ACCEPTED',
          oldScore: 5,
          newScore: 8,
          reason: 'Your own merge sort.',
          createdAt: expect.any(String),
          changedBy: 'TA Alice (Class A)'
        }
      ]);

      const me = await resultOf(s.labId, users.student.id, TEST_TOKENS.STUDENT);
      expect(me.score).toBe(8);
      expect(me.markChanges[0]).not.toHaveProperty('changedBy');
    });

    it('AD-03: accepting never lowers a mark the TA set by hand', async () => {
      expect(
        (await adjust(s.counted, { score: 9, reason: 'Partial credit.' })).status
      ).toBe(201);
      await decide(appealId, { decision: 'ACCEPTED', reason: 'Fair point.' });

      const staff = await resultOf(s.labId, users.student.id);
      // The formula without C1 is 10 - 2 = 8; the hand-set 9 stays.
      expect(staff.score).toBe(9);
      expect(
        staff.markChanges.map(
          (m: { kind: string; oldScore: number; newScore: number }) => [
            m.kind,
            m.oldScore,
            m.newScore
          ]
        )
      ).toEqual([
        ['MANUAL_ADJUSTMENT', 5, 9],
        ['APPEAL_ACCEPTED', 9, 9]
      ]);
    });

    it('AD-04: 400 for a bad body, before looking the appeal up', async () => {
      const res = await decide(UNKNOWN_ID, { decision: 'MAYBE', reason: '' });
      expectProblem(
        res,
        400,
        'invalid-request',
        'INVALID_REQUEST',
        `/v1/appeals/${UNKNOWN_ID}/decision`
      );
      expect(pointers(res)).toEqual(['/decision', '/reason']);
      expect(
        (await decide('bad-id', { decision: 'ACCEPTED', reason: 'ok' })).status
      ).toBe(400);
    });

    it('AD-05: 404 for an unknown appeal, before the role check', async () => {
      const res = await decide(
        UNKNOWN_ID,
        { decision: 'ACCEPTED', reason: 'ok' },
        TEST_TOKENS.STUDENT
      );
      expectProblem(
        res,
        404,
        'appeal-not-found',
        'APPEAL_NOT_FOUND',
        `/v1/appeals/${UNKNOWN_ID}/decision`
      );
    });

    it('AD-06: 403 for a student and for a TA of another class', async () => {
      for (const token of [TEST_TOKENS.STUDENT, TEST_TOKENS.TA_CLASS_B]) {
        const res = await decide(appealId, { decision: 'ACCEPTED', reason: 'ok' }, token);
        expectProblem(
          res,
          403,
          'forbidden',
          'FORBIDDEN',
          `/v1/appeals/${appealId}/decision`
        );
      }
      const admin = await decide(
        appealId,
        { decision: 'ACCEPTED', reason: 'ok' },
        TEST_TOKENS.ADMIN
      );
      expect(admin.status).toBe(200);
    });

    it('AD-07: 409 appeal-decided for a second decision', async () => {
      await decide(appealId, { decision: 'REJECTED', reason: 'No.' });
      const res = await decide(appealId, {
        decision: 'ACCEPTED',
        reason: 'Changed my mind.'
      });
      expectProblem(
        res,
        409,
        'appeal-decided',
        'APPEAL_DECIDED',
        `/v1/appeals/${appealId}/decision`
      );
      expect(
        (await prisma.appeal.findUniqueOrThrow({ where: { id: appealId } })).status
      ).toBe('REJECTED');
    });

    it('AD-08: two decisions at once -> exactly one is stored, at most one MarkChange', async () => {
      const [a, b] = await Promise.all([
        decide(appealId, { decision: 'ACCEPTED', reason: 'Yes.' }),
        decide(appealId, { decision: 'ACCEPTED', reason: 'Also yes.' })
      ]);
      expect([a.status, b.status].sort()).toEqual([200, 409]);
      expect(await prisma.markChange.count()).toBe(1);
    });
  });

  describe('POST /v1/submissions/{id}/mark-adjustments', () => {
    beforeEach(async () => {
      await publishAt(s.labId, new Date(Date.now() - DAY));
    });

    it('MA-01: the TA sets the mark; each change records the mark it replaced', async () => {
      const first = await adjust(s.counted, {
        score: 8,
        reason: 'The evidence was in unused code.'
      });
      expect(first.status).toBe(201);
      expect(first.body).toEqual({
        id: expect.any(String),
        kind: 'MANUAL_ADJUSTMENT',
        oldScore: 5,
        newScore: 8,
        reason: 'The evidence was in unused code.',
        createdAt: expect.any(String),
        changedBy: 'TA Alice (Class A)'
      });

      const second = await adjust(
        s.counted,
        { score: 0, reason: 'Copied code.' },
        TEST_TOKENS.ADMIN
      );
      expect(second.body).toMatchObject({
        oldScore: 8,
        newScore: 0,
        changedBy: 'System Admin'
      });

      const me = await resultOf(s.labId, users.student.id, TEST_TOKENS.STUDENT);
      expect(me.score).toBe(0);
      expect(me.markChanges.map((m: { newScore: number }) => m.newScore)).toEqual([8, 0]);
    });

    it('MA-02: 400 for a score outside 0-10, not an integer, or a blank reason', async () => {
      for (const score of [11, -1, 2.5, '8', null]) {
        const res = await adjust(s.counted, { score, reason: 'ok' });
        expectProblem(
          res,
          400,
          'invalid-request',
          'INVALID_REQUEST',
          `/v1/submissions/${s.counted}/mark-adjustments`
        );
        expect(pointers(res)).toEqual(['/score']);
      }
      const blank = await adjust(s.counted, { score: 8, reason: ' ' });
      expect(pointers(blank)).toEqual(['/reason']);
      expect(await prisma.markChange.count()).toBe(0);
    });

    it('MA-03: 404 unknown submission, then 403 for a student or a TA of another class', async () => {
      expectProblem(
        await adjust(UNKNOWN_ID, { score: 8, reason: 'ok' }, TEST_TOKENS.STUDENT),
        404,
        'submission-not-found',
        'SUBMISSION_NOT_FOUND',
        `/v1/submissions/${UNKNOWN_ID}/mark-adjustments`
      );
      for (const token of [TEST_TOKENS.STUDENT, TEST_TOKENS.TA_CLASS_B]) {
        expectProblem(
          await adjust(s.counted, { score: 8, reason: 'ok' }, token),
          403,
          'forbidden',
          'FORBIDDEN',
          `/v1/submissions/${s.counted}/mark-adjustments`
        );
      }
    });

    it('MA-04: 409 results-not-published before publish', async () => {
      await prisma.lab.update({
        where: { id: s.labId },
        data: { status: 'DRAFT', publishedAt: null }
      });
      expectProblem(
        await adjust(s.counted, { score: 8, reason: 'ok' }),
        409,
        'results-not-published',
        'RESULTS_NOT_PUBLISHED',
        `/v1/submissions/${s.counted}/mark-adjustments`
      );
    });

    it('MA-05: 409 submission-not-counted for an older submission', async () => {
      expectProblem(
        await adjust(s.old, { score: 8, reason: 'ok' }),
        409,
        'submission-not-counted',
        'SUBMISSION_NOT_COUNTED',
        `/v1/submissions/${s.old}/mark-adjustments`
      );
    });

    it('MA-06: changes at once are serialised: each oldScore is the mark it replaced', async () => {
      await Promise.all(
        [6, 7, 8, 9].map((score) => adjust(s.counted, { score, reason: `set ${score}` }))
      );
      const rows = await prisma.markChange.findMany({
        where: { submissionId: s.counted },
        orderBy: { seq: 'asc' }
      });
      expect(rows).toHaveLength(4);
      expect(rows[0].oldScore).toBe(5);
      for (let i = 1; i < rows.length; i++) {
        expect(rows[i].oldScore).toBe(rows[i - 1].newScore);
      }
    });
  });
});
