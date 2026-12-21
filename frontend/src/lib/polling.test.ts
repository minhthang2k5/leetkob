import { describe, expect, it } from 'vitest';
import { POLL_MS, isInFlight, pollWhileInFlight } from './polling';

describe('pollWhileInFlight', () => {
  it('polls a single submission until it leaves the queue and the sandbox', () => {
    expect(pollWhileInFlight({ status: 'QUEUED' })).toBe(POLL_MS);
    expect(pollWhileInFlight({ status: 'RUNNING' })).toBe(POLL_MS);
    expect(pollWhileInFlight({ status: 'JUDGED' })).toBe(false);
    expect(pollWhileInFlight({ status: 'FAILED' })).toBe(false);
  });

  it('polls a list while any item is unfinished, and stops with no data', () => {
    expect(pollWhileInFlight([{ status: 'JUDGED' }, { status: 'RUNNING' }])).toBe(
      POLL_MS
    );
    expect(pollWhileInFlight([{ status: 'JUDGED' }, { status: 'FAILED' }])).toBe(false);
    expect(pollWhileInFlight([])).toBe(false);
    expect(pollWhileInFlight(undefined)).toBe(false);
    expect(isInFlight(null)).toBe(false);
  });
});
