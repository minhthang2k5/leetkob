import { NextFunction, Request, Response } from 'express';
import { trace } from '@opentelemetry/api';
import { formatJsonLog, LogLevel } from '../utils/logger';

const SUBMISSION_PATH_RE = /\/submissions\/([0-9a-f-]{36})(?:\/|$)/i;

function extractSubmissionIdFromPath(path: string): string | undefined {
  const match = SUBMISSION_PATH_RE.exec(path);
  return match?.[1];
}

function isSubmitCreationRequest(req: Request): boolean {
  return (
    req.method === 'POST' && /\/labs\/[0-9a-f-]{36}\/submissions\/?$/i.test(req.path)
  );
}

function logLevelForStatus(statusCode: number): LogLevel {
  if (statusCode >= 500) return 'error';
  if (statusCode >= 400) return 'warn';
  return 'info';
}

export interface RequestLogOptions {
  write?: (line: string) => void;
  enabled?: boolean;
}

/**
 * Emits one structured JSON line per HTTP request (contract pa5-interfaces.md, 7.4)
 * and attaches `leetkob.submission_id` to the active HTTP span on submit (section 7.2).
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
        if (
          res.statusCode >= 200 &&
          res.statusCode < 300 &&
          body &&
          typeof body === 'object' &&
          'id' in body &&
          typeof (body as { id?: unknown }).id === 'string'
        ) {
          submissionId = (body as { id: string }).id;
          trace.getActiveSpan()?.setAttribute('leetkob.submission_id', submissionId);
        }
        return originalJson(body);
      }) as Response['json'];
    } else if (submissionId) {
      trace.getActiveSpan()?.setAttribute('leetkob.submission_id', submissionId);
    }

    res.on('finish', () => {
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
            submissionId,
            method: req.method,
            route,
            statusCode: res.statusCode,
            durationMs: Date.now() - startMs
          }
        );
        write(JSON.stringify(record));
      } catch {
        /* Telemetry/logging must never break an HTTP response. */
      }
    });

    next();
  };
}

export const requestLogMiddleware = createRequestLogMiddleware();
