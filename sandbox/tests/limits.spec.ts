import { describe, expect, it } from 'vitest';
import { DEFAULT_LIMITS } from '../src';

describe('sandbox defaults', () => {
  it('match the contract (A.1)', () => {
    expect(DEFAULT_LIMITS).toEqual({
      cpuSeconds: 1,
      wallSeconds: 3,
      memoryMb: 256,
      pids: 16,
      outputBytes: 1024 * 1024
    });
  });
});
