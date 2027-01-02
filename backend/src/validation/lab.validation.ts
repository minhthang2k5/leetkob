import { ProblemErrorDetail } from '../types/problem';

// Limits from docs/contract/pa3-interfaces.md, B.4 and B.5.
export const LAB_LIMITS = {
  title: 200,
  statement: 50_000,
  tests: 50,
  testFieldBytes: 64 * 1024,
  constraints: 20,
  constraintCode: 16,
  constraintText: 2_000,
  deduction: 100,
  cpuSecondsMin: 1,
  cpuSecondsMax: 5,
  cpuSecondsDefault: 1,
  memoryMbMin: 64,
  memoryMbMax: 512,
  memoryMbDefault: 256,
  costCapUsdMin: 0,
  costCapUsdMax: 3
} as const;

export const SUBMISSION_CODE_BYTES = 64 * 1024;

export interface NewLab {
  title: string;
  statement: string;
  tests: { input: string; expectedOutput: string }[];
  constraints: { code: string; text: string; deduction: number }[];
  dueAt: Date | null;
  limits: { cpuSeconds: number; memoryMb: number };
  costCapUsd: number | null;
}

type Result<T> = { ok: true; value: T } | { ok: false; errors: ProblemErrorDetail[] };

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function text(
  errors: ProblemErrorDetail[],
  pointer: string,
  value: unknown,
  min: number,
  max: number
): string {
  if (typeof value !== 'string') {
    errors.push({ pointer, detail: 'Must be a string.' });
    return '';
  }
  if (value.trim().length < min) errors.push({ pointer, detail: 'Must not be empty.' });
  else if (value.length > max)
    errors.push({ pointer, detail: `At most ${max} characters.` });
  return value;
}

function bytes(
  errors: ProblemErrorDetail[],
  pointer: string,
  value: unknown,
  max: number
) {
  if (typeof value !== 'string') {
    errors.push({ pointer, detail: 'Must be a string.' });
    return '';
  }
  if (Buffer.byteLength(value, 'utf8') > max) {
    errors.push({ pointer, detail: `At most ${max / 1024} KB.` });
  }
  return value;
}

function list(
  errors: ProblemErrorDetail[],
  pointer: string,
  value: unknown,
  max: number
): unknown[] {
  if (!Array.isArray(value)) {
    errors.push({ pointer, detail: 'Must be an array.' });
    return [];
  }
  if (value.length < 1) errors.push({ pointer, detail: 'Must have at least 1 item.' });
  if (value.length > max) errors.push({ pointer, detail: `At most ${max} items.` });
  return value.slice(0, max);
}

// ISO 8601 with an offset: a time without one would mean a different moment per machine.
const DATE_TIME =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

function deadline(errors: ProblemErrorDetail[], value: unknown, now: Date): Date | null {
  if (value === undefined || value === null) return null;
  const at =
    typeof value === 'string' && DATE_TIME.test(value) ? new Date(value) : new Date(NaN);
  if (Number.isNaN(at.getTime())) {
    errors.push({
      pointer: '/dueAt',
      detail: 'Must be an ISO 8601 date-time with an offset.'
    });
  } else if (at <= now) {
    errors.push({ pointer: '/dueAt', detail: 'Must be in the future.' });
  }
  return at;
}

function deduction(
  errors: ProblemErrorDetail[],
  pointer: string,
  value: unknown
): number {
  const max = LAB_LIMITS.deduction;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > max) {
    errors.push({ pointer, detail: `Must be an integer from 0 to ${max}.` });
  }
  return typeof value === 'number' ? value : 0;
}

export interface ConstraintEdit {
  text?: string;
  deduction?: number;
}

/** PA#6 section 5: at least one of `text` and `deduction`, with the limits of a new lab. */
export function validateConstraintEdit(body: unknown): Result<ConstraintEdit> {
  if (!isObject(body)) {
    return {
      ok: false,
      errors: [{ pointer: '', detail: 'Body must be a JSON object.' }]
    };
  }
  const errors: ProblemErrorDetail[] = [];
  const value: ConstraintEdit = {};
  if (body.text !== undefined) {
    value.text = text(errors, '/text', body.text, 1, LAB_LIMITS.constraintText);
  }
  if (body.deduction !== undefined) {
    value.deduction = deduction(errors, '/deduction', body.deduction);
  }
  if (body.text === undefined && body.deduction === undefined) {
    errors.push({ pointer: '', detail: 'Send text, deduction or both.' });
  }
  return errors.length ? { ok: false, errors } : { ok: true, value };
}

export function validateNewLab(body: unknown, now: Date = new Date()): Result<NewLab> {
  if (!isObject(body)) {
    return {
      ok: false,
      errors: [{ pointer: '', detail: 'Body must be a JSON object.' }]
    };
  }
  const errors: ProblemErrorDetail[] = [];
  const L = LAB_LIMITS;

  const title = text(errors, '/title', body.title, 1, L.title);
  const statement = text(errors, '/statement', body.statement, 1, L.statement);

  const tests = list(errors, '/tests', body.tests, L.tests).map((t, i) => {
    const p = `/tests/${i}`;
    if (!isObject(t)) {
      errors.push({ pointer: p, detail: 'Must be an object.' });
      return { input: '', expectedOutput: '' };
    }
    return {
      input: bytes(errors, `${p}/input`, t.input, L.testFieldBytes),
      expectedOutput: bytes(
        errors,
        `${p}/expectedOutput`,
        t.expectedOutput,
        L.testFieldBytes
      )
    };
  });

  const seen = new Set<string>();
  const constraints = list(errors, '/constraints', body.constraints, L.constraints).map(
    (c, i) => {
      const p = `/constraints/${i}`;
      if (!isObject(c)) {
        errors.push({ pointer: p, detail: 'Must be an object.' });
        return { code: '', text: '', deduction: 0 };
      }
      const code = text(errors, `${p}/code`, c.code, 1, L.constraintCode);
      if (code && seen.has(code)) {
        errors.push({ pointer: `${p}/code`, detail: `Code "${code}" is used twice.` });
      }
      seen.add(code);
      return {
        code,
        deduction: deduction(errors, `${p}/deduction`, c.deduction),
        text: text(errors, `${p}/text`, c.text, 1, L.constraintText)
      };
    }
  );

  function labLimits(
    errors: ProblemErrorDetail[],
    raw: unknown
  ): { cpuSeconds: number; memoryMb: number } {
    const L = LAB_LIMITS;
    if (raw === undefined) {
      return { cpuSeconds: L.cpuSecondsDefault, memoryMb: L.memoryMbDefault };
    }
    if (!isObject(raw)) {
      errors.push({ pointer: '/limits', detail: 'Must be an object.' });
      return { cpuSeconds: L.cpuSecondsDefault, memoryMb: L.memoryMbDefault };
    }
    let cpuSeconds: number = L.cpuSecondsDefault;
    if (raw.cpuSeconds !== undefined) {
      if (
        typeof raw.cpuSeconds !== 'number' ||
        !Number.isInteger(raw.cpuSeconds) ||
        raw.cpuSeconds < L.cpuSecondsMin ||
        raw.cpuSeconds > L.cpuSecondsMax
      ) {
        errors.push({
          pointer: '/limits/cpuSeconds',
          detail: `Must be an integer from ${L.cpuSecondsMin} to ${L.cpuSecondsMax}.`
        });
      } else {
        cpuSeconds = raw.cpuSeconds;
      }
    }
    let memoryMb: number = L.memoryMbDefault;
    if (raw.memoryMb !== undefined) {
      if (
        typeof raw.memoryMb !== 'number' ||
        !Number.isInteger(raw.memoryMb) ||
        raw.memoryMb < L.memoryMbMin ||
        raw.memoryMb > L.memoryMbMax
      ) {
        errors.push({
          pointer: '/limits/memoryMb',
          detail: `Must be an integer from ${L.memoryMbMin} to ${L.memoryMbMax}.`
        });
      } else {
        memoryMb = raw.memoryMb;
      }
    }
    return { cpuSeconds, memoryMb };
  }

  function costCap(errors: ProblemErrorDetail[], raw: unknown): number | null {
    if (raw === undefined || raw === null) return null;
    const L = LAB_LIMITS;
    if (
      typeof raw !== 'number' ||
      !Number.isFinite(raw) ||
      raw < L.costCapUsdMin ||
      raw > L.costCapUsdMax
    ) {
      errors.push({
        pointer: '/costCapUsd',
        detail: `Must be a number from ${L.costCapUsdMin} to ${L.costCapUsdMax}, or null.`
      });
      return null;
    }
    return raw === 0 ? 0 : raw;
  }

  const dueAt = deadline(errors, body.dueAt, now);
  const limits = labLimits(errors, body.limits);
  const costCapUsd = costCap(errors, body.costCapUsd);

  return errors.length
    ? { ok: false, errors }
    : {
        ok: true,
        value: { title, statement, tests, constraints, dueAt, limits, costCapUsd }
      };
}

export function validateNewSubmission(body: unknown): Result<{ code: string }> {
  if (!isObject(body)) {
    return {
      ok: false,
      errors: [{ pointer: '', detail: 'Body must be a JSON object.' }]
    };
  }
  const errors: ProblemErrorDetail[] = [];
  const code = body.code;
  if (typeof code !== 'string' || code.trim().length === 0) {
    errors.push({ pointer: '/code', detail: 'Must be a non-blank string.' });
  } else if (Buffer.byteLength(code, 'utf8') > SUBMISSION_CODE_BYTES) {
    errors.push({ pointer: '/code', detail: 'At most 64 KB.' });
  }
  return errors.length
    ? { ok: false, errors }
    : { ok: true, value: { code: code as string } };
}

export const REVIEW_NOTE_MAX = 1_000;
export const REVIEW_EVIDENCE_MAX_ITEMS = 20;
export const REVIEW_EVIDENCE_TEXT_MAX = 500;
const DECISIONS = ['CONFIRMED', 'OVERRIDDEN_PASS', 'OVERRIDDEN_VIOLATION'] as const;
export type Decision = (typeof DECISIONS)[number];

export interface ReviewEvidenceLine {
  line: number;
  text: string;
}

function validateEvidenceItem(
  errors: ProblemErrorDetail[],
  item: unknown,
  index: number
): ReviewEvidenceLine {
  const pointer = `/evidence/${index}`;
  if (!isObject(item)) {
    errors.push({ pointer, detail: 'Must be an object with line and text.' });
    return { line: 0, text: '' };
  }
  const line = item.line;
  if (typeof line !== 'number' || !Number.isInteger(line) || line < 1) {
    errors.push({ pointer: `${pointer}/line`, detail: 'Must be a positive integer.' });
  }
  const lineText = text(
    errors,
    `${pointer}/text`,
    item.text,
    1,
    REVIEW_EVIDENCE_TEXT_MAX
  );
  return { line: typeof line === 'number' ? line : 0, text: lineText };
}

function validateReviewEvidence(
  errors: ProblemErrorDetail[],
  raw: unknown,
  required: boolean
): ReviewEvidenceLine[] | undefined {
  if (raw === undefined || raw === null) {
    if (required) {
      errors.push({
        pointer: '/evidence',
        detail: 'At least 1 evidence line is required when overriding to violation.'
      });
    }
    return undefined;
  }
  if (!Array.isArray(raw)) {
    errors.push({ pointer: '/evidence', detail: 'Must be an array of evidence lines.' });
    return undefined;
  }
  if (required && raw.length < 1) {
    errors.push({
      pointer: '/evidence',
      detail: 'At least 1 evidence line is required when overriding to violation.'
    });
    return [];
  }
  if (raw.length > REVIEW_EVIDENCE_MAX_ITEMS) {
    errors.push({
      pointer: '/evidence',
      detail: `At most ${REVIEW_EVIDENCE_MAX_ITEMS} evidence lines.`
    });
  }
  return raw
    .slice(0, REVIEW_EVIDENCE_MAX_ITEMS)
    .map((item, i) => validateEvidenceItem(errors, item, i));
}

/**
 * Contract B.6 & FAQ-09: `decision` required, `note` optional (at most 1 000 characters),
 * and `evidence` (at least 1 `{ line, text }` item) required when `decision` is `OVERRIDDEN_VIOLATION`.
 */
export function validateReview(
  body: unknown
): Result<{ decision: Decision; note: string | null; evidence?: ReviewEvidenceLine[] }> {
  if (!isObject(body)) {
    return {
      ok: false,
      errors: [{ pointer: '', detail: 'Body must be a JSON object.' }]
    };
  }
  const errors: ProblemErrorDetail[] = [];
  const decision = body.decision;
  if (
    typeof decision !== 'string' ||
    !(DECISIONS as readonly string[]).includes(decision)
  ) {
    errors.push({
      pointer: '/decision',
      detail: `Must be one of ${DECISIONS.join(', ')}.`
    });
  }
  const note = body.note ?? null;
  if (note !== null && typeof note !== 'string') {
    errors.push({ pointer: '/note', detail: 'Must be a string.' });
  } else if (typeof note === 'string' && note.length > REVIEW_NOTE_MAX) {
    errors.push({ pointer: '/note', detail: `At most ${REVIEW_NOTE_MAX} characters.` });
  }
  const evidence = validateReviewEvidence(
    errors,
    body.evidence,
    decision === 'OVERRIDDEN_VIOLATION'
  );
  return errors.length
    ? { ok: false, errors }
    : {
        ok: true,
        value: {
          decision: decision as Decision,
          note: note as string | null,
          ...(evidence !== undefined ? { evidence } : {})
        }
      };
}
