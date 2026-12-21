import { AppealStatus, LabStatus, MarkChangeKind, Prisma, Role } from '@prisma/client';
import { prisma } from '../utils/prisma';
import { ApiError } from '../utils/api-error';
import { AuthenticatedUser } from '../types/auth';
import { AppealDecision } from '../validation/appeal.validation';
import { getClassAccess, requireLabAccess } from './access.service';
import {
  APPEAL_INCLUDE,
  MARK_CHANGE_INCLUDE,
  currentMark,
  finalOutcome,
  formulaScore,
  isCountedSubmission,
  toAppeal,
  toMarkChange
} from './results.service';

// docs/contract/pa5-interfaces.md, sections 2 (appeals) and 3 (marks after publish).

/** FAQ-13: a student may appeal for 7 × 24 hours after publish, by the server's clock. */
export const APPEAL_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

const APPEAL_WITH_CONTEXT = {
  ...APPEAL_INCLUDE,
  verdict: { select: { constraint: { select: { id: true, code: true } } } },
  submission: { select: { labId: true } }
} as const;

type AppealWithContext = Prisma.AppealGetPayload<{ include: typeof APPEAL_WITH_CONTEXT }>;

function appealView(a: AppealWithContext, isStaff: boolean) {
  return toAppeal(
    a,
    {
      labId: a.submission.labId,
      constraintId: a.verdict.constraint.id,
      constraintCode: a.verdict.constraint.code
    },
    isStaff
  );
}

/**
 * Serialises mark changes of one submission (section 3): every writer takes this row
 * lock first, so the oldScore it reads is the mark it replaces.
 */
async function lockSubmission(tx: Prisma.TransactionClient, submissionId: string) {
  await tx.$queryRaw`SELECT id FROM submissions WHERE id = ${submissionId} FOR UPDATE`;
}

/** The current mark of a submission, read inside the transaction that holds its lock. */
async function markOf(tx: Prisma.TransactionClient, submissionId: string, labId: string) {
  const [constraints, verdicts, changes] = await Promise.all([
    tx.constraint.findMany({ where: { labId } }),
    tx.constraintVerdict.findMany({
      where: { submissionId },
      include: { appeal: { include: APPEAL_INCLUDE } }
    }),
    tx.markChange.findMany({
      where: { submissionId },
      select: { seq: true, newScore: true }
    })
  ]);
  return {
    current: currentMark(constraints, verdicts, changes),
    formula: formulaScore(constraints, verdicts)
  };
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

export async function createAppeal(
  user: AuthenticatedUser,
  submissionId: string,
  input: { constraintId: string; explanation: string },
  now: Date = new Date()
) {
  if (user.role !== Role.STUDENT) {
    throw new ApiError('FORBIDDEN', 'Only the student who submitted can appeal.');
  }

  const submission = await prisma.submission.findUnique({
    where: { id: submissionId },
    select: {
      id: true,
      labId: true,
      studentId: true,
      lab: { select: { status: true, publishedAt: true } }
    }
  });
  // Another student's submission answers like a missing one (B.5).
  if (!submission || submission.studentId !== user.id) {
    throw new ApiError(
      'SUBMISSION_NOT_FOUND',
      `Submission ${submissionId} was not found.`
    );
  }
  if (submission.lab.status !== LabStatus.PUBLISHED || !submission.lab.publishedAt) {
    throw new ApiError(
      'RESULTS_NOT_PUBLISHED',
      'Appeals open once the TA publishes the marks of this lab.'
    );
  }

  const notAppealable = new ApiError(
    'NOT_APPEALABLE',
    'This constraint took no marks off your counted submission.'
  );
  if (!(await isCountedSubmission(prisma, submission))) throw notAppealable;

  // A constraint of another lab, or one that does not exist, has no verdict here.
  const verdict = await prisma.constraintVerdict.findUnique({
    where: {
      submissionId_constraintId: { submissionId, constraintId: input.constraintId }
    },
    include: { constraint: true, appeal: { select: { id: true } } }
  });
  if (
    !verdict ||
    verdict.constraint.deduction <= 0 ||
    finalOutcome(verdict) !== 'VIOLATION'
  ) {
    throw notAppealable;
  }

  const alreadyAppealed = new ApiError(
    'APPEAL_EXISTS',
    'This deduction was appealed before; each deduction is appealed once.'
  );
  if (verdict.appeal) throw alreadyAppealed;

  if (now.getTime() - submission.lab.publishedAt.getTime() > APPEAL_WINDOW_MS) {
    throw new ApiError(
      'APPEAL_WINDOW_CLOSED',
      'Appeals close 7 days after the marks are published.'
    );
  }

  try {
    const appeal = await prisma.appeal.create({
      data: {
        verdictId: verdict.id,
        submissionId,
        studentId: user.id,
        explanation: input.explanation
      },
      include: APPEAL_WITH_CONTEXT
    });
    return appealView(appeal, false);
  } catch (error) {
    // Two requests at once: the unique verdictId lets exactly one through.
    if (isUniqueViolation(error)) throw alreadyAppealed;
    throw error;
  }
}

export async function listAppeals(user: AuthenticatedUser, labId: string) {
  const { lab, access } = await requireLabAccess(user, labId);
  if (!access.isStaff && !access.isEnrolledStudent) {
    throw new ApiError(
      'FORBIDDEN',
      'You are not a member of the class that owns this lab.'
    );
  }
  if (lab.status !== LabStatus.PUBLISHED) return [];

  const appeals = await prisma.appeal.findMany({
    where: {
      submission: { labId },
      ...(access.isStaff ? {} : { studentId: user.id })
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    include: APPEAL_WITH_CONTEXT
  });
  return appeals.map((a) => appealView(a, access.isStaff));
}

export async function decideAppeal(
  user: AuthenticatedUser,
  appealId: string,
  input: { decision: AppealDecision; reason: string },
  now: Date = new Date()
) {
  const found = await prisma.appeal.findUnique({
    where: { id: appealId },
    select: {
      status: true,
      submissionId: true,
      submission: { select: { labId: true, lab: { select: { classId: true } } } }
    }
  });
  if (!found) throw new ApiError('APPEAL_NOT_FOUND', `Appeal ${appealId} was not found.`);

  const access = await getClassAccess(user, found.submission.lab.classId);
  if (!access.isStaff) {
    throw new ApiError(
      'FORBIDDEN',
      'Only a TA of this class or an admin decides appeals.'
    );
  }

  const decided = new ApiError('APPEAL_DECIDED', 'This appeal was already decided.');
  if (found.status !== AppealStatus.PENDING) throw decided;

  const { submissionId } = found;
  const { labId } = found.submission;

  await prisma.$transaction(async (tx) => {
    await lockSubmission(tx, submissionId);
    const before = await markOf(tx, submissionId, labId);

    // Compare-and-set on PENDING: of two decisions at once exactly one is stored.
    const { count } = await tx.appeal.updateMany({
      where: { id: appealId, status: AppealStatus.PENDING },
      data: {
        status: input.decision,
        reason: input.reason,
        decidedById: user.id,
        decidedAt: now
      }
    });
    if (count === 0) throw decided;

    if (input.decision === 'ACCEPTED') {
      // The formula now leaves this deduction out; a mark set by hand is never lowered.
      const { formula } = await markOf(tx, submissionId, labId);
      await tx.markChange.create({
        data: {
          submissionId,
          kind: MarkChangeKind.APPEAL_ACCEPTED,
          oldScore: before.current,
          newScore: Math.max(before.current, formula),
          reason: input.reason,
          appealId,
          changedById: user.id,
          createdAt: now
        }
      });
    }
  });

  const appeal = await prisma.appeal.findUniqueOrThrow({
    where: { id: appealId },
    include: APPEAL_WITH_CONTEXT
  });
  return appealView(appeal, true);
}

export async function adjustMark(
  user: AuthenticatedUser,
  submissionId: string,
  input: { score: number; reason: string },
  now: Date = new Date()
) {
  const submission = await prisma.submission.findUnique({
    where: { id: submissionId },
    select: {
      id: true,
      labId: true,
      studentId: true,
      lab: { select: { classId: true, status: true } }
    }
  });
  if (!submission) {
    throw new ApiError(
      'SUBMISSION_NOT_FOUND',
      `Submission ${submissionId} was not found.`
    );
  }

  const access = await getClassAccess(user, submission.lab.classId);
  if (!access.isStaff) {
    throw new ApiError('FORBIDDEN', 'Only a TA of this class or an admin changes marks.');
  }
  if (submission.lab.status !== LabStatus.PUBLISHED) {
    throw new ApiError(
      'RESULTS_NOT_PUBLISHED',
      'Before publish, change the outcome in the review queue instead.'
    );
  }

  const change = await prisma.$transaction(async (tx) => {
    await lockSubmission(tx, submissionId);
    if (!(await isCountedSubmission(tx, submission))) {
      throw new ApiError(
        'SUBMISSION_NOT_COUNTED',
        "Only the student's counted submission carries a mark."
      );
    }
    const { current } = await markOf(tx, submissionId, submission.labId);
    return tx.markChange.create({
      data: {
        submissionId,
        kind: MarkChangeKind.MANUAL_ADJUSTMENT,
        oldScore: current,
        newScore: input.score,
        reason: input.reason,
        changedById: user.id,
        createdAt: now
      },
      include: MARK_CHANGE_INCLUDE
    });
  });
  return toMarkChange(change, true);
}
