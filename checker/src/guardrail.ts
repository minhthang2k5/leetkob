import type {
  CheckConstraint,
  CheckVerdict,
  EvidenceLine,
  ModelCallLog,
  VerdictValue
} from '@leetkob/shared';

const VALID_VERDICTS = new Set<VerdictValue>(['PASS', 'VIOLATION', 'UNSURE']);

interface RawConstraintVerdict {
  constraintCode: string;
  verdict: VerdictValue;
  evidence: EvidenceLine[];
  reason?: string | null;
}

function guardrailUnsure(constraint: CheckConstraint, reason: string): CheckVerdict {
  return {
    constraintId: constraint.id,
    constraintCode: constraint.code,
    verdict: 'UNSURE',
    source: 'GUARDRAIL',
    evidence: [],
    reason
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseEvidenceList(rawEvidence: unknown): EvidenceLine[] | null {
  if (!Array.isArray(rawEvidence)) return null;
  const evidence: EvidenceLine[] = [];
  for (const ev of rawEvidence) {
    if (
      !isPlainObject(ev) ||
      typeof ev.line !== 'number' ||
      !Number.isInteger(ev.line) ||
      typeof ev.text !== 'string'
    ) {
      return null;
    }
    evidence.push({ line: ev.line, text: ev.text });
  }
  return evidence;
}

function parseSingleVerdict(item: unknown): RawConstraintVerdict | null {
  if (!isPlainObject(item)) return null;
  if (typeof item.constraintCode !== 'string' || !item.constraintCode) return null;
  if (
    typeof item.verdict !== 'string' ||
    !VALID_VERDICTS.has(item.verdict as VerdictValue)
  ) {
    return null;
  }
  if (
    item.reason !== undefined &&
    item.reason !== null &&
    typeof item.reason !== 'string'
  ) {
    return null;
  }
  const evidence = parseEvidenceList(item.evidence);
  if (!evidence) return null;

  return {
    constraintCode: item.constraintCode,
    verdict: item.verdict as VerdictValue,
    evidence,
    reason: item.reason ?? null
  };
}

function parseRawVerdicts(raw: unknown): Map<string, RawConstraintVerdict> | null {
  if (!isPlainObject(raw) || !Array.isArray(raw.verdicts)) {
    return null;
  }

  const byCode = new Map<string, RawConstraintVerdict>();
  const seen = new Set<string>();
  for (const item of raw.verdicts) {
    const parsed = parseSingleVerdict(item);
    if (!parsed) return null;
    if (seen.has(parsed.constraintCode)) {
      byCode.delete(parsed.constraintCode);
    } else {
      seen.add(parsed.constraintCode);
      byCode.set(parsed.constraintCode, parsed);
    }
  }
  return byCode;
}

/**
 * The model is shown the comment-stripped code, so it quotes a line without its trailing
 * comment. Accept the quote when it equals that line as submitted or as shown to the model
 * (same line number: stripping keeps line numbers). Anything else is a mismatch.
 */
function verifyEvidenceLines(
  evidence: EvidenceLine[],
  originalLines: string[],
  strippedLines: string[] | undefined
): string | null {
  for (const ev of evidence) {
    if (ev.line < 1 || ev.line > originalLines.length) {
      return `evidence line ${ev.line} does not match`;
    }
    const claimed = ev.text.trim();
    const submitted = originalLines[ev.line - 1].trim();
    const shown = strippedLines?.[ev.line - 1]?.trim();
    // Reject lines that exist only inside stripped comments (no non-comment code on that line).
    if (strippedLines !== undefined && !shown) {
      return `evidence line ${ev.line} does not match`;
    }
    if (!claimed || (claimed !== submitted && claimed !== shown)) {
      return `evidence line ${ev.line} does not match`;
    }
  }
  return null;
}

/**
 * Applies guardrails to the untrusted output of `SemanticJudge`:
 * 1. Timeout / API error -> UNSURE (GUARDRAIL)
 * 2. Schema validation -> UNSURE (GUARDRAIL, "schema invalid")
 * 3. A VIOLATION must cite at least one evidence line
 * 4. Exact 1-based evidence line check against the submitted line or the comment-stripped
 *    line the model was shown (`strippedLines`); the stored text is the submitted line
 *
 * Nguyên tắc nghiệp vụ: Phạt nhầm sinh viên (wrongful deduction) là lỗi nặng nhất.
 * Nếu model trả kết quả không đáng tin cậy ở bất kỳ bước nào, chuyển về `UNSURE`
 * để đẩy lên hàng đợi cho TA duyệt tay (Human Gate).
 */
export function applyGuardrails(
  constraints: CheckConstraint[],
  raw: unknown,
  call: ModelCallLog,
  originalLines: string[],
  strippedLines?: string[]
): CheckVerdict[] {
  if (call.status === 'TIMEOUT') {
    return constraints.map((c) => guardrailUnsure(c, 'timeout'));
  }
  if (call.status === 'API_ERROR') {
    return constraints.map((c) => guardrailUnsure(c, 'api error'));
  }

  const parsed = parseRawVerdicts(raw);
  if (!parsed) {
    return constraints.map((c) => guardrailUnsure(c, 'schema invalid'));
  }

  return constraints.map((constraint) => {
    const item = parsed.get(constraint.code);
    if (!item) {
      return guardrailUnsure(constraint, 'schema invalid');
    }

    // Brief, section 3: a violation counts only with a correct evidence line.
    if (item.verdict === 'VIOLATION' && item.evidence.length === 0) {
      return guardrailUnsure(constraint, 'violation without evidence');
    }

    const mismatchReason = verifyEvidenceLines(
      item.evidence,
      originalLines,
      strippedLines
    );
    if (mismatchReason) {
      return guardrailUnsure(constraint, mismatchReason);
    }

    return {
      constraintId: constraint.id,
      constraintCode: constraint.code,
      verdict: item.verdict,
      source: 'MODEL',
      evidence: item.evidence.map((ev) => ({
        line: ev.line,
        text: originalLines[ev.line - 1].trim()
      })),
      reason: item.reason ?? null
    };
  });
}
