import { describe, expect, it } from 'vitest';
import {
  quoteMatchesLine,
  reviewEvidenceFromLines,
  validReviewEvidence
} from './review-evidence';

const code = [
  '#include <algorithm>',
  'int main() {',
  '  int a[] = {3, 1, 2};',
  '  std::sort(a, a + 3);',
  '}'
].join('\n');

describe('TA evidence built from the submitted source (B.6)', () => {
  it('quotes exact source lines, deduplicates selections and keeps selection order', () => {
    expect(reviewEvidenceFromLines(code, '4, 3, 4')).toEqual({
      evidence: [
        { line: 4, text: '  std::sort(a, a + 3);' },
        { line: 3, text: '  int a[] = {3, 1, 2};' }
      ],
      error: null
    });
  });
  it('keeps CRLF source bytes in evidence instead of rewriting student code', () => {
    expect(reviewEvidenceFromLines(code.replaceAll('\n', '\r\n'), '4').evidence).toEqual([
      { line: 4, text: '  std::sort(a, a + 3);\r' }
    ]);
  });
  it.each([
    '',
    ' ',
    '0',
    '-1',
    '1.5',
    '1e0',
    '999999999999999999999999',
    '6',
    '3,wat',
    ','
  ])('rejects missing, malformed or nonexistent line selection %j', (selection) => {
    const result = reviewEvidenceFromLines(code, selection);
    expect(result.evidence).toEqual([]);
    expect(result.error).toEqual(expect.any(String));
  });
  it('rejects empty source lines, overlong evidence and more than 20 selected lines', () => {
    for (const [source, selection] of [
      ['int main() {}\n   \n', '2'],
      ['x'.repeat(501), '1'],
      [
        Array.from({ length: 21 }, () => 'int x;').join('\n'),
        Array.from({ length: 21 }, (_, i) => String(i + 1)).join(',')
      ]
    ])
      expect(reviewEvidenceFromLines(source, selection).error).not.toBeNull();
  });
  it('accepts the backend evidence size boundaries without truncating source', () => {
    const source = Array.from({ length: 20 }, () => 'x'.repeat(500)).join('\n');
    const result = reviewEvidenceFromLines(
      source,
      Array.from({ length: 20 }, (_, i) => String(i + 1)).join(',')
    );
    expect(result.error).toBeNull();
    expect(result.evidence).toHaveLength(20);
    expect(result.evidence.every((e) => e.text.length === 500)).toBe(true);
    expect(validReviewEvidence(result.evidence, 20)).toBe(true);
  });
});

describe('a quoted line compared with the submitted source', () => {
  it('matches the quote of the checker, which has no indentation', () => {
    expect(quoteMatchesLine(code, { line: 4, text: 'std::sort(a, a + 3);' })).toBe(true);
    expect(
      quoteMatchesLine(code.replaceAll('\n', '\r\n'), {
        line: 4,
        text: 'std::sort(a, a + 3);'
      })
    ).toBe(true);
  });
  it('still reports a quote that is not on that line', () => {
    expect(quoteMatchesLine(code, { line: 3, text: 'std::sort(a, a + 3);' })).toBe(false);
    expect(quoteMatchesLine(code, { line: 4, text: 'std::sort(b, b + 3);' })).toBe(false);
    expect(quoteMatchesLine(code, { line: 99, text: 'std::sort(a, a + 3);' })).toBe(
      false
    );
  });
});
