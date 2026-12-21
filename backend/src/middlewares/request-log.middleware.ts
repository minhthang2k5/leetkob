import { NextFunction, Request, Response } from 'express';
import { trace } from '@opentelemetry/api';
import { activeSpanIds, emitOtlpLog } from '@leetkob/checker';
import { formatJsonLog, LogLevel } from '../utils/logger';

const SUBMISSION_PATH_RE = /\/submissions\/([0-9a-f-]{36})(?:\/|$)/i;
const SUBMIT_CREATE_PATH_RE = /\/labs\/[0-9a-f-]{36}\/submissions\/?$/i;

function extractSubmissionIdFromPath(path: string): string | undefined {
  return SUBMISSION_PATH_RE.exec(path)?.[1];
}

function isSubmitCreationRequest(req: Request): boolean {
  return req.method === 'POST' && SUBMIT_CREATE_PATH_RE.test(req.path);
}

function extractCreatedSubmissionId(
  statusCode: number,
  body: unknown
): string | undefined {
  if (statusCode < 200 || statusCode >= 300 || !body || typeof body !== 'object') {
    return undefined;
  }
  const id = (body as { id?: unknown }).id;
  return typeof id === 'string' && id.length > 0 ? id : undefined;
}

function submissionIdFromLocals(res: Response): string | undefined {
  const localId = (res.locals as { submissionId?: unknown } | undefined)?.submissionId;
  return typeof localId === 'string' && localId.length > 0 ? localId : undefined;
}

function logLevelForStatus(statusCode: number): LogLevel {
  if (statusCode >= 500) return 'error';
  if (statusCode >= 400) return 'warn';
  return 'info';
}

export interface RequestLogOptions {
  write?: (line: string) => void;
  enabled?: boolean;
  forwardOtlp?: boolean;
}

/**
 * Emits one structured JSON line per HTTP request (contract pa5-interfaces.md, 7.4),
 * forwards it via OTLP /v1/logs when configured, and attaches `leetkob.submission_id`
 * to the active HTTP span from the submit response, URL path, or `res.locals.submissionId`.
 */
export function createRequestLogMiddleware(options: RequestLogOptions = {}) {
  const write = options.write ?? ((line: string) => process.stdout.write(`${line}\n`));

  return function requestLogMiddleware(
    req: Request,
    res: Response,
    next: NextFunction
  ): void {
    const startMs = Date.now();
    let submissionId = extractSubmissionIdFromPath(req.path);

    if (isSubmitCreationRequest(req)) {
      const originalJson = res.json.bind(res);
      res.json = ((body: unknown) => {
        const createdId = extractCreatedSubmissionId(res.statusCode, body);
        if (createdId) {
          submissionId = createdId;
          trace.getActiveSpan()?.setAttribute('leetkob.submission_id', createdId);
        }
        return originalJson(body);
      }) as Response['json'];
    } else if (submissionId) {
      trace.getActiveSpan()?.setAttribute('leetkob.submission_id', submissionId);
    }

    res.on('finish', () => {
      const finalSubmissionId = submissionIdFromLocals(res) ?? submissionId;
      if (finalSubmissionId && finalSubmissionId !== submissionId) {
        trace.getActiveSpan()?.setAttribute('leetkob.submission_id', finalSubmissionId);
      }

      const shouldLog = options.enabled ?? process.env.NODE_ENV !== 'test';
      if (!shouldLog) return;

      try {
        const route =
          typeof req.route?.path === 'string'
            ? `${req.baseUrl}${req.route.path}`
            : req.path;
        const record = formatJsonLog(
          'backend',
          logLevelForStatus(res.statusCode),
          'http.request',
          {
            submissionId: finalSubmissionId,
            method: req.method,
            route,
            statusCode: res.statusCode,
            durationMs: Date.now() - startMs
          }
        );
        write(JSON.stringify(record));
        if (options.forwardOtlp ?? true) {
          const { spanId } = activeSpanIds();
          emitOtlpLog({ ...record, ...(spanId ? { spanId } : {}) });
        }
      } catch {
        // Telemetry/logging must never break an HTTP response.
      }
    });

    next();
  };
}

export const requestLogMiddleware = createRequestLogMiddleware();
