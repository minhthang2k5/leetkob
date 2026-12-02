import { describe, expect, it } from 'vitest';
import { checkSubmission, FakeJudge } from '../src';

// Independent student solution; no published eval cases or labels are used.
const input = {
  statement: 'Read n (0 <= n <= 1000) and print 1 + ... + n using recursion.',
  code: [
    '#include <iostream>',
    'int sum(int n) { return n == 0 ? 0 : n + sum(n - 1); }',
    'int main() { int n; std::cin >> n; std::cout << sum(n) << "\\n"; }'
  ].join('\n'),
  constraints: [
    { id: 'ban', code: 'C1', text: 'Do not use `std::sort`.' },
    { id: 'recursive', code: 'C2', text: 'Compute the sum recursively.' },
    { id: 'space', code: 'C3', text: 'Do not allocate an auxiliary array.' }
  ]
};

describe('N1-06 per-lab cost cap (contract A.3 rule 4)', () => {
  it.each([0.1, 0.12])('blocks every semantic constraint at spend %s', async (spent) => {
    const judge = new FakeJudge({ mode: 'valid' });
    const result = await checkSubmission(input, {
      modelOff: false,
      judge,
      labSpentUsd: spent,
      labCapUsd: 0.1
    });
    expect(judge.callsCount).toBe(0);
    expect(result.calls).toEqual([]);
    expect(result.verdicts).toEqual([
      expect.objectContaining({
        constraintCode: 'C1',
        verdict: 'PASS',
        source: 'HARD_RULE'
      }),
      ...['C2', 'C3'].map((constraintCode) =>
        expect.objectContaining({
          constraintCode,
          verdict: 'UNSURE',
          source: 'GUARDRAIL',
          evidence: [],
          reason: 'lab cost cap reached'
        })
      )
    ]);
  });

  it('calls the model below cap, with all semantic constraints in one request', async () => {
    const judge = new FakeJudge({ mode: 'valid' });
    const result = await checkSubmission(input, {
      modelOff: false,
      judge,
      labSpentUsd: 0.099,
      labCapUsd: 0.1
    });
    expect(judge.callsCount).toBe(1);
    expect(result.calls).toHaveLength(1);
    expect(result.verdicts.map((v) => [v.constraintCode, v.verdict, v.source])).toEqual([
      ['C1', 'PASS', 'HARD_RULE'],
      ['C2', 'PASS', 'MODEL'],
      ['C3', 'PASS', 'MODEL']
    ]);
    expect(
      JSON.parse(result.calls[0].prompt).constraints.map((c: { code: string }) => c.code)
    ).toEqual(['C2', 'C3']);
  });

  it('retains a hard-rule violation even when semantic checking is blocked', async () => {
    const judge = new FakeJudge({ mode: 'valid' });
    const result = await checkSubmission(
      {
        ...input,
        code: [
          '#include <algorithm>',
          'int main() { int a[3] = {3, 1, 2}; std::sort(a, a + 3); }'
        ].join('\n')
      },
      { modelOff: false, judge, labSpentUsd: 0.12, labCapUsd: 0.1 }
    );
    expect(judge.callsCount).toBe(0);
    expect(result.verdicts[0]).toMatchObject({
      verdict: 'VIOLATION',
      source: 'HARD_RULE'
    });
    expect(result.verdicts.slice(1).every((v) => v.verdict === 'UNSURE')).toBe(true);
  });
});
