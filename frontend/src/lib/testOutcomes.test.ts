import { describe, expect, it } from 'vitest';
import type { Submission } from '../api';
import { testOutcomes } from './testOutcomes';

const sub = (part: Partial<Submission>) =>
  ({
    status: 'JUDGED',
    result: 'WRONG_ANSWER',
    testsPassed: 2,
    testsTotal: 5,
    ...part
  }) as Submission;
const states = (s: Submission) => testOutcomes(s).map((t) => t.state);

describe('testOutcomes', () => {
  it('passes up to the failing test, names its result, and marks the rest as not run', () => {
    expect(states(sub({}))).toEqual(['PASSED', 'PASSED', 'FAILED', 'NOT_RUN', 'NOT_RUN']);
    expect(testOutcomes(sub({}))[2]).toMatchObject({ number: 3, label: 'Sai kết quả' });
    expect(testOutcomes(sub({ result: 'TIME_LIMIT', testsPassed: 0 }))[0].label).toBe(
      'Quá thời gian'
    );
  });

  it('passes every test of an Accepted submission', () => {
    const s = sub({ result: 'ACCEPTED', testsPassed: 3, testsTotal: 3 });
    expect(states(s)).toEqual(['PASSED', 'PASSED', 'PASSED']);
  });

  it('has nothing to show before judging, or when the code did not compile', () => {
    for (const part of [
      { status: 'QUEUED', result: null, testsPassed: null, testsTotal: null },
      { status: 'FAILED', result: null, testsPassed: null, testsTotal: null },
      { result: 'COMPILE_ERROR', testsPassed: 0 }
    ] as Partial<Submission>[])
      expect(testOutcomes(sub(part))).toEqual([]);
  });
});
