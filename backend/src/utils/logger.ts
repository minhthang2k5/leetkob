import { activeSpanIds, emitOtlpLog } from '@leetkob/checker';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface StructuredLogFields {
  submissionId?: string;
  attempt?: number;
  method?: string;
  route?: string;
  statusCode?: number;
  durationMs?: number;
  errorClass?: string;
}

export interface JsonLogRecord extends StructuredLogFields {
  time: string;
  level: LogLevel;
  service: 'backend' | 'worker';
  msg: string;
  traceId?: string;
}

export function activeTraceId(): string | undefined {
  return activeSpanIds().traceId;
}

/**
 * Formats one JSON log object per line per contract pa5-interfaces.md 7.4 & 7.5.
 * Only allowlisted metadata fields are emitted — never secrets, headers, prompts,
 * student identities, code, or raw exception messages.
 */
export function formatJsonLog(
  service: 'backend' | 'worker',
  level: LogLevel,
  msg: string,
  fields: StructuredLogFields = {},
  now: Date = new Date()
): JsonLogRecord {
  const { traceId } = activeSpanIds();
  const record: JsonLogRecord = {
    time: now.toISOString(),
    level,
    service,
    msg
  };
  if (fields.submissionId) record.submissionId = fields.submissionId;
  if (typeof fields.attempt === 'number') record.attempt = fields.attempt;
  if (traceId) record.traceId = traceId;
  if (fields.method) record.method = fields.method;
  if (fields.route) record.route = fields.route;
  if (typeof fields.statusCode === 'number') record.statusCode = fields.statusCode;
  if (typeof fields.durationMs === 'number') record.durationMs = fields.durationMs;
  if (fields.errorClass) record.errorClass = fields.errorClass;
  return record;
}

export function writeBackendLog(
  level: LogLevel,
  msg: string,
  fields: StructuredLogFields = {},
  options: { force?: boolean } = {}
): void {
  if (!options.force && process.env.NODE_ENV === 'test') return;
  try {
    const record = formatJsonLog('backend', level, msg, fields);
    process.stdout.write(`${JSON.stringify(record)}\n`);
    const { spanId } = activeSpanIds();
    emitOtlpLog({ ...record, ...(spanId ? { spanId } : {}) });
  } catch {
    // Logging failure must never affect a request.
  }
}
