import { Response } from 'express';
import { AuthenticatedRequest } from '../types/auth';
import { ProblemErrorDetail } from '../types/problem';
import { ApiError, respond } from '../utils/api-error';
import {
  validateConstraintEdit,
  validateNewLab,
  validateNewSubmission,
  validateReview
} from '../validation/lab.validation';
import { closeLab, createLab, getLab, listLabs } from '../services/labs.service';
import {
  deleteConstraint,
  editConstraint,
  listConstraintRevisions
} from '../services/constraints.service';
import {
  getSubmission,
  listSubmissions,
  submitWithIdempotency
} from '../services/submissions.service';
import { getReviewQueue, reviewVerdict } from '../services/reviews.service';
import { getResults } from '../services/results.service';

const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9._-]{1,100}$/;

function invalid(errors: ProblemErrorDetail[]): ApiError {
  return new ApiError('INVALID_REQUEST', 'The request payload failed validation.', {
    errors
  });
}

function parseIdempotencyKey(raw: string | string[] | undefined): string | undefined {
  if (raw === undefined) return undefined;
  if (Array.isArray(raw) || !IDEMPOTENCY_KEY_PATTERN.test(raw)) {
    throw invalid([
      {
        parameter: 'Idempotency-Key',
        detail: 'Must be 1 to 100 characters from A-Z, a-z, 0-9, ., _, or -.'
      }
    ]);
  }
  return raw;
}

export const listLabsHandler = (req: AuthenticatedRequest, res: Response) =>
  respond(res, req.originalUrl, 200, () => listLabs(req.user!, req.params.classId));

export const createLabHandler = (req: AuthenticatedRequest, res: Response) =>
  respond(res, req.originalUrl, 201, async () => {
    const parsed = validateNewLab(req.body);
    if (!parsed.ok) throw invalid(parsed.errors);
    return createLab(req.user!, req.params.classId, parsed.value);
  });

export const getLabHandler = (req: AuthenticatedRequest, res: Response) =>
  respond(res, req.originalUrl, 200, () => getLab(req.user!, req.params.labId));

export const closeLabHandler = (req: AuthenticatedRequest, res: Response) =>
  respond(res, req.originalUrl, 200, () => closeLab(req.user!, req.params.labId));

// PA#6 section 5: constraints of a lab that is not published.
export const editConstraintHandler = (req: AuthenticatedRequest, res: Response) =>
  respond(res, req.originalUrl, 200, async () => {
    const parsed = validateConstraintEdit(req.body);
    if (!parsed.ok) throw invalid(parsed.errors);
    const { labId, constraintId } = req.params;
    return editConstraint(req.user!, labId, constraintId, parsed.value);
  });

export const deleteConstraintHandler = (req: AuthenticatedRequest, res: Response) =>
  respond(res, req.originalUrl, 204, () =>
    deleteConstraint(req.user!, req.params.labId, req.params.constraintId)
  );

export const constraintRevisionsHandler = (req: AuthenticatedRequest, res: Response) =>
  respond(res, req.originalUrl, 200, () =>
    listConstraintRevisions(req.user!, req.params.labId)
  );

export const submitHandler = (req: AuthenticatedRequest, res: Response) =>
  respond(res, req.originalUrl, 202, async () => {
    const parsed = validateNewSubmission(req.body);
    if (!parsed.ok) throw invalid(parsed.errors);
    const idempotencyKey = parseIdempotencyKey(req.headers['idempotency-key']);
    const result = await submitWithIdempotency(
      req.user!,
      req.params.labId,
      parsed.value.code,
      idempotencyKey
    );
    if (result.replayed) {
      res.setHeader('Idempotent-Replayed', 'true');
    }
    return result.submission;
  });

export const listSubmissionsHandler = (req: AuthenticatedRequest, res: Response) =>
  respond(res, req.originalUrl, 200, () => listSubmissions(req.user!, req.params.labId));

export const getSubmissionHandler = (req: AuthenticatedRequest, res: Response) =>
  respond(res, req.originalUrl, 200, () =>
    getSubmission(req.user!, req.params.submissionId)
  );

export const reviewQueueHandler = (req: AuthenticatedRequest, res: Response) =>
  respond(res, req.originalUrl, 200, () => getReviewQueue(req.user!, req.params.labId));

export const reviewVerdictHandler = (req: AuthenticatedRequest, res: Response) =>
  respond(res, req.originalUrl, 200, async () => {
    const parsed = validateReview(req.body);
    if (!parsed.ok) throw invalid(parsed.errors);
    return reviewVerdict(req.user!, req.params.verdictId, parsed.value);
  });

export const resultsHandler = (req: AuthenticatedRequest, res: Response) =>
  respond(res, req.originalUrl, 200, () => getResults(req.user!, req.params.labId));
