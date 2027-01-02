import { Router } from 'express';
import { authMiddleware } from '../middlewares/auth.middleware';
import { jsonBody } from '../middlewares/json-body.middleware';
import {
  validateLabIdMiddleware,
  validateUuidParam
} from '../middlewares/validate-uuid.middleware';
import { publishLabHandler } from '../controllers/lab.controller';
import {
  closeLabHandler,
  constraintRevisionsHandler,
  createLabHandler,
  deleteConstraintHandler,
  editConstraintHandler,
  getLabHandler,
  getSubmissionHandler,
  listLabsHandler,
  listSubmissionsHandler,
  resultsHandler,
  reviewQueueHandler,
  reviewVerdictHandler,
  submitHandler
} from '../controllers/labs.controller';
import {
  adjustMarkHandler,
  createAppealHandler,
  decideAppealHandler,
  listAppealsHandler
} from '../controllers/appeals.controller';

const router = Router();
const classId = validateUuidParam('classId');
const labId = validateLabIdMiddleware;
const submissionId = validateUuidParam('submissionId');
const verdictId = validateUuidParam('verdictId');
const appealId = validateUuidParam('appealId');
const constraintId = validateUuidParam('constraintId');

// PA#2 (docs/contract/publish.md): unchanged.
router.post('/labs/:labId/publish', authMiddleware, labId, publishLabHandler);

// PA#3 (docs/contract/pa3-interfaces.md, B.4 and B.5). Bodies are parsed per route,
// with the size limit of that route.
router.get('/classes/:classId/labs', authMiddleware, classId, listLabsHandler);
router.post(
  '/classes/:classId/labs',
  authMiddleware,
  classId,
  jsonBody('2mb'),
  createLabHandler
);
router.get('/labs/:labId', authMiddleware, labId, getLabHandler);
router.post(
  '/labs/:labId/submissions',
  authMiddleware,
  labId,
  jsonBody('256kb'),
  submitHandler
);
router.get('/labs/:labId/submissions', authMiddleware, labId, listSubmissionsHandler);
router.get(
  '/submissions/:submissionId',
  authMiddleware,
  submissionId,
  getSubmissionHandler
);

// Review queue (B.6): TA of the class or admin.
router.get('/labs/:labId/review-queue', authMiddleware, labId, reviewQueueHandler);
router.post(
  '/verdicts/:verdictId/review',
  authMiddleware,
  verdictId,
  jsonBody('16kb'),
  reviewVerdictHandler
);

// Results / marks (B.7): staff any time, a student only after publish.
router.get('/labs/:labId/results', authMiddleware, labId, resultsHandler);

// PA#5 section 11: a TA stops submissions before the deadline.
router.post('/labs/:labId/close', authMiddleware, labId, closeLabHandler);

// PA#5 (docs/contract/pa5-interfaces.md): appeals (section 2), marks after publish (section 3).
router.post(
  '/submissions/:submissionId/appeals',
  authMiddleware,
  submissionId,
  jsonBody('16kb'),
  createAppealHandler
);
router.get('/labs/:labId/appeals', authMiddleware, labId, listAppealsHandler);
router.post(
  '/appeals/:appealId/decision',
  authMiddleware,
  appealId,
  jsonBody('16kb'),
  decideAppealHandler
);
router.post(
  '/submissions/:submissionId/mark-adjustments',
  authMiddleware,
  submissionId,
  jsonBody('16kb'),
  adjustMarkHandler
);

// PA#6 section 5 (docs/contract/pa6-interfaces.md): edit or delete a constraint before publish.
router.patch(
  '/labs/:labId/constraints/:constraintId',
  authMiddleware,
  labId,
  constraintId,
  jsonBody('16kb'),
  editConstraintHandler
);
router.delete(
  '/labs/:labId/constraints/:constraintId',
  authMiddleware,
  labId,
  constraintId,
  deleteConstraintHandler
);
router.get(
  '/labs/:labId/constraint-revisions',
  authMiddleware,
  labId,
  constraintRevisionsHandler
);

export default router;
