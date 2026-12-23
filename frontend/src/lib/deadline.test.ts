import { describe, expect, it } from 'vitest';
import type { Submission } from '../api';
import {
  countedId,
  defaultDue,
  formatDue,
  fromInputs,
  pollWhileOpen,
  timeLeft,
  toInputs,
  toIsoDay
} from './deadline';

const NOW = new Date(2026, 11, 23, 10, 0).getTime();
const after = (ms: number) => new Date(NOW + ms).toISOString();
const MINUTE = 60_000;

describe('deadline', () => {
  it('rounds the time left down', () => {
    expect(timeLeft(after(30_000), NOW)).toBe('chưa tới 1 phút');
    expect(timeLeft(after(59 * MINUTE), NOW)).toBe('59 phút');
    expect(timeLeft(after(23.9 * 60 * MINUTE), NOW)).toBe('23 giờ');
    expect(timeLeft(after(47 * 60 * MINUTE), NOW)).toBe('1 ngày');
  });

  it('starts at 23:59 a week ahead and survives a round trip through the inputs', () => {
    const due = defaultDue(new Date(NOW));
    expect(formatDue(due.toISOString())).toBe('23:59, 30/12/2026');
    const { date, time } = toInputs(due);
    expect([date, time]).toEqual(['30/12/2026', '23:59']);
    expect(fromInputs(date, time)).toBe(due.toISOString());
  });

  it('refuses half-filled or impossible inputs', () => {
    expect(fromInputs('', '10:00')).toBeNull();
    expect(fromInputs('30/12/2026', '')).toBeNull();
    for (const day of ['31/02/2026', '12/30/2026', '30/12/26', '2026-12-30'])
      expect(fromInputs(day, '10:00')).toBeNull();
    for (const time of ['24:00', '10:60', '10h'])
      expect(fromInputs('30/12/2026', time)).toBeNull();
  });

  it('reads the day before the month', () => {
    expect(formatDue(fromInputs('12/10/2027', '9:05')!)).toBe('09:05, 12/10/2027');
    expect(toIsoDay('12/10/2027')).toBe('2027-10-12');
    expect(toIsoDay('1/2/2027')).toBe('2027-02-01');
  });

  it('asks again right after the deadline, at least once a minute, and not when closed', () => {
    expect(pollWhileOpen({ isOpen: true, dueAt: after(10_000) }, NOW)).toBe(10_500);
    expect(pollWhileOpen({ isOpen: true, dueAt: after(90 * MINUTE) }, NOW)).toBe(MINUTE);
    expect(pollWhileOpen({ isOpen: true, dueAt: null }, NOW)).toBe(MINUTE);
    expect(pollWhileOpen({ isOpen: false, dueAt: after(-1) }, NOW)).toBe(false);
    expect(pollWhileOpen(undefined, NOW)).toBe(false);
  });

  it('counts the last judged submission, skipping queued and failed ones', () => {
    const sub = (id: string, status: Submission['status']) =>
      ({ id, status }) as Submission;
    expect(
      countedId([
        sub('d', 'QUEUED'),
        sub('c', 'FAILED'),
        sub('b', 'JUDGED'),
        sub('a', 'JUDGED')
      ])
    ).toBe('b');
    expect(countedId([sub('d', 'QUEUED')])).toBeNull();
    expect(countedId(undefined)).toBeNull();
  });
});
