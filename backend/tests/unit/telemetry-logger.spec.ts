import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { context, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor
} from '@opentelemetry/sdk-trace-base';
import type { Request, Response } from 'express';
import { isTelemetryEnabled } from '../../src/telemetry';
import { formatJsonLog } from '../../src/utils/logger';
import { createRequestLogMiddleware } from '../../src/middlewares/request-log.middleware';

describe('Backend telemetry & JSON request logging (A3 — contract 7.1, 7.2, 7.4, 7.5)', () => {
  const spanExporter = new InMemorySpanExporter();
  const contextManager = new AsyncLocalStorageContextManager();
  const tracerProvider = new BasicTracerProvider({
    spanProcessors: [new SimpleSpanProcessor(spanExporter)]
  });

  beforeAll(() => {
    contextManager.enable();
    context.setGlobalContextManager(contextManager);
    trace.setGlobalTracerProvider(tracerProvider);
  });

  afterAll(async () => {
    await tracerProvider.shutdown();
    trace.disable();
    context.disable();
  });

  it('keeps telemetry off when OTEL_EXPORTER_OTLP_ENDPOINT is unset or blank', () => {
    expect(isTelemetryEnabled({})).toBe(false);
    expect(isTelemetryEnabled({ OTEL_EXPORTER_OTLP_ENDPOINT: '   ' })).toBe(false);
    expect(
      isTelemetryEnabled({
        OTEL_EXPORTER_OTLP_ENDPOINT: 'https://otlp-gateway.example/otlp'
      })
    ).toBe(true);
  });

  it('formats structured JSON log with ISO UTC time, service, submissionId and active traceId', () => {
    const tracer = trace.getTracer('test');
    const fixedDate = new Date('2026-12-20T14:00:00.000Z');

    tracer.startActiveSpan('test.parent', (span) => {
      const record = formatJsonLog(
        'backend',
        'info',
        'http.request',
        {
          submissionId: '11111111-1111-4111-8111-111111111111',
          method: 'POST',
          route: '/v1/labs/:labId/submissions',
          statusCode: 202
        },
        fixedDate
      );

      expect(record).toMatchObject({
        time: '2026-12-20T14:00:00.000Z',
        level: 'info',
        service: 'backend',
        msg: 'http.request',
        submissionId: '11111111-1111-4111-8111-111111111111',
        traceId: span.spanContext().traceId
      });
      span.end();
    });
  });

  it('captures submissionId on submit, sets span attribute, and never logs secrets or code', () => {
    spanExporter.reset();
    const lines: string[] = [];
    const middleware = createRequestLogMiddleware({
      enabled: true,
      write: (line) => lines.push(line)
    });

    const CANARY_TOKEN = 'Bearer SECRET_JWT_CANARY_PA5';
    const CANARY_CODE = 'int secret_student_code() { return 42; }';
    const SUB_ID = '22222222-2222-4222-8222-222222222222';
    const LAB_ID = '33333333-3333-4333-8333-333333333333';

    const finishListeners: Array<() => void> = [];
    const req = {
      method: 'POST',
      path: `/v1/labs/${LAB_ID}/submissions`,
      baseUrl: '/v1',
      route: { path: '/labs/:labId/submissions' },
      headers: { authorization: CANARY_TOKEN },
      body: { code: CANARY_CODE }
    } as unknown as Request;

    const res = {
      statusCode: 202,
      json: (body: unknown) => body,
      on: (event: string, cb: () => void) => {
        if (event === 'finish') finishListeners.push(cb);
      }
    } as unknown as Response;

    const tracer = trace.getTracer('test');
    tracer.startActiveSpan('HTTP POST /v1/labs/:labId/submissions', (span) => {
      middleware(req, res, () => {
        res.json({ id: SUB_ID, status: 'QUEUED' });
      });
      for (const cb of finishListeners) cb();
      span.end();
    });

    expect(lines).toHaveLength(1);
    const parsed = JSON.parse(lines[0]);
    expect(parsed.service).toBe('backend');
    expect(parsed.submissionId).toBe(SUB_ID);
    expect(parsed.traceId).toMatch(/^[0-9a-f]{32}$/);
    expect(lines[0]).not.toContain(CANARY_TOKEN);
    expect(lines[0]).not.toContain(CANARY_CODE);

    const finished = spanExporter.getFinishedSpans();
    expect(finished[0]?.attributes['leetkob.submission_id']).toBe(SUB_ID);
  });

  it('reads submissionId from res.locals for appeal/review routes without /submissions/:id', () => {
    spanExporter.reset();
    const lines: string[] = [];
    const middleware = createRequestLogMiddleware({
      enabled: true,
      forwardOtlp: false,
      write: (line) => lines.push(line)
    });

    const SUB_ID = '55555555-5555-4555-8555-555555555555';
    const finishListeners: Array<() => void> = [];
    const req = {
      method: 'POST',
      path: '/v1/appeals/66666666-6666-4666-8666-666666666666/decision',
      baseUrl: '/v1',
      route: { path: '/appeals/:appealId/decision' }
    } as unknown as Request;

    const res = {
      statusCode: 200,
      locals: {} as Record<string, unknown>,
      on: (event: string, cb: () => void) => {
        if (event === 'finish') finishListeners.push(cb);
      }
    } as unknown as Response;

    const tracer = trace.getTracer('test');
    tracer.startActiveSpan('HTTP POST /v1/appeals/:appealId/decision', (span) => {
      middleware(req, res, () => {
        res.locals.submissionId = SUB_ID;
      });
      for (const cb of finishListeners) cb();
      span.end();
    });

    expect(lines).toHaveLength(1);
    const parsed = JSON.parse(lines[0]);
    expect(parsed.submissionId).toBe(SUB_ID);
    expect(spanExporter.getFinishedSpans()[0]?.attributes['leetkob.submission_id']).toBe(
      SUB_ID
    );
  });
});
