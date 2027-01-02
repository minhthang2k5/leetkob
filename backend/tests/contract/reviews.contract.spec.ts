import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import app from '../../src/app';
import { prisma } from '../../src/utils/prisma';
import { SEED_DATA } from '../../prisma/seed';
import { TEST_TOKENS } from '../helpers/test-tokens';
import { disconnectTestDatabase, resetTestDatabase } from '../helpers/test-db';
import { expectProblem, pointers } from '../helpers/problem';

// docs/contract/pa3-interfaces.md, B.6, and publish.md (now reading these verdicts).
const { users, classes } = SEED_DATA;
const UNKNOWN_ID = '9b2f1c4e-6a3d-4f8b-9c1e-2d5a7b8c9d0e';
const CODE =
  '#include <algorithm>\n// my own merge sort\nint main() { std::sort(a, a + n); }\n';
const as = (token: string) => ({ Authorization: `Bearer ${token}` });

interface Setup {
  labId: string;
  /** s1: C1 VIOLATION, C2 PASS, C10 UNSURE */
  s1: string;
  /** s2: C1 PASS sampled, C2 PASS, C10 PASS */
  s2: string;
  /** s3: still QUEUED, no verdicts */
  s3: string;
  v: Record<string, string>;
}

/**
 * A lab of class A, past its deadline, with 3 required reviews: s1/C1, s1/C10 and s2/C1.
 * Each submission is from another student, so each judged one is a counted one.
 */
async function setup(): Promise<Setup> {
  const lab = await prisma.lab.create({
    data: {
      classId: classes.classA.id,
      title: 'Review queue lab',
      statement: 'Sort numbers.',
      dueAt: new Date(Date.UTC(2026, 10, 23, 9)),
      constraints: {
        create: [
          { code: 'C10', text: 'Do not call `qsort`.', deduction: 2, kind: 'BAN_LIST' },
          {
            code: 'C2',
            text: 'Implement merge sort recursively.',
            deduction: 5,
            kind: 'SEMANTIC'
          },
          { code: 'C1', text: 'Do not use `std::sort`.', deduction: 3, kind: 'BAN_LIST' }
        ]
      }
    },
    include: { constraints: true }
  });
  const c = Object.fromEntries(lab.constraints.map((x) => [x.code, x.id]));
  const at = (minutes: number) => new Date(Date.UTC(2026, 10, 23, 8, minutes));
  const judged = {
    status: 'JUDGED' as const,
    result: 'ACCEPTED' as const,
    judgedAt: at(30)
  };

  const s1 = await prisma.submission.create({
    data: {
      labId: lab.id,
      studentId: users.student.id,
      code: CODE,
      createdAt: at(1),
      ...judged
    }
  });
  const s2 = await prisma.submission.create({
    data: {
      labId: lab.id,
      studentId: users.reviewedStudent.id,
      code: CODE,
      createdAt: at(2),
      ...judged
    }
  });
  const third = await prisma.user.create({ data: { name: 'Third', role: 'STUDENT' } });
  const s3 = await prisma.submission.create({
    data: { labId: lab.id, studentId: third.id, code: CODE, createdAt: at(3) }
  });

  const v: Record<string, string> = {};
  const rows = [
    ['s1C1', s1.id, 'C1', 'VIOLATION', false],
    ['s1C2', s1.id, 'C2', 'PASS', false],
    ['s1C10', s1.id, 'C10', 'UNSURE', false],
    ['s2C1', s2.id, 'C1', 'PASS', true],
    ['s2C2', s2.id, 'C2', 'PASS', false],
    ['s2C10', s2.id, 'C10', 'PASS', false]
  ] as const;
  for (const [key, submissionId, code, verdict, isSampled] of rows) {
    const row = await prisma.constraintVerdict.create({
      data: {
        submissionId,
        constraintId: c[code],
        verdict,
        isSampled,
        source: code === 'C2' ? 'MODEL' : 'HARD_RULE',
        evidence:
          verdict === 'VIOLATION'
            ? [{ line: 3, text: 'int main() { std::sort(a, a + n); }' }]
            : [],
        reason: verdict === 'UNSURE' ? 'timeout' : null
      }
    });
    v[key] = row.id;
  }
  return { labId: lab.id, s1: s1.id, s2: s2.id, s3: s3.id, v };
}

const queue = (labId: string, token = TEST_TOKENS.TA_CLASS_A) =>
  request(app).get(`/v1/labs/${labId}/review-queue`).set(as(token));
const review = (verdictId: string, body: unknown, token = TEST_TOKENS.TA_CLASS_A) =>
  request(app)
    .post(`/v1/verdicts/${verdictId}/review`)
    .set(as(token))
    .send(body as object);

describe('Review queue contract (B.6)', () => {
  let s: Setup;

  beforeEach(async () => {
    await resetTestDatabase();
    s = await setup();
  });

  afterAll(async () => {
    await disconnectTestDatabase();
  });

  describe('GET /v1/labs/{labId}/review-queue', () => {
    it('N1-06: TA sees cost-cap reason and mandatory review for semantic UNSURE', async () => {
      // Contract A.3 rule 4 + B.6: persist the worker's blocked semantic verdict.
      await prisma.constraintVerdict.update({
        where: { id: s.v.s1C2 },
        data: {
          verdict: 'UNSURE',
          source: 'GUARDRAIL',
          evidence: [],
          reason: 'lab cost cap reached'
        }
      });
      const res = await queue(s.labId);
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/application\/json/);
      expect(res.body.pendingCount).toBe(4);
      const item = res.body.items.find(
        (i: { submission: { id: string } }) => i.submission.id === s.s1
      );
      expect(item.verdicts).toContainEqual(
        expect.objectContaining({
          id: s.v.s1C2,
          constraintCode: 'C2',
          verdict: 'UNSURE',
          source: 'GUARDRAIL',
          reason: 'lab cost cap reached',
          evidence: [],
          requiresReview: true,
          isReviewed: false,
          decision: null
        })
      );
    });

    it('RV-01: TA of the class gets each counted submission, newest first, with its verdicts', async () => {
      const res = await queue(s.labId);

      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toMatch(/application\/json/);
      expect(res.body).toMatchObject({
        labId: s.labId,
        labStatus: 'DRAFT',
        pendingCount: 3
      });
      expect(
        res.body.items.map((i: { submission: { id: string } }) => i.submission.id)
      ).toEqual([s.s2, s.s1]); // s3 is still queued: nothing to review yet

      const [, first] = res.body.items;
      expect(first.code).toBe(CODE); // as submitted, comments included
      expect(first.submission.studentName).toBe(users.student.name);
      expect(
        first.verdicts.map((v: { constraintCode: string }) => v.constraintCode)
      ).toEqual(['C1', 'C2', 'C10']);
      expect(first.verdicts[0]).toEqual({
        id: s.v.s1C1,
        constraintId: expect.any(String),
        constraintCode: 'C1',
        constraintText: 'Do not use `std::sort`.',
        deduction: 3,
        verdict: 'VIOLATION',
        source: 'HARD_RULE',
        evidence: [{ line: 3, text: 'int main() { std::sort(a, a + n); }' }],
        reason: null,
        requiresReview: true,
        isSampled: false,
        isReviewed: false,
        isRechecking: false,
        decision: null,
        reviewNote: null,
        changes: []
      });
    });

    it('RV-01b: a newer judged submission replaces its student item and needs its own review', async () => {
      const newer = await prisma.submission.create({
        data: {
          labId: s.labId,
          studentId: users.student.id,
          code: CODE,
          status: 'JUDGED',
          result: 'WRONG_ANSWER',
          createdAt: new Date(Date.UTC(2026, 10, 23, 8, 40)),
          judgedAt: new Date(Date.UTC(2026, 10, 23, 8, 41))
        }
      });
      const res = await queue(s.labId);
      expect(
        res.body.items.map((i: { submission: { id: string } }) => i.submission.id)
      ).toEqual([newer.id, s.s2]);
      expect(res.body.items[0].verdicts).toEqual([]);
      expect(res.body.pendingCount).toBe(1); // only s2/C1 is left
    });

    it('RV-02: requiresReview is VIOLATION, UNSURE or a sampled PASS', async () => {
      const res = await queue(s.labId);
      const flags = Object.fromEntries(
        res.body.items.flatMap(
          (i: { verdicts: { id: string; requiresReview: boolean }[] }) =>
            i.verdicts.map((v) => [v.id, v.requiresReview])
        )
      );
      expect(flags).toEqual({
        [s.v.s1C1]: true,
        [s.v.s1C2]: false,
        [s.v.s1C10]: true,
        [s.v.s2C1]: true,
        [s.v.s2C2]: false,
        [s.v.s2C10]: false
      });
    });

    it('RV-03: admin may read it; a student or a TA of another class -> 403', async () => {
      expect((await queue(s.labId, TEST_TOKENS.ADMIN)).status).toBe(200);
      for (const token of [TEST_TOKENS.STUDENT, TEST_TOKENS.TA_CLASS_B]) {
        const res = await queue(s.labId, token);
        expectProblem(
          res,
          403,
          'forbidden',
          'FORBIDDEN',
          `/v1/labs/${s.labId}/review-queue`
        );
      }
    });

    it('RV-04: unknown lab -> 404, bad id -> 400, no token -> 401', async () => {
      expectProblem(
        await queue(UNKNOWN_ID, TEST_TOKENS.TA_CLASS_B),
        404,
        'not-found',
        'LAB_NOT_FOUND',
        `/v1/labs/${UNKNOWN_ID}/review-queue`
      );
      expectProblem(
        await queue('x'),
        400,
        'invalid-request',
        'INVALID_REQUEST',
        '/v1/labs/x/review-queue'
      );
      const anon = await request(app).get(`/v1/labs/${s.labId}/review-queue`);
      expectProblem(
        anon,
        401,
        'unauthorized',
        'UNAUTHORIZED',
        `/v1/labs/${s.labId}/review-queue`
      );
    });
  });

  describe('POST /v1/verdicts/{verdictId}/review', () => {
    it('RV-05: a review records the decision, who and when; the automatic verdict is kept', async () => {
      const res = await review(s.v.s1C1, {
        decision: 'CONFIRMED',
        note: 'clear std::sort'
      });

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        id: s.v.s1C1,
        verdict: 'VIOLATION',
        isReviewed: true,
        decision: 'CONFIRMED',
        reviewNote: 'clear std::sort'
      });
      const row = await prisma.constraintVerdict.findUniqueOrThrow({
        where: { id: s.v.s1C1 }
      });
      expect(row.reviewedById).toBe(users.taClassA.id);
      expect(row.reviewedAt).toBeInstanceOf(Date);
      expect((await queue(s.labId)).body.pendingCount).toBe(2);
    });

    it('RV-06: an override keeps the model verdict next to the human one; it may change before publish', async () => {
      const first = await review(s.v.s1C10, {
        decision: 'OVERRIDDEN_VIOLATION',
        evidence: [{ line: 3, text: 'int main() { std::sort(a, a + n); }' }]
      });
      expect(first.status).toBe(200);
      expect(first.body.evidence).toEqual([
        { line: 3, text: 'int main() { std::sort(a, a + n); }' }
      ]);

      const res = await review(s.v.s1C10, {
        decision: 'OVERRIDDEN_PASS',
        note: 'recursion is fine'
      });

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        verdict: 'UNSURE',
        decision: 'OVERRIDDEN_PASS',
        reviewNote: 'recursion is fine'
      });
      const row = await prisma.constraintVerdict.findUniqueOrThrow({
        where: { id: s.v.s1C10 }
      });
      expect(row.verdict).toBe('UNSURE');
      expect(row.decision).toBe('OVERRIDDEN_PASS');
      expect(row.reviewedById).toBe(users.taClassA.id);
      expect(row.reviewedAt).toBeInstanceOf(Date);
    });

    it('RV-06b: an UNSURE cannot be confirmed; the TA decides pass or violation (FAQ-09)', async () => {
      const url = `/v1/verdicts/${s.v.s1C10}/review`;
      const refused = await review(s.v.s1C10, { decision: 'CONFIRMED' });
      expectProblem(refused, 400, 'invalid-request', 'INVALID_REQUEST', url);
      expect(pointers(refused)).toEqual(['/decision']);
      const row = await prisma.constraintVerdict.findUniqueOrThrow({
        where: { id: s.v.s1C10 }
      });
      expect(row).toMatchObject({ isReviewed: false, decision: null });
      expect((await queue(s.labId)).body.pendingCount).toBe(3);

      // A caller who may not review learns nothing about the verdict.
      const student = await review(
        s.v.s1C10,
        { decision: 'CONFIRMED' },
        TEST_TOKENS.STUDENT
      );
      expect(student.status).toBe(403);

      for (const body of [
        { decision: 'OVERRIDDEN_PASS' },
        {
          decision: 'OVERRIDDEN_VIOLATION',
          evidence: [{ line: 3, text: 'int main() { std::sort(a, a + n); }' }]
        }
      ])
        expect((await review(s.v.s1C10, body)).status).toBe(200);
    });

    it('RV-07: publish waits for every required review, then reviews are final', async () => {
      const publish = () =>
        request(app).post(`/v1/labs/${s.labId}/publish`).set(as(TEST_TOKENS.TA_CLASS_A));

      // Contract pa5-interfaces.md 4: QUEUED submission s3 blocks publish before REVIEWS_PENDING.
      expectProblem(
        await publish(),
        409,
        'submissions-pending',
        'SUBMISSIONS_PENDING',
        `/v1/labs/${s.labId}/publish`
      );
      await prisma.submission.update({
        where: { id: s.s3 },
        data: { status: 'JUDGED', result: 'ACCEPTED', judgedAt: new Date() }
      });

      expectProblem(
        await publish(),
        409,
        'reviews-pending',
        'REVIEWS_PENDING',
        `/v1/labs/${s.labId}/publish`
      );

      for (const [id, decision] of [
        [s.v.s1C1, 'CONFIRMED'],
        [s.v.s1C10, 'OVERRIDDEN_PASS'], // UNSURE: the TA has to say which (FAQ-09)
        [s.v.s2C1, 'CONFIRMED']
      ]) {
        expect((await review(id, { decision })).status).toBe(200);
      }
      expect((await queue(s.labId)).body.pendingCount).toBe(0);
      expect((await publish()).status).toBe(200);

      const late = await review(s.v.s1C1, { decision: 'OVERRIDDEN_PASS' });
      expectProblem(
        late,
        409,
        'lab-published',
        'LAB_PUBLISHED',
        `/v1/verdicts/${s.v.s1C1}/review`
      );
      const row = await prisma.constraintVerdict.findUniqueOrThrow({
        where: { id: s.v.s1C1 }
      });
      expect(row.decision).toBe('CONFIRMED');
      // The refused review left no trace in the record either.
      expect(await prisma.verdictChange.count({ where: { verdictId: s.v.s1C1 } })).toBe(
        0
      );
    });

    it('RV-08: reviewing a PASS that was not sampled is allowed and changes no count', async () => {
      const res = await review(s.v.s2C2, { decision: 'CONFIRMED' });
      expect(res.status).toBe(200);
      expect(res.body.requiresReview).toBe(false);
      expect((await queue(s.labId)).body.pendingCount).toBe(3);
    });

    it('RV-08b: a PASS outside the queue can be changed, and each change is recorded (FAQ-10)', async () => {
      const pending = (await queue(s.labId)).body.pendingCount;
      const evidence = [{ line: 3, text: 'int main() { std::sort(a, a + n); }' }];

      // Keeping the verdict is a review, not a change.
      const kept = await review(s.v.s2C2, { decision: 'CONFIRMED' });
      expect(kept.body.changes).toEqual([]);

      await review(s.v.s2C2, {
        decision: 'OVERRIDDEN_VIOLATION',
        note: 'not a merge sort',
        evidence
      });
      await review(s.v.s2C2, { decision: 'OVERRIDDEN_PASS' }, TEST_TOKENS.ADMIN);
      // From an overridden pass back to the automatic pass: nothing changes.
      const last = await review(s.v.s2C2, { decision: 'CONFIRMED' });

      expect(last.body).toMatchObject({ verdict: 'PASS', requiresReview: false });
      expect(last.body.changes).toEqual([
        {
          id: expect.any(String),
          from: 'PASS',
          to: 'VIOLATION',
          note: 'not a merge sort',
          createdAt: expect.any(String),
          changedBy: users.taClassA.name
        },
        {
          id: expect.any(String),
          from: 'VIOLATION',
          to: 'PASS',
          note: null,
          createdAt: expect.any(String),
          changedBy: users.admin.name
        }
      ]);
      const after = (await queue(s.labId)).body;
      expect(after.pendingCount).toBe(pending);
      expect(
        after.items
          .flatMap((i: { verdicts: { id: string; changes: unknown[] }[] }) => i.verdicts)
          .find((v: { id: string }) => v.id === s.v.s2C2).changes
      ).toHaveLength(2);
    });

    it('RV-08c: two changes at once are serialised: each "from" is the verdict it replaced', async () => {
      const evidence = [{ line: 3, text: 'int main() { std::sort(a, a + n); }' }];
      await Promise.all([
        review(s.v.s1C10, { decision: 'OVERRIDDEN_PASS' }),
        review(s.v.s1C10, { decision: 'OVERRIDDEN_VIOLATION', evidence })
      ]);
      const [first, second] = await prisma.verdictChange.findMany({
        where: { verdictId: s.v.s1C10 },
        orderBy: { seq: 'asc' }
      });
      expect(first.oldVerdict).toBe('UNSURE');
      expect(second.oldVerdict).toBe(first.newVerdict);
      expect(second.newVerdict).not.toBe(first.newVerdict);
    });

    it('RV-09: bad decision or note -> 400 with pointers; malformed JSON -> 400', async () => {
      const url = `/v1/verdicts/${s.v.s1C1}/review`;
      const bad = await review(s.v.s1C1, { decision: 'MAYBE', note: 'n'.repeat(1001) });
      expectProblem(bad, 400, 'invalid-request', 'INVALID_REQUEST', url);
      expect(pointers(bad)).toEqual(['/decision', '/note']);

      const missing = await review(s.v.s1C1, { note: 42 });
      expect(pointers(missing)).toEqual(['/decision', '/note']);

      const malformed = await request(app)
        .post(url)
        .set(as(TEST_TOKENS.TA_CLASS_A))
        .set('Content-Type', 'application/json')
        .send('{"decision":');
      expectProblem(malformed, 400, 'invalid-request', 'INVALID_REQUEST', url);

      const row = await prisma.constraintVerdict.findUniqueOrThrow({
        where: { id: s.v.s1C1 }
      });
      expect(row.isReviewed).toBe(false);
    });

    it('RV-10: unknown verdict -> 404; a student or a TA of another class -> 403', async () => {
      expectProblem(
        await review(UNKNOWN_ID, { decision: 'CONFIRMED' }),
        404,
        'verdict-not-found',
        'VERDICT_NOT_FOUND',
        `/v1/verdicts/${UNKNOWN_ID}/review`
      );
      for (const token of [TEST_TOKENS.STUDENT, TEST_TOKENS.TA_CLASS_B]) {
        const res = await review(s.v.s1C1, { decision: 'OVERRIDDEN_PASS' }, token);
        expectProblem(
          res,
          403,
          'forbidden',
          'FORBIDDEN',
          `/v1/verdicts/${s.v.s1C1}/review`
        );
      }
      const bad = await review('nope', { decision: 'CONFIRMED' });
      expect(bad.body.errors).toEqual([
        expect.objectContaining({ parameter: 'verdictId' })
      ]);

      const row = await prisma.constraintVerdict.findUniqueOrThrow({
        where: { id: s.v.s1C1 }
      });
      expect(row.isReviewed).toBe(false);
    });

    it('RV-11: OVERRIDDEN_VIOLATION requires at least one valid evidence line (FAQ-09)', async () => {
      const url = `/v1/verdicts/${s.v.s1C10}/review`;

      const missing = await review(s.v.s1C10, { decision: 'OVERRIDDEN_VIOLATION' });
      expectProblem(missing, 400, 'invalid-request', 'INVALID_REQUEST', url);
      expect(pointers(missing)).toEqual(['/evidence']);

      const empty = await review(s.v.s1C10, {
        decision: 'OVERRIDDEN_VIOLATION',
        evidence: []
      });
      expectProblem(empty, 400, 'invalid-request', 'INVALID_REQUEST', url);
      expect(pointers(empty)).toEqual(['/evidence']);

      const outOfRange = await review(s.v.s1C10, {
        decision: 'OVERRIDDEN_VIOLATION',
        evidence: [{ line: 99, text: 'nonexistent line' }]
      });
      expectProblem(outOfRange, 400, 'invalid-request', 'INVALID_REQUEST', url);
      expect(pointers(outOfRange)).toEqual(['/evidence/0/line']);

      const valid = await review(s.v.s1C10, {
        decision: 'OVERRIDDEN_VIOLATION',
        note: 'calls banned std::sort on line 3',
        evidence: [{ line: 3, text: 'int main() { std::sort(a, a + n); }' }]
      });
      expect(valid.status).toBe(200);
      expect(valid.body).toMatchObject({
        verdict: 'UNSURE',
        decision: 'OVERRIDDEN_VIOLATION',
        evidence: [{ line: 3, text: 'int main() { std::sort(a, a + n); }' }]
      });
    });

    it('RV-12: review-queue includes staff-only modelUsage aggregate without prompts or keys (pa5-interfaces.md 10)', async () => {
      await prisma.modelCall.createMany({
        data: [
          {
            submissionId: s.s1,
            provider: 'gemini',
            model: 'gemini-2.5-flash',
            requestId: 'req-ok',
            inputTokens: 500,
            outputTokens: 80,
            ms: 1200,
            costUsd: 0.0006,
            status: 'OK',
            prompt: 'SECRET_PROMPT_CANARY_NEVER_RETURN'
          },
          {
            submissionId: s.s1,
            provider: 'gemini',
            model: 'gemini-2.5-flash',
            requestId: null,
            inputTokens: 0,
            outputTokens: 0,
            ms: 500,
            costUsd: 0,
            status: 'API_ERROR',
            prompt: 'SECRET_PROMPT_CANARY_2'
          },
          {
            submissionId: s.s2,
            provider: 'gemini',
            model: 'gemini-2.5-flash',
            requestId: null,
            inputTokens: 0,
            outputTokens: 0,
            ms: 30000,
            costUsd: 0,
            status: 'TIMEOUT',
            prompt: 'SECRET_PROMPT_CANARY_3'
          }
        ]
      });

      const res = await queue(s.labId);
      expect(res.status).toBe(200);
      expect(res.body.modelUsage).toEqual({
        submissionsReachedModel: 2,
        callsCount: 3,
        okCalls: 1,
        errorCalls: 1,
        timeoutCalls: 1,
        costUsd: 0.0006
      });
      expect(JSON.stringify(res.body)).not.toContain('SECRET_PROMPT_CANARY');
    });
  });
});
