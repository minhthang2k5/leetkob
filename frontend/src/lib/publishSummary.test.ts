import { describe, expect, it } from 'vitest';
import type { Constraint, ResultConstraint, StudentResult } from '../api';
import { publishSummary } from './publishSummary';

const constraints: Constraint[] = [
  { id: 'k1', code: 'C1', text: 'No std::sort.', deduction: 3, kind: 'BAN_LIST' },
  { id: 'k2', code: 'C2', text: 'Use recursion.', deduction: 2, kind: 'SEMANTIC' }
];

const row = (name: string, score: number | null, lost: number[] = []): StudentResult => ({
  studentId: name,
  studentName: name,
  status: score === null ? 'NO_ACCEPTED_SUBMISSION' : 'SCORED',
  submissionId: score === null ? null : `s-${name}`,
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
  it('averages marks, counts deductions per constraint and names who has no mark', () => {
    const s = publishSummary(
      [row('An', 10), row('Bình', 7, [3, 0]), row('Dung', 5, [3, 2]), row('Khoa', null)],
      constraints
    );
    expect(s.average).toBeCloseTo(22 / 3);
    expect(s.deducted).toBe(2);
    expect(s.withoutMark).toEqual(['Khoa']);
    expect(s.perConstraint.map((c) => c.students)).toEqual([2, 1]);
  });

  it('has no average when nobody has a mark', () => {
    expect(publishSummary([row('Khoa', null)], constraints).average).toBeNull();
  });
});
