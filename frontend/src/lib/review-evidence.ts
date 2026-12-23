import type { EvidenceLine } from '../api/types';

// Match the backend review payload limits; no text supplied by the model is assumed correct.
const MAX_LINES = 20;
const MAX_TEXT = 500;

export function validReviewEvidence(
  evidence: EvidenceLine[],
  lineCount: number
): boolean {
  return (
    Array.isArray(evidence) &&
    evidence.length <= MAX_LINES &&
    evidence.every(
      (item) =>
        item !== null &&
        typeof item === 'object' &&
        Number.isInteger(item.line) &&
        item.line > 0 &&
        item.line <= lineCount &&
        typeof item.text === 'string' &&
        item.text.trim().length > 0 &&
        item.text.length <= MAX_TEXT
    )
  );
}

/** The TA selects line numbers; quoted text always comes from the submitted source. */
export function reviewEvidenceFromLines(
  code: string,
  selection: string
): {
  evidence: EvidenceLine[];
  error: string | null;
} {
  if (!selection.trim())
    return {
      evidence: [],
      error: 'Chọn ít nhất một dòng bằng chứng trước khi đổi thành vi phạm.'
    };
  const parts = selection.trim().split(/[\s,]+/);
  if (parts.some((part) => !/^[1-9]\d*$/.test(part)))
    return { evidence: [], error: 'Nhập số dòng nguyên dương, cách nhau bằng dấu phẩy.' };
  const lines = code.split('\n');
  const evidence = [...new Set(parts.map(Number))].map((line) => ({
    line,
    text: lines[line - 1] ?? ''
  }));
  if (!validReviewEvidence(evidence, lines.length))
    return {
      evidence: [],
      error:
        'Chọn tối đa 20 dòng có trong bài nộp; mỗi dòng phải có nội dung và không quá 500 ký tự.'
    };
  return { evidence, error: null };
}

/**
 * Whether a quote is really the line it names. The checker quotes a line without its
 * indentation (contract B.6), so the spaces around it say nothing about a wrong quote.
 */
export function quoteMatchesLine(code: string, quote: EvidenceLine): boolean {
  const line = code.split('\n')[quote.line - 1];
  return line !== undefined && line.trim() === quote.text.trim();
}
