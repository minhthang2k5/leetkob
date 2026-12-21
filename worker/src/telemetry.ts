import { metrics } from '@opentelemetry/api';
import type { MeterProvider, ObservableGauge } from '@opentelemetry/api';
import { NodeSDK } from '@opentelemetry/sdk-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-http';
import { PeriodicExportingMetricReader } from '@opentelemetry/sdk-metrics';
import { activeSpanIds, emitOtlpLog, flushOtlpLogs } from '@leetkob/checker';

/**
 * Loaded by main.ts before anything else, so instrumentation can patch modules when it
 * is registered here (contract pa5-interfaces.md, 7.1).
 *
 * Registers the OpenTelemetry SDK only when `OTEL_EXPORTER_OTLP_ENDPOINT` is set.
 * Tests and CI leave it unset, keeping @opentelemetry/api as a no-op.
 */
const DEFAULT_SERVICE_NAME = 'leetkob-worker';
const DEFAULT_METRIC_EXPORT_INTERVAL_MS = 30_000;

let sdk: NodeSDK | null = null;
let currentLabCostCapUsd: number | null = null;
let costCapGaugeProvider: MeterProvider | null = null;
let costCapGauge: ObservableGauge | null = null;

export interface WorkerLogEvent {
  type: string;
  submissionId?: string;
  attempt?: number;
}

export interface WorkerJsonLog {
  time: string;
  level: 'info' | 'warn' | 'error';
  service: 'worker';
  msg: string;
  submissionId?: string;
  attempt?: number;
  traceId?: string;
}

export function isTelemetryEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const endpoint = env.OTEL_EXPORTER_OTLP_ENDPOINT?.trim();
  return Boolean(endpoint);
}

export function startTelemetry(env: NodeJS.ProcessEnv = process.env): boolean {
  if (sdk || !isTelemetryEnabled(env)) {
    return false;
  }

  try {
    const serviceName = env.OTEL_SERVICE_NAME?.trim() || DEFAULT_SERVICE_NAME;
    const rawInterval = Number(env.OTEL_METRIC_EXPORT_INTERVAL);
    const exportIntervalMillis =
      Number.isFinite(rawInterval) && rawInterval > 0
        ? rawInterval
        : DEFAULT_METRIC_EXPORT_INTERVAL_MS;

    const instance = new NodeSDK({
      serviceName,
      traceExporter: new OTLPTraceExporter(),
      metricReader: new PeriodicExportingMetricReader({
        exporter: new OTLPMetricExporter(),
        exportIntervalMillis
      })
    });

    instance.start();
    sdk = instance;
    return true;
  } catch {
    sdk = null;
    return false;
  }
}

/**
 * Registers the `leetkob.lab.cost_cap` gauge (contract pa5-interfaces.md, 7.3)
 * so the Grafana "model spend against cap" panel can compare `leetkob.lab.spend`
 * against the active per-lab cap.
 */
export function registerLabCostCapGauge(labCapUsd: number): void {
  if (!Number.isFinite(labCapUsd) || labCapUsd < 0) return;
  currentLabCostCapUsd = labCapUsd;

  const provider = metrics.getMeterProvider();
  if (costCapGauge && costCapGaugeProvider === provider) {
    return;
  }

  try {
    const meter = metrics.getMeter('@leetkob/worker');
    costCapGauge = meter.createObservableGauge('leetkob.lab.cost_cap', {
      description: 'Configured per-lab model spending cap in USD',
      unit: 'USD'
    });
    costCapGaugeProvider = provider;
    costCapGauge.addCallback((result) => {
      if (currentLabCostCapUsd !== null) {
        result.observe(currentLabCostCapUsd);
      }
    });
  } catch {
    // Telemetry must never alter worker startup or grading.
  }
}

function workerLogLevel(eventType: string): 'info' | 'warn' | 'error' {
  if (eventType.includes('fail') || eventType.includes('error')) return 'error';
  if (eventType.includes('retry') || eventType.includes('lost')) return 'warn';
  return 'info';
}

/**
 * Formats one JSON log object per line for worker events (contract pa5-interfaces.md, 7.4).
 * Includes `time`, `level`, `service: 'worker'`, `msg`, and optional `submissionId`, `attempt`, `traceId`.
 */
export function formatWorkerLog(
  event: WorkerLogEvent,
  now: Date = new Date()
): WorkerJsonLog {
  const { traceId } = activeSpanIds();

  const record: WorkerJsonLog = {
    time: now.toISOString(),
    level: workerLogLevel(event.type),
    service: 'worker',
    msg: event.type
  };
  if (event.submissionId) record.submissionId = event.submissionId;
  if (typeof event.attempt === 'number') record.attempt = event.attempt;
  if (traceId) record.traceId = traceId;
  return record;
}

export function logWorkerEvent(event: WorkerLogEvent): void {
  try {
    const record = formatWorkerLog(event);
    process.stdout.write(`${JSON.stringify(record)}\n`);
    const { spanId } = activeSpanIds();
    emitOtlpLog({ ...record, ...(spanId ? { spanId } : {}) });
  } catch {
    // Observability must not change a job outcome.
  }
}

/** Sends what is still buffered. Called once, when the worker stops. */
export async function shutdownTelemetry(): Promise<void> {
  try {
    await flushOtlpLogs();
  } catch {
    // Log flush must never fail worker exit.
  }
  if (!sdk) return;
  const current = sdk;
  sdk = null;
  try {
    await current.shutdown();
  } catch {
    // Telemetry shutdown must never fail worker exit.
  }
}

startTelemetry();
