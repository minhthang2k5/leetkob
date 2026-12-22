import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { context, metrics, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { BasicTracerProvider } from '@opentelemetry/sdk-trace-base';
import {
  AggregationTemporality,
  InMemoryMetricExporter,
  MeterProvider,
  PeriodicExportingMetricReader
} from '@opentelemetry/sdk-metrics';
import {
  formatWorkerLog,
  isTelemetryEnabled,
  registerLabCostCapGauge,
  shutdownTelemetry
} from '../src/telemetry';

describe('Worker telemetry & JSON logging (A3 & C3 — contract 7.1, 7.3, 7.4)', () => {
  const contextManager = new AsyncLocalStorageContextManager();
  const tracerProvider = new BasicTracerProvider();
  const metricExporter = new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE);
  const metricReader = new PeriodicExportingMetricReader({
    exporter: metricExporter,
    exportIntervalMillis: 60_000
  });
  const meterProvider = new MeterProvider({ readers: [metricReader] });

  beforeAll(() => {
    contextManager.enable();
    context.setGlobalContextManager(contextManager);
    trace.setGlobalTracerProvider(tracerProvider);
    metrics.setGlobalMeterProvider(meterProvider);
  });

  afterAll(async () => {
    await tracerProvider.shutdown();
    await meterProvider.shutdown();
    trace.disable();
    metrics.disable();
    context.disable();
  });

  it('keeps telemetry off when OTEL_EXPORTER_OTLP_ENDPOINT is unset and shuts down safely', async () => {
    expect(isTelemetryEnabled({})).toBe(false);
    expect(
      isTelemetryEnabled({ OTEL_EXPORTER_OTLP_ENDPOINT: 'https://otlp.example/otlp' })
    ).toBe(true);
    await expect(shutdownTelemetry()).resolves.toBeUndefined();
  });

  it('formats worker events as JSON lines with time, level, service, submissionId, attempt and traceId', () => {
    const tracer = trace.getTracer('test');
    const fixedDate = new Date('2026-12-20T14:05:00.000Z');

    tracer.startActiveSpan('submission.process', (span) => {
      const judged = formatWorkerLog(
        {
          type: 'submission.judged',
          submissionId: '44444444-4444-4444-8444-444444444444',
          attempt: 1
        },
        fixedDate
      );
      expect(judged).toEqual({
        time: '2026-12-20T14:05:00.000Z',
        level: 'info',
        service: 'worker',
        msg: 'submission.judged',
        submissionId: '44444444-4444-4444-8444-444444444444',
        attempt: 1,
        traceId: span.spanContext().traceId
      });

      const failed = formatWorkerLog(
        { type: 'submission.failed', attempt: 2 },
        fixedDate
      );
      expect(failed.level).toBe('error');

      const retried = formatWorkerLog(
        { type: 'submission.retry', attempt: 1 },
        fixedDate
      );
      expect(retried.level).toBe('warn');

      span.end();
    });
  });

  it('exports the configured labCapUsd on leetkob.lab.cost_cap gauge', async () => {
    metricExporter.reset();
    registerLabCostCapGauge(3.5);
    await meterProvider.forceFlush();

    const exported = metricExporter
      .getMetrics()
      .flatMap((rm) => rm.scopeMetrics.flatMap((sm) => sm.metrics));
    const capMetric = exported.find((m) => m.descriptor.name === 'leetkob.lab.cost_cap');

    expect(capMetric).toBeDefined();
    expect(capMetric?.dataPoints[0]?.value).toBe(3.5);
  });
});
