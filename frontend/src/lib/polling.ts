import type { Submission } from '../api';

/** How often a page asks again while a submission is still in the queue or the sandbox. */
export const POLL_MS = 1500;

export const isInFlight = (s?: Pick<Submission, 'status'> | null): boolean =>
  s?.status === 'QUEUED' || s?.status === 'RUNNING';

/** For react-query's refetchInterval: poll only while something is unfinished. */
export function pollWhileInFlight(
  data?: Pick<Submission, 'status'> | Pick<Submission, 'status'>[] | null
): number | false {
  const list = Array.isArray(data) ? data : data ? [data] : [];
  return list.some(isInFlight) ? POLL_MS : false;
}
