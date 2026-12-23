import type { LabSummary } from '../api';

/**
 * Where a lab stands, as the TA thinks about it:
 * - OPEN: taking submissions; reviews can start but the list may still change (FAQ-02);
 * - REVIEW: closed, and some verdicts still need a TA before marks can be published;
 * - CLOSED: past its deadline or closed early, nothing waiting for review;
 * - PUBLISHED: marks are out.
 * A student never sees REVIEW.
 */
export type LabState = 'REVIEW' | 'OPEN' | 'CLOSED' | 'PUBLISHED';

export function labState(lab: LabSummary): LabState {
  if (lab.status === 'PUBLISHED') return 'PUBLISHED';
  if (lab.isOpen) return 'OPEN';
  return dueReviews(lab) > 0 ? 'REVIEW' : 'CLOSED';
}

/** Reviews left on the submissions that count now, also while the lab is open. */
export function pendingReviews(lab: LabSummary): number {
  if (!lab.stats || lab.status === 'PUBLISHED') return 0;
  return lab.stats.requiredReviews - lab.stats.reviewedRequired;
}

/** Reviews a TA has to do now: none while the lab is open, when the list may still change. */
export function dueReviews(lab: LabSummary): number {
  return lab.isOpen ? 0 : pendingReviews(lab);
}

/** Closed, has submissions, nothing left to review: only the publish step remains. */
export function readyToPublish(lab: LabSummary): boolean {
  return (
    lab.status !== 'PUBLISHED' &&
    !lab.isOpen &&
    Boolean(lab.stats && lab.stats.submissions > 0) &&
    pendingReviews(lab) <= 0
  );
}

export const stateLabel: Record<LabState, string> = {
  REVIEW: 'Cần review',
  OPEN: 'Đang mở',
  CLOSED: 'Hết hạn nộp',
  PUBLISHED: 'Đã công bố'
};

/** 0..1, safe for an empty denominator. */
export const ratio = (done: number, total: number) =>
  total <= 0 ? 0 : Math.min(1, done / total);
