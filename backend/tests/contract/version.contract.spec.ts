import { afterEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import app from '../../src/app';

describe('GET /version', () => {
  const originalSha = process.env.APP_COMMIT_SHA;

  afterEach(() => {
    if (originalSha === undefined) {
      delete process.env.APP_COMMIT_SHA;
    } else {
      process.env.APP_COMMIT_SHA = originalSha;
    }
  });

  it('returns the configured APP_COMMIT_SHA', async () => {
    const sha = 'a6e11b00f465f4ea3a8a7f454a419ed7bc19e22b';
    process.env.APP_COMMIT_SHA = sha;

    const res = await request(app).get('/version');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.body).toEqual({
      status: 'ok',
      service: 'leetkob-backend',
      commit: sha
    });
  });

  it('falls back to "dev" when APP_COMMIT_SHA is unset or empty', async () => {
    delete process.env.APP_COMMIT_SHA;
    const unsetRes = await request(app).get('/version');
    expect(unsetRes.status).toBe(200);
    expect(unsetRes.body).toEqual({
      status: 'ok',
      service: 'leetkob-backend',
      commit: 'dev'
    });

    process.env.APP_COMMIT_SHA = '';
    const emptyRes = await request(app).get('/version');
    expect(emptyRes.status).toBe(200);
    expect(emptyRes.body.commit).toBe('dev');
  });
});
