import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import app from '../../src/app';
import { prisma } from '../../src/utils/prisma';
import { SEED_DATA } from '../../prisma/seed';
import { SUBMISSION_GAP_MS } from '../../src/services/submissions.service';
import { TEST_TOKENS } from '../helpers/test-tokens';
import { disconnectTestDatabase, resetTestDatabase } from '../helpers/test-db';
import { expectProblem, pointers } from '../helpers/problem';

// docs/contract/pa3-interfaces.md, B.5 (and A.4: the handler only queues).
const { users, classes, labs } = SEED_DATA;
const labId = labs.ready.id; // class A, DRAFT
const otherLabId = labs.adminReady.id; // class A, DRAFT
const PEER_TOKEN = 'token-student-peer';
const OUTSIDER_TOKEN = 'token-student-not-enrolled';
const UNKNOWN_ID = '9b2f1c4e-6a3d-4f8b-9c1e-2d5a7b8c9d0e';
// The seed's judged submissions (review states for publish) belong to this fixture
// student; counts below leave them out.
const notFixture = { studentId: { not: users.reviewedStudent.id } };
const fromTests = (s: { studentName: string }) =>
  s.studentName !== users.reviewedStudent.name;
const CODE = '#include <iostream>\nint main() { return 0; }\n';

const as = (token: string) => ({ Authorization: `Bearer ${token}` });
const submit = (token: string, body: unknown = { code: CODE }, lab = labId) =>
  request(app)
    .post(`/v1/labs/${lab}/submissions`)
    .set(as(token))
    .send(body as object);

const SUBMISSION_KEYS = [
  'compileOutput',
  'createdAt',
  'id',
  'judgedAt',
  'labId',
  'result',
  'status',
  'testResults',
  'testsPassed',
  'testsTotal'
];

/** A row of the fixture student written straight to the DB, `msAgo` in the past. */
async function pastSubmission(msAgo: number) {
  await prisma.submission.create({
    data: {
      labId,
      studentId: users.student.id,
      code: CODE,
      createdAt: new Date(Date.now() - msAgo)
    }
  });
}

/** Moves every stored submission a minute back: the next one is no longer too soon. */
const aMinuteLater = () =>
  prisma.$executeRaw`UPDATE submissions SET "createdAt" = "createdAt" - interval '1 minute'`;

describe('Submissions contract (B.5)', () => {
  let peerId: string;

  beforeEach(async () => {
    await resetTestDatabase();
    const peer = await prisma.user.create({
      data: { name: 'Student Peer', role: 'STUDENT', token: PEER_TOKEN }
    });
    peerId = peer.id;
    await prisma.classStudent.create({
      data: { classId: classes.classA.id, userId: peer.id }
    });
    await prisma.user.create({
      data: { name: 'Student Outsider', role: 'STUDENT', token: OUTSIDER_TOKEN }
    });
  });

  afterAll(async () => {
    await disconnectTestDatabase();
  });

  describe('POST /v1/labs/{labId}/submissions', () => {
    it('SB-01: an enrolled student submits -> 202 QUEUED, nothing judged in the handler', async () => {
      const res = await submit(TEST_TOKENS.STUDENT);

      expect(res.status).toBe(202);
      expect(res.headers['content-type']).toMatch(/application\/json/);
      expect(Object.keys(res.body).sort()).toEqual(SUBMISSION_KEYS);
      expect(res.body).toMatchObject({
        labId,
        status: 'QUEUED',
        result: null,
        judgedAt: null,
        testsPassed: null
      });

      const row = await prisma.submission.findUniqueOrThrow({
        where: { id: res.body.id }
      });
      expect(row).toMatchObject({ status: 'QUEUED', attempts: 0, code: CODE });
      expect(
        await prisma.constraintVerdict.count({ where: { submissionId: res.body.id } })
      ).toBe(0);
    });

    it('SB-02: a TA, an admin or a student not enrolled cannot submit -> 403', async () => {
      for (const token of [TEST_TOKENS.TA_CLASS_A, TEST_TOKENS.ADMIN, OUTSIDER_TOKEN]) {
        const res = await submit(token);
        expectProblem(
          res,
          403,
          'forbidden',
          'FORBIDDEN',
          `/v1/labs/${labId}/submissions`
        );
      }
      expect(await prisma.submission.count({ where: notFixture })).toBe(0);
    });

    it('SB-03: a published lab takes no submission -> 409 lab-published', async () => {
      const lab = labs.alreadyPublished.id;
      const res = await submit(TEST_TOKENS.STUDENT, { code: CODE }, lab);
      expectProblem(
        res,
        409,
        'lab-published',
        'LAB_PUBLISHED',
        `/v1/labs/${lab}/submissions`
      );
    });

    it('SB-04: blank code, code over 64 KB, or no code -> 400 /code', async () => {
      for (const body of [{ code: '  \n ' }, { code: 'x'.repeat(64 * 1024 + 1) }, {}]) {
        const res = await submit(TEST_TOKENS.STUDENT, body);
        expectProblem(
          res,
          400,
          'invalid-request',
          'INVALID_REQUEST',
          `/v1/labs/${labId}/submissions`
        );
        expect(pointers(res)).toEqual(['/code']);
      }
    });

    it('SB-05: unknown lab -> 404; labId not a UUID v4 -> 400', async () => {
      const unknown = await submit(TEST_TOKENS.STUDENT, { code: CODE }, UNKNOWN_ID);
      expectProblem(
        unknown,
        404,
        'not-found',
        'LAB_NOT_FOUND',
        `/v1/labs/${UNKNOWN_ID}/submissions`
      );

      const bad = await submit(TEST_TOKENS.STUDENT, { code: CODE }, 'nope');
      expectProblem(
        bad,
        400,
        'invalid-request',
        'INVALID_REQUEST',
        '/v1/labs/nope/submissions'
      );
    });
  });

  describe('submission limit: any number, 10 seconds apart (FAQ-02)', () => {
    it('SB-06: again within 10 seconds -> 429 with Retry-After; other labs and students are not affected', async () => {
      expect((await submit(TEST_TOKENS.STUDENT)).status).toBe(202);

      const res = await submit(TEST_TOKENS.STUDENT);

      expectProblem(
        res,
        429,
        'rate-limited',
        'RATE_LIMITED',
        `/v1/labs/${labId}/submissions`
      );
      const retryAfter = Number(res.headers['retry-after']);
      expect(retryAfter).toBeGreaterThanOrEqual(1);
      expect(retryAfter).toBeLessThanOrEqual(SUBMISSION_GAP_MS / 1000);
      expect(await prisma.submission.count({ where: notFixture })).toBe(1);

      expect((await submit(TEST_TOKENS.STUDENT, { code: CODE }, otherLabId)).status).toBe(
        202
      );
      expect((await submit(PEER_TOKEN)).status).toBe(202);
    });

    it('SB-07: Retry-After is the time left, and once it has passed the next one is taken', async () => {
      await pastSubmission(SUBMISSION_GAP_MS - 4_000);
      const res = await submit(TEST_TOKENS.STUDENT);
      expect(res.status).toBe(429);
      const retryAfter = Number(res.headers['retry-after']);
      expect(retryAfter).toBeGreaterThanOrEqual(1);
      expect(retryAfter).toBeLessThanOrEqual(4);

      await prisma.submission.deleteMany({ where: notFixture });
      await pastSubmission(SUBMISSION_GAP_MS + 100);
      expect((await submit(TEST_TOKENS.STUDENT)).status).toBe(202);
    });

    it('SB-07b: there is no limit on how many: the 12th submission of a lab is taken too', async () => {
      for (let i = 0; i < 12; i++) {
        expect((await submit(TEST_TOKENS.STUDENT)).status).toBe(202);
        await aMinuteLater();
      }
      expect(await prisma.submission.count({ where: notFixture })).toBe(12);
    });

    it('SB-08: of requests at the same moment only one passes', async () => {
      const results = await Promise.all(
        Array.from({ length: 4 }, () => submit(TEST_TOKENS.STUDENT))
      );

      expect(results.map((r) => r.status).sort()).toEqual([202, 429, 429, 429]);
      expect(await prisma.submission.count({ where: notFixture })).toBe(1);
    });
  });

  describe('GET /v1/labs/{labId}/submissions and /v1/submissions/{id}', () => {
    it('SB-09: a student sees only their own, newest first; staff see all with studentName', async () => {
      const first = await submit(TEST_TOKENS.STUDENT);
      await aMinuteLater();
      const second = await submit(TEST_TOKENS.STUDENT);
      await submit(PEER_TOKEN);

      const mine = await request(app)
        .get(`/v1/labs/${labId}/submissions`)
        .set(as(TEST_TOKENS.STUDENT));
      expect(mine.status).toBe(200);
      expect(mine.body.map((s: { id: string }) => s.id)).toEqual([
        second.body.id,
        first.body.id
      ]);
      expect(mine.body[0]).not.toHaveProperty('studentName');
      // Contract B.5: the list never carries code (it is polled; up to 64 KB each).
      expect(mine.body.every((s: object) => !('code' in s))).toBe(true);

      const all = await request(app)
        .get(`/v1/labs/${labId}/submissions`)
        .set(as(TEST_TOKENS.TA_CLASS_A));
      expect(all.body.filter(fromTests)).toHaveLength(3);
      expect(all.body.every((s: object) => !('code' in s))).toBe(true);
      expect(
        all.body
          .filter(fromTests)
          .map((s: { studentName: string }) => s.studentName)
          .sort()
      ).toEqual([users.student.name, users.student.name, 'Student Peer'].sort());
    });

    it('SB-10: one submission, with its code as submitted: owner, TA of the class and admin', async () => {
      const { body } = await submit(TEST_TOKENS.STUDENT);
      const url = `/v1/submissions/${body.id}`;

      const owner = await request(app).get(url).set(as(TEST_TOKENS.STUDENT));
      expect(owner.status).toBe(200);
      // Contract B.5 (089b28a): the single-submission route adds `code`.
      expect(Object.keys(owner.body).sort()).toEqual([...SUBMISSION_KEYS, 'code'].sort());
      expect(owner.body.code).toBe(CODE);

      for (const token of [TEST_TOKENS.TA_CLASS_A, TEST_TOKENS.ADMIN]) {
        const res = await request(app).get(url).set(as(token));
        expect(res.status).toBe(200);
        expect(res.body.studentName).toBe(users.student.name);
        expect(res.body.code).toBe(CODE);
      }
    });

    it('SB-11: another student gets 404 (same as missing); a TA of another class 403', async () => {
      const { body } = await submit(TEST_TOKENS.STUDENT);
      const url = `/v1/submissions/${body.id}`;

      const peer = await request(app).get(url).set(as(PEER_TOKEN));
      const missing = await request(app)
        .get(`/v1/submissions/${UNKNOWN_ID}`)
        .set(as(PEER_TOKEN));
      expectProblem(peer, 404, 'submission-not-found', 'SUBMISSION_NOT_FOUND', url);
      expectProblem(
        missing,
        404,
        'submission-not-found',
        'SUBMISSION_NOT_FOUND',
        `/v1/submissions/${UNKNOWN_ID}`
      );

      const otherTa = await request(app).get(url).set(as(TEST_TOKENS.TA_CLASS_B));
      expectProblem(otherTa, 403, 'forbidden', 'FORBIDDEN', url);

      const bad = await request(app).get('/v1/submissions/123').set(as(PEER_TOKEN));
      expect(bad.body.errors).toEqual([
        expect.objectContaining({ parameter: 'submissionId' })
      ]);
      expect(peerId).toBeTruthy();
    });

    it('SB-12: a stored verdict never shows in a submission before publish', async () => {
      const { body } = await submit(TEST_TOKENS.STUDENT);
      const constraint = await prisma.constraint.create({
        data: {
          labId,
          code: 'C1',
          text: 'Do not use `std::sort`.',
          deduction: 3,
          kind: 'BAN_LIST'
        }
      });
      await prisma.constraintVerdict.create({
        data: {
          submissionId: body.id,
          constraintId: constraint.id,
          verdict: 'VIOLATION',
          source: 'HARD_RULE',
          evidence: [{ line: 2, text: 'std::sort(a, a + n);' }]
        }
      });

      const one = await request(app)
        .get(`/v1/submissions/${body.id}`)
        .set(as(TEST_TOKENS.STUDENT));
      const list = await request(app)
        .get(`/v1/labs/${labId}/submissions`)
        .set(as(TEST_TOKENS.STUDENT));

      for (const text of [JSON.stringify(one.body), JSON.stringify(list.body)]) {
        expect(text).not.toMatch(/VIOLATION|deduction|evidence|std::sort/);
      }
    });
  });

  describe('Idempotency-Key (PA#5, section 5)', () => {
    const url = `/v1/labs/${labId}/submissions`;

    it('SB-13: invalid Idempotency-Key -> 400 INVALID_REQUEST', async () => {
      for (const badKey of ['', 'has space', 'bad/char', 'a'.repeat(101)]) {
        const res = await submit(TEST_TOKENS.STUDENT).set('Idempotency-Key', badKey);
        expectProblem(res, 400, 'invalid-request', 'INVALID_REQUEST', url);
        expect(res.body.errors).toEqual([
          expect.objectContaining({ parameter: 'Idempotency-Key' })
        ]);
      }
    });

    it('SB-14: replay returns stored submission with Idempotent-Replayed, scoped by (student, lab), bypassing rate limit and publish', async () => {
      const key = 'retry_key-1.0';
      const first = await submit(TEST_TOKENS.STUDENT).set('Idempotency-Key', key);
      expect(first.status).toBe(202);
      expect(first.headers['idempotent-replayed']).toBeUndefined();

      const replay = await submit(TEST_TOKENS.STUDENT).set('Idempotency-Key', key);
      expect(replay.status).toBe(202);
      expect(replay.headers['idempotent-replayed']).toBe('true');
      expect(replay.body.id).toBe(first.body.id);

      // Same key in another lab or from another student is distinct.
      const otherLab = await submit(TEST_TOKENS.STUDENT, { code: CODE }, otherLabId).set(
        'Idempotency-Key',
        key
      );
      expect(otherLab.status).toBe(202);
      expect(otherLab.headers['idempotent-replayed']).toBeUndefined();
      expect(otherLab.body.id).not.toBe(first.body.id);

      const peer = await submit(PEER_TOKEN).set('Idempotency-Key', key);
      expect(peer.status).toBe(202);
      expect(peer.headers['idempotent-replayed']).toBeUndefined();
      expect(peer.body.id).not.toBe(first.body.id);

      // Replay bypasses the gap between submissions; a new key does not.
      const blocked = await submit(TEST_TOKENS.STUDENT).set(
        'Idempotency-Key',
        'brand-new-key'
      );
      expectProblem(blocked, 429, 'rate-limited', 'RATE_LIMITED', url);

      const replayAfterLimit = await submit(TEST_TOKENS.STUDENT).set(
        'Idempotency-Key',
        key
      );
      expect(replayAfterLimit.status).toBe(202);
      expect(replayAfterLimit.headers['idempotent-replayed']).toBe('true');
      expect(replayAfterLimit.body.id).toBe(first.body.id);

      // Replay bypasses LAB_PUBLISHED too.
      await prisma.lab.update({
        where: { id: labId },
        data: { status: 'PUBLISHED', publishedAt: new Date() }
      });
      const replayAfterPublish = await submit(TEST_TOKENS.STUDENT).set(
        'Idempotency-Key',
        key
      );
      expect(replayAfterPublish.status).toBe(202);
      expect(replayAfterPublish.headers['idempotent-replayed']).toBe('true');
      expect(replayAfterPublish.body.id).toBe(first.body.id);
    });

    it('SB-15: same Idempotency-Key with different code -> 409 IDEMPOTENCY_KEY_REUSED', async () => {
      const key = 'mismatch-key';
      const first = await submit(TEST_TOKENS.STUDENT).set('Idempotency-Key', key);
      expect(first.status).toBe(202);

      const conflict = await submit(TEST_TOKENS.STUDENT, {
        code: 'int main() { return 1; }\n'
      }).set('Idempotency-Key', key);
      expectProblem(
        conflict,
        409,
        'idempotency-key-reused',
        'IDEMPOTENCY_KEY_REUSED',
        url
      );
      expect(
        await prisma.submission.count({
          where: { labId, studentId: users.student.id }
        })
      ).toBe(1);
    });

    it('SB-16: concurrent identical Idempotency-Key requests create a single row', async () => {
      const key = 'concurrent-key';
      const responses = await Promise.all(
        Array.from({ length: 4 }, () =>
          submit(TEST_TOKENS.STUDENT).set('Idempotency-Key', key)
        )
      );

      expect(responses.every((r) => r.status === 202)).toBe(true);
      const ids = new Set(responses.map((r) => r.body.id));
      expect(ids.size).toBe(1);
      expect(
        responses.filter((r) => r.headers['idempotent-replayed'] === 'true').length
      ).toBe(3);
      expect(
        await prisma.submission.count({
          where: { labId, studentId: users.student.id, idempotencyKey: key }
        })
      ).toBe(1);
    });
  });

  describe('per-test results (PA#6 section 4)', () => {
    it('SB-17: returns null while queued/pre-PA#6 and ordered testResults once judged without leaking test data', async () => {
      const queued = await submit(TEST_TOKENS.STUDENT);
      expect(queued.status).toBe(202);
      expect(queued.body.testResults).toBeNull();

      await aMinuteLater();
      const judged = await submit(TEST_TOKENS.STUDENT);
      expect(judged.status).toBe(202);

      // Simulate PA#6 judged row vs pre-PA#6 judged row (testResults = null).
      await prisma.submission.update({
        where: { id: judged.body.id },
        data: {
          status: 'JUDGED',
          result: 'WRONG_ANSWER',
          testsPassed: 2,
          testsTotal: 3,
          testResults: ['ACCEPTED', 'WRONG_ANSWER', 'ACCEPTED'],
          judgedAt: new Date()
        }
      });
      await prisma.submission.update({
        where: { id: queued.body.id },
        data: {
          status: 'JUDGED',
          result: 'WRONG_ANSWER',
          testsPassed: 1,
          testsTotal: 3,
          judgedAt: new Date()
        }
      });

      for (const token of [TEST_TOKENS.STUDENT, TEST_TOKENS.TA_CLASS_A]) {
        const list = await request(app)
          .get(`/v1/labs/${labId}/submissions`)
          .set(as(token));
        expect(list.status).toBe(200);
        const pa6Row = list.body.find((s: { id: string }) => s.id === judged.body.id);
        const legacyRow = list.body.find((s: { id: string }) => s.id === queued.body.id);
        expect(pa6Row.testResults).toEqual(['ACCEPTED', 'WRONG_ANSWER', 'ACCEPTED']);
        expect(legacyRow.testResults).toBeNull();

        const detail = await request(app)
          .get(`/v1/submissions/${judged.body.id}`)
          .set(as(token));
        expect(detail.status).toBe(200);
        expect(detail.body.testResults).toEqual(['ACCEPTED', 'WRONG_ANSWER', 'ACCEPTED']);
        expect(JSON.stringify(detail.body)).not.toContain('expectedOutput');
      }
    });
  });
});
