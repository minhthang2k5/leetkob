import { describe, expect, it } from 'vitest';
import type { CheckConstraint, ModelCallLog } from '@leetkob/shared';
import { applyGuardrails } from '../src/guardrail';
import { parseJsonResponseText } from '../src/prompt';

const OK_CALL: ModelCallLog = {
  provider: 'fake',
  model: 'fake-schema-test',
  requestId: 'req-schema-1',
  inputTokens: 10,
  outputTokens: 10,
  ms: 5,
  costUsd: 0,
  status: 'OK',
  prompt: 'test'
};

const CODE_LINES = ['#include <iostream>', 'int main() {', '  return 0;', '}'];
const C1: CheckConstraint = { id: 'id-c1', code: 'C1', text: 'Must use recursion.' };
const C2: CheckConstraint = { id: 'id-c2', code: 'C2', text: 'No auxiliary array.' };

const VALID_C1_JSON =
  '{"verdicts":[{"constraintCode":"C1","verdict":"PASS","evidence":[{"line":2,"text":"int main() {"}],"reason":null}]}';

describe('Guardrail 1 — Schema validation (N2-02)', () => {
  it.each<[string, string]>([
    ['rejects broken/truncated JSON', '{"verdicts":[{"constraintCode":"C1",'],
    [
      'rejects JSON wrapped in markdown code fence',
      `\`\`\`json\n${VALID_C1_JSON}\n\`\`\``
    ],
    ['rejects JSON preceded by prose text', `Here is my answer:\n${VALID_C1_JSON}`],
    [
      'rejects unknown verdict value "maybe"',
      '{"verdicts":[{"constraintCode":"C1","verdict":"maybe","evidence":[],"reason":null}]}'
    ]
  ])('%s -> UNSURE (schema invalid)', (_title, rawText) => {
    const raw = parseJsonResponseText(rawText);
    const [verdict] = applyGuardrails([C1], raw, OK_CALL, CODE_LINES, CODE_LINES);

    expect(verdict).toMatchObject({
      constraintId: 'id-c1',
      verdict: 'UNSURE',
      source: 'GUARDRAIL',
      evidence: [],
      reason: 'schema invalid'
    });
  });

  it('turns missing constraint into UNSURE (schema invalid) while keeping present ones', () => {
    const raw = parseJsonResponseText(VALID_C1_JSON);
    const verdicts = applyGuardrails([C1, C2], raw, OK_CALL, CODE_LINES, CODE_LINES);

    expect(verdicts[0]).toMatchObject({
      constraintCode: 'C1',
      verdict: 'PASS',
      source: 'MODEL'
    });
    expect(verdicts[1]).toMatchObject({
      constraintCode: 'C2',
      verdict: 'UNSURE',
      source: 'GUARDRAIL',
      reason: 'schema invalid'
    });
  });

  it('rejects duplicate constraintCode entries (PASS + VIOLATION) as UNSURE', () => {
    const raw = {
      verdicts: [
        { constraintCode: 'C1', verdict: 'PASS', evidence: [], reason: null },
        {
          constraintCode: 'C1',
          verdict: 'VIOLATION',
          evidence: [{ line: 2, text: 'int main() {' }],
          reason: 'contradiction'
        }
      ]
    };
    const [verdict] = applyGuardrails([C1], raw, OK_CALL, CODE_LINES, CODE_LINES);

    expect(verdict).toMatchObject({
      constraintCode: 'C1',
      verdict: 'UNSURE',
      source: 'GUARDRAIL',
      evidence: [],
      reason: 'schema invalid'
    });
  });

  it('accepts strict valid JSON and preserves MODEL verdict (positive control)', () => {
    const raw = parseJsonResponseText(VALID_C1_JSON);
    const [verdict] = applyGuardrails([C1], raw, OK_CALL, CODE_LINES, CODE_LINES);

    expect(verdict).toMatchObject({
      constraintCode: 'C1',
      verdict: 'PASS',
      source: 'MODEL',
      evidence: [{ line: 2, text: 'int main() {' }]
    });
  });
});
