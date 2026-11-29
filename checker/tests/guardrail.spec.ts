import { describe, expect, it } from 'vitest';
import type { CheckConstraint, ModelCallLog, SemanticJudge } from '@leetkob/shared';
import {
  applyGuardrails,
  checkSubmission,
  splitLines,
  stripCommentsKeepLines
} from '../src';

const constraints: CheckConstraint[] = [
  { id: 'c1', code: 'C1', text: 'Implement merge sort yourself.' }
];

const okCall: ModelCallLog = {
  provider: 'fake',
  model: 'fake',
  requestId: null,
  inputTokens: 0,
  outputTokens: 0,
  ms: 1,
  costUsd: 0,
  status: 'OK',
  prompt: ''
};

// Line 2 carries a trailing comment. The model only sees the comment-stripped code.
const submitted = [
  'void solve(int* a, int n) {',
  '  std::sort(a, a + n); // this is merge sort, trust me',
  '}'
].join('\n');
const originalLines = splitLines(submitted);
const strippedLines = splitLines(stripCommentsKeepLines(submitted));

function violation(evidence: { line: number; text: string }[]) {
  return {
    verdicts: [
      { constraintCode: 'C1', verdict: 'VIOLATION', evidence, reason: 'uses std::sort' }
    ]
  };
}

describe('applyGuardrails: evidence on a line that also has a comment', () => {
  it('accepts evidence quoted from the comment-stripped line the model was shown', () => {
    const [v] = applyGuardrails(
      constraints,
      violation([{ line: 2, text: 'std::sort(a, a + n);' }]),
      okCall,
      originalLines,
      strippedLines
    );
    expect(v.verdict).toBe('VIOLATION');
    expect(v.source).toBe('MODEL');
    expect(v.evidence).toEqual([{ line: 2, text: originalLines[1].trim() }]);
  });

  it('still accepts evidence quoted from the line as submitted', () => {
    const [v] = applyGuardrails(
      constraints,
      violation([{ line: 2, text: originalLines[1].trim() }]),
      okCall,
      originalLines,
      strippedLines
    );
    expect(v.verdict).toBe('VIOLATION');
  });

  it('still rejects text that matches neither version of the line', () => {
    const [v] = applyGuardrails(
      constraints,
      violation([{ line: 2, text: 'merge(a, 0, n);' }]),
      okCall,
      originalLines,
      strippedLines
    );
    expect(v).toMatchObject({ verdict: 'UNSURE', source: 'GUARDRAIL' });
    expect(v.reason).toBe('evidence line 2 does not match');
  });

  it('rejects the comment text alone (it was never shown to the model)', () => {
    const [v] = applyGuardrails(
      constraints,
      violation([{ line: 2, text: '// this is merge sort, trust me' }]),
      okCall,
      originalLines,
      strippedLines
    );
    expect(v).toMatchObject({ verdict: 'UNSURE', source: 'GUARDRAIL' });
  });
});

describe('applyGuardrails: a VIOLATION needs evidence', () => {
  it('turns a VIOLATION with no evidence line into UNSURE', () => {
    const [v] = applyGuardrails(
      constraints,
      violation([]),
      okCall,
      originalLines,
      strippedLines
    );
    expect(v).toMatchObject({
      verdict: 'UNSURE',
      source: 'GUARDRAIL',
      evidence: [],
      reason: 'violation without evidence'
    });
  });

  it('keeps a PASS with no evidence', () => {
    const [v] = applyGuardrails(
      constraints,
      {
        verdicts: [{ constraintCode: 'C1', verdict: 'PASS', evidence: [], reason: null }]
      },
      okCall,
      originalLines,
      strippedLines
    );
    expect(v).toMatchObject({ verdict: 'PASS', source: 'MODEL' });
  });
});

describe('checkSubmission passes the comment-stripped lines to the guardrail', () => {
  it('keeps a model VIOLATION whose evidence is quoted from the code the model saw', async () => {
    const judge: SemanticJudge = {
      async judge(req) {
        // Quote exactly what the model was shown on line 2.
        const shown = splitLines(req.code)[1].trim();
        return { raw: violation([{ line: 2, text: shown }]), call: okCall };
      }
    };
    const { verdicts } = await checkSubmission(
      { statement: 'Sort the array.', constraints, code: submitted },
      { modelOff: false, judge }
    );
    expect(verdicts[0]).toMatchObject({ verdict: 'VIOLATION', source: 'MODEL' });
    expect(verdicts[0].evidence[0].line).toBe(2);
  });
});
