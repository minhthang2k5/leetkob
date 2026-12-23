import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { context, propagation, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
  type ReadableSpan
} from '@opentelemetry/sdk-trace-base';
import { core } from '@opentelemetry/sdk-node';
import { logContext } from '@leetkob/checker';
import type { CheckSubmissionFn } from '@leetkob/shared';
import { createWorker, SubmissionStore } from '../src';
import { accepted, fakeChecker, graph, reset, submission } from './helpers';

// docs/contract/pa5-interfaces.md section 7.2: one trace from the submit request, across
// the queue, to the stored verdicts. The SDK is registered here as the worker's
// telemetry.ts would, with an in-memory exporter instead of OTLP.

const db = new PrismaClient();
const store = new SubmissionStore(db);
const exporter = new InMemorySpanExporter();
const provider = new BasicTracerProvider({
  spanProcessors: [new SimpleSpanProcessor(exporter)]
});
const contextManager = new AsyncLocalStorageContextManager();

// A W3C traceparent the API would have stored for the submit request.
const TRACE_ID = '0af7651916cd43dd8448eb211c80319c';
const SUBMIT_SPAN_ID = 'b7ad6b7169203331';
const TRACEPARENT = `00-${TRACE_ID}-${SUBMIT_SPAN_ID}-01`;
const CODE = '#include <cstdio>\nint main() { /* SECRET-STUDENT-CODE */ }\n';

beforeAll(() => {
  context.setGlobalContextManager(contextManager.enable());
  propagation.setGlobalPropagator(new core.W3CTraceContextPropagator());
  trace.setGlobalTracerProvider(provider);
});
afterAll(async () => {
  trace.disable();
  propagation.disable();
  context.disable();
  await provider.shutdown();
  await db.$disconnect();
});
beforeEach(() => reset(db));
afterEach(() => exporter.reset());

const named = (spans: ReadableSpan[], name: string) => {
  const found = spans.filter((s) => s.name === name);
  expect(found, `span ${name}`).toHaveLength(1);
  return found[0];
};
const parentOf = (s: ReadableSpan) => s.parentSpanContext?.spanId;

/** A checker that opens its own span, as checker/ does, to prove the context reaches it. */
const tracingChecker: CheckSubmissionFn = async (input, opts) =>
  trace
    .getTracer('checker-under-test')
    .startActiveSpan('checker.hard_rules', async (span) => {
      try {
        return await fakeChecker(input, opts);
      } finally {
        span.end();
      }
    });

describe('worker tracing (pa5-interfaces.md 7.2)', () => {
  it('continues the submit trace: queue.wait and submission.process under the HTTP span', async () => {
    const fixture = await graph(db);
    const row = await submission(db, fixture, CODE);
    await db.submission.update({
      where: { id: row.id },
      data: { traceparent: TRACEPARENT }
    });

    const worker = createWorker(
      store,
      { judge: async () => accepted, checkSubmission: tracingChecker },
      { seed: 'fixture-audit-seed' }
    );
    expect((await worker.runOnce()).kind).toBe('judged');

    const spans = exporter.getFinishedSpans();
    for (const s of spans) expect(s.spanContext().traceId).toBe(TRACE_ID);

    const wait = named(spans, 'queue.wait');
    const process = named(spans, 'submission.process');
    expect(parentOf(wait)).toBe(SUBMIT_SPAN_ID);
    expect(parentOf(process)).toBe(SUBMIT_SPAN_ID);

    // queue.wait starts when the student submitted, not when the worker woke up.
    const startMs = wait.startTime[0] * 1000 + wait.startTime[1] / 1e6;
    expect(Math.abs(startMs - row.createdAt.getTime())).toBeLessThan(2);

    const processId = process.spanContext().spanId;
    for (const name of ['sandbox.judge', 'checker.hard_rules', 'verdict.store']) {
      expect(parentOf(named(spans, name)), name).toBe(processId);
    }

    const common = {
      'leetkob.submission_id': row.id,
      'leetkob.lab_id': fixture.lab.id,
      'leetkob.attempt': 1
    };
    for (const name of [
      'queue.wait',
      'submission.process',
      'sandbox.judge',
      'verdict.store'
    ]) {
      expect(named(spans, name).attributes, name).toMatchObject(common);
    }
    expect(process.attributes).toMatchObject({
      'leetkob.result': 'ACCEPTED',
      'leetkob.outcome': 'judged'
    });
    expect(named(spans, 'sandbox.judge').attributes).toMatchObject({
      'leetkob.result': 'ACCEPTED',
      'leetkob.tests_passed': 2,
      'leetkob.tests_total': 2
    });
  });

  it('never puts the code, a name or a token in a span (section 7.5)', async () => {
    const fixture = await graph(db);
    const row = await submission(db, fixture, CODE);
    await db.submission.update({
      where: { id: row.id },
      data: { traceparent: TRACEPARENT }
    });
    await createWorker(
      store,
      { judge: async () => accepted, checkSubmission: tracingChecker },
      { seed: 'fixture-audit-seed' }
    ).runOnce();

    const dump = JSON.stringify(
      exporter.getFinishedSpans().map((s) => ({ name: s.name, attributes: s.attributes }))
    );
    expect(dump).not.toContain('SECRET-STUDENT-CODE');
    expect(dump).not.toContain(fixture.student.name);
    expect(dump).not.toContain(fixture.token);
  });

  it('starts a new trace when the row has no traceparent (telemetry was off at submit)', async () => {
    const fixture = await graph(db);
    await submission(db, fixture, CODE);
    await createWorker(
      store,
      { judge: async () => accepted, checkSubmission: fakeChecker },
      { seed: 'fixture-audit-seed' }
    ).runOnce();

    const spans = exporter.getFinishedSpans();
    const process = named(spans, 'submission.process');
    expect(process.spanContext().traceId).not.toBe(TRACE_ID);
    expect(parentOf(process)).toBeUndefined();
    expect(named(spans, 'verdict.store').spanContext().traceId).toBe(
      process.spanContext().traceId
    );
  });

  it('gives the checker its submission id for logging only, not as input (7.4)', async () => {
    const fixture = await graph(db);
    const row = await submission(db, fixture, CODE);
    let seen: unknown;
    const worker = createWorker(
      store,
      {
        judge: async () => accepted,
        checkSubmission: async (input, opts) => {
          await new Promise((resolve) => setTimeout(resolve, 5));
          seen = logContext();
          expect(JSON.stringify([input, opts])).not.toContain(row.id);
          return fakeChecker(input, opts);
        }
      },
      { seed: 'fixture-audit-seed' }
    );
    expect((await worker.runOnce()).kind).toBe('judged');
    expect(seen).toEqual({ submissionId: row.id });
    expect(logContext()).toEqual({}); // gone once the job is over
  });

  it('marks a failed judge by error class only, and a retry continues the same trace', async () => {
    const fixture = await graph(db);
    const row = await submission(db, fixture, CODE);
    await db.submission.update({
      where: { id: row.id },
      data: { traceparent: TRACEPARENT }
    });
    const worker = createWorker(
      store,
      {
        judge: async () => {
          throw new TypeError('sandbox said SECRET-DETAIL');
        },
        checkSubmission: fakeChecker
      },
      { seed: 'fixture-audit-seed' }
    );
    expect((await worker.runOnce()).kind).toBe('retry');
    expect((await worker.runOnce()).kind).toBe('retry');

    const spans = exporter.getFinishedSpans();
    const judges = spans.filter((s) => s.name === 'sandbox.judge');
    expect(judges).toHaveLength(2);
    for (const s of judges) {
      expect(s.status.code).toBe(2); // SpanStatusCode.ERROR
      expect(s.attributes['error.type']).toBe('TypeError');
    }
    const processes = spans.filter((s) => s.name === 'submission.process');
    expect(processes.map((s) => s.attributes['leetkob.attempt'])).toEqual([1, 2]);
    for (const s of processes) {
      expect(s.spanContext().traceId).toBe(TRACE_ID);
      expect(s.attributes['leetkob.outcome']).toBe('retry');
    }
    expect(JSON.stringify(spans.map((s) => [s.attributes, s.status]))).not.toContain(
      'SECRET-DETAIL'
    );
  });
});
