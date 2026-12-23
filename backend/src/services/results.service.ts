import {
  Appeal,
  AppealStatus,
  Constraint,
  ConstraintVerdict,
  LabStatus,
  MarkChange,
  Prisma,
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

/** An appeal with the names the API shows to staff. */
export type AppealRow = Appeal & {
  student: { name: string };
  decidedBy: { name: string } | null;
};
export type MarkChangeRow = MarkChange & { changedBy: { name: string } | null };

export const APPEAL_INCLUDE = {
  student: { select: { name: true } },
  decidedBy: { select: { name: true } }
} as const;
export const MARK_CHANGE_INCLUDE = { changedBy: { select: { name: true } } } as const;

type VerdictRow = ConstraintVerdict & { appeal?: AppealRow | null };

type Counted = {
  id: string;
  createdAt: Date;
  verdicts: VerdictRow[];
  markChanges?: MarkChangeRow[];
};

function byCode(a: Constraint, b: Constraint): number {
  return a.code.localeCompare(b.code, 'en', { numeric: true });
}

/** Contract pa5-interfaces.md section 2. Names are for staff only. */
export function toAppeal(
  a: AppealRow,
  ctx: { labId: string; constraintId: string; constraintCode: string },
  isStaff: boolean
) {
  return {
    id: a.id,
    labId: ctx.labId,
    submissionId: a.submissionId,
    constraintId: ctx.constraintId,
    constraintCode: ctx.constraintCode,
    ...(isStaff ? { studentName: a.student.name } : {}),
    status: a.status,
    explanation: a.explanation,
    createdAt: a.createdAt.toISOString(),
    reason: a.reason,
    decidedAt: a.decidedAt?.toISOString() ?? null,
    ...(isStaff ? { decidedBy: a.decidedBy?.name ?? null } : {})
  };
}

/** Contract pa5-interfaces.md section 3. */
export function toMarkChange(m: MarkChangeRow, isStaff: boolean) {
  return {
    id: m.id,
    kind: m.kind,
    oldScore: m.oldScore,
    newScore: m.newScore,
    reason: m.reason,
    createdAt: m.createdAt.toISOString(),
    ...(isStaff ? { changedBy: m.changedBy?.name ?? null } : {})
  };
}

/** The outcome after review and appeals: an accepted appeal removes the deduction. */
function outcomeWithAppeal(v: VerdictRow | undefined): FinalOutcome {
  if (!v) return 'PENDING_REVIEW';
  if (v.appeal?.status === AppealStatus.ACCEPTED) return 'PASS';
  return finalOutcome(v);
}

/** B.7's formula, without the deductions removed by accepted appeals. */
export function formulaScore(constraints: Constraint[], verdicts: VerdictRow[]): number {
  const verdictOf = new Map(verdicts.map((v) => [v.constraintId, v]));
  const total = constraints.reduce(
    (sum, c) =>
      sum + (outcomeWithAppeal(verdictOf.get(c.id)) === 'VIOLATION' ? c.deduction : 0),
    0
  );
  return Math.max(0, FULL_MARKS - total);
}

/** The newScore of the latest change, or the formula when there is none (section 3). */
export function currentMark(
  constraints: Constraint[],
  verdicts: VerdictRow[],
  markChanges: Pick<MarkChange, 'seq' | 'newScore'>[]
): number {
  if (markChanges.length === 0) return formulaScore(constraints, verdicts);
  return markChanges.reduce((a, b) => (b.seq > a.seq ? b : a)).newScore;
}

export function studentResult(
  student: { id: string; name: string },
  constraints: Constraint[],
  counted: Counted | undefined,
  isStaff = false
) {
  if (!counted) {
    return {
      studentId: student.id,
      studentName: student.name,
      status: 'NO_ACCEPTED_SUBMISSION' as const,
      submissionId: null,
      submittedAt: null,
      // FAQ-04: no Accepted submission is worth 0; `status` tells it from a real 0.
      score: 0,
      totalDeduction: 0,
      constraints: [],
      markChanges: []
    };
  }

  const verdictOf = new Map(counted.verdicts.map((v) => [v.constraintId, v]));
  const rows = [...constraints].sort(byCode).map((c) => {
    const v = verdictOf.get(c.id);
    // A constraint with no verdict yet (still judging) is waiting, like an unreviewed one.
    const outcome = outcomeWithAppeal(v);
    const violation = outcome === 'VIOLATION' && v;
    const evidence = violation ? (v.evidence as { line: number; text: string }[]) : [];
    // FAQ-08: a proposal the TA rejected leaves no trace, so note and reason only show
    // with a deduction. The reason is the TA's note, or the automatic one when none.
    const note = violation ? v.reviewNote : null;
    const reason = violation ? (v.reviewNote ?? v.reason ?? null) : null;
    const appeal = v?.appeal
      ? toAppeal(
          v.appeal,
          { labId: c.labId, constraintId: c.id, constraintCode: c.code },
          isStaff
        )
      : null;
    return {
      constraintId: c.id,
      code: c.code,
      text: c.text,
      deduction: c.deduction,
      outcome,
      deducted: outcome === 'VIOLATION' ? c.deduction : 0,
      evidence,
      note,
      reason,
      appeal
    };
  });
  const totalDeduction = rows.reduce((sum, r) => sum + r.deducted, 0);
  const changes = [...(counted.markChanges ?? [])].sort((a, b) => a.seq - b.seq);

  return {
    studentId: student.id,
    studentName: student.name,
    status: 'SCORED' as const,
    submissionId: counted.id,
    submittedAt: counted.createdAt.toISOString(),
    score: currentMark(constraints, counted.verdicts, changes),
    totalDeduction,
    constraints: rows,
    markChanges: changes.map((m) => toMarkChange(m, isStaff))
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
    select: {
      id: true,
      studentId: true,
      createdAt: true,
      verdicts: { include: { appeal: { include: APPEAL_INCLUDE } } },
      markChanges: { include: MARK_CHANGE_INCLUDE }
    }
  });
  const latest = new Map<string, Counted>();
  for (const r of rows) if (!latest.has(r.studentId)) latest.set(r.studentId, r);
  return latest;
}

/** Whether this submission is its student's counted one in its lab. */
export async function isCountedSubmission(
  db: Prisma.TransactionClient,
  s: { id: string; labId: string; studentId: string }
): Promise<boolean> {
  const latest = await db.submission.findFirst({
    where: { labId: s.labId, studentId: s.studentId, result: 'ACCEPTED' },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: { id: true }
  });
  return latest?.id === s.id;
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
    items: students.map((s) =>
      studentResult(s, constraints, counted.get(s.id), access.isStaff)
    )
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
