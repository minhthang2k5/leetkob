import { LabStatus, Prisma, Role, Submission } from '@prisma/client';
import { prisma } from '../utils/prisma';
import { ApiError } from '../utils/api-error';
import { AuthenticatedUser } from '../types/auth';
import { currentTraceparent } from '../utils/trace-context';
import { getClassAccess, requireLabAccess } from './access.service';
import { isPastDeadline } from './counted.service';

/** Contract B.5: at most 5 submissions per student per lab in a sliding 10 minutes. */
export const SUBMISSION_LIMIT = 5;
export const SUBMISSION_WINDOW_MS = 10 * 60 * 1000;

type WithStudent = Submission & { student: { name: string } };

/**
 * Contract B.5. `studentName` only for staff. Never any verdict or deduction: those
 * reach a student only after publish, through another route.
 */
export function toSubmission(s: WithStudent, isStaff: boolean) {
  return {
    id: s.id,
    labId: s.labId,
    ...(isStaff ? { studentName: s.student.name } : {}),
    createdAt: s.createdAt.toISOString(),
    judgedAt: s.judgedAt?.toISOString() ?? null,
    status: s.status,
    result: s.result,
    testsPassed: s.testsPassed,
    testsTotal: s.testsTotal,
    compileOutput: s.compileOutput
  };
}

const includeStudent = { student: { select: { name: true } } } as const;

function findByIdempotencyKey(
  db: Prisma.TransactionClient | typeof prisma,
  studentId: string,
  labId: string,
  idempotencyKey: string
) {
  return db.submission.findUnique({
    where: {
      studentId_labId_idempotencyKey: {
        studentId,
        labId,
        idempotencyKey
      }
    },
    include: includeStudent
  });
}

function matchIdempotentRow(existing: WithStudent, code: string) {
  if (existing.code !== code) {
    throw new ApiError(
      'IDEMPOTENCY_KEY_REUSED',
      'Idempotency key reused with different submission code.'
    );
  }
  return { submission: toSubmission(existing, false), replayed: true };
}

export async function submitWithIdempotency(
  user: AuthenticatedUser,
  labId: string,
  code: string,
  idempotencyKey?: string,
  now: Date = new Date()
) {
  const { access } = await requireLabAccess(user, labId);
  if (!access.isEnrolledStudent) {
    throw new ApiError('FORBIDDEN', 'Only a student enrolled in this class can submit.');
  }

  // Contract pa5-interfaces.md 5: replay runs before LAB_PUBLISHED and rate limit.
  if (idempotencyKey !== undefined) {
    const existing = await findByIdempotencyKey(prisma, user.id, labId, idempotencyKey);
    if (existing) {
      return matchIdempotentRow(existing, code);
    }
  }

  const traceparent = currentTraceparent();
  try {
    return await prisma.$transaction(async (tx) => {
      // Share-lock the lab row before checking status so publish waits for any in-flight
      // submit to commit or roll back before counting queued/running submissions.
      const labRows = await tx.$queryRaw<
        Array<{ status: string; dueAt: Date | null; closedAt: Date | null }>
      >`
        SELECT status::text AS status, "dueAt", "closedAt"
        FROM labs WHERE id = ${labId} FOR SHARE
      `;
      if (labRows.length === 0) {
        throw new ApiError('NOT_FOUND', `Lab with ID ${labId} was not found.`);
      }

      if (idempotencyKey !== undefined) {
        const existingInTx = await findByIdempotencyKey(
          tx,
          user.id,
          labId,
          idempotencyKey
        );
        if (existingInTx) {
          return matchIdempotentRow(existingInTx, code);
        }
      }

      if (labRows[0].status === LabStatus.PUBLISHED) {
        throw new ApiError(
          'LAB_PUBLISHED',
          'This lab is published and takes no more submissions.'
        );
      }
      // `now` is when the request arrived, so waiting for a lock never makes it late.
      if (isPastDeadline(labRows[0], now)) {
        throw new ApiError(
          'LAB_CLOSED',
          'The deadline has passed; this lab takes no more submissions.'
        );
      }

      // One lock per (student, lab) for the rest of this transaction: two requests at the
      // same moment are counted one after the other, so both cannot pass the limit.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${user.id}:${labId}`}))`;

      if (idempotencyKey !== undefined) {
        const existingUnderLock = await findByIdempotencyKey(
          tx,
          user.id,
          labId,
          idempotencyKey
        );
        if (existingUnderLock) {
          return matchIdempotentRow(existingUnderLock, code);
        }
      }

      const since = new Date(now.getTime() - SUBMISSION_WINDOW_MS);
      const recent = await tx.submission.findMany({
        where: { labId, studentId: user.id, createdAt: { gt: since } },
        orderBy: { createdAt: 'asc' },
        select: { createdAt: true }
      });
      if (recent.length >= SUBMISSION_LIMIT) {
        const freesAt =
          recent[recent.length - SUBMISSION_LIMIT].createdAt.getTime() +
          SUBMISSION_WINDOW_MS;
        const retryAfter = Math.max(1, Math.ceil((freesAt - now.getTime()) / 1000));
        throw new ApiError(
          'RATE_LIMITED',
          `At most ${SUBMISSION_LIMIT} submissions per ${SUBMISSION_WINDOW_MS / 60000} minutes for one lab.`,
          { headers: { 'Retry-After': String(retryAfter) } }
        );
      }

      // QUEUED is the job: the worker picks it up (contract A.4). Nothing is judged here.
      const created = await tx.submission.create({
        data: {
          labId,
          studentId: user.id,
          code,
          createdAt: now,
          traceparent,
          idempotencyKey: idempotencyKey ?? null
        },
        include: includeStudent
      });
      return { submission: toSubmission(created, false), replayed: false };
    });
  } catch (error) {
    // Handle unique violation outside $transaction since Postgres aborts a failed tx.
    if (
      idempotencyKey !== undefined &&
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      const existing = await findByIdempotencyKey(prisma, user.id, labId, idempotencyKey);
      if (existing) {
        return matchIdempotentRow(existing, code);
      }
    }
    throw error;
  }
}

export async function submit(
  user: AuthenticatedUser,
  labId: string,
  code: string,
  now: Date = new Date()
) {
  const { submission } = await submitWithIdempotency(user, labId, code, undefined, now);
  return submission;
}

export async function listSubmissions(user: AuthenticatedUser, labId: string) {
  const { access } = await requireLabAccess(user, labId);
  const rows = await prisma.submission.findMany({
    where: { labId, ...(access.isStaff ? {} : { studentId: user.id }) },
    orderBy: { createdAt: 'desc' },
    include: includeStudent
  });
  return rows.map((s) => toSubmission(s, access.isStaff));
}

export async function getSubmission(user: AuthenticatedUser, submissionId: string) {
  const s = await prisma.submission.findUnique({
    where: { id: submissionId },
    include: { ...includeStudent, lab: { select: { classId: true } } }
  });
  const notFound = new ApiError(
    'SUBMISSION_NOT_FOUND',
    `Submission ${submissionId} was not found.`
  );
  if (!s) throw notFound;

  if (user.role === Role.STUDENT) {
    // Another student's submission looks exactly like a missing one (contract B.5).
    if (s.studentId !== user.id) throw notFound;
    // Contract B.5: only the single-submission route carries the code, as submitted.
    return { ...toSubmission(s, false), code: s.code };
  }

  const access = await getClassAccess(user, s.lab.classId);
  if (!access.isStaff) {
    throw new ApiError(
      'FORBIDDEN',
      'You are not a TA of the class that owns this submission.'
    );
  }
  return { ...toSubmission(s, true), code: s.code };
}
