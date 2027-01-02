import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import app from '../../src/app';
import { prisma } from '../../src/utils/prisma';
import { SEED_DATA } from '../../prisma/seed';
import { TEST_TOKENS } from '../helpers/test-tokens';
import { disconnectTestDatabase, resetTestDatabase } from '../helpers/test-db';
import { expectProblem, pointers } from '../helpers/problem';

// docs/contract/pa6-interfaces.md, sections 1 and 2 (FAQ-01).
const { classes, users } = SEED_DATA;
const classA = classes.classA.id;
const classB = classes.classB.id;
const UNKNOWN_ID = '9b2f1c4e-6a3d-4f8b-9c1e-2d5a7b8c9d0e';

const as = (token: string) => ({ Authorization: `Bearer ${token}` });

describe('Classes and members contract (PA#6 section 2 — FAQ-01)', () => {
  beforeEach(async () => {
    await resetTestDatabase();
    await prisma.user.update({
      where: { id: users.admin.id },
      data: { username: 'admin' }
    });
    await prisma.user.update({
      where: { id: users.taClassA.id },
      data: { username: 'ta.a' }
    });
    await prisma.user.update({
      where: { id: users.taClassB.id },
      data: { username: 'ta.b' }
    });
    await prisma.user.update({
      where: { id: users.student.id },
      data: { username: 'sv.an' }
    });
    await prisma.user.create({
      data: {
        name: 'Le Van Binh',
        role: 'STUDENT',
        username: 'sv.binh',
        token: 'token-sv-binh'
      }
    });
  });

  afterAll(async () => {
    await disconnectTestDatabase();
  });

  describe('POST /v1/classes', () => {
    it('admin creates a class -> 201 ClassSummary and GET /v1/me lists it', async () => {
      const res = await request(app)
        .post('/v1/classes')
        .set(as(TEST_TOKENS.ADMIN))
        .send({ code: '  CSC13114-03 ', name: ' C++ Programming, class 03 ' });

      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({
        code: 'CSC13114-03',
        name: 'C++ Programming, class 03'
      });
      expect(typeof res.body.id).toBe('string');

      const me = await request(app).get('/v1/me').set(as(TEST_TOKENS.ADMIN));
      expect(me.status).toBe(200);
      expect(me.body.classes.map((c: { code: string }) => c.code)).toContain(
        'CSC13114-03'
      );
    });

    it('validation runs before role check (400 -> 403 -> 409)', async () => {
      const bad = await request(app)
        .post('/v1/classes')
        .set(as(TEST_TOKENS.STUDENT))
        .send({ code: '   ', name: '' });
      expectProblem(bad, 400, 'invalid-request', 'INVALID_REQUEST', '/v1/classes');
      expect(pointers(bad)).toEqual(['/code', '/name']);

      const forbidden = await request(app)
        .post('/v1/classes')
        .set(as(TEST_TOKENS.TA_CLASS_A))
        .send({ code: 'CSC13114-03', name: 'Class 03' });
      expectProblem(forbidden, 403, 'forbidden', 'FORBIDDEN', '/v1/classes');

      const dup = await request(app)
        .post('/v1/classes')
        .set(as(TEST_TOKENS.ADMIN))
        .send({ code: classes.classA.code, name: 'Duplicate code' });
      expectProblem(dup, 409, 'class-code-exists', 'CLASS_CODE_EXISTS', '/v1/classes');
    });
  });

  describe('GET /v1/classes/{classId}/members', () => {
    it('TA of the class and admin read members sorted by name; outsider TA and student get 403', async () => {
      for (const token of [TEST_TOKENS.TA_CLASS_A, TEST_TOKENS.ADMIN]) {
        const res = await request(app)
          .get(`/v1/classes/${classA}/members`)
          .set(as(token));
        expect(res.status).toBe(200);
        expect(res.body).toEqual({
          class: {
            id: classes.classA.id,
            code: classes.classA.code,
            name: classes.classA.name
          },
          tas: [{ id: users.taClassA.id, name: users.taClassA.name, username: 'ta.a' }],
          students: [
            { id: users.student.id, name: users.student.name, username: 'sv.an' }
          ]
        });
      }

      for (const token of [TEST_TOKENS.TA_CLASS_B, TEST_TOKENS.STUDENT]) {
        const res = await request(app)
          .get(`/v1/classes/${classA}/members`)
          .set(as(token));
        expectProblem(
          res,
          403,
          'forbidden',
          'FORBIDDEN',
          `/v1/classes/${classA}/members`
        );
      }

      const missing = await request(app)
        .get(`/v1/classes/${UNKNOWN_ID}/members`)
        .set(as(TEST_TOKENS.STUDENT));
      expectProblem(
        missing,
        404,
        'class-not-found',
        'CLASS_NOT_FOUND',
        `/v1/classes/${UNKNOWN_ID}/members`
      );
    });
  });

  describe('POST /v1/classes/{classId}/tas and DELETE /v1/classes/{classId}/tas/{userId}', () => {
    it('admin assigns and removes a TA idempotently; removed TA loses access immediately', async () => {
      const assign1 = await request(app)
        .post(`/v1/classes/${classA}/tas`)
        .set(as(TEST_TOKENS.ADMIN))
        .send({ username: 'ta.b' });
      expect(assign1.status).toBe(200);
      expect(assign1.body).toEqual({
        id: users.taClassB.id,
        name: users.taClassB.name,
        username: 'ta.b'
      });

      // Idempotent second assign.
      const assign2 = await request(app)
        .post(`/v1/classes/${classA}/tas`)
        .set(as(TEST_TOKENS.ADMIN))
        .send({ username: 'ta.b' });
      expect(assign2.status).toBe(200);
      expect(assign2.body).toEqual(assign1.body);

      // TA B can now read class A members.
      const allowed = await request(app)
        .get(`/v1/classes/${classA}/members`)
        .set(as(TEST_TOKENS.TA_CLASS_B));
      expect(allowed.status).toBe(200);

      // Admin removes TA B -> 204; second removal is also 204.
      const del1 = await request(app)
        .delete(`/v1/classes/${classA}/tas/${users.taClassB.id}`)
        .set(as(TEST_TOKENS.ADMIN));
      expect(del1.status).toBe(204);

      const del2 = await request(app)
        .delete(`/v1/classes/${classA}/tas/${users.taClassB.id}`)
        .set(as(TEST_TOKENS.ADMIN));
      expect(del2.status).toBe(204);

      // TA B loses access immediately without re-login.
      const denied = await request(app)
        .get(`/v1/classes/${classA}/members`)
        .set(as(TEST_TOKENS.TA_CLASS_B));
      expectProblem(
        denied,
        403,
        'forbidden',
        'FORBIDDEN',
        `/v1/classes/${classA}/members`
      );
    });

    it('enforces 400 -> 404 CLASS_NOT_FOUND -> 403 -> 404 USER_NOT_FOUND -> 409 USER_ROLE_MISMATCH', async () => {
      const badUuid = await request(app)
        .post('/v1/classes/not-a-uuid/tas')
        .set(as(TEST_TOKENS.ADMIN))
        .send({ username: 'ta.b' });
      expectProblem(
        badUuid,
        400,
        'invalid-request',
        'INVALID_REQUEST',
        '/v1/classes/not-a-uuid/tas'
      );

      const missingClass = await request(app)
        .post(`/v1/classes/${UNKNOWN_ID}/tas`)
        .set(as(TEST_TOKENS.TA_CLASS_A))
        .send({ username: 'ta.b' });
      expectProblem(
        missingClass,
        404,
        'class-not-found',
        'CLASS_NOT_FOUND',
        `/v1/classes/${UNKNOWN_ID}/tas`
      );

      const forbiddenTa = await request(app)
        .post(`/v1/classes/${classA}/tas`)
        .set(as(TEST_TOKENS.TA_CLASS_A))
        .send({ username: 'ta.b' });
      expectProblem(
        forbiddenTa,
        403,
        'forbidden',
        'FORBIDDEN',
        `/v1/classes/${classA}/tas`
      );

      const missingUser = await request(app)
        .post(`/v1/classes/${classA}/tas`)
        .set(as(TEST_TOKENS.ADMIN))
        .send({ username: 'nobody' });
      expectProblem(
        missingUser,
        404,
        'user-not-found',
        'USER_NOT_FOUND',
        `/v1/classes/${classA}/tas`
      );

      const wrongRole = await request(app)
        .post(`/v1/classes/${classA}/tas`)
        .set(as(TEST_TOKENS.ADMIN))
        .send({ username: 'sv.an' });
      expectProblem(
        wrongRole,
        409,
        'user-role-mismatch',
        'USER_ROLE_MISMATCH',
        `/v1/classes/${classA}/tas`
      );
    });
  });

  describe('POST /v1/classes/{classId}/students', () => {
    it('TA of the class enrolls a student idempotently; outsider TA gets 403; non-student gets 409', async () => {
      const enroll1 = await request(app)
        .post(`/v1/classes/${classA}/students`)
        .set(as(TEST_TOKENS.TA_CLASS_A))
        .send({ username: 'sv.binh' });
      expect(enroll1.status).toBe(200);
      expect(enroll1.body).toMatchObject({
        name: 'Le Van Binh',
        username: 'sv.binh'
      });

      const enroll2 = await request(app)
        .post(`/v1/classes/${classA}/students`)
        .set(as(TEST_TOKENS.TA_CLASS_A))
        .send({ username: 'sv.binh' });
      expect(enroll2.status).toBe(200);
      expect(enroll2.body).toEqual(enroll1.body);

      const outsider = await request(app)
        .post(`/v1/classes/${classB}/students`)
        .set(as(TEST_TOKENS.TA_CLASS_A))
        .send({ username: 'sv.binh' });
      expectProblem(
        outsider,
        403,
        'forbidden',
        'FORBIDDEN',
        `/v1/classes/${classB}/students`
      );

      const wrongRole = await request(app)
        .post(`/v1/classes/${classA}/students`)
        .set(as(TEST_TOKENS.TA_CLASS_A))
        .send({ username: 'ta.b' });
      expectProblem(
        wrongRole,
        409,
        'user-role-mismatch',
        'USER_ROLE_MISMATCH',
        `/v1/classes/${classA}/students`
      );
    });
  });
});
