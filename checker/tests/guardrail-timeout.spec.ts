import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CheckInput } from '@leetkob/shared';
import { checkHardRule, checkSubmission, FakeJudge } from '../src';

describe('Guardrail 3 — Timeout handling (N2-04)', () => {
  beforeAll(async () => {
    // Warm up web-tree-sitter WASM before fake timers replace global setTimeout.
    await checkHardRule(
      { id: 'w', code: 'W', text: 'Do not use `std::sort`.' },
      'int main(){}'
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('turns semantic constraints into UNSURE (timeout) while keeping HARD_RULE verdicts', async () => {
    vi.useFakeTimers();

    const judge = new FakeJudge({ mode: 'slow', delayMs: 500 });
    const input: CheckInput = {
      statement: 'Implement merge sort.',
      constraints: [
        { id: 'c1', code: 'C1', text: 'Do not use `std::sort`.' },
        { id: 'c2', code: 'C2', text: 'Implement merge sort recursively.' }
      ],
      code: [
        '#include <algorithm>',
        'int main() {',
        '  int a[2] = {2, 1};',
        '  std::sort(a, a + 2);',
        '  return 0;',
        '}'
      ].join('\n')
    };

    const pending = checkSubmission(input, { modelOff: false, judge, timeoutMs: 50 });
    await vi.advanceTimersByTimeAsync(60);
    const result = await pending;

    expect(result.calls).toHaveLength(1);
    expect(result.calls[0].status).toBe('TIMEOUT');
    expect(result.verdicts[0]).toMatchObject({
      constraintId: 'c1',
      verdict: 'VIOLATION',
      source: 'HARD_RULE',
      evidence: [{ line: 4, text: 'std::sort(a, a + 2);' }]
    });
    expect(result.verdicts[1]).toMatchObject({
      constraintId: 'c2',
      verdict: 'UNSURE',
      source: 'GUARDRAIL',
      evidence: [],
      reason: 'timeout'
    });
  });
});
