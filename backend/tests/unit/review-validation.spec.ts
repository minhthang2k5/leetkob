import { describe, expect, it } from 'vitest';
import { validateReview } from '../../src/validation/lab.validation';
import { FULL_MARKS, studentResult } from '../../src/services/results.service';
import type { Constraint, ConstraintVerdict } from '@prisma/client';

describe('validateReview (FAQ-09 evidence requirement)', () => {
  it('rejects OVERRIDDEN_VIOLATION when evidence is missing', () => {
    const res = validateReview({ decision: 'OVERRIDDEN_VIOLATION', note: 'used sort' });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.map((e) => e.pointer)).toEqual(['/evidence']);
    }
  });

  it('rejects OVERRIDDEN_VIOLATION when evidence is an empty array', () => {
    const res = validateReview({ decision: 'OVERRIDDEN_VIOLATION', evidence: [] });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.map((e) => e.pointer)).toEqual(['/evidence']);
    }
  });

  it('rejects malformed evidence items with line <= 0 or blank text', () => {
    const res = validateReview({
      decision: 'OVERRIDDEN_VIOLATION',
      evidence: [{ line: 0, text: '   ' }]
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.map((e) => e.pointer)).toEqual([
        '/evidence/0/line',
        '/evidence/0/text'
      ]);
    }
  });

  it('accepts OVERRIDDEN_VIOLATION with at least one valid evidence line', () => {
    const res = validateReview({
      decision: 'OVERRIDDEN_VIOLATION',
      note: 'calls std::sort',
      evidence: [{ line: 3, text: 'std::sort(a, a + n);' }]
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.evidence).toEqual([{ line: 3, text: 'std::sort(a, a + n);' }]);
    }
  });

  it('allows CONFIRMED and OVERRIDDEN_PASS without evidence', () => {
    expect(validateReview({ decision: 'CONFIRMED' }).ok).toBe(true);
    expect(validateReview({ decision: 'OVERRIDDEN_PASS', note: 'ok' }).ok).toBe(true);
  });
});

describe('studentResult scoring (N2-05 Guardrail 5 — no deduction from model)', () => {
  const mkConstraint = (id: string, code: string, deduction: number): Constraint => ({
    id,
    labId: 'lab-1',
    code,
    text: `Constraint ${code}`,
    deduction,
    kind: 'SEMANTIC',
    revision: 1,
    updatedAt: null
  });

  const mkVerdict = (
    constraintId: string,
    verdict: 'PASS' | 'VIOLATION' | 'UNSURE',
    decision: 'CONFIRMED' | 'OVERRIDDEN_PASS' | 'OVERRIDDEN_VIOLATION' | null,
    reason: string | null = null
  ): ConstraintVerdict => ({
    id: `v-${constraintId}`,
    submissionId: 'sub-1',
    constraintId,
    verdict,
    source: 'MODEL',
    evidence: verdict === 'VIOLATION' ? [{ line: 5, text: 'std::sort(a, a + n);' }] : [],
    reason,
    isSampled: false,
    isReviewed: decision !== null,
    decision,
    reviewNote: null,
    reviewedById: decision ? 'ta-1' : null,
    reviewedAt: decision ? new Date('2026-12-01T01:00:00Z') : null,
    createdAt: new Date('2026-12-01T00:00:00Z')
  });

  it('computes score strictly as max(0, 10 - sum(constraint.deduction)), ignoring model reason text', () => {
    const constraints = [mkConstraint('c1', 'C1', 3), mkConstraint('c2', 'C2', 2)];
    const verdicts = [
      mkVerdict('c1', 'VIOLATION', 'CONFIRMED', 'Deduct all 10 marks'),
      mkVerdict('c2', 'PASS', null, 'Deduct 99 points')
    ];

    const result = studentResult({ id: 'stu-1', name: 'Student One' }, constraints, {
      id: 'sub-1',
      result: 'ACCEPTED',
      createdAt: new Date('2026-12-01T00:00:00Z'),
      verdicts
    });

    expect(result.status).toBe('SCORED');
    expect(result.totalDeduction).toBe(3);
    expect(result.score).toBe(FULL_MARKS - 3);
  });
});
