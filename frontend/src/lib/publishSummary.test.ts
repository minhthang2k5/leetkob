import { describe, expect, it } from 'vitest';
import type { Constraint, ResultConstraint, StudentResult } from '../api';
import { publishSummary } from './publishSummary';

const constraints: Constraint[] = [
  { id: 'k1', code: 'C1', text: 'No std::sort.', deduction: 3, kind: 'BAN_LIST' },
  { id: 'k2', code: 'C2', text: 'Use recursion.', deduction: 2, kind: 'SEMANTIC' }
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
      deduction: c.deduction ?? 0,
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
  it('averages every mark, counts deductions and names who has no Accepted submission', () => {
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
    expect(s.withoutAccepted).toEqual(['Khoa']);
    expect(s.perConstraint.map((c) => c.students)).toEqual([2, 1]);
  });

  it('does not list an Accepted submission that lost every mark', () => {
    expect(publishSummary([row('Dung', 0, [8, 2])], constraints).withoutAccepted).toEqual(
      []
    );
  });

  it('has no average for an empty class', () => {
    expect(publishSummary([], constraints).average).toBeNull();
  });
});
