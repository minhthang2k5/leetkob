import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import app from '../../src/app';
import { prisma } from '../../src/utils/prisma';
import { submitWithIdempotency } from '../../src/services/submissions.service';
import { SEED_DATA } from '../../prisma/seed';
import { TEST_TOKENS } from '../helpers/test-tokens';
import { disconnectTestDatabase, resetTestDatabase } from '../helpers/test-db';
import { expectProblem, pointers } from '../helpers/problem';

// docs/contract/pa5-interfaces.md, section 11 (FAQ-02, FAQ-03, FAQ-12).
const { users, classes, labs } = SEED_DATA;
const labId = labs.ready.id; // class A, every review done
const UNKNOWN_ID = '9b2f1c4e-6a3d-4f8b-9c1e-2d5a7b8c9d0e';
const HOUR = 3_600_000;
const inHours = (h: number) => new Date(Date.now() + h * HOUR);
const as = (token: string) => ({ Authorization: `Bearer ${token}` });
const post = (path: string, token: string, body?: object) =>
  request(app).post(path).set(as(token)).send(body);
const close = (token = TEST_TOKENS.TA_CLASS_A, id = labId) =>
  post(`/v1/labs/${id}/close`, token);
const publish = () => post(`/v1/labs/${labId}/publish`, TEST_TOKENS.TA_CLASS_A);
const submit = (key?: string) =>
  post(`/v1/labs/${labId}/submissions`, TEST_TOKENS.STUDENT, {
    code: 'int main() { return 0; }'
  }).set(key ? { 'Idempotency-Key': key } : {});
const setDue = (dueAt: Date | null) =>
  prisma.lab.update({ where: { id: labId }, data: { dueAt } });
const closedProblem = (res: Awaited<ReturnType<typeof submit>>) =>
  expectProblem(res, 409, 'lab-closed', 'LAB_CLOSED', `/v1/labs/${labId}/submissions`);

describe('Deadline and closing early (pa5-interfaces.md section 11)', () => {
  beforeEach(async () => {
    await resetTestDatabase();
  });

  afterAll(async () => {
    await disconnectTestDatabase();
  });

  describe('dueAt on a new lab', () => {
    const create = (dueAt?: unknown) =>
      post(`/v1/classes/${classes.classA.id}/labs`, TEST_TOKENS.TA_CLASS_A, {
        title: 'Lab',
        statement: 'Sort.',
        tests: [{ input: '1', expectedOutput: '1' }],
        constraints: [{ code: 'C1', text: 'Do not use `std::sort`.', deduction: 3 }],
        ...(dueAt === undefined ? {} : { dueAt })
      });

    it('DL-01: a deadline with an offset is stored and returned in UTC, and the lab is open', async () => {
      const due = new Date(Math.floor(inHours(24).getTime() / 60_000) * 60_000);
      const local = new Date(due.getTime() + 7 * HOUR).toISOString().slice(0, 16);
      const res = await create(`${local}+07:00`);
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        dueAt: due.toISOString(),
        closedAt: null,
        isOpen: true
      });
    });

    it('DL-02: without one, or with null, the lab is open with no deadline', async () => {
      for (const value of [undefined, null]) {
        const res = await create(value);
        expect(res.status).toBe(201);
        expect(res.body).toMatchObject({ dueAt: null, isOpen: true });
      }
    });

    it('DL-03: a past, offsetless or malformed deadline -> 400 at /dueAt', async () => {
      for (const value of [
        inHours(-1).toISOString(),
        '2030-01-01T10:00',
        '2030-13-01T10:00Z',
        'tomorrow',
        1_900_000_000
      ]) {
        const res = await create(value);
        expect(res.status).toBe(400);
        expect(pointers(res)).toEqual(['/dueAt']);
      }
    });
  });

  describe('submitting', () => {
    it('DL-04: before the deadline 202, after it 409 lab-closed and nothing is stored', async () => {
      await setDue(inHours(1));
      expect((await submit()).status).toBe(202);
      await setDue(inHours(-1));
      const before = await prisma.submission.count({ where: { labId } });
      closedProblem(await submit());
      expect(await prisma.submission.count({ where: { labId } })).toBe(before);
    });

    it('DL-05: the time the request arrived decides, to the millisecond', async () => {
      const due = inHours(1);
      await setDue(due);
      const user = { ...users.student, role: 'STUDENT' as const };
      const at = (ms: number) =>
        submitWithIdempotency(
          user,
          labId,
          'int main() {}',
          undefined,
          new Date(due.getTime() + ms)
        );
      await expect(at(-1)).resolves.toMatchObject({ replayed: false });
      await expect(at(0)).rejects.toMatchObject({ kind: 'LAB_CLOSED' });
    });

    it('DL-06: a replay of a stored submission still answers 202 after the deadline', async () => {
      const first = await submit('key-1');
      await setDue(inHours(-1));
      const again = await submit('key-1');
      expect(again.status).toBe(202);
      expect(again.headers['idempotent-replayed']).toBe('true');
      expect(again.body.id).toBe(first.body.id);
      closedProblem(await submit('key-2'));
    });
  });

  describe('POST /v1/labs/{labId}/close', () => {
    it('DL-07: a TA closes early; the announced deadline is kept, submitting stops', async () => {
      const due = inHours(48);
      await setDue(due);
      const res = await close();
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({
        id: labId,
        dueAt: due.toISOString(),
        isOpen: false
      });
      expect(new Date(res.body.closedAt).getTime()).toBeLessThanOrEqual(Date.now());
      closedProblem(await submit());
    });

    it('DL-08: closing twice, or after the deadline, changes nothing', async () => {
      const first = await close();
      expect((await close()).body.closedAt).toBe(first.body.closedAt);

      await prisma.lab.update({
        where: { id: labId },
        data: { closedAt: null, dueAt: inHours(-1) }
      });
      const late = await close();
      expect(late.status).toBe(200);
      expect(late.body).toMatchObject({ closedAt: null, isOpen: false });
    });

    it('DL-09: bad id 400, unknown lab 404, a student or a TA of another class 403', async () => {
      expect((await close(TEST_TOKENS.TA_CLASS_A, 'nope')).status).toBe(400);
      expect((await close(TEST_TOKENS.TA_CLASS_A, UNKNOWN_ID)).status).toBe(404);
      for (const token of [TEST_TOKENS.STUDENT, TEST_TOKENS.TA_CLASS_B]) {
        expectProblem(
          await close(token),
          403,
          'forbidden',
          'FORBIDDEN',
          `/v1/labs/${labId}/close`
        );
      }
      const lab = await prisma.lab.findUniqueOrThrow({ where: { id: labId } });
      expect(lab.closedAt).toBeNull();
    });
  });

  describe('publishing', () => {
    it('DL-10: 409 lab-open before the deadline, with or without one; 200 after it', async () => {
      for (const due of [null, inHours(1)]) {
        await setDue(due);
        expectProblem(
          await publish(),
          409,
          'lab-open',
          'LAB_OPEN',
          `/v1/labs/${labId}/publish`
        );
      }
      await setDue(inHours(-1));
      expect((await publish()).status).toBe(200);
    });

    it('DL-11: 200 once a TA closed the lab early', async () => {
      await setDue(inHours(48));
      await close();
      expect((await publish()).status).toBe(200);
    });
  });
});
