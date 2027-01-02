import { Response } from 'express';
import { AuthenticatedRequest } from '../types/auth';
import { ProblemErrorDetail } from '../types/problem';
import { ApiError, respond } from '../utils/api-error';
import { validateMemberUsername, validateNewClass } from '../validation/class.validation';
import {
  assignClassTa,
  createClass,
  enrollClassStudent,
  getClassMembers,
  removeClassTa
} from '../services/classes.service';

function invalid(errors: ProblemErrorDetail[]): ApiError {
  return new ApiError('INVALID_REQUEST', 'The request payload failed validation.', {
    errors
  });
}

export const createClassHandler = (req: AuthenticatedRequest, res: Response) =>
  respond(res, req.originalUrl, 201, async () => {
    const parsed = validateNewClass(req.body);
    if (!parsed.ok) throw invalid(parsed.errors);
    return createClass(req.user!, parsed.value);
  });

export const getClassMembersHandler = (req: AuthenticatedRequest, res: Response) =>
  respond(res, req.originalUrl, 200, () =>
    getClassMembers(req.user!, req.params.classId)
  );

export const assignClassTaHandler = (req: AuthenticatedRequest, res: Response) =>
  respond(res, req.originalUrl, 200, async () => {
    const parsed = validateMemberUsername(req.body);
    if (!parsed.ok) throw invalid(parsed.errors);
    return assignClassTa(req.user!, req.params.classId, parsed.value.username);
  });

export const removeClassTaHandler = (req: AuthenticatedRequest, res: Response) =>
  respond(res, req.originalUrl, 204, () =>
    removeClassTa(req.user!, req.params.classId, req.params.userId)
  );

export const enrollClassStudentHandler = (req: AuthenticatedRequest, res: Response) =>
  respond(res, req.originalUrl, 200, async () => {
    const parsed = validateMemberUsername(req.body);
    if (!parsed.ok) throw invalid(parsed.errors);
    return enrollClassStudent(req.user!, req.params.classId, parsed.value.username);
  });
