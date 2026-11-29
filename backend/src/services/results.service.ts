import {
  Constraint,
  ConstraintVerdict,
  LabStatus,
  ReviewDecision,
  ReviewVerdict
} from '@prisma/client';
import { prisma } from '../utils/prisma';
import { ApiError } from '../utils/api-error';
import { AuthenticatedUser } from '../types/auth';
import { requireLabAccess } from './access.service';

/** Contract B.7: a lab is marked out of 10; each constraint's deduction comes off that. */
export const FULL_MARKS = 10;

export type FinalOutcome = 'PASS' | 'VIOLATION' | 'PENDING_REVIEW';

/** The outcome after review. The model's own verdict never leaves this function. */
export function finalOutcome(
  v: Pick<ConstraintVerdict, 'verdict' | 'decision' | 'isReviewed' | 'isSampled'>
): FinalOutcome {
  if (v.decision === ReviewDecision.OVERRIDDEN_PASS) return 'PASS';
  if (v.decision === ReviewDecision.OVERRIDDEN_VIOLATION) return 'VIOLATION';
  const needsReview = v.verdict !== ReviewVerdict.PASS || v.isSampled;
  if (needsReview && !v.isReviewed) return 'PENDING_REVIEW';
  // A confirmed UNSURE has no proof of a violation, so it deducts nothing.
  return v.verdict === ReviewVerdict.VIOLATION ? 'VIOLATION' : 'PASS';
}

type Counted = {
  id: string;
  createdAt: Date;
  verdicts: ConstraintVerdict[];
};

function byCode(a: Constraint, b: Constraint): number {
  return a.code.localeCompare(b.code, 'en', { numeric: true });
}

export function studentResult(
  student: { id: string; name: string },
  constraints: Constraint[],
  counted: Counted | undefined
) {
  if (!counted) {
    return {
      studentId: student.id,
      studentName: student.name,
      status: 'NO_ACCEPTED_SUBMISSION' as const,
      submissionId: null,
      submittedAt: null,
      score: null,
      totalDeduction: 0,
      constraints: []
    };
  }

  const verdictOf = new Map(counted.verdicts.map((v) => [v.constraintId, v]));
  const rows = [...constraints].sort(byCode).map((c) => {
    const v = verdictOf.get(c.id);
    // A constraint with no verdict yet (still judging) is waiting, like an unreviewed one.
    const outcome: FinalOutcome = v ? finalOutcome(v) : 'PENDING_REVIEW';
    const evidence =
      outcome === 'VIOLATION' && v
        ? (v.evidence as { line: number; text: string }[])
        : [];
    return {
      constraintId: c.id,
      code: c.code,
      text: c.text,
      deduction: c.deduction,
      outcome,
      deducted: outcome === 'VIOLATION' ? c.deduction : 0,
      evidence,
      note: v?.reviewNote ?? null
    };
  });
  const totalDeduction = rows.reduce((sum, r) => sum + r.deducted, 0);

  return {
    studentId: student.id,
    studentName: student.name,
    status: 'SCORED' as const,
    submissionId: counted.id,
    submittedAt: counted.createdAt.toISOString(),
    score: Math.max(0, FULL_MARKS - totalDeduction),
    totalDeduction,
    constraints: rows
  };
}

/** The latest ACCEPTED submission of each student (contract B.7, "counted submission"). */
async function countedSubmissions(labId: string, studentIds?: string[]) {
  const rows = await prisma.submission.findMany({
    where: {
      labId,
      result: 'ACCEPTED',
      ...(studentIds ? { studentId: { in: studentIds } } : {})
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: { id: true, studentId: true, createdAt: true, verdicts: true }
  });
  const latest = new Map<string, Counted>();
  for (const r of rows) if (!latest.has(r.studentId)) latest.set(r.studentId, r);
  return latest;
}

export async function getResults(user: AuthenticatedUser, labId: string) {
  const { lab, access } = await requireLabAccess(user, labId);
  if (!access.isStaff && !access.isEnrolledStudent) {
    throw new ApiError(
      'FORBIDDEN',
      'You are not a member of the class that owns this lab.'
    );
  }
  if (!access.isStaff && lab.status !== LabStatus.PUBLISHED) {
    throw new ApiError(
      'RESULTS_NOT_PUBLISHED',
      'Results appear here once the TA publishes the marks of this lab.'
    );
  }

  const constraints = await prisma.constraint.findMany({ where: { labId } });
  const students = access.isStaff
    ? (
        await prisma.classStudent.findMany({
          where: { classId: lab.classId },
          select: { user: { select: { id: true, name: true } } }
        })
      )
        .map((s) => s.user)
        .sort((a, b) => a.name.localeCompare(b.name, 'vi'))
    : [{ id: user.id, name: user.name }];

  const counted = await countedSubmissions(
    labId,
    students.map((s) => s.id)
  );

  return {
    labId,
    labStatus: lab.status,
    publishedAt: lab.publishedAt?.toISOString() ?? null,
    items: students.map((s) => studentResult(s, constraints, counted.get(s.id)))
  };
}

/** A student's own score for their lab card (contract B.4 `mine.score`). */
export async function ownScore(
  labId: string,
  student: { id: string; name: string },
  published: boolean
): Promise<number | null> {
  if (!published) return null;
  const constraints = await prisma.constraint.findMany({ where: { labId } });
  const counted = await countedSubmissions(labId, [student.id]);
  return studentResult(student, constraints, counted.get(student.id)).score;
}
