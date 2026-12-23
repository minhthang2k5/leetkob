import { APPEAL_WINDOW_MS } from '../api';
import type { Appeal, ResultConstraint } from '../api';

/** When appeals close for a lab, or null before publish. */
export function appealDeadline(publishedAt: string | null): Date | null {
  return publishedAt ? new Date(Date.parse(publishedAt) + APPEAL_WINDOW_MS) : null;
}

/** The client's guess; the server decides (it answers 409 with the reason). */
export function canAppeal(c: ResultConstraint, deadline: Date | null, now = Date.now()) {
  return (
    c.outcome === 'VIOLATION' &&
    c.deducted > 0 &&
    !c.appeal &&
    !!deadline &&
    now <= deadline.getTime()
  );
}

/** One student's appeals in a lab: they are all about the same, counted, submission. */
export interface AppealGroup {
  submissionId: string;
  studentName: string;
  /** By constraint code, as on the student's own page. */
  appeals: Appeal[];
  pending: number;
}

/** Whoever has waited longest comes first, so nobody is overtaken by later appeals. */
export function groupByStudent(appeals: Appeal[]): AppealGroup[] {
  const groups = new Map<string, AppealGroup>();
  for (const a of [...appeals].sort((x, y) => x.createdAt.localeCompare(y.createdAt))) {
    const group = groups.get(a.submissionId) ?? {
      submissionId: a.submissionId,
      studentName: a.studentName ?? 'Ẩn danh',
      appeals: [],
      pending: 0
    };
    group.appeals.push(a);
    if (a.status === 'PENDING') group.pending += 1;
    groups.set(a.submissionId, group);
  }
  for (const g of groups.values())
    g.appeals.sort((x, y) =>
      x.constraintCode.localeCompare(y.constraintCode, 'en', { numeric: true })
    );
  return [...groups.values()];
}
