import type { LabSummary, Submission } from '../api';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const pad = (n: number) => String(n).padStart(2, '0');

/** "23:59, 30/12/2026" in the viewer's time zone: a deadline always shows its year. */
export function formatDue(iso: string): string {
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}, ${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

/** "7 ngày", "5 giờ", "12 phút": the time left, rounded down so it never promises more. */
export function timeLeft(iso: string, now: number = Date.now()): string {
  const ms = new Date(iso).getTime() - now;
  if (ms < MINUTE) return 'chưa tới 1 phút';
  if (ms < HOUR) return `${Math.floor(ms / MINUTE)} phút`;
  if (ms < DAY) return `${Math.floor(ms / HOUR)} giờ`;
  return `${Math.floor(ms / DAY)} ngày`;
}

/** Values of the date and time inputs, in the viewer's time zone. */
export function toInputs(at: Date): { date: string; time: string } {
  return {
    date: `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`,
    time: `${pad(at.getHours())}:${pad(at.getMinutes())}`
  };
}

/** The inputs back to an instant with an offset, or null when they are not a real one. */
export function fromInputs(date: string, time: string): string | null {
  const at = new Date(`${date}T${time}`);
  return date && time && !Number.isNaN(at.getTime()) ? at.toISOString() : null;
}

/** What a new lab starts with: 23:59, a week from today. */
export function defaultDue(now: Date = new Date()): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7, 23, 59);
}

/**
 * How soon to ask the server again about a lab that is open: at its deadline, and at least
 * once a minute, because a TA may close it early. The server's clock decides `isOpen`.
 */
export function pollWhileOpen(
  lab: Pick<LabSummary, 'isOpen' | 'dueAt'> | undefined,
  now: number = Date.now()
): number | false {
  if (!lab?.isOpen) return false;
  const left = lab.dueAt ? new Date(lab.dueAt).getTime() - now : MINUTE;
  return Math.min(MINUTE, Math.max(1000, left + 500));
}

/**
 * The submission that counts (FAQ-02): the last judged one, whatever its result. A FAILED
 * one is a system error and is skipped. `subs` is newest first, as the API lists them.
 */
export function countedId(subs: Submission[] | undefined): string | null {
  return subs?.find((s) => s.status === 'JUDGED')?.id ?? null;
}
