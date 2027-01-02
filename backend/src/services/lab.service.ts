import {
  LabStatus,
  Prisma,
  RecheckStatus,
  ReviewVerdict,
  Role,
  SubmissionStatus
} from '@prisma/client';
import { prisma } from '../utils/prisma';
import { AuthenticatedUser } from '../types/auth';
import { countedSubmissionIds, isOpen } from './counted.service';

/**
 * A required review still to do (publish.md 3.2): every VIOLATION, every UNSURE and the
 * sampled PASS verdicts of the counted submissions, not yet reviewed. The review queue
 * counts with the same filter.
 */
export function pendingReviewWhere(
  countedIds: string[]
): Prisma.ConstraintVerdictWhereInput {
  return {
    submissionId: { in: countedIds },
    isReviewed: false,
    OR: [
      { verdict: ReviewVerdict.VIOLATION },
      { verdict: ReviewVerdict.UNSURE },
      { isSampled: true }
    ]
  };
}

/** A recheck the worker still has to do; until then the verdict only says "waiting". */
export const UNFINISHED_RECHECK: RecheckStatus[] = [
  RecheckStatus.QUEUED,
  RecheckStatus.RUNNING
];

export interface PublishResult {
  receipt: {
    labId: string;
    status: 'PUBLISHED';
    publishedAt: string;
  };
  isReplay: boolean;
}

export type PublishErrorType =
  | 'FORBIDDEN_ROLE'
  | 'LAB_NOT_FOUND'
  | 'FORBIDDEN_CLASS'
  | 'LAB_OPEN'
  | 'SUBMISSIONS_PENDING'
  | 'RECHECKS_PENDING'
  | 'REVIEWS_PENDING';

export class PublishError extends Error {
  constructor(
    public readonly errorType: PublishErrorType,
    message: string,
    public readonly details?: { pendingCount?: number; pendingSubmissionsCount?: number }
  ) {
    super(message);
    this.name = 'PublishError';
  }
}

export async function publishLab(
  labId: string,
  user: AuthenticatedUser,
  now: Date = new Date()
): Promise<PublishResult> {
  // Step 3: Global Role Validation (Prevent Information Disclosure)
  // Students are rejected BEFORE checking lab existence to prevent probing valid UUIDs
  if (user.role === Role.STUDENT) {
    throw new PublishError(
      'FORBIDDEN_ROLE',
      'Students do not have permission to publish lab marks.'
    );
  }

  // Step 4: Resource Existence
  const lab = await prisma.lab.findUnique({
    where: { id: labId },
    include: {
      class: {
        include: {
          tas: {
            where: { userId: user.id }
          }
        }
      }
    }
  });

  if (!lab) {
    throw new PublishError('LAB_NOT_FOUND', `Lab with ID ${labId} was not found.`);
  }

  // Step 5: Class Ownership & Tenancy
  if (user.role === Role.TA) {
    const isAssigned = lab.class.tas.length > 0;
    if (!isAssigned) {
      throw new PublishError(
        'FORBIDDEN_CLASS',
        'TA is not assigned to the class that owns this lab.'
      );
    }
  }

  // Step 6-8: Lock the lab row, verify replay / pending submissions / pending reviews,
  // and publish atomically in one transaction (pa5-interfaces.md section 4).
  return prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<
      Array<{
        status: LabStatus;
        publishedAt: Date | null;
        dueAt: Date | null;
        closedAt: Date | null;
        resampleRequestedAt: Date | null;
      }>
    >`
      SELECT status::text AS status, "publishedAt", "dueAt", "closedAt", "resampleRequestedAt"
      FROM labs
      WHERE id = ${labId}
      FOR UPDATE
    `;
    if (locked.length === 0) {
      throw new PublishError('LAB_NOT_FOUND', `Lab with ID ${labId} was not found.`);
    }

    // Step 6: Idempotency Check (Safe Replay)
    if (locked[0].status === LabStatus.PUBLISHED && locked[0].publishedAt) {
      return {
        receipt: {
          labId,
          status: 'PUBLISHED' as const,
          publishedAt: locked[0].publishedAt.toISOString()
        },
        isReplay: true
      };
    }

    // Step 6b: Wait for the deadline (pa5-interfaces.md section 11)
    if (isOpen(locked[0], now)) {
      throw new PublishError(
        'LAB_OPEN',
        `Lab ${labId} still takes submissions: wait for the deadline or close it first.`
      );
    }

    // Step 7a: Wait for Queue (pa5-interfaces.md section 4)
    const pendingSubmissionsCount = await tx.submission.count({
      where: {
        labId,
        status: { in: [SubmissionStatus.QUEUED, SubmissionStatus.RUNNING] }
      }
    });
    if (pendingSubmissionsCount > 0) {
      throw new PublishError(
        'SUBMISSIONS_PENDING',
        `Lab ${labId} has ${pendingSubmissionsCount} queued or running submissions.`,
        { pendingSubmissionsCount }
      );
    }

    // Step 7a': Wait for rechecks and the PASS sample (pa6-interfaces.md section 5.5)
    const pendingRechecks = await tx.constraintRecheck.count({
      where: { submission: { labId }, status: { in: UNFINISHED_RECHECK } }
    });
    if (pendingRechecks > 0 || locked[0].resampleRequestedAt) {
      throw new PublishError(
        'RECHECKS_PENDING',
        pendingRechecks > 0
          ? `Lab ${labId} has ${pendingRechecks} verdicts being rechecked after a constraint changed.`
          : `Lab ${labId} is redrawing its review sample after a constraint was deleted.`
      );
    }

    // Step 7b: Business Invariant (Required Reviews Check)
    // Verdicts of this lab's counted submissions that need a TA (pa3-interfaces.md B.6).
    const pendingCount = await tx.constraintVerdict.count({
      where: pendingReviewWhere(await countedSubmissionIds(tx, labId))
    });

    if (pendingCount > 0) {
      throw new PublishError(
        'REVIEWS_PENDING',
        `Lab ${labId} has ${pendingCount} required reviews pending.`,
        { pendingCount }
      );
    }

    // Step 8: Atomic Publication (compare-and-set on status = DRAFT)
    const { count } = await tx.lab.updateMany({
      where: { id: labId, status: LabStatus.DRAFT },
      data: {
        status: LabStatus.PUBLISHED,
        publishedAt: new Date()
      }
    });

    const publishedLab = await tx.lab.findUniqueOrThrow({ where: { id: labId } });

    return {
      receipt: {
        labId: publishedLab.id,
        status: 'PUBLISHED' as const,
        publishedAt: publishedLab.publishedAt!.toISOString()
      },
      // The loser of a concurrent race gets the stored receipt, i.e. a replay.
      isReplay: count !== 1
    };
  });
}
