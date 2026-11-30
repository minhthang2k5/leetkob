import { describe, expect, it } from 'vitest';
import type { CheckConstraint, ModelCallLog } from '@leetkob/shared';
import { applyGuardrails } from '../src/guardrail';
import { splitLines, stripCommentsKeepLines } from '../src/preprocess';

const OK_CALL: ModelCallLog = {
  provider: 'fake',
  model: 'fake-evidence-test',
  requestId: 'req-ev-1',
  inputTokens: 10,
  outputTokens: 10,
  ms: 5,
  costUsd: 0,
  status: 'OK',
  prompt: 'test'
};

const C1: CheckConstraint = { id: 'id-c1', code: 'C1', text: 'Must use merge sort.' };

const SAMPLE_CODE = [
  '#include <iostream>',
  '// std::sort(a, a + n);',
  '/* multi-line',
  '   comment block',
  '   spanning 3 lines */',
  'int main() {',
  '  int a[2] = {2, 1};',
  '  int t = a[0];',
  '  a[0] = a[1]; // inline swap',
  '  return 0;',
  '}'
].join('\n');

const ORIGINAL_LINES = splitLines(SAMPLE_CODE);
const STRIPPED_LINES = splitLines(stripCommentsKeepLines(SAMPLE_CODE));

describe('Guardrail 2 — Evidence verification (N2-03)', () => {
  it.each<[string, number, string]>([
    ['rejects fabricated code text not present on that line', 8, 'bubbleSort(a, n);'],
    [
      'rejects right text cited at the wrong line number',
      7,
      'a[0] = a[1]; // inline swap'
    ],
    [
      'rejects line that exists only inside a stripped comment',
      2,
      '// std::sort(a, a + n);'
    ],
    ['rejects line number 0 (out of range)', 0, '#include <iostream>'],
    ['rejects line number beyond EOF (n + 1)', ORIGINAL_LINES.length + 1, '}']
  ])('%s -> UNSURE', (_title, line, text) => {
    const raw = {
      verdicts: [
        {
          constraintCode: 'C1',
          verdict: 'VIOLATION',
          evidence: [{ line, text }],
          reason: 'suspect'
        }
      ]
    };

    const [verdict] = applyGuardrails([C1], raw, OK_CALL, ORIGINAL_LINES, STRIPPED_LINES);
    expect(verdict).toMatchObject({
      constraintCode: 'C1',
      verdict: 'UNSURE',
      source: 'GUARDRAIL',
      evidence: []
    });
    expect(verdict.reason).toContain('does not match');
  });

  it('maps lines accurately after multi-line /* ... */ comments and stores original submitted text', () => {
    // Line 9 has an inline comment: model sees stripped `a[0] = a[1];` after 3-line block comment
    const raw = {
      verdicts: [
        {
          constraintCode: 'C1',
          verdict: 'VIOLATION',
          evidence: [{ line: 9, text: 'a[0] = a[1];' }],
          reason: 'manual swap instead of merge sort'
        }
      ]
    };

    const [verdict] = applyGuardrails([C1], raw, OK_CALL, ORIGINAL_LINES, STRIPPED_LINES);
    expect(verdict).toMatchObject({
      constraintCode: 'C1',
      verdict: 'VIOLATION',
      source: 'MODEL',
      evidence: [{ line: 9, text: 'a[0] = a[1]; // inline swap' }]
    });
  });
});
