import type { LabSummary } from '../api';

/**
 * Where a lab stands, as the TA thinks about it:
 * - REVIEW: some verdicts still need a TA before marks can be published;
 * - OPEN: taking submissions, nothing waiting for review;
 * - PUBLISHED: marks are out.
 * A student only ever sees OPEN or PUBLISHED.
 */
export type LabState = 'REVIEW' | 'OPEN' | 'PUBLISHED';

export function labState(lab: LabSummary): LabState {
  if (lab.status === 'PUBLISHED') return 'PUBLISHED';
  if (lab.stats && pendingReviews(lab) > 0) return 'REVIEW';
  return 'OPEN';
}

export function pendingReviews(lab: LabSummary): number {
  if (!lab.stats || lab.status === 'PUBLISHED') return 0;
  return lab.stats.requiredReviews - lab.stats.reviewedRequired;
}

/** Has submissions, nothing left to review, marks not out: only the publish step remains. */
export function readyToPublish(lab: LabSummary): boolean {
  return (
    lab.status !== 'PUBLISHED' &&
    Boolean(lab.stats && lab.stats.submissions > 0) &&
    pendingReviews(lab) <= 0
  );
}

export const stateLabel: Record<LabState, string> = {
  REVIEW: 'Cần review',
  OPEN: 'Đang mở',
  PUBLISHED: 'Đã công bố'
};

/** 0..1, safe for an empty denominator. */
export const ratio = (done: number, total: number) =>
  total <= 0 ? 0 : Math.min(1, done / total);
