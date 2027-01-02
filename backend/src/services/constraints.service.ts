import {
  ConstraintAction,
  LabStatus,
  Prisma,
  RecheckStatus,
  ReviewDecision,
  ReviewVerdict,
  VerdictSource
} from '@prisma/client';
import { classifyConstraint } from '@leetkob/checker';
import { prisma } from '../utils/prisma';
import { ApiError } from '../utils/api-error';
import { AuthenticatedUser } from '../types/auth';
import { ConstraintEdit } from '../validation/lab.validation';
import { requireLabAccess } from './access.service';
import { countedSubmissionIds } from './counted.service';
import { toConstraint } from './labs.service';
import { verdictInForce } from './reviews.service';

// Editing the constraints of a lab that is not published: docs/contract/pa6-interfaces.md,
// section 5 (FAQ-07). The worker does the rechecking (sections 5.2 and 5.3).

type Tx = Prisma.TransactionClient;

/** What a verdict says from an edit until its recheck is done (section 5.1). */
export const CHANGED_REASON = 'constraint changed';

async function requireEditor(user: AuthenticatedUser, labId: string): Promise<void> {
  const { access } = await requireLabAccess(user, labId);
  if (!access.isStaff) {
    throw new ApiError(
      'FORBIDDEN',
      'Only a TA of this class or an admin can change constraints.'
    );
  }
}

/**
 * Locks the lab row, then reads the constraint. Publish and the worker's finish() take the
 * same lock first (section 5.3), so an edit never lands after publish and never deadlocks
 * with a submission that finishes at the same moment.
 */
async function lockConstraint(tx: Tx, labId: string, constraintId: string) {
  const [lab] = await tx.$queryRaw<{ status: LabStatus }[]>`
    SELECT status::text AS status FROM labs WHERE id = ${labId} FOR UPDATE`;
  const constraint = await tx.constraint.findFirst({
    where: { id: constraintId, labId }
  });
  if (!constraint) {
    throw new ApiError(
      'CONSTRAINT_NOT_FOUND',
      `Constraint ${constraintId} was not found in this lab.`
    );
  }
  if (lab.status === LabStatus.PUBLISHED) {
    throw new ApiError(
      'LAB_PUBLISHED',
      'The lab is published; its constraints are final.'
    );
  }
  return constraint;
}

/**
 * Section 5.1, rules 2 to 4: the verdicts of the counted submissions go back to waiting and
 * each gets one recheck. An older submission no longer carries a mark, so it is left alone.
 */
async function recheckCounted(
  tx: Tx,
  constraint: { id: string; labId: string; revision: number },
  editorId: string,
  now: Date
): Promise<void> {
  // Rows are held, so a review at the same moment is either seen here or refused after this.
  const verdicts = await tx.$queryRaw<
    {
      id: string;
      submissionId: string;
      verdict: ReviewVerdict;
      decision: ReviewDecision | null;
    }[]
  >`
    SELECT id, "submissionId", verdict::text AS verdict, decision::text AS decision
    FROM constraint_verdicts
    WHERE "constraintId" = ${constraint.id}
      AND "submissionId" = ANY(${await countedSubmissionIds(tx, constraint.labId)})
    ORDER BY id FOR UPDATE`;

  // FAQ-10: what a TA had decided is undone here, so the record says by whom and why.
  const undone = verdicts.filter(
    (v) => v.decision !== null && verdictInForce(v) !== ReviewVerdict.UNSURE
  );
  await tx.verdictChange.createMany({
    data: undone.map((v) => ({
      verdictId: v.id,
      oldVerdict: verdictInForce(v),
      newVerdict: ReviewVerdict.UNSURE,
      note: CHANGED_REASON,
      changedById: editorId,
      createdAt: now
    }))
  });
  await tx.constraintVerdict.updateMany({
    where: { id: { in: verdicts.map((v) => v.id) } },
    data: {
      verdict: ReviewVerdict.UNSURE,
      source: VerdictSource.GUARDRAIL,
      evidence: [],
      reason: CHANGED_REASON,
      isSampled: false,
      isReviewed: false,
      decision: null,
      reviewNote: null,
      reviewedById: null,
      reviewedAt: null
    }
  });

  await tx.constraintRecheck.updateMany({
    where: { constraintId: constraint.id, status: RecheckStatus.QUEUED },
    data: { status: RecheckStatus.DONE, finishedAt: now }
  });
  await tx.constraintRecheck.createMany({
    data: verdicts.map((v) => ({
      submissionId: v.submissionId,
      constraintId: constraint.id,
      revision: constraint.revision,
      createdAt: now
    }))
  });
}

export async function editConstraint(
  user: AuthenticatedUser,
  labId: string,
  constraintId: string,
  input: ConstraintEdit,
  now: Date = new Date()
) {
  await requireEditor(user, labId);
  return prisma.$transaction(async (tx) => {
    const before = await lockConstraint(tx, labId, constraintId);
    const text = input.text ?? before.text;
    const deduction = input.deduction ?? before.deduction;
    if (deduction > before.deduction) {
      throw new ApiError(
        'DEDUCTION_INCREASE',
        `The deduction of ${before.code} is ${before.deduction}; it can only be lowered.`
      );
    }
    if (text === before.text && deduction === before.deduction)
      return toConstraint(before);

    const after = await tx.constraint.update({
      where: { id: constraintId },
      data: {
        text,
        deduction,
        kind: classifyConstraint(text),
        revision: { increment: 1 },
        updatedAt: now
      }
    });
    await tx.constraintRevision.create({
      data: {
        labId,
        constraintId,
        constraintCode: before.code,
        action: ConstraintAction.EDITED,
        oldText: before.text,
        newText: text,
        oldDeduction: before.deduction,
        newDeduction: deduction,
        changedById: user.id,
        createdAt: now
      }
    });
    await recheckCounted(tx, after, user.id, now);
    return toConstraint(after);
  });
}

/** Section 5.4: its verdicts, their changes and its rechecks go with it (cascade). */
export async function deleteConstraint(
  user: AuthenticatedUser,
  labId: string,
  constraintId: string,
  now: Date = new Date()
): Promise<void> {
  await requireEditor(user, labId);
  await prisma.$transaction(async (tx) => {
    const before = await lockConstraint(tx, labId, constraintId);
    await tx.constraintRevision.create({
      data: {
        labId,
        constraintId,
        constraintCode: before.code,
        action: ConstraintAction.DELETED,
        oldText: before.text,
        oldDeduction: before.deduction,
        changedById: user.id,
        createdAt: now
      }
    });
    await tx.constraint.delete({ where: { id: constraintId } });
    // Fewer PASS verdicts may need another 10% sample; only the worker holds the seed.
    await tx.lab.update({ where: { id: labId }, data: { resampleRequestedAt: now } });
  });
}

/** Newest first. Students of the class see every change, not who made it. */
export async function listConstraintRevisions(user: AuthenticatedUser, labId: string) {
  const { access } = await requireLabAccess(user, labId);
  const rows = await prisma.constraintRevision.findMany({
    where: { labId },
    orderBy: { seq: 'desc' },
    include: { changedBy: { select: { name: true } } }
  });
  return rows.map((r) => ({
    id: r.id,
    constraintId: r.constraintId,
    constraintCode: r.constraintCode,
    action: r.action,
    oldText: r.oldText,
    newText: r.newText,
    oldDeduction: r.oldDeduction,
    newDeduction: r.newDeduction,
    createdAt: r.createdAt.toISOString(),
    ...(access.isStaff ? { changedBy: r.changedBy?.name ?? null } : {})
  }));
}
