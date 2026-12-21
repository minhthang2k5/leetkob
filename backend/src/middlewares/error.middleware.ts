import { Request, Response, NextFunction } from 'express';
import { sendInternalError } from '../utils/problem';
import { errorKind } from '../utils/api-error';
import { writeBackendLog } from '../utils/logger';

export function errorHandlerMiddleware(
  err: Error,
  req: Request,
  res: Response,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _next: NextFunction
): void {
  // Never expose internal stack traces, DB columns, or query errors to clients.
  // Log only the error class: its message can carry request data (log injection, S5145).
  writeBackendLog(
    'error',
    'unhandled.exception',
    { errorClass: errorKind(err) },
    { force: true }
  );
  sendInternalError(
    res,
    req.originalUrl,
    'An unexpected server error occurred while processing the request.'
  );
}
