import { APPEAL_WINDOW_MS } from '../api';
import type { ResultConstraint } from '../api';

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
