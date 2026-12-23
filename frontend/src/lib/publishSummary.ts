import type { Constraint, StudentResult } from '../api';

export interface PublishSummary {
  /** Mean over every student, 0s included; null for an empty class. */
  average: number | null;
  /** Students who lose at least one mark. */
  deducted: number;
  perConstraint: { constraint: Constraint; students: number }[];
}

/** What a TA should look at before publishing, computed from the marks preview. */
export function publishSummary(
  items: StudentResult[],
  constraints: Constraint[]
): PublishSummary {
  return {
    average:
      items.length === 0
        ? null
        : items.reduce((sum, i) => sum + i.score, 0) / items.length,
    deducted: items.filter((i) => i.totalDeduction > 0).length,
    perConstraint: constraints.map((constraint) => ({
      constraint,
      students: items.filter((i) =>
        i.constraints.some((c) => c.constraintId === constraint.id && c.deducted > 0)
      ).length
    }))
  };
}
