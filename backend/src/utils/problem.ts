import { Response } from 'express';
import { PROBLEM_TYPES, ProblemDetails, ProblemErrorDetail } from '../types/problem';

const PROBLEM_BASE_URI = 'https://leetkob.example/problems/';

export function sendProblem(res: Response, problem: ProblemDetails): Response {
  return res
    .status(problem.status)
    .setHeader('Content-Type', 'application/problem+json; charset=utf-8')
    .json(problem);
}

export function sendUnauthorized(
  res: Response,
  instance: string,
  detail = 'Missing, malformed, or invalid bearer token.'
): Response {
  const meta = PROBLEM_TYPES.UNAUTHORIZED;
  return sendProblem(res, {
    type: `${PROBLEM_BASE_URI}${meta.slug}`,
    title: meta.title,
    status: meta.status,
    detail,
    instance,
    code: meta.code
  });
}

export function sendInvalidCredentials(
  res: Response,
  instance: string,
  detail = 'The username or password is incorrect.'
): Response {
  const meta = PROBLEM_TYPES.INVALID_CREDENTIALS;
  return sendProblem(res, {
    type: `${PROBLEM_BASE_URI}${meta.slug}`,
    title: meta.title,
    status: meta.status,
    detail,
    instance,
    code: meta.code
  });
}

export function sendForbidden(
  res: Response,
  instance: string,
  detail = 'Caller lacks required permissions to perform this action.'
): Response {
  const meta = PROBLEM_TYPES.FORBIDDEN;
  return sendProblem(res, {
    type: `${PROBLEM_BASE_URI}${meta.slug}`,
    title: meta.title,
    status: meta.status,
    detail,
    instance,
    code: meta.code
  });
}

export function sendNotFound(
  res: Response,
  instance: string,
  detail = 'The requested resource was not found.'
): Response {
  const meta = PROBLEM_TYPES.NOT_FOUND;
  return sendProblem(res, {
    type: `${PROBLEM_BASE_URI}${meta.slug}`,
    title: meta.title,
    status: meta.status,
    detail,
    instance,
    code: meta.code
  });
}

export function sendRouteNotFound(
  res: Response,
  instance: string,
  detail = 'No endpoint exists for this path and method.'
): Response {
  const meta = PROBLEM_TYPES.ROUTE_NOT_FOUND;
  return sendProblem(res, {
    type: `${PROBLEM_BASE_URI}${meta.slug}`,
    title: meta.title,
    status: meta.status,
    detail,
    instance,
    code: meta.code
  });
}

export function sendInvalidRequest(
  res: Response,
  instance: string,
  errors: ProblemErrorDetail[],
  detail = 'The request parameters or payload failed validation.'
): Response {
  const meta = PROBLEM_TYPES.INVALID_REQUEST;
  return sendProblem(res, {
    type: `${PROBLEM_BASE_URI}${meta.slug}`,
    title: meta.title,
    status: meta.status,
    detail,
    instance,
    code: meta.code,
    errors
  });
}

export function sendReviewsPending(
  res: Response,
  instance: string,
  detail = 'The lab still has required reviews pending.'
): Response {
  const meta = PROBLEM_TYPES.REVIEWS_PENDING;
  return sendProblem(res, {
    type: `${PROBLEM_BASE_URI}${meta.slug}`,
    title: meta.title,
    status: meta.status,
    detail,
    instance,
    code: meta.code
  });
}

export function sendRechecksPending(
  res: Response,
  instance: string,
  detail = 'The lab still has constraints being rechecked.'
): Response {
  const meta = PROBLEM_TYPES.RECHECKS_PENDING;
  return sendProblem(res, {
    type: `${PROBLEM_BASE_URI}${meta.slug}`,
    title: meta.title,
    status: meta.status,
    detail,
    instance,
    code: meta.code
  });
}

export function sendLabOpen(
  res: Response,
  instance: string,
  detail = 'The lab still takes submissions.'
): Response {
  const meta = PROBLEM_TYPES.LAB_OPEN;
  return sendProblem(res, {
    type: `${PROBLEM_BASE_URI}${meta.slug}`,
    title: meta.title,
    status: meta.status,
    detail,
    instance,
    code: meta.code
  });
}

export function sendSubmissionsPending(
  res: Response,
  instance: string,
  detail = 'The lab still has submissions queued or running.'
): Response {
  const meta = PROBLEM_TYPES.SUBMISSIONS_PENDING;
  return sendProblem(res, {
    type: `${PROBLEM_BASE_URI}${meta.slug}`,
    title: meta.title,
    status: meta.status,
    detail,
    instance,
    code: meta.code
  });
}

export function sendInternalError(
  res: Response,
  instance: string,
  detail = 'An unexpected server error occurred while processing the request.'
): Response {
  const meta = PROBLEM_TYPES.INTERNAL;
  return sendProblem(res, {
    type: `${PROBLEM_BASE_URI}${meta.slug}`,
    title: meta.title,
    status: meta.status,
    detail,
    instance,
    code: meta.code
  });
}
