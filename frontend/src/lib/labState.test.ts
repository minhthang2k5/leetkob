import { describe, expect, it } from 'vitest';
import type { LabStats, LabSummary } from '../api';
import { dueReviews, labState, pendingReviews, readyToPublish } from './labState';

const lab = (stats: Partial<LabStats>, status: LabSummary['status'] = 'DRAFT') =>
  ({
    id: 'l1',
    classId: 'c1',
    title: 'Lab',
    status,
    publishedAt: null,
    createdAt: '2026-12-23T00:00:00.000Z',
    dueAt: '2026-12-23T01:00:00.000Z',
    closedAt: null,
    isOpen: false,
    stats: {
      submissions: 2,
      studentsSubmitted: 2,
      students: 3,
      constraints: 1,
      requiredReviews: 4,
      reviewedRequired: 4,
      ...stats
    }
  }) satisfies LabSummary;

describe('reviews while the lab is open', () => {
  const waiting = lab({ reviewedRequired: 1 });

  it('are counted but not due, so the lab is not marked as needing review', () => {
    const open = { ...waiting, isOpen: true };
    expect(pendingReviews(open)).toBe(3);
    expect(dueReviews(open)).toBe(0);
    expect(labState(open)).toBe('OPEN');
  });

  it('become due once it closes', () => {
    expect(dueReviews(waiting)).toBe(3);
    expect(labState(waiting)).toBe('REVIEW');
  });
});

describe('readyToPublish', () => {
  it('is ready once every required review is done, or none was required', () => {
    expect(readyToPublish(lab({}))).toBe(true);
    expect(readyToPublish(lab({ requiredReviews: 0, reviewedRequired: 0 }))).toBe(true);
  });

  it('is not ready while a review is pending, with no submission, or once published', () => {
    expect(readyToPublish(lab({ reviewedRequired: 3 }))).toBe(false);
    expect(readyToPublish(lab({ submissions: 0 }))).toBe(false);
    expect(readyToPublish(lab({}, 'PUBLISHED'))).toBe(false);
  });

  it('is not ready while the lab still takes submissions', () => {
    expect(readyToPublish({ ...lab({}), isOpen: true })).toBe(false);
  });

  it('is not ready when the server sent no stats (a student)', () => {
    expect(readyToPublish({ ...lab({}), stats: undefined })).toBe(false);
  });
});
