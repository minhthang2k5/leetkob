import type { Constraint, StudentResult } from '../api';

export interface PublishSummary {
  /** Mean over students with a mark; null when nobody has one. */
  average: number | null;
  /** Students who lose at least one mark. */
  deducted: number;
  /** Students with no Accepted submission: they get no mark and cannot submit any more. */
  withoutMark: string[];
  perConstraint: { constraint: Constraint; students: number }[];
}

/** What a TA should look at before publishing, computed from the marks preview. */
export function publishSummary(
  items: StudentResult[],
  constraints: Constraint[]
): PublishSummary {
  const marks = items.flatMap((i) => (i.score === null ? [] : [i.score]));
  return {
    average:
      marks.length === 0 ? null : marks.reduce((sum, m) => sum + m, 0) / marks.length,
    deducted: items.filter((i) => i.totalDeduction > 0).length,
    withoutMark: items.filter((i) => i.score === null).map((i) => i.studentName),
    perConstraint: constraints.map((constraint) => ({
      constraint,
      students: items.filter((i) =>
        i.constraints.some((c) => c.constraintId === constraint.id && c.deducted > 0)
      ).length
    }))
  };
}
