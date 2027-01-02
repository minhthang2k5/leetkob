import { Router } from 'express';
import { authMiddleware } from '../middlewares/auth.middleware';
import { validateUuidParam } from '../middlewares/validate-uuid.middleware';
import {
  assignClassTaHandler,
  createClassHandler,
  enrollClassStudentHandler,
  getClassMembersHandler,
  removeClassTaHandler
} from '../controllers/classes.controller';

const router = Router();

// PA#6 section 2: classes and members (FAQ-01).
router.post('/classes', authMiddleware, createClassHandler);
router.get(
  '/classes/:classId/members',
  authMiddleware,
  validateUuidParam('classId'),
  getClassMembersHandler
);
router.post(
  '/classes/:classId/tas',
  authMiddleware,
  validateUuidParam('classId'),
  assignClassTaHandler
);
router.delete(
  '/classes/:classId/tas/:userId',
  authMiddleware,
  validateUuidParam('classId'),
  validateUuidParam('userId'),
  removeClassTaHandler
);
router.post(
  '/classes/:classId/students',
  authMiddleware,
  validateUuidParam('classId'),
  enrollClassStudentHandler
);

export default router;
