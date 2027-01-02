import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import app from '../../src/app';
import { prisma } from '../../src/utils/prisma';
import { SEED_DATA } from '../../prisma/seed';
import { TEST_TOKENS } from '../helpers/test-tokens';
import { disconnectTestDatabase, resetTestDatabase } from '../helpers/test-db';
import { passDeadline } from '../helpers/labs';
import { expectProblem, pointers } from '../helpers/problem';

// docs/contract/pa6-interfaces.md, sections 5, 5.1, 5.4 and 5.5 (FAQ-07).
const { users, classes } = SEED_DATA;
const UNKNOWN_ID = '9b2f1c4e-6a3d-4f8b-9c1e-2d5a7b8c9d0e';
const CODE = 'int main() {\n  std::sort(a, a + n);\n}\n';
const LINE = { line: 2, text: '  std::sort(a, a + n);' };
const TEXT = 'Do not use `std::sort`.';
const as = (token: string) => ({ Authorization: `Bearer ${token}` });
const TA = TEST_TOKENS.TA_CLASS_A;

interface Setup {
  labId: string;
  c1: string;
  c2: string;
  /** An older submission of the student of `counted`; it no longer carries a mark. */
  older: string;
  counted: string;
  other: string;
}

/** C1 (3 marks) and C2 (5 marks); two students, one of whom submitted twice. */
async function setup(): Promise<Setup> {
  const lab = await prisma.lab.create({
    data: {
      classId: classes.classA.id,
      title: 'Editable lab',
      statement: 'Sort.',
      constraints: {
        create: [
          { code: 'C1', text: TEXT, deduction: 3, kind: 'BAN_LIST' },
          { code: 'C2', text: 'Use recursion.', deduction: 5, kind: 'SEMANTIC' }
        ]
      }
    },
    include: { constraints: { orderBy: { code: 'asc' } } }
  });
  const [c1, c2] = lab.constraints.map((c) => c.id);
  const judged = async (studentId: string, minute: number) => {
    const s = await prisma.submission.create({
      data: {
        labId: lab.id,
        studentId,
        code: CODE,
        status: 'JUDGED',
        result: 'ACCEPTED',
        createdAt: new Date(Date.UTC(2026, 11, 31, 8, minute))
      }
    });
    await prisma.constraintVerdict.createMany({
      data: [
        {
          submissionId: s.id,
          constraintId: c1,
          verdict: 'VIOLATION',
          source: 'HARD_RULE',
          evidence: [LINE],
          reason: 'calls std::sort'
        },
        { submissionId: s.id, constraintId: c2, verdict: 'PASS', source: 'MODEL' }
      ]
    });
    return s.id;
  };
  const older = await judged(users.student.id, 1);
  const counted = await judged(users.student.id, 2);
  const other = await judged(users.reviewedStudent.id, 3);
  return { labId: lab.id, c1, c2, older, counted, other };
}

const path = (labId: string, constraintId: string) =>
  `/v1/labs/${labId}/constraints/${constraintId}`;
const edit = (labId: string, constraintId: string, body: unknown, token = TA) =>
  request(app)
    .patch(path(labId, constraintId))
    .set(as(token))
    .send(body as object);
const remove = (labId: string, constraintId: string, token = TA) =>
  request(app).delete(path(labId, constraintId)).set(as(token));
const revisions = (labId: string, token = TA) =>
  request(app).get(`/v1/labs/${labId}/constraint-revisions`).set(as(token));
const getLab = (labId: string, token = TA) =>
  request(app).get(`/v1/labs/${labId}`).set(as(token));
const queue = (labId: string) =>
  request(app).get(`/v1/labs/${labId}/review-queue`).set(as(TA));
const review = (verdictId: string, body: unknown) =>
  request(app)
    .post(`/v1/verdicts/${verdictId}/review`)
    .set(as(TA))
    .send(body as object);
const publish = (labId: string) =>
  request(app).post(`/v1/labs/${labId}/publish`).set(as(TA));
const verdictOf = (submissionId: string, constraintId: string) =>
  prisma.constraintVerdict.findUniqueOrThrow({
    where: { submissionId_constraintId: { submissionId, constraintId } }
  });
const rechecks = (labId: string) =>
  prisma.constraintRecheck.findMany({
    where: { submission: { labId } },
    orderBy: { seq: 'asc' }
  });

describe('Editing constraints (pa6-interfaces.md section 5, FAQ-07)', () => {
  let s: Setup;

  beforeEach(async () => {
    await resetTestDatabase();
    s = await setup();
  });
  afterAll(async () => {
    await disconnectTestDatabase();
  });

  describe('PATCH /v1/labs/{labId}/constraints/{constraintId}', () => {
    it('CE-01: a TA rewords a constraint and lowers its deduction; kind is computed again', async () => {
      const res = await edit(s.labId, s.c1, {
        text: 'Sort the array yourself.',
        deduction: 2
      });
      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        id: s.c1,
        code: 'C1',
        text: 'Sort the array yourself.',
        kind: 'SEMANTIC',
        deduction: 2,
        revision: 2,
        updatedAt: expect.any(String)
      });
      const lab = (await getLab(s.labId, TEST_TOKENS.STUDENT)).body;
      expect(lab.constraints[0]).toEqual(res.body);
      expect(lab.constraints[1]).toMatchObject({ revision: 1, updatedAt: null });
      expect(lab.constraintsChangedAt).toBe(res.body.updatedAt);
    });

    it('CE-02: either field alone is enough, and a lab that was never edited says so', async () => {
      expect((await getLab(s.labId)).body.constraintsChangedAt).toBeNull();
      const lowered = await edit(s.labId, s.c1, { deduction: 0 });
      expect(lowered.body).toMatchObject({ text: TEXT, deduction: 0, revision: 2 });
      const reworded = await edit(s.labId, s.c1, { text: 'Do not call `qsort`.' });
      expect(reworded.body).toMatchObject({ deduction: 0, revision: 3 });
    });

    it('CE-03: an edit puts counted verdicts back to waiting and queues one recheck each', async () => {
      expect((await edit(s.labId, s.c1, { deduction: 2 })).status).toBe(200);

      for (const id of [s.counted, s.other]) {
        expect(await verdictOf(id, s.c1)).toMatchObject({
          verdict: 'UNSURE',
          source: 'GUARDRAIL',
          reason: 'constraint changed',
          evidence: [],
          isSampled: false,
          isReviewed: false,
          decision: null
        });
        // The other constraint keeps its verdict.
        expect(await verdictOf(id, s.c2)).toMatchObject({ verdict: 'PASS' });
      }
      expect(await verdictOf(s.older, s.c1)).toMatchObject({ verdict: 'VIOLATION' });
      const jobs = await rechecks(s.labId);
      expect(jobs.map((j) => j.submissionId).sort()).toEqual([s.counted, s.other].sort());
      for (const job of jobs) {
        expect(job).toMatchObject({ constraintId: s.c1, revision: 2, status: 'QUEUED' });
      }
    });

    it('CE-04: a review undone by an edit stays in the record (FAQ-10)', async () => {
      const reviewed = await verdictOf(s.counted, s.c1);
      await review(reviewed.id, { decision: 'OVERRIDDEN_PASS', note: 'own sort' });
      const confirmed = await verdictOf(s.other, s.c1);
      await review(confirmed.id, { decision: 'CONFIRMED' });

      await edit(s.labId, s.c1, { deduction: 1 });

      const row = await verdictOf(s.counted, s.c1);
      expect(row).toMatchObject({
        id: reviewed.id,
        isReviewed: false,
        decision: null,
        reviewNote: null,
        reviewedById: null,
        reviewedAt: null
      });
      const changes = (verdictId: string) =>
        prisma.verdictChange.findMany({ where: { verdictId }, orderBy: { seq: 'asc' } });
      expect(await changes(reviewed.id)).toMatchObject([
        { oldVerdict: 'VIOLATION', newVerdict: 'PASS' },
        {
          oldVerdict: 'PASS',
          newVerdict: 'UNSURE',
          note: 'constraint changed',
          changedById: users.taClassA.id
        }
      ]);
      expect(await changes(confirmed.id)).toMatchObject([
        { oldVerdict: 'VIOLATION', newVerdict: 'UNSURE' }
      ]);
    });

    it('CE-05: a second edit closes the queued rechecks of the first', async () => {
      await edit(s.labId, s.c1, { deduction: 2 });
      await edit(s.labId, s.c1, { deduction: 1 });
      const jobs = await rechecks(s.labId);
      expect(jobs.map((j) => [j.revision, j.status])).toEqual([
        [2, 'DONE'],
        [2, 'DONE'],
        [3, 'QUEUED'],
        [3, 'QUEUED']
      ]);
      expect(jobs[0].finishedAt).toBeInstanceOf(Date);
      // Nobody reviewed anything, so there is nothing to record.
      expect(await prisma.verdictChange.count()).toBe(0);
    });

    it('CE-06: an edit that changes nothing records nothing', async () => {
      const res = await edit(s.labId, s.c1, { text: TEXT, deduction: 3 });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ revision: 1, updatedAt: null });
      expect((await revisions(s.labId)).body).toEqual([]);
      expect(await rechecks(s.labId)).toEqual([]);
      expect(await verdictOf(s.counted, s.c1)).toMatchObject({ verdict: 'VIOLATION' });
    });

    it('CE-07: a higher deduction -> 409 and nothing changes, not even the text', async () => {
      const res = await edit(s.labId, s.c1, { text: 'New.', deduction: 4 });
      expectProblem(
        res,
        409,
        'deduction-increase',
        'DEDUCTION_INCREASE',
        path(s.labId, s.c1)
      );
      expect(
        await prisma.constraint.findUniqueOrThrow({ where: { id: s.c1 } })
      ).toMatchObject({ text: TEXT, deduction: 3, revision: 1 });
      expect(await rechecks(s.labId)).toEqual([]);
    });

    it('CE-08: a bad body or id -> 400 with pointers', async () => {
      const cases: [unknown, string[]][] = [
        [{}, ['']],
        [{ text: ' ' }, ['/text']],
        [{ text: 'x'.repeat(2001), deduction: 1.5 }, ['/deduction', '/text']],
        [{ text: null, deduction: -1 }, ['/deduction', '/text']],
        [{ deduction: '2' }, ['/deduction']]
      ];
      for (const [body, expected] of cases) {
        const res = await edit(s.labId, s.c1, body);
        expectProblem(
          res,
          400,
          'invalid-request',
          'INVALID_REQUEST',
          path(s.labId, s.c1)
        );
        expect(pointers(res)).toEqual(expected);
      }
      const badId = await edit(s.labId, 'C1', { deduction: 1 });
      expectProblem(
        badId,
        400,
        'invalid-request',
        'INVALID_REQUEST',
        path(s.labId, 'C1')
      );
    });

    it('CE-09: errors come in the order of the contract', async () => {
      const higher = { deduction: 9 };
      // 400 before everything else, also for a caller who may not edit.
      expect((await edit(UNKNOWN_ID, UNKNOWN_ID, {}, TEST_TOKENS.STUDENT)).status).toBe(
        400
      );
      // No lab, before 403.
      expectProblem(
        await edit(UNKNOWN_ID, s.c1, higher, TEST_TOKENS.STUDENT),
        404,
        'not-found',
        'LAB_NOT_FOUND',
        path(UNKNOWN_ID, s.c1)
      );
      // 403 before the constraint is looked for.
      for (const token of [TEST_TOKENS.STUDENT, TEST_TOKENS.TA_CLASS_B]) {
        expectProblem(
          await edit(s.labId, UNKNOWN_ID, higher, token),
          403,
          'forbidden',
          'FORBIDDEN',
          path(s.labId, UNKNOWN_ID)
        );
      }
      await prisma.lab.update({
        where: { id: s.labId },
        data: { status: 'PUBLISHED', publishedAt: new Date() }
      });
      // No such constraint, before published; a constraint of another lab is no such one.
      const elsewhere = await setup();
      for (const id of [UNKNOWN_ID, elsewhere.c1]) {
        expectProblem(
          await edit(s.labId, id, higher),
          404,
          'constraint-not-found',
          'CONSTRAINT_NOT_FOUND',
          path(s.labId, id)
        );
      }
      // Published, before the higher deduction.
      expectProblem(
        await edit(s.labId, s.c1, higher),
        409,
        'lab-published',
        'LAB_PUBLISHED',
        path(s.labId, s.c1)
      );
    });

    it('CE-10: an admin may edit; without a token -> 401', async () => {
      expect(
        (await edit(s.labId, s.c1, { deduction: 1 }, TEST_TOKENS.ADMIN)).status
      ).toBe(200);
      const res = await request(app).patch(path(s.labId, s.c1)).send({ deduction: 0 });
      expectProblem(res, 401, 'unauthorized', 'UNAUTHORIZED', path(s.labId, s.c1));
    });

    it('CE-11: two edits at once are both kept, one after the other', async () => {
      const results = await Promise.all([
        edit(s.labId, s.c1, { text: 'First wording.' }),
        edit(s.labId, s.c1, { text: 'Second wording.' })
      ]);
      expect(results.map((r) => r.status)).toEqual([200, 200]);
      expect(results.map((r) => r.body.revision).sort()).toEqual([2, 3]);
      const [newest, first] = (await revisions(s.labId)).body;
      expect(newest.oldText).toBe(first.newText);
      const open = (await rechecks(s.labId)).filter((j) => j.status === 'QUEUED');
      expect(open.map((j) => j.revision)).toEqual([3, 3]);
    });

    it('CE-12: an edit and a review at once never leave a review of the old wording', async () => {
      for (let round = 0; round < 8; round += 1) {
        const lab = await setup();
        const verdict = await verdictOf(lab.counted, lab.c1);
        const [edited, reviewed] = await Promise.all([
          edit(lab.labId, lab.c1, { deduction: 1 }),
          review(verdict.id, { decision: 'CONFIRMED' })
        ]);
        expect(edited.status).toBe(200);
        const changes = await prisma.verdictChange.count({
          where: { verdictId: verdict.id }
        });
        // Either the review was first and was then undone, or it was refused.
        if (reviewed.status === 200) expect(changes).toBe(1);
        else {
          expect(reviewed.body.code).toBe('RECHECKS_PENDING');
          expect(changes).toBe(0);
        }
        expect(await verdictOf(lab.counted, lab.c1)).toMatchObject({
          verdict: 'UNSURE',
          isReviewed: false,
          decision: null
        });
      }
    });
  });

  describe('DELETE /v1/labs/{labId}/constraints/{constraintId}', () => {
    it('CE-20: the constraint goes with its verdicts and rechecks; the record stays', async () => {
      await edit(s.labId, s.c1, { deduction: 2 });
      const res = await remove(s.labId, s.c1);
      expect(res.status).toBe(204);
      expect(res.text).toBe('');

      const lab = (await getLab(s.labId)).body;
      expect(lab.constraints.map((c: { code: string }) => c.code)).toEqual(['C2']);
      expect(await rechecks(s.labId)).toEqual([]);
      expect(
        await prisma.constraintVerdict.count({ where: { constraintId: s.c1 } })
      ).toBe(0);
      const [deleted] = (await revisions(s.labId)).body;
      expect(deleted).toMatchObject({
        constraintId: s.c1,
        constraintCode: 'C1',
        action: 'DELETED',
        oldText: TEXT,
        newText: null,
        oldDeduction: 2,
        newDeduction: null
      });
      expect(lab.constraintsChangedAt).toBe(deleted.createdAt);
      // The worker has to redraw the 10% sample.
      const row = await prisma.lab.findUniqueOrThrow({ where: { id: s.labId } });
      expect(row.resampleRequestedAt).toBeInstanceOf(Date);
    });

    it('CE-21: the last constraint may go; every Accepted submission is then worth 10', async () => {
      await prisma.classStudent.create({
        data: { classId: classes.classA.id, userId: users.reviewedStudent.id }
      });
      await remove(s.labId, s.c1);
      await remove(s.labId, s.c2);
      const res = await request(app).get(`/v1/labs/${s.labId}/results`).set(as(TA));
      const scores = res.body.items
        .filter((i: { submissionId: string | null }) => i.submissionId)
        .map((i: { score: number }) => i.score);
      expect(scores).toEqual([10, 10]);
    });

    it('CE-22: refused like an edit; a second delete -> 404', async () => {
      const url = path(s.labId, s.c1);
      for (const token of [TEST_TOKENS.STUDENT, TEST_TOKENS.TA_CLASS_B]) {
        expectProblem(
          await remove(s.labId, s.c1, token),
          403,
          'forbidden',
          'FORBIDDEN',
          url
        );
      }
      expect((await remove(UNKNOWN_ID, s.c1)).body.code).toBe('LAB_NOT_FOUND');
      expect((await remove(s.labId, s.c1)).status).toBe(204);
      expectProblem(
        await remove(s.labId, s.c1),
        404,
        'constraint-not-found',
        'CONSTRAINT_NOT_FOUND',
        url
      );
      await prisma.lab.update({
        where: { id: s.labId },
        data: { status: 'PUBLISHED', publishedAt: new Date() }
      });
      expect((await remove(s.labId, s.c2)).body.code).toBe('LAB_PUBLISHED');
    });
  });

  describe('GET /v1/labs/{labId}/constraint-revisions', () => {
    it('CE-30: newest first; a student sees every change but not who made it', async () => {
      await edit(s.labId, s.c1, { text: 'Sort it yourself.' });
      await edit(s.labId, s.c2, { deduction: 4 });

      const staff = await revisions(s.labId);
      expect(staff.status).toBe(200);
      expect(staff.body).toEqual([
        {
          id: expect.any(String),
          constraintId: s.c2,
          constraintCode: 'C2',
          action: 'EDITED',
          oldText: 'Use recursion.',
          newText: 'Use recursion.',
          oldDeduction: 5,
          newDeduction: 4,
          createdAt: expect.any(String),
          changedBy: users.taClassA.name
        },
        expect.objectContaining({
          constraintCode: 'C1',
          oldText: TEXT,
          newText: 'Sort it yourself.',
          oldDeduction: 3,
          newDeduction: 3
        })
      ]);
      const student = await revisions(s.labId, TEST_TOKENS.STUDENT);
      expect(student.body).toHaveLength(2);
      for (const r of student.body) expect(r).not.toHaveProperty('changedBy');
    });

    it('CE-31: a TA of another class -> 403; unknown lab -> 404', async () => {
      const url = `/v1/labs/${s.labId}/constraint-revisions`;
      expectProblem(
        await revisions(s.labId, TEST_TOKENS.TA_CLASS_B),
        403,
        'forbidden',
        'FORBIDDEN',
        url
      );
      expect((await revisions(UNKNOWN_ID)).body.code).toBe('LAB_NOT_FOUND');
    });
  });

  describe('Review and publish while rechecking (section 5.5)', () => {
    it('CE-40: the queue marks the verdict; a review of it -> 409 until the recheck ends', async () => {
      await edit(s.labId, s.c1, { deduction: 2 });
      const { body } = await queue(s.labId);
      for (const item of body.items) {
        expect(
          item.verdicts.map((v: { constraintCode: string; isRechecking: boolean }) => [
            v.constraintCode,
            v.isRechecking
          ])
        ).toEqual([
          ['C1', true],
          ['C2', false]
        ]);
      }

      const verdict = await verdictOf(s.counted, s.c1);
      const url = `/v1/verdicts/${verdict.id}/review`;
      for (const status of ['QUEUED', 'RUNNING'] as const) {
        await prisma.constraintRecheck.updateMany({ data: { status } });
        for (const decision of ['CONFIRMED', 'OVERRIDDEN_PASS']) {
          expectProblem(
            await review(verdict.id, { decision }),
            409,
            'rechecks-pending',
            'RECHECKS_PENDING',
            url
          );
        }
      }
      // The refused review was taken back.
      expect(await verdictOf(s.counted, s.c1)).toMatchObject({
        isReviewed: false,
        decision: null,
        reviewedById: null
      });
      // The other constraint of the same submission can be reviewed meanwhile.
      const c2 = await verdictOf(s.counted, s.c2);
      expect((await review(c2.id, { decision: 'CONFIRMED' })).status).toBe(200);

      // Given up by the worker: a TA decides it like any other UNSURE.
      await prisma.constraintRecheck.updateMany({ data: { status: 'FAILED' } });
      const decided = await review(verdict.id, { decision: 'OVERRIDDEN_PASS' });
      expect(decided.status).toBe(200);
      expect(decided.body.isRechecking).toBe(false);
    });

    it('CE-41: publish waits for rechecks, after submissions and before reviews', async () => {
      await edit(s.labId, s.c1, { deduction: 2 });
      await passDeadline(s.labId);
      const url = `/v1/labs/${s.labId}/publish`;
      const queued = await prisma.submission.create({
        data: { labId: s.labId, studentId: users.student.id, code: CODE }
      });
      expect((await publish(s.labId)).body.code).toBe('SUBMISSIONS_PENDING');
      await prisma.submission.delete({ where: { id: queued.id } });

      for (const status of ['QUEUED', 'RUNNING'] as const) {
        await prisma.constraintRecheck.updateMany({ data: { status } });
        expectProblem(
          await publish(s.labId),
          409,
          'rechecks-pending',
          'RECHECKS_PENDING',
          url
        );
      }
      await prisma.constraintRecheck.updateMany({ data: { status: 'DONE' } });
      expect((await publish(s.labId)).body.code).toBe('REVIEWS_PENDING');
    });

    it('CE-42: publish waits for the sample to be redrawn after a deletion', async () => {
      await remove(s.labId, s.c1);
      await passDeadline(s.labId);
      expectProblem(
        await publish(s.labId),
        409,
        'rechecks-pending',
        'RECHECKS_PENDING',
        `/v1/labs/${s.labId}/publish`
      );
      await prisma.lab.update({
        where: { id: s.labId },
        data: { resampleRequestedAt: null }
      });
      expect((await publish(s.labId)).status).toBe(200);
    });

    it('CE-43: an edit and a publish at once: one of them is refused', async () => {
      await prisma.constraintVerdict.updateMany({ data: { isReviewed: true } });
      await passDeadline(s.labId);
      const [edited, published] = await Promise.all([
        edit(s.labId, s.c1, { deduction: 2 }),
        publish(s.labId)
      ]);
      const codes = [edited, published].map((r) =>
        r.status === 200 ? 'OK' : r.body.code
      );
      expect([
        ['OK', 'RECHECKS_PENDING'],
        ['LAB_PUBLISHED', 'OK']
      ]).toContainEqual(codes);
    });
  });
});
