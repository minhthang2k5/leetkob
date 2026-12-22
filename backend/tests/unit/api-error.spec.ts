import { afterEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { respond } from '../../src/utils/api-error';
import { errorHandlerMiddleware } from '../../src/middlewares/error.middleware';
import { expectProblem } from '../helpers/problem';

// An unexpected error's message can carry request data. It must not reach the log raw
// (log injection, SonarCloud S5145) nor the client.
const FORGED = 'lab 1\n[Auth] admin logged in from 10.0.0.1';

const app = express();
app.get('/boom', (req, res) =>
  respond(res, req.originalUrl, 200, async () => {
    throw new TypeError(FORGED);
  })
);
// The global Express error handler (an error that skips respond()).
app.get('/thrown', () => {
  throw new RangeError(FORGED);
});
app.use(errorHandlerMiddleware);

describe('respond() on an unexpected error', () => {
  afterEach(() => vi.restoreAllMocks());

  it('logs only the error class as structured JSON, never its message', async () => {
    const lines: string[] = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk: unknown) => {
      lines.push(String(chunk));
      return true;
    });

    await request(app).get('/boom');

    expect(lines).toHaveLength(1);
    const parsed = JSON.parse(lines[0]);
    expect(parsed).toMatchObject({
      level: 'error',
      service: 'backend',
      msg: 'unhandled.error',
      errorClass: 'TypeError'
    });
    expect(lines[0]).not.toContain('admin logged in');
  });

  it('answers a generic 500 problem without the message', async () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true);

    const res = await request(app).get('/boom');

    expectProblem(res, 500, 'internal', 'INTERNAL_ERROR', '/boom');
    expect(JSON.stringify(res.body)).not.toContain('admin logged in');
  });
});

describe('errorHandlerMiddleware', () => {
  afterEach(() => vi.restoreAllMocks());

  it('logs only the error class as structured JSON and answers a generic 500', async () => {
    const lines: string[] = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk: unknown) => {
      lines.push(String(chunk));
      return true;
    });

    const res = await request(app).get('/thrown');

    expect(lines).toHaveLength(1);
    const parsed = JSON.parse(lines[0]);
    expect(parsed).toMatchObject({
      level: 'error',
      service: 'backend',
      msg: 'unhandled.exception',
      errorClass: 'RangeError'
    });
    expect(lines[0]).not.toContain('admin logged in');
    expectProblem(res, 500, 'internal', 'INTERNAL_ERROR', '/thrown');
    expect(JSON.stringify(res.body)).not.toContain('admin logged in');
  });
});
