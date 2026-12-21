import { NodeSDK } from '@opentelemetry/sdk-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-http';
import { PeriodicExportingMetricReader } from '@opentelemetry/sdk-metrics';
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';
import { ExpressInstrumentation } from '@opentelemetry/instrumentation-express';
import { flushOtlpLogs } from '@leetkob/checker';

/**
 * Loaded by server.ts before anything else, so instrumentation can patch http and
 * express when it is registered here (contract pa5-interfaces.md, 7.1).
 *
 * Registers the OpenTelemetry SDK only when `OTEL_EXPORTER_OTLP_ENDPOINT` is set.
 * Tests and CI leave it unset, keeping @opentelemetry/api as a no-op.
 * A telemetry failure never changes an HTTP response or crashes the process.
 */
const DEFAULT_SERVICE_NAME = 'leetkob-backend';
const DEFAULT_METRIC_EXPORT_INTERVAL_MS = 30_000;

let sdk: NodeSDK | null = null;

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
      }),
      instrumentations: [
        new HttpInstrumentation({
          ignoreIncomingRequestHook: (req) => req.url === '/health'
        }),
        new ExpressInstrumentation()
      ]
    });

    instance.start();
    sdk = instance;
    return true;
  } catch {
    sdk = null;
    return false;
  }
}

export async function shutdownTelemetry(): Promise<void> {
  try {
    await flushOtlpLogs();
  } catch {
    // Log flush must never fail process exit.
  }
  if (!sdk) return;
  const current = sdk;
  sdk = null;
  try {
    await current.shutdown();
  } catch {
    // Telemetry shutdown must never fail process exit.
  }
}

startTelemetry();
