import { describe, expect, it } from 'vitest';
import type { Constraint, ResultConstraint, StudentResult } from '../api';
import { publishSummary } from './publishSummary';

const constraints: Constraint[] = [
  {
    id: 'k1',
    code: 'C1',
    text: 'No std::sort.',
    deduction: 3,
    kind: 'BAN_LIST',
    revision: 1,
    updatedAt: null
  },
  {
    id: 'k2',
    code: 'C2',
    text: 'Use recursion.',
    deduction: 2,
    kind: 'SEMANTIC',
    revision: 1,
    updatedAt: null
  }
];

const row = (
  name: string,
  score: number,
  lost: number[] = [],
  accepted = true
): StudentResult => ({
  studentId: name,
  studentName: name,
  status: accepted ? 'SCORED' : 'NO_ACCEPTED_SUBMISSION',
  submissionId: accepted ? `s-${name}` : null,
  submittedAt: null,
  score,
  totalDeduction: lost.reduce((a, b) => a + b, 0),
  constraints: constraints.map(
    (c, i): ResultConstraint => ({
      constraintId: c.id,
      code: c.code,
      text: c.text,
      deduction: c.deduction,
      outcome: lost[i] ? 'VIOLATION' : 'PASS',
      deducted: lost[i] ?? 0,
      evidence: [],
      note: null,
      reason: null,
      appeal: null
    })
  ),
  markChanges: []
});

describe('publishSummary', () => {
  it('averages every mark, 0s included, and counts deductions per constraint', () => {
    const s = publishSummary(
      [
        row('An', 10),
        row('Bình', 7, [3, 0]),
        row('Dung', 5, [3, 2]),
        row('Khoa', 0, [], false)
      ],
      constraints
    );
    expect(s.average).toBe(5.5);
    expect(s.deducted).toBe(2);
    expect(s.perConstraint.map((c) => c.students)).toEqual([2, 1]);
  });

  it('has no average for an empty class', () => {
    expect(publishSummary([], constraints).average).toBeNull();
  });
});
