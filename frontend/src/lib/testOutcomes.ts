import type { Submission } from '../api';
import { resultLabel } from './format';

export interface TestOutcome {
  number: number;
  state: 'PASSED' | 'FAILED' | 'NOT_RUN';
  label: string;
}

/**
 * Each test of a judged submission (FAQ-02). Tests run in order and stop at the first
 * failure (contract B.5), so the counts say it all: the first `testsPassed` passed, the next
 * one ended with `result`, the rest never ran. Empty when no test ran.
 */
export function testOutcomes(s: Submission): TestOutcome[] {
  const { status, result, testsPassed, testsTotal, testResults } = s;
  if (status !== 'JUDGED' || result === null || result === 'COMPILE_ERROR') return [];
  if (testResults !== null && testResults !== undefined) {
    return testResults.map((r, i) => ({
      number: i + 1,
      state: r === 'ACCEPTED' ? 'PASSED' : 'FAILED',
      label: r === 'ACCEPTED' ? 'Đạt' : resultLabel[r]
    }));
  }
  if (testsPassed === null || testsTotal === null) return [];
  return Array.from({ length: testsTotal }, (_, i) => {
    const number = i + 1;
    if (i < testsPassed) return { number, state: 'PASSED', label: 'Đạt' };
    return i === testsPassed
      ? { number, state: 'FAILED', label: resultLabel[result] }
      : { number, state: 'NOT_RUN', label: 'Chưa chạy' };
  });
}
