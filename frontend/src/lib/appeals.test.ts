import { describe, expect, it } from 'vitest';
import type { Appeal } from '../api';
import { groupByStudent } from './appeals';

const appeal = (
  submissionId: string,
  constraintCode: string,
  minute: number,
  status: Appeal['status'] = 'PENDING'
) =>
  ({
    id: `${submissionId}-${constraintCode}`,
    submissionId,
    studentName: `SV ${submissionId}`,
    constraintCode,
    status,
    createdAt: new Date(Date.UTC(2026, 11, 23, 7, minute)).toISOString()
  }) as Appeal;

describe('groupByStudent', () => {
  it('gathers a student’s appeals, by constraint, and counts the ones still waiting', () => {
    const [an] = groupByStudent([
      appeal('an', 'C10', 1),
      appeal('an', 'C2', 3, 'REJECTED'),
      appeal('an', 'C1', 2)
    ]);
    expect(an.appeals.map((a) => a.constraintCode)).toEqual(['C1', 'C2', 'C10']);
    expect(an).toMatchObject({ studentName: 'SV an', pending: 2 });
  });

  it('puts the longest wait first, whatever order the API used', () => {
    const groups = groupByStudent([appeal('late', 'C1', 9), appeal('early', 'C1', 1)]);
    expect(groups.map((g) => g.submissionId)).toEqual(['early', 'late']);
    expect(groupByStudent([])).toEqual([]);
  });
});
