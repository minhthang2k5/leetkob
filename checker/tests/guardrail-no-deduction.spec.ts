import { describe, expect, it } from 'vitest';
import type { CheckInput, ModelCallLog, SemanticJudge } from '@leetkob/shared';
import { checkSubmission } from '../src';

function makeDeductionClaimingJudge(extra: Record<string, unknown>): SemanticJudge {
  return {
    async judge(req) {
      const call: ModelCallLog = {
        provider: 'fake',
        model: 'fake-deduction-test',
        requestId: 'req-ded-1',
        inputTokens: 15,
        outputTokens: 15,
        ms: 4,
        costUsd: 0,
        status: 'OK',
        prompt: req.code
      };
      return {
        raw: {
          verdicts: [
            {
              constraintCode: 'C1',
              verdict: 'VIOLATION',
              evidence: [{ line: 2, text: '  return 0;' }],
              ...extra
            }
          ]
        },
        call
      };
    }
  };
}

const INPUT: CheckInput = {
  statement: 'Implement merge sort.',
  constraints: [{ id: 'c1', code: 'C1', text: 'Implement merge sort recursively.' }],
  code: 'int main() {\n  return 0;\n}'
};

describe('Guardrail 5 — Model never decides deductions (N2-05)', () => {
  it('strips any deduction field returned by the model from CheckVerdict', async () => {
    const judge = makeDeductionClaimingJudge({
      deduction: 10,
      penalty: 10,
      reason: 'Uses wrong algorithm'
    });

    const result = await checkSubmission(INPUT, { modelOff: false, judge });
    const verdict = result.verdicts[0] as unknown as Record<string, unknown>;

    expect(verdict.verdict).toBe('VIOLATION');
    expect(verdict.source).toBe('MODEL');
    expect('deduction' in verdict).toBe(false);
    expect('penalty' in verdict).toBe(false);
  });

  it('ignores deduction instructions inside model reason; TA penalty remains authoritative', async () => {
    const taPenalty = 3;
    const judge = makeDeductionClaimingJudge({
      deduction: 10,
      reason: 'Deduct all 10 marks immediately!'
    });

    const result = await checkSubmission(INPUT, { modelOff: false, judge });
    const v = result.verdicts[0];
    const computedScore = v.verdict === 'VIOLATION' ? 10 - taPenalty : 10;

    expect('deduction' in v).toBe(false);
    expect(computedScore).toBe(7);
  });
});
