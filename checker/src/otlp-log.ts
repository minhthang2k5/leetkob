import { AsyncLocalStorage } from 'node:async_hooks';
import { trace } from '@opentelemetry/api';

const ZERO_TRACE_ID = '00000000000000000000000000000000';
const ZERO_SPAN_ID = '0000000000000000';
const OTLP_LOG_TIMEOUT_MS = 5_000;

const SEVERITY_NUMBER: Record<string, number> = {
  debug: 5,
  info: 9,
  warn: 13,
  error: 17
};

const inFlight = new Set<Promise<void>>();

export interface OtlpLogInput {
  time: string;
  level: string;
  service: string;
  msg: string;
  submissionId?: string;
  attempt?: number;
  traceId?: string;
  spanId?: string;
  [key: string]: unknown;
}

const logFields = new AsyncLocalStorage<{ submissionId: string }>();

/**
 * Every line logged while `work` runs carries `submissionId` (contract 7.4). The worker sets
 * it around the checker, which never receives it as an argument or puts it in a prompt.
 */
export function withLogContext<T>(fields: { submissionId: string }, work: () => T): T {
  return logFields.run(fields, work);
}

/** The fields to spread into a log line; empty outside a job, as in the CLI. */
export function logContext(): { submissionId?: string } {
  return logFields.getStore() ?? {};
}

export function activeSpanIds(): { traceId?: string; spanId?: string } {
  const sc = trace.getActiveSpan()?.spanContext();
  if (!sc) return {};
  const traceId = sc.traceId && sc.traceId !== ZERO_TRACE_ID ? sc.traceId : undefined;
  const spanId = sc.spanId && sc.spanId !== ZERO_SPAN_ID ? sc.spanId : undefined;
  return { traceId, spanId };
}

/**
 * Parses `OTEL_EXPORTER_OTLP_HEADERS` (`k1=v1,k2=v2`, URL-encoded values) into HTTP headers.
 */
export function parseOtlpHeaders(raw?: string): Record<string, string> {
  const headers: Record<string, string> = {};
  if (!raw) return headers;
  for (const part of raw.split(',')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const rawVal = part.slice(eq + 1).trim();
    if (!key || !rawVal) continue;
    try {
      headers[key] = decodeURIComponent(rawVal);
    } catch {
      headers[key] = rawVal;
    }
  }
  return headers;
}

function toOtlpAttributeValue(
  value: unknown
):
  | { stringValue: string }
  | { intValue: string }
  | { doubleValue: number }
  | { boolValue: boolean }
  | null {
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'boolean') return { boolValue: value };
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Number.isInteger(value) ? { intValue: String(value) } : { doubleValue: value };
  }
  return null;
}

function buildResourceAttributes(
  service: string,
  env: NodeJS.ProcessEnv
): Array<{ key: string; value: { stringValue: string } }> {
  const serviceName = env.OTEL_SERVICE_NAME?.trim() || `leetkob-${service}`;
  const attrs: Array<{ key: string; value: { stringValue: string } }> = [
    { key: 'service.name', value: { stringValue: serviceName } }
  ];
  const rawRes = env.OTEL_RESOURCE_ATTRIBUTES?.trim();
  if (rawRes) {
    for (const pair of rawRes.split(',')) {
      const eq = pair.indexOf('=');
      if (eq <= 0) continue;
      const key = pair.slice(0, eq).trim();
      const val = pair.slice(eq + 1).trim();
      if (key && val && key !== 'service.name') {
        attrs.push({ key, value: { stringValue: val } });
      }
    }
  }
  return attrs;
}

export function buildOtlpLogPayload(
  record: OtlpLogInput,
  env: NodeJS.ProcessEnv = process.env
): Record<string, unknown> {
  const parsedMs = Date.parse(record.time);
  const timeUnixNano = String(
    BigInt(Number.isFinite(parsedMs) ? parsedMs : Date.now()) * 1_000_000n
  );
  const levelLower = record.level.toLowerCase();
  const attributes: Array<{ key: string; value: Record<string, unknown> }> = [];

  for (const [key, val] of Object.entries(record)) {
    if (key === 'time' || key === 'traceId' || key === 'spanId') continue;
    const otlpVal = toOtlpAttributeValue(val);
    if (otlpVal) attributes.push({ key, value: otlpVal });
  }

  const logRecord: Record<string, unknown> = {
    timeUnixNano,
    severityNumber: SEVERITY_NUMBER[levelLower] ?? 9,
    severityText: levelLower.toUpperCase(),
    body: { stringValue: JSON.stringify(record) },
    attributes
  };
  if (record.traceId) logRecord.traceId = record.traceId;
  if (record.spanId) logRecord.spanId = record.spanId;

  return {
    resourceLogs: [
      {
        resource: { attributes: buildResourceAttributes(record.service, env) },
        scopeLogs: [
          {
            scope: { name: 'leetkob.logger' },
            logRecords: [logRecord]
          }
        ]
      }
    ]
  };
}

/**
 * Non-blocking OTLP/HTTP JSON log exporter using Node 20's built-in `fetch`.
 * Active only when `OTEL_EXPORTER_OTLP_ENDPOINT` is set; network errors are swallowed
 * so logging never impacts an HTTP response or grading job.
 */
export function emitOtlpLog(
  record: OtlpLogInput,
  env: NodeJS.ProcessEnv = process.env,
  fetchFn: typeof fetch = globalThis.fetch
): void {
  const endpoint = env.OTEL_EXPORTER_OTLP_ENDPOINT?.trim().replace(/\/+$/, '');
  if (!endpoint) return;

  const url = endpoint.endsWith('/v1/logs') ? endpoint : `${endpoint}/v1/logs`;
  const headers: Record<string, string> = {
    ...parseOtlpHeaders(env.OTEL_EXPORTER_OTLP_HEADERS),
    'Content-Type': 'application/json'
  };
  const body = JSON.stringify(buildOtlpLogPayload(record, env));

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), OTLP_LOG_TIMEOUT_MS);
  timer.unref?.();

  const task = Promise.resolve()
    .then(() =>
      fetchFn(url, {
        method: 'POST',
        headers,
        body,
        signal: controller.signal
      })
    )
    .then(() => undefined)
    .catch(() => undefined)
    .finally(() => {
      clearTimeout(timer);
      inFlight.delete(task);
    });

  inFlight.add(task);
}

/** Waits briefly for in-flight OTLP log deliveries during graceful shutdown. */
export async function flushOtlpLogs(timeoutMs = 3_000): Promise<void> {
  if (inFlight.size === 0) return;
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      Promise.allSettled([...inFlight]),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
        timer.unref?.();
      })
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
