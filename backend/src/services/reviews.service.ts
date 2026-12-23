import {
  Constraint,
  ConstraintVerdict,
  LabStatus,
  Prisma,
  ReviewVerdict
} from '@prisma/client';
import { prisma } from '../utils/prisma';
import { ApiError } from '../utils/api-error';
import { AuthenticatedUser } from '../types/auth';
import { Decision, ReviewEvidenceLine } from '../validation/lab.validation';
import { getClassAccess, requireLabAccess } from './access.service';
import { countedSubmissionIds } from './counted.service';
import { pendingReviewWhere } from './lab.service';
import { toSubmission } from './submissions.service';

type VerdictWithConstraint = ConstraintVerdict & { constraint: Constraint };

/** Contract B.6: computed, never stored. */
export function requiresReview(v: ConstraintVerdict): boolean {
  return v.verdict !== ReviewVerdict.PASS || v.isSampled;
}

export function toVerdict(v: VerdictWithConstraint) {
  return {
    id: v.id,
    constraintId: v.constraintId,
    constraintCode: v.constraint.code,
    constraintText: v.constraint.text,
    deduction: v.constraint.deduction,
    verdict: v.verdict,
    source: v.source,
    evidence: v.evidence,
    reason: v.reason,
    requiresReview: requiresReview(v),
    isSampled: v.isSampled,
    isReviewed: v.isReviewed,
    decision: v.decision,
    reviewNote: v.reviewNote
  };
}

const byConstraintCode = (a: VerdictWithConstraint, b: VerdictWithConstraint) =>
  a.constraint.code.localeCompare(b.constraint.code, 'en', { numeric: true });

export async function getReviewQueue(user: AuthenticatedUser, labId: string) {
  const { lab, access } = await requireLabAccess(user, labId);
  if (!access.isStaff) {
    throw new ApiError(
      'FORBIDDEN',
      'Only a TA of this class or an admin sees the review queue.'
    );
  }

  const counted = await countedSubmissionIds(prisma, labId);
  const [submissions, pendingCount, modelCallGroups, reachedModelRows] =
    await Promise.all([
      prisma.submission.findMany({
        where: { id: { in: counted } },
        orderBy: { createdAt: 'desc' },
        include: {
          student: { select: { name: true } },
          verdicts: { include: { constraint: true } }
        }
      }),
      prisma.constraintVerdict.count({ where: pendingReviewWhere(counted) }),
      prisma.modelCall.groupBy({
        by: ['status'],
        where: { submission: { labId } },
        _count: { _all: true },
        _sum: { costUsd: true }
      }),
      prisma.modelCall.findMany({
        where: { submission: { labId } },
        distinct: ['submissionId'],
        select: { submissionId: true }
      })
    ]);

  let callsCount = 0;
  let okCalls = 0;
  let errorCalls = 0;
  let timeoutCalls = 0;
  let costUsd = 0;
  for (const group of modelCallGroups) {
    const count = group._count._all;
    callsCount += count;
    costUsd += group._sum.costUsd ?? 0;
    if (group.status === 'OK') okCalls += count;
    else if (group.status === 'API_ERROR') errorCalls += count;
    else if (group.status === 'TIMEOUT') timeoutCalls += count;
  }

  return {
    labId,
    labStatus: lab.status,
    pendingCount,
    modelUsage: {
      submissionsReachedModel: reachedModelRows.length,
      callsCount,
      okCalls,
      errorCalls,
      timeoutCalls,
      costUsd: Number(costUsd.toFixed(6))
    },
    items: submissions.map((s) => ({
      submission: toSubmission(s, true),
      // As submitted, comments included: the TA reads what the student wrote.
      code: s.code,
      verdicts: [...s.verdicts].sort(byConstraintCode).map(toVerdict)
    }))
  };
}

export async function reviewVerdict(
  user: AuthenticatedUser,
  verdictId: string,
  input: { decision: Decision; note: string | null; evidence?: ReviewEvidenceLine[] },
  now: Date = new Date()
) {
  const found = await prisma.constraintVerdict.findUnique({
    where: { id: verdictId },
    select: {
      verdict: true,
      submission: { select: { code: true, lab: { select: { classId: true } } } }
    }
  });
  if (!found) {
    throw new ApiError('VERDICT_NOT_FOUND', `Verdict ${verdictId} was not found.`);
  }

  const access = await getClassAccess(user, found.submission.lab.classId);
  if (!access.isStaff) {
    throw new ApiError('FORBIDDEN', 'Only a TA of this class or an admin can review.');
  }

  // FAQ-09: an UNSURE is not a proposal, so there is nothing to confirm. The TA says which.
  if (found.verdict === ReviewVerdict.UNSURE && input.decision === 'CONFIRMED') {
    throw new ApiError('INVALID_REQUEST', 'The request payload failed validation.', {
      errors: [
        {
          pointer: '/decision',
          detail: 'An UNSURE verdict needs OVERRIDDEN_PASS or OVERRIDDEN_VIOLATION.'
        }
      ]
    });
  }

  if (input.evidence && input.evidence.length > 0) {
    const lineCount = found.submission.code.split('\n').length;
    const outOfRange = input.evidence
      .map((item, idx) => ({ item, idx }))
      .filter(({ item }) => item.line > lineCount)
      .map(({ idx }) => ({
        pointer: `/evidence/${idx}/line`,
        detail: `Line number must be between 1 and ${lineCount}.`
      }));
    if (outOfRange.length > 0) {
      throw new ApiError('INVALID_REQUEST', 'The request payload failed validation.', {
        errors: outOfRange
      });
    }
  }

  // Compare-and-set (AGENTS.md): the write happens only while the lab is still DRAFT,
  // in the same statement, so a review can never land after publish.
  const { count } = await prisma.constraintVerdict.updateMany({
    where: { id: verdictId, submission: { lab: { status: LabStatus.DRAFT } } },
    data: {
      isReviewed: true,
      decision: input.decision,
      reviewNote: input.note,
      reviewedById: user.id,
      reviewedAt: now,
      ...(input.evidence !== undefined
        ? { evidence: input.evidence as unknown as Prisma.InputJsonValue }
        : {})
    }
  });
  if (count === 0) {
    throw new ApiError('LAB_PUBLISHED', 'The lab is published; its reviews are final.');
  }

  const updated = await prisma.constraintVerdict.findUniqueOrThrow({
    where: { id: verdictId },
    include: { constraint: true }
  });
  return toVerdict(updated);
}
