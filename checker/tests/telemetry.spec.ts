import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { context, metrics, SpanStatusCode, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { InMemorySpanExporter, SimpleSpanProcessor } from '@opentelemetry/sdk-trace-base';
import { BasicTracerProvider } from '@opentelemetry/sdk-trace-base';
import {
  AggregationTemporality,
  InMemoryMetricExporter,
  MeterProvider,
  PeriodicExportingMetricReader
} from '@opentelemetry/sdk-metrics';
import type { CheckConstraint, ModelCallLog, SemanticJudge } from '@leetkob/shared';
import {
  checkSubmission,
  emitOtlpLog,
  flushOtlpLogs,
  parseOtlpHeaders
} from '../src/index';

const BAN_CONSTRAINT: CheckConstraint = {
  id: 'c1',
  code: 'C1',
  text: 'Do not use `std::sort`.'
};

const SEMANTIC_CONSTRAINT: CheckConstraint = {
  id: 'c2',
  code: 'C2',
  text: 'Implement insertion sort iteratively.'
};

function makeFakeJudge(callOverrides: Partial<ModelCallLog> = {}): SemanticJudge {
  return {
    async judge(req) {
      return {
        raw: {
          verdicts: [
            {
              constraintCode: 'C2',
              verdict: 'PASS',
              evidence: [],
              reason: null
            }
          ]
        },
        call: {
          provider: 'gemini',
          model: 'gemini-2.5-flash',
          requestId: 'req-test-1',
          inputTokens: 120,
          outputTokens: 45,
          ms: 350,
          costUsd: 0.0001485,
          status: 'OK',
          prompt: `PROMPT_SECRET_${req.statement}_${req.code}`,
          ...callOverrides
        }
      };
    }
  };
}

describe('Checker OTel spans and metrics (C3 — contract 7.2, 7.3, 7.5)', () => {
  const spanExporter = new InMemorySpanExporter();
  const metricExporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
  const metricReader = new PeriodicExportingMetricReader({
    exporter: metricExporter,
    exportIntervalMillis: 60_000
  });
  const contextManager = new AsyncLocalStorageContextManager();
  const tracerProvider = new BasicTracerProvider({
    spanProcessors: [new SimpleSpanProcessor(spanExporter)]
  });
  const meterProvider = new MeterProvider({ readers: [metricReader] });

  beforeAll(() => {
    contextManager.enable();
    context.setGlobalContextManager(contextManager);
    trace.setGlobalTracerProvider(tracerProvider);
    metrics.setGlobalMeterProvider(meterProvider);
  });

  beforeEach(() => {
    spanExporter.reset();
    metricExporter.reset();
  });

  afterAll(async () => {
    await tracerProvider.shutdown();
    await meterProvider.shutdown();
    trace.disable();
    metrics.disable();
    context.disable();
  });

  it('emits checker.hard_rules and model.call spans plus duration/cost metrics', async () => {
    const result = await checkSubmission(
      {
        statement: 'Sort an array using insertion sort.',
        code: '#include <vector>\nvoid f(std::vector<int>& a) {}\n',
        constraints: [BAN_CONSTRAINT, SEMANTIC_CONSTRAINT]
      },
      { modelOff: false, judge: makeFakeJudge() }
    );

    expect(result.calls).toHaveLength(1);

    const spans = spanExporter.getFinishedSpans();
    const hardSpan = spans.find((s) => s.name === 'checker.hard_rules');
    const modelSpan = spans.find((s) => s.name === 'model.call');

    expect(hardSpan).toBeDefined();
    expect(hardSpan?.attributes['leetkob.constraints']).toBe(1);

    expect(modelSpan).toBeDefined();
    expect(modelSpan?.attributes).toMatchObject({
      'gen_ai.request.model': 'gemini-2.5-flash',
      'gen_ai.usage.input_tokens': 120,
      'gen_ai.usage.output_tokens': 45,
      'leetkob.cost_usd': 0.0001485,
      'leetkob.call_status': 'OK'
    });
    expect(modelSpan?.status.code).not.toBe(SpanStatusCode.ERROR);

    await meterProvider.forceFlush();
    const exportedMetrics = metricExporter
      .getMetrics()
      .flatMap((rm) => rm.scopeMetrics.flatMap((sm) => sm.metrics));

    const durationMetric = exportedMetrics.find(
      (m) => m.descriptor.name === 'leetkob.model.duration'
    );
    const costMetric = exportedMetrics.find(
      (m) => m.descriptor.name === 'leetkob.model.cost'
    );

    expect(durationMetric).toBeDefined();
    expect(costMetric).toBeDefined();
    expect(durationMetric?.dataPoints[0]?.attributes).toEqual({
      model: 'gemini-2.5-flash',
      status: 'OK'
    });
    expect(costMetric?.dataPoints[0]?.attributes).toEqual({
      model: 'gemini-2.5-flash'
    });
  });

  it('never leaks API keys, prompts, submitted code, or student names into spans or metrics', async () => {
    const CANARY_KEY = 'CANARY_GEMINI_KEY_998877';
    const CANARY_STATEMENT = 'CANARY_STATEMENT_MARKER_PA5';
    const CANARY_CODE = 'CANARY_CODE_SECRET_445566';
    const CANARY_STUDENT = 'NGUYEN_VAN_CANARY_23120999';

    await checkSubmission(
      {
        statement: `${CANARY_STATEMENT} for ${CANARY_STUDENT}`,
        code: `// ${CANARY_STUDENT} ${CANARY_KEY}\nint main() { const char* s = "${CANARY_CODE}"; return 0; }\n`,
        constraints: [BAN_CONSTRAINT, SEMANTIC_CONSTRAINT]
      },
      {
        modelOff: false,
        judge: makeFakeJudge({
          prompt: `${CANARY_KEY} ${CANARY_STATEMENT} ${CANARY_CODE} ${CANARY_STUDENT}`
        })
      }
    );

    await meterProvider.forceFlush();

    const serializedSpans = JSON.stringify(
      spanExporter.getFinishedSpans().map((s) => ({
        name: s.name,
        attributes: s.attributes,
        status: s.status
      }))
    );
    const serializedMetrics = JSON.stringify(
      metricExporter.getMetrics().map((rm) =>
        rm.scopeMetrics.map((sm) =>
          sm.metrics.map((m) => ({
            name: m.descriptor.name,
            points: m.dataPoints.map((dp) => dp.attributes)
          }))
        )
      )
    );

    for (const canary of [CANARY_KEY, CANARY_STATEMENT, CANARY_CODE, CANARY_STUDENT]) {
      expect(serializedSpans).not.toContain(canary);
      expect(serializedMetrics).not.toContain(canary);
    }
  });

  it('marks model.call span as ERROR on API_ERROR and omits model.call when modelOff is true', async () => {
    await checkSubmission(
      {
        statement: 'Sort numbers.',
        code: 'int main() { return 0; }\n',
        constraints: [SEMANTIC_CONSTRAINT]
      },
      {
        modelOff: false,
        judge: makeFakeJudge({
          status: 'API_ERROR',
          costUsd: 0,
          inputTokens: 0,
          outputTokens: 0
        })
      }
    );

    const errSpan = spanExporter.getFinishedSpans().find((s) => s.name === 'model.call');
    expect(errSpan?.status.code).toBe(SpanStatusCode.ERROR);
    expect(errSpan?.attributes['leetkob.call_status']).toBe('API_ERROR');

    spanExporter.reset();
    await checkSubmission(
      {
        statement: 'Sort numbers.',
        code: 'int main() { return 0; }\n',
        constraints: [BAN_CONSTRAINT, SEMANTIC_CONSTRAINT]
      },
      { modelOff: true }
    );

    const offSpans = spanExporter.getFinishedSpans();
    expect(offSpans.some((s) => s.name === 'checker.hard_rules')).toBe(true);
    expect(offSpans.some((s) => s.name === 'model.call')).toBe(false);
  });

  it('forwards structured JSON logs to OTLP /v1/logs with decoded headers when endpoint is set', async () => {
    const requests: Array<{
      url: string;
      headers: Record<string, string>;
      body: string;
    }> = [];
    const mockFetch = (async (url: string | URL, init?: RequestInit) => {
      requests.push({
        url: String(url),
        headers: (init?.headers ?? {}) as Record<string, string>,
        body: String(init?.body ?? '')
      });
      return new Response('{}', { status: 200 });
    }) as typeof fetch;

    expect(parseOtlpHeaders('Authorization=Basic%20dGVzdA==,X-Custom=abc')).toEqual({
      Authorization: 'Basic dGVzdA==',
      'X-Custom': 'abc'
    });

    // No-op when endpoint is unset
    emitOtlpLog(
      {
        time: '2026-12-21T15:00:00.000Z',
        level: 'info',
        service: 'backend',
        msg: 'http.request'
      },
      {},
      mockFetch
    );
    await flushOtlpLogs();
    expect(requests).toHaveLength(0);

    // Emits OTLP JSON to /v1/logs when endpoint is set
    emitOtlpLog(
      {
        time: '2026-12-21T15:00:00.000Z',
        level: 'info',
        service: 'backend',
        msg: 'http.request',
        submissionId: 'sub-otlp-1',
        traceId: '0123456789abcdef0123456789abcdef',
        spanId: '0123456789abcdef'
      },
      {
        OTEL_EXPORTER_OTLP_ENDPOINT: 'https://otlp.example/otlp/',
        OTEL_EXPORTER_OTLP_HEADERS: 'Authorization=Basic%20dGVzdA==',
        OTEL_SERVICE_NAME: 'leetkob-backend',
        OTEL_RESOURCE_ATTRIBUTES: 'service.namespace=leetkob'
      },
      mockFetch
    );
    await flushOtlpLogs();

    expect(requests).toHaveLength(1);
    expect(requests[0].url).toBe('https://otlp.example/otlp/v1/logs');
    expect(requests[0].headers['Content-Type']).toBe('application/json');
    expect(requests[0].headers.Authorization).toBe('Basic dGVzdA==');

    const payload = JSON.parse(requests[0].body);
    const logRecord = payload.resourceLogs[0].scopeLogs[0].logRecords[0];
    expect(logRecord.traceId).toBe('0123456789abcdef0123456789abcdef');
    expect(logRecord.spanId).toBe('0123456789abcdef');
    expect(logRecord.severityText).toBe('INFO');
    expect(logRecord.body.stringValue).toContain('"submissionId":"sub-otlp-1"');
  });
});
