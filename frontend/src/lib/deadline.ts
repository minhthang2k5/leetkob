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

/** "30/12/2026" or "1/2/2027" to its parts; null when it is not a real day. */
export function parseDay(text: string): { d: number; m: number; y: number } | null {
  const match = /^\s*(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\s*$/.exec(text);
  if (!match) return null;
  const [d, m, y] = match.slice(1).map(Number);
  const at = new Date(y, m - 1, d);
  // Date rolls 31/02 over to March: a day that moved was not real.
  return at.getFullYear() === y && at.getMonth() === m - 1 && at.getDate() === d
    ? { d, m, y }
    : null;
}

/** The same day as a native date input wants it: "2026-12-30". */
export function toIsoDay(text: string): string | null {
  const day = parseDay(text);
  return day && `${day.y}-${pad(day.m)}-${pad(day.d)}`;
}

/** "9:05" or "23:59" to hours and minutes; null when it is not a time of day. */
function parseTime(text: string): { h: number; min: number } | null {
  const match = /^\s*(\d{1,2}):(\d{2})\s*$/.exec(text);
  if (!match) return null;
  const [h, min] = match.slice(1).map(Number);
  return h < 24 && min < 60 ? { h, min } : null;
}

/** Values of the day and time inputs, in the viewer's time zone. */
export function toInputs(at: Date): { date: string; time: string } {
  return {
    date: `${pad(at.getDate())}/${pad(at.getMonth() + 1)}/${at.getFullYear()}`,
    time: `${pad(at.getHours())}:${pad(at.getMinutes())}`
  };
}

/** The inputs back to an instant with an offset, or null when they are not a real one. */
export function fromInputs(date: string, time: string): string | null {
  const day = parseDay(date);
  const t = parseTime(time);
  return day && t ? new Date(day.y, day.m - 1, day.d, t.h, t.min).toISOString() : null;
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
