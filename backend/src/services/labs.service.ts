import { Constraint, Lab, LabStatus, TestCase } from '@prisma/client';
import { classifyConstraint } from '@leetkob/checker';
import { prisma } from '../utils/prisma';
import { ApiError } from '../utils/api-error';
import { AuthenticatedUser } from '../types/auth';
import { NewLab } from '../validation/lab.validation';
import { ClassAccess, requireClassAccess, requireLabAccess } from './access.service';
import { countedSubmissionIds, isOpen } from './counted.service';
import { pendingReviewWhere } from './lab.service';
import { ownScore } from './results.service';

// Response shapes of contract B.4.

export function toLabSummary(lab: Lab, now: Date = new Date()) {
  return {
    id: lab.id,
    classId: lab.classId,
    title: lab.title,
    status: lab.status,
    publishedAt: lab.publishedAt?.toISOString() ?? null,
    createdAt: lab.createdAt.toISOString(),
    dueAt: lab.dueAt?.toISOString() ?? null,
    closedAt: lab.closedAt?.toISOString() ?? null,
    isOpen: isOpen(lab, now)
  };
}

/**
 * Staff (TA of the class, admin) see everything. A student gets `tests: []`: hidden tests
 * stay on the server. Deductions are for everyone, so nobody loses marks to a rule they
 * could not read beforehand (FAQ-06).
 */
export function toLab(
  lab: Lab & {
    tests: TestCase[];
    constraints: Constraint[];
    constraintRevisions: { createdAt: Date }[];
  },
  isStaff: boolean
) {
  return {
    ...toLabSummary(lab),
    statement: lab.statement,
    limits: {
      cpuSeconds: lab.cpuSeconds,
      wallSeconds: lab.cpuSeconds * 3,
      memoryMb: lab.memoryMb
    },
    ...(isStaff ? { costCapUsd: lab.costCapUsd } : {}),
    tests: isStaff
      ? lab.tests.map((t) => ({ input: t.input, expectedOutput: t.expectedOutput }))
      : [],
    // C1, C2, ..., C10: numeric order, not string order.
    constraints: [...lab.constraints].sort(byCode).map(toConstraint),
    constraintsChangedAt: lab.constraintRevisions[0]?.createdAt.toISOString() ?? null
  };
}

/** With `revision` and `updatedAt`, students see that a rule changed (PA#6, section 5). */
export function toConstraint(c: Constraint) {
  return {
    id: c.id,
    code: c.code,
    text: c.text,
    kind: c.kind,
    deduction: c.deduction,
    revision: c.revision,
    updatedAt: c.updatedAt?.toISOString() ?? null
  };
}

function byCode(a: Constraint, b: Constraint): number {
  return a.code.localeCompare(b.code, 'en', { numeric: true });
}

const withDetails = {
  tests: { orderBy: { position: 'asc' } },
  constraints: true,
  // The latest edit or deletion only.
  constraintRevisions: {
    orderBy: { seq: 'desc' },
    take: 1,
    select: { createdAt: true }
  }
} as const;

/** Contract B.4 `stats`: the numbers on a TA's lab card. */
async function labStats(lab: Lab, students: number) {
  const required = pendingReviewWhere(await countedSubmissionIds(prisma, lab.id));
  const [submissions, submitters, constraints, requiredReviews, pending] =
    await Promise.all([
      prisma.submission.count({ where: { labId: lab.id } }),
      prisma.submission.groupBy({ by: ['studentId'], where: { labId: lab.id } }),
      prisma.constraint.count({ where: { labId: lab.id } }),
      // Every verdict that needs review, reviewed or not (pendingReviewWhere minus the isReviewed filter).
      prisma.constraintVerdict.count({ where: { ...required, isReviewed: undefined } }),
      prisma.constraintVerdict.count({ where: required })
    ]);
  return {
    submissions,
    studentsSubmitted: submitters.length,
    students,
    constraints,
    requiredReviews,
    reviewedRequired: requiredReviews - pending
  };
}

/** Contract B.4 `mine`: the numbers on a student's lab card. */
async function labMine(lab: Lab, user: AuthenticatedUser) {
  const [submissions, constraints, score] = await Promise.all([
    prisma.submission.count({ where: { labId: lab.id, studentId: user.id } }),
    prisma.constraint.count({ where: { labId: lab.id } }),
    ownScore(lab.id, user, lab.status === LabStatus.PUBLISHED)
  ]);
  return { submissions, constraints, score };
}

async function withCardData(
  lab: Lab,
  user: AuthenticatedUser,
  access: ClassAccess,
  students: number
) {
  if (access.isStaff)
    return { ...toLabSummary(lab), stats: await labStats(lab, students) };
  if (access.isEnrolledStudent)
    return { ...toLabSummary(lab), mine: await labMine(lab, user) };
  return toLabSummary(lab);
}

export async function listLabs(user: AuthenticatedUser, classId: string) {
  const access = await requireClassAccess(user, classId);
  const [labs, students] = await Promise.all([
    prisma.lab.findMany({ where: { classId }, orderBy: { createdAt: 'desc' } }),
    access.isStaff
      ? prisma.classStudent.count({ where: { classId } })
      : Promise.resolve(0)
  ]);
  return Promise.all(labs.map((lab) => withCardData(lab, user, access, students)));
}

export async function createLab(user: AuthenticatedUser, classId: string, input: NewLab) {
  const access = await requireClassAccess(user, classId);
  if (!access.isStaff) {
    throw new ApiError(
      'FORBIDDEN',
      'Only a TA of this class or an admin can create labs.'
    );
  }

  const lab = await prisma.lab.create({
    data: {
      classId,
      title: input.title,
      statement: input.statement,
      dueAt: input.dueAt,
      cpuSeconds: input.limits.cpuSeconds,
      memoryMb: input.limits.memoryMb,
      costCapUsd: input.costCapUsd,
      tests: {
        create: input.tests.map((t, position) => ({ position, ...t }))
      },
      constraints: {
        // The server decides the kind with the checker's own rule (contract A.2).
        create: input.constraints.map((c) => ({ ...c, kind: classifyConstraint(c.text) }))
      }
    },
    include: withDetails
  });
  return toLab(lab, true);
}

/** Contract pa5-interfaces.md section 11: closing a lab that is not open changes nothing. */
export async function closeLab(
  user: AuthenticatedUser,
  labId: string,
  now: Date = new Date()
) {
  const { access } = await requireLabAccess(user, labId);
  if (!access.isStaff) {
    throw new ApiError(
      'FORBIDDEN',
      'Only a TA of this class or an admin can close a lab.'
    );
  }
  // Compare-and-set (AGENTS.md): only a lab still open gets a closedAt, and only once.
  await prisma.lab.updateMany({
    where: {
      id: labId,
      status: LabStatus.DRAFT,
      closedAt: null,
      OR: [{ dueAt: null }, { dueAt: { gt: now } }]
    },
    data: { closedAt: now }
  });
  return toLabSummary(await prisma.lab.findUniqueOrThrow({ where: { id: labId } }), now);
}

export async function getLab(user: AuthenticatedUser, labId: string) {
  const { access } = await requireLabAccess(user, labId);
  const lab = await prisma.lab.findUniqueOrThrow({
    where: { id: labId },
    include: withDetails
  });
  return toLab(lab, access.isStaff);
}
