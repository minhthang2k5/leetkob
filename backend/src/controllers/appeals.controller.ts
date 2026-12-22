import { Response } from 'express';
import { AuthenticatedRequest } from '../types/auth';
import { ProblemErrorDetail } from '../types/problem';
import { ApiError, respond } from '../utils/api-error';
import {
  validateAppealDecision,
  validateMarkAdjustment,
  validateNewAppeal
} from '../validation/appeal.validation';
import {
  adjustMark,
  createAppeal,
  decideAppeal,
  listAppeals
} from '../services/appeals.service';

// docs/contract/pa5-interfaces.md, sections 2 and 3.

function invalid(errors: ProblemErrorDetail[]): ApiError {
  return new ApiError('INVALID_REQUEST', 'The request payload failed validation.', {
    errors
  });
}

export const createAppealHandler = (req: AuthenticatedRequest, res: Response) =>
  respond(res, req.originalUrl, 201, async () => {
    const parsed = validateNewAppeal(req.body);
    if (!parsed.ok) throw invalid(parsed.errors);
    return createAppeal(req.user!, req.params.submissionId, parsed.value);
  });

export const listAppealsHandler = (req: AuthenticatedRequest, res: Response) =>
  respond(res, req.originalUrl, 200, () => listAppeals(req.user!, req.params.labId));

export const decideAppealHandler = (req: AuthenticatedRequest, res: Response) =>
  respond(res, req.originalUrl, 200, async () => {
    const parsed = validateAppealDecision(req.body);
    if (!parsed.ok) throw invalid(parsed.errors);
    return decideAppeal(req.user!, req.params.appealId, parsed.value);
  });

export const adjustMarkHandler = (req: AuthenticatedRequest, res: Response) =>
  respond(res, req.originalUrl, 201, async () => {
    const parsed = validateMarkAdjustment(req.body);
    if (!parsed.ok) throw invalid(parsed.errors);
    return adjustMark(req.user!, req.params.submissionId, parsed.value);
  });
