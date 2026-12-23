import {
  describe,
  it,
  expect,
  beforeAll,
  beforeEach,
  afterAll,
  afterEach,
  vi
} from 'vitest';
import request from 'supertest';
import app from '../../src/app';
import { prisma } from '../../src/utils/prisma';
import { SEED_DATA } from '../../prisma/seed';
import { TEST_TOKENS } from '../helpers/test-tokens';
import { resetTestDatabase, disconnectTestDatabase } from '../helpers/test-db';
import { expectProblem } from '../helpers/problem';
import { passDeadline } from '../helpers/labs';

describe('POST /v1/labs/:labId/publish Contract Tests', () => {
  beforeAll(async () => {
    await resetTestDatabase();
  });

  beforeEach(async () => {
    // Reset fixtures before each test for total test isolation
    await resetTestDatabase();
    // Publish waits for the deadline (pa5-interfaces.md 11); DL-* tests cover open labs.
    await passDeadline();
  });

  afterAll(async () => {
    await disconnectTestDatabase();
  });

  // --------------------------------------------------------------------------
  // CT-01: Happy Path — TA Publishes Completed Lab
  // --------------------------------------------------------------------------
  it('CT-01: TA of assigned class publishes lab with zero pending reviews -> 200 OK', async () => {
    const labId = SEED_DATA.labs.ready.id;

    const res = await request(app)
      .post(`/v1/labs/${labId}/publish`)
      .set('Authorization', `Bearer ${TEST_TOKENS.TA_CLASS_A}`);

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.headers['idempotent-replayed']).toBeUndefined();

    expect(res.body).toEqual({
      labId,
      status: 'PUBLISHED',
      publishedAt: expect.any(String)
    });

    // Check DB state
    const labInDb = await prisma.lab.findUnique({ where: { id: labId } });
    expect(labInDb?.status).toBe('PUBLISHED');
    expect(labInDb?.publishedAt).not.toBeNull();
    expect(labInDb?.publishedAt?.toISOString()).toBe(res.body.publishedAt);
  });

  // --------------------------------------------------------------------------
  // CT-02: Admin Publishes Completed Lab
  // --------------------------------------------------------------------------
  it('CT-02: Admin publishes lab with zero pending reviews -> 200 OK', async () => {
    const labId = SEED_DATA.labs.adminReady.id;

    const res = await request(app)
      .post(`/v1/labs/${labId}/publish`)
      .set('Authorization', `Bearer ${TEST_TOKENS.ADMIN}`);

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('PUBLISHED');
    expect(res.body.publishedAt).toBeDefined();

    const labInDb = await prisma.lab.findUnique({ where: { id: labId } });
    expect(labInDb?.status).toBe('PUBLISHED');
  });

  // --------------------------------------------------------------------------
  // CT-03: Missing Authorization Header
  // --------------------------------------------------------------------------
  it('CT-03: Missing Authorization header -> 401 Unauthorized Problem Details', async () => {
    const labId = SEED_DATA.labs.ready.id;

    const res = await request(app).post(`/v1/labs/${labId}/publish`);

    expect(res.status).toBe(401);
    expect(res.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(res.body).toMatchObject({
      type: 'https://leetkob.example/problems/unauthorized',
      title: 'Unauthorized',
      status: 401,
      code: 'UNAUTHORIZED',
      instance: `/v1/labs/${labId}/publish`
    });
  });

  // --------------------------------------------------------------------------
  // CT-04: Malformed or Invalid Bearer Token
  // --------------------------------------------------------------------------
  it('CT-04: Malformed or invalid Bearer token -> 401 Unauthorized Problem Details', async () => {
    const labId = SEED_DATA.labs.ready.id;

    const res = await request(app)
      .post(`/v1/labs/${labId}/publish`)
      .set('Authorization', `Bearer ${TEST_TOKENS.INVALID}`);

    expect(res.status).toBe(401);
    expect(res.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(res.body.code).toBe('UNAUTHORIZED');
    expect(res.body.type).toBe('https://leetkob.example/problems/unauthorized');
  });

  // --------------------------------------------------------------------------
  // CT-05: Student Role Calling Publish
  // --------------------------------------------------------------------------
  it('CT-05: Authenticated student attempts to publish -> 403 Forbidden', async () => {
    const labId = SEED_DATA.labs.ready.id;

    const res = await request(app)
      .post(`/v1/labs/${labId}/publish`)
      .set('Authorization', `Bearer ${TEST_TOKENS.STUDENT}`);

    expect(res.status).toBe(403);
    expect(res.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(res.body).toMatchObject({
      type: 'https://leetkob.example/problems/forbidden',
      title: 'Forbidden',
      status: 403,
      code: 'FORBIDDEN',
      instance: `/v1/labs/${labId}/publish`
    });

    // Verify DB untouched
    const labInDb = await prisma.lab.findUnique({ where: { id: labId } });
    expect(labInDb?.status).toBe('DRAFT');
  });

  // --------------------------------------------------------------------------
  // CT-06: Ownership Rule — TA of Class B Calling Lab of Class A
  // --------------------------------------------------------------------------
  it('CT-06: TA of Class B attempts to publish lab of Class A -> 403 Forbidden', async () => {
    const labId = SEED_DATA.labs.ready.id; // Belongs to Class A

    const res = await request(app)
      .post(`/v1/labs/${labId}/publish`)
      .set('Authorization', `Bearer ${TEST_TOKENS.TA_CLASS_B}`);

    expect(res.status).toBe(403);
    expect(res.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(res.body.code).toBe('FORBIDDEN');

    const labInDb = await prisma.lab.findUnique({ where: { id: labId } });
    expect(labInDb?.status).toBe('DRAFT');
  });

  // --------------------------------------------------------------------------
  // CT-07: Valid UUID but Lab Does Not Exist
  // --------------------------------------------------------------------------
  it('CT-07: Valid UUID v4 but lab does not exist -> 404 Lab Not Found', async () => {
    // Must be a canonical UUID v4 (contract section 1): version nibble 4, variant nibble 8.
    const nonExistentLabId = 'a0000000-0000-4000-8000-000000000000';

    const res = await request(app)
      .post(`/v1/labs/${nonExistentLabId}/publish`)
      .set('Authorization', `Bearer ${TEST_TOKENS.TA_CLASS_A}`);

    expect(res.status).toBe(404);
    expect(res.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(res.body).toMatchObject({
      type: 'https://leetkob.example/problems/not-found',
      title: 'Lab not found',
      status: 404,
      code: 'LAB_NOT_FOUND',
      instance: `/v1/labs/${nonExistentLabId}/publish`
    });
  });

  // --------------------------------------------------------------------------
  // CT-08: Required Review Pending — Violation or Unsure Verdicts
  // --------------------------------------------------------------------------
  it('CT-08: Lab has pending violation reviews -> 409 Reviews Pending', async () => {
    const labId = SEED_DATA.labs.pendingViolation.id;

    const res = await request(app)
      .post(`/v1/labs/${labId}/publish`)
      .set('Authorization', `Bearer ${TEST_TOKENS.TA_CLASS_A}`);

    expect(res.status).toBe(409);
    expect(res.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(res.body).toMatchObject({
      type: 'https://leetkob.example/problems/reviews-pending',
      title: 'Required reviews are pending',
      status: 409,
      code: 'REVIEWS_PENDING',
      instance: `/v1/labs/${labId}/publish`
    });

    const labInDb = await prisma.lab.findUnique({ where: { id: labId } });
    expect(labInDb?.status).toBe('DRAFT');
    expect(labInDb?.publishedAt).toBeNull();
  });

  // Adds one judged submission with a single verdict to a seeded lab, on that lab's F1 constraint.
  async function addVerdict(
    labId: string,
    verdict: 'PASS' | 'UNSURE',
    isSampled: boolean
  ): Promise<void> {
    const constraint = await prisma.constraint.findFirstOrThrow({ where: { labId } });
    await prisma.submission.create({
      data: {
        labId,
        studentId: SEED_DATA.users.reviewedStudent.id,
        code: 'int main() { return 0; }\n',
        status: 'JUDGED',
        result: 'ACCEPTED',
        testsPassed: 1,
        testsTotal: 1,
        judgedAt: new Date(),
        verdicts: {
          create: {
            constraintId: constraint.id,
            verdict,
            source: 'MODEL',
            isSampled,
            isReviewed: false
          }
        }
      }
    });
  }

  // --------------------------------------------------------------------------
  // CT-08b: Required Review Pending — an unreviewed UNSURE (brief section 3, FAQ-09)
  // --------------------------------------------------------------------------
  it('CT-08b: Lab has one unreviewed unsure verdict -> 409 Reviews Pending', async () => {
    const labId = SEED_DATA.labs.ready.id;
    await addVerdict(labId, 'UNSURE', false);

    const res = await request(app)
      .post(`/v1/labs/${labId}/publish`)
      .set('Authorization', `Bearer ${TEST_TOKENS.TA_CLASS_A}`);

    expect(res.status).toBe(409);
    expect(res.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(res.body).toMatchObject({ code: 'REVIEWS_PENDING', status: 409 });

    const labInDb = await prisma.lab.findUnique({ where: { id: labId } });
    expect(labInDb?.status).toBe('DRAFT');
    expect(labInDb?.publishedAt).toBeNull();
  });

  // --------------------------------------------------------------------------
  // CT-08c: An unsampled, unreviewed PASS is not in the review queue and does not block
  // --------------------------------------------------------------------------
  it('CT-08c: An unreviewed PASS outside the 10% sample does not block publish -> 200', async () => {
    const labId = SEED_DATA.labs.ready.id;
    await addVerdict(labId, 'PASS', false);

    const res = await request(app)
      .post(`/v1/labs/${labId}/publish`)
      .set('Authorization', `Bearer ${TEST_TOKENS.TA_CLASS_A}`);

    expect(res.status).toBe(200);
    const labInDb = await prisma.lab.findUnique({ where: { id: labId } });
    expect(labInDb?.status).toBe('PUBLISHED');
  });

  // --------------------------------------------------------------------------
  // CT-09: Required Review Pending — 10% Sampled Pass Verdict
  // --------------------------------------------------------------------------
  it('CT-09: Lab has pending sampled pass review -> 409 Reviews Pending', async () => {
    const labId = SEED_DATA.labs.pendingSampledPass.id;

    const res = await request(app)
      .post(`/v1/labs/${labId}/publish`)
      .set('Authorization', `Bearer ${TEST_TOKENS.TA_CLASS_A}`);

    expect(res.status).toBe(409);
    expect(res.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(res.body.code).toBe('REVIEWS_PENDING');

    const labInDb = await prisma.lab.findUnique({ where: { id: labId } });
    expect(labInDb?.status).toBe('DRAFT');
  });

  // --------------------------------------------------------------------------
  // CT-10: Invalid labId Format (Not a Canonical UUID)
  // --------------------------------------------------------------------------
  it('CT-10: labId parameter is not a canonical UUID v4 string -> 400 Bad Request', async () => {
    const res = await request(app)
      .post('/v1/labs/not-a-valid-uuid/publish')
      .set('Authorization', `Bearer ${TEST_TOKENS.TA_CLASS_A}`);

    expect(res.status).toBe(400);
    expect(res.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(res.body).toMatchObject({
      type: 'https://leetkob.example/problems/invalid-request',
      title: 'Invalid request',
      status: 400,
      code: 'INVALID_REQUEST',
      errors: expect.arrayContaining([expect.objectContaining({ parameter: 'labId' })])
    });
  });

  // --------------------------------------------------------------------------
  // CT-10b: A well-formed UUID of another version is not a UUID v4 (contract section 1)
  // --------------------------------------------------------------------------
  it('CT-10b: labId is a UUID v1, not v4 -> 400 Bad Request', async () => {
    const res = await request(app)
      .post('/v1/labs/550e8400-e29b-11d4-a716-446655440000/publish')
      .set('Authorization', `Bearer ${TEST_TOKENS.TA_CLASS_A}`);

    expect(res.status).toBe(400);
    expect(res.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(res.body.code).toBe('INVALID_REQUEST');
  });

  // --------------------------------------------------------------------------
  // CT-11: Idempotency — Re-calling Publish on Already Published Lab
  // --------------------------------------------------------------------------
  it('CT-11: Re-calling publish on already PUBLISHED lab -> 200 with Idempotent-Replayed: true', async () => {
    const labId = SEED_DATA.labs.alreadyPublished.id;
    const initialTimestamp = '2026-11-08T06:00:00.000Z';

    const res = await request(app)
      .post(`/v1/labs/${labId}/publish`)
      .set('Authorization', `Bearer ${TEST_TOKENS.TA_CLASS_A}`);

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.headers['idempotent-replayed']).toBe('true');
    expect(res.body).toEqual({
      labId,
      status: 'PUBLISHED',
      publishedAt: initialTimestamp
    });

    const labInDb = await prisma.lab.findUnique({ where: { id: labId } });
    expect(labInDb?.publishedAt?.toISOString()).toBe(initialTimestamp);
  });

  // --------------------------------------------------------------------------
  // CT-12: Concurrent Publish Requests
  // --------------------------------------------------------------------------
  it('CT-12: Two concurrent publish requests on ready lab -> Consistent state & identical timestamp', async () => {
    const labId = SEED_DATA.labs.concurrent.id;

    const [res1, res2] = await Promise.all([
      request(app)
        .post(`/v1/labs/${labId}/publish`)
        .set('Authorization', `Bearer ${TEST_TOKENS.TA_CLASS_A}`),
      request(app)
        .post(`/v1/labs/${labId}/publish`)
        .set('Authorization', `Bearer ${TEST_TOKENS.TA_CLASS_A}`)
    ]);

    expect(res1.status).toBe(200);
    expect(res2.status).toBe(200);
    expect(res1.body.publishedAt).toBe(res2.body.publishedAt);

    // Exactly one request performed the transition; the other got the stored receipt.
    const replays = [res1, res2].filter(
      (r) => r.headers['idempotent-replayed'] === 'true'
    );
    expect(replays).toHaveLength(1);

    const labInDb = await prisma.lab.findUnique({ where: { id: labId } });
    expect(labInDb?.status).toBe('PUBLISHED');
    expect(labInDb?.publishedAt?.toISOString()).toBe(res1.body.publishedAt);
  });

  // --------------------------------------------------------------------------
  // CT-13: Security Precedes Idempotency on Already Published Lab
  // --------------------------------------------------------------------------
  it('CT-13: Student calling already published lab -> 403 Forbidden', async () => {
    const labId = SEED_DATA.labs.alreadyPublished.id;

    const res = await request(app)
      .post(`/v1/labs/${labId}/publish`)
      .set('Authorization', `Bearer ${TEST_TOKENS.STUDENT}`);

    expect(res.status).toBe(403);
    expect(res.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(res.body.code).toBe('FORBIDDEN');
  });

  // --------------------------------------------------------------------------
  // CT-13b: Ownership is enforced on replay too (contract section 4.1, Idempotency)
  // --------------------------------------------------------------------------
  it('CT-13b: TA of another class calling an already published lab -> 403 Forbidden', async () => {
    const labId = SEED_DATA.labs.alreadyPublished.id; // Belongs to Class A

    const res = await request(app)
      .post(`/v1/labs/${labId}/publish`)
      .set('Authorization', `Bearer ${TEST_TOKENS.TA_CLASS_B}`);

    expect(res.status).toBe(403);
    expect(res.headers['content-type']).toMatch(/application\/problem\+json/);
    expect(res.headers['idempotent-replayed']).toBeUndefined();
    expect(res.body.code).toBe('FORBIDDEN');
    // The stored receipt must not leak to a caller who may not publish this lab.
    expect(res.body.publishedAt).toBeUndefined();
  });

  // --------------------------------------------------------------------------
  // CT-15: Unhandled server error -> 500 problem details without internals
  // --------------------------------------------------------------------------
  describe('CT-15: internal error', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('returns 500 INTERNAL_ERROR and never leaks the underlying error', async () => {
      const labId = SEED_DATA.labs.ready.id;
      // The ready lab passes every check, so the failure hits the publishing transaction.
      vi.spyOn(prisma, '$transaction').mockRejectedValueOnce(
        new Error('connection to server at "10.0.0.5" failed: relation "labs" error')
      );

      const res = await request(app)
        .post(`/v1/labs/${labId}/publish`)
        .set('Authorization', `Bearer ${TEST_TOKENS.TA_CLASS_A}`);

      expect(res.status).toBe(500);
      expect(res.headers['content-type']).toMatch(/application\/problem\+json/);
      expect(res.body).toMatchObject({
        type: 'https://leetkob.example/problems/internal',
        title: 'Internal server error',
        status: 500,
        code: 'INTERNAL_ERROR',
        instance: `/v1/labs/${labId}/publish`
      });
      expect(JSON.stringify(res.body)).not.toMatch(/10\.0\.0\.5|relation|connection/);

      // The failure happened before any write: the lab stays unpublished.
      const labInDb = await prisma.lab.findUnique({ where: { id: labId } });
      expect(labInDb?.status).toBe('DRAFT');
    });
  });

  // --------------------------------------------------------------------------
  // CT-14: Extensibility — Non-empty Unexpected Body is Safely Ignored
  // --------------------------------------------------------------------------
  it('CT-14: Client sends non-empty unexpected JSON body -> 200 OK, body safely ignored', async () => {
    const labId = SEED_DATA.labs.ready.id;

    const res = await request(app)
      .post(`/v1/labs/${labId}/publish`)
      .set('Authorization', `Bearer ${TEST_TOKENS.TA_CLASS_A}`)
      .set('Content-Type', 'application/json')
      .send({ unexpectedField: 'maliciousOrExtraValue', status: 'TAMPERED' });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('PUBLISHED');
  });

  // --------------------------------------------------------------------------
  // CT-16: Malformed Body is Ignored, Never a Server Error (contract 4.1 Request)
  // --------------------------------------------------------------------------
  it('CT-16: Malformed JSON body is ignored -> 200 OK, not a 5xx', async () => {
    const labId = SEED_DATA.labs.ready.id;

    const res = await request(app)
      .post(`/v1/labs/${labId}/publish`)
      .set('Authorization', `Bearer ${TEST_TOKENS.TA_CLASS_A}`)
      .set('Content-Type', 'application/json')
      .send('{this is not json');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      labId,
      status: 'PUBLISHED',
      publishedAt: expect.any(String)
    });
  });

  // --------------------------------------------------------------------------
  // CT-17: Unknown /v1 Route -> 404 route-not-found Problem Details (contract 2)
  // --------------------------------------------------------------------------
  describe('CT-17: unknown /v1 route', () => {
    const labId = SEED_DATA.labs.ready.id;
    const cases: Array<[string, 'get' | 'post', string]> = [
      ['unknown path', 'post', '/v1/nope'],
      ['wrong method on the publish path', 'get', `/v1/labs/${labId}/publish`]
    ];

    it.each(cases)('%s -> 404 problem+json', async (_name, method, path) => {
      const res = await request(app)[method](path);

      expect(res.status).toBe(404);
      expect(res.headers['content-type']).toMatch(/application\/problem\+json/);
      expect(res.body).toMatchObject({
        type: 'https://leetkob.example/problems/route-not-found',
        title: 'Route not found',
        status: 404,
        code: 'ROUTE_NOT_FOUND',
        instance: path
      });
    });
  });

  // --------------------------------------------------------------------------
  // CT-18..CT-21: Wait for Queue Before Publish (pa5-interfaces.md section 4)
  // --------------------------------------------------------------------------
  describe('CT-18..CT-21: wait for queue before publish', () => {
    it('CT-18: QUEUED submission blocks publish -> 409 SUBMISSIONS_PENDING', async () => {
      const labId = SEED_DATA.labs.ready.id;
      await prisma.submission.create({
        data: {
          labId,
          studentId: SEED_DATA.users.student.id,
          code: 'int main() { return 0; }',
          status: 'QUEUED'
        }
      });

      const res = await request(app)
        .post(`/v1/labs/${labId}/publish`)
        .set('Authorization', `Bearer ${TEST_TOKENS.TA_CLASS_A}`);

      expectProblem(
        res,
        409,
        'submissions-pending',
        'SUBMISSIONS_PENDING',
        `/v1/labs/${labId}/publish`
      );
      const lab = await prisma.lab.findUnique({ where: { id: labId } });
      expect(lab?.status).toBe('DRAFT');
    });

    it('CT-19: RUNNING submission blocks publish ahead of REVIEWS_PENDING', async () => {
      const labId = SEED_DATA.labs.pendingViolation.id;
      await prisma.submission.create({
        data: {
          labId,
          studentId: SEED_DATA.users.student.id,
          code: 'int main() { return 0; }',
          status: 'RUNNING',
          lockedAt: new Date()
        }
      });

      const res = await request(app)
        .post(`/v1/labs/${labId}/publish`)
        .set('Authorization', `Bearer ${TEST_TOKENS.TA_CLASS_A}`);

      expectProblem(
        res,
        409,
        'submissions-pending',
        'SUBMISSIONS_PENDING',
        `/v1/labs/${labId}/publish`
      );
    });

    it('CT-20: FAILED submission does not block publish -> 200 OK', async () => {
      const labId = SEED_DATA.labs.ready.id;
      await prisma.submission.create({
        data: {
          labId,
          studentId: SEED_DATA.users.student.id,
          code: 'int main() { return 0; }',
          status: 'FAILED',
          attempts: 3
        }
      });

      const res = await request(app)
        .post(`/v1/labs/${labId}/publish`)
        .set('Authorization', `Bearer ${TEST_TOKENS.TA_CLASS_A}`);

      expect(res.status).toBe(200);
      expect(res.body.status).toBe('PUBLISHED');
    });

    it('CT-21: concurrent submit and publish never leaves a QUEUED submission in a PUBLISHED lab', async () => {
      const labId = SEED_DATA.labs.ready.id;

      // Open when the submission is sent; the TA closes and publishes at the same moment.
      await prisma.lab.update({ where: { id: labId }, data: { dueAt: null } });
      const asTa = (action: 'close' | 'publish') =>
        request(app)
          .post(`/v1/labs/${labId}/${action}`)
          .set('Authorization', `Bearer ${TEST_TOKENS.TA_CLASS_A}`);

      const [pubRes, subRes] = await Promise.all([
        asTa('close').then(() => asTa('publish')),
        request(app)
          .post(`/v1/labs/${labId}/submissions`)
          .set('Authorization', `Bearer ${TEST_TOKENS.STUDENT}`)
          .send({ code: 'int main() { return 0; }\n' })
      ]);

      const lab = await prisma.lab.findUniqueOrThrow({ where: { id: labId } });
      const queuedCount = await prisma.submission.count({
        where: { labId, status: { in: ['QUEUED', 'RUNNING'] } }
      });

      if (pubRes.status === 200) {
        expect(lab.status).toBe('PUBLISHED');
        expect(queuedCount).toBe(0);
        const [slug, code] =
          subRes.body.code === 'LAB_CLOSED'
            ? ['lab-closed', 'LAB_CLOSED']
            : ['lab-published', 'LAB_PUBLISHED'];
        expectProblem(subRes, 409, slug, code, `/v1/labs/${labId}/submissions`);
      } else {
        expect(lab.status).toBe('DRAFT');
        expect(subRes.status).toBe(202);
        expect(queuedCount).toBe(1);
        expectProblem(
          pubRes,
          409,
          'submissions-pending',
          'SUBMISSIONS_PENDING',
          `/v1/labs/${labId}/publish`
        );
      }
    });
  });
});
