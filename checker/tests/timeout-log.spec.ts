import { describe, expect, it } from 'vitest';
import type { SemanticJudge } from '@leetkob/shared';
import { checkSubmission } from '../src';

describe('checkSubmission: the call log of a timed-out model call', () => {
  it('keeps the model name and the anonymised prompt that was sent', async () => {
    const neverAnswers: SemanticJudge & { model: string } = {
      model: 'test-model-1',
      judge: () => new Promise(() => undefined)
    };
    const code = ['// Student: Nguyen Van A - 23120000', 'int main() { return 0; }'].join(
      '\n'
    );

    const { verdicts, calls } = await checkSubmission(
      {
        statement: 'Return zero.',
        constraints: [{ id: 'c1', code: 'C1', text: 'Implement it recursively.' }],
        code
      },
      { modelOff: false, judge: neverAnswers, timeoutMs: 20 }
    );

    expect(verdicts[0]).toMatchObject({ verdict: 'UNSURE', reason: 'timeout' });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ status: 'TIMEOUT', model: 'test-model-1' });
    expect(calls[0].prompt).toContain('int main() { return 0; }');
    expect(calls[0].prompt).not.toContain('Nguyen Van A');
    expect(calls[0].prompt).not.toContain('23120000');
  });
});
