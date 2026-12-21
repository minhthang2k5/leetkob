import { ProblemErrorDetail } from '../types/problem';
import { UUID_V4_REGEX } from '../middlewares/validate-uuid.middleware';

// Limits from docs/contract/pa5-interfaces.md, sections 2 and 3.
export const APPEAL_TEXT_MAX = 2_000;
export const MAX_SCORE = 10;

const APPEAL_DECISIONS = ['ACCEPTED', 'REJECTED'] as const;
export type AppealDecision = (typeof APPEAL_DECISIONS)[number];

type Result<T> = { ok: true; value: T } | { ok: false; errors: ProblemErrorDetail[] };

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const notAnObject = {
  ok: false as const,
  errors: [{ pointer: '', detail: 'Body must be a JSON object.' }]
};

/** Required, not blank, at most APPEAL_TEXT_MAX characters. */
function requiredText(
  errors: ProblemErrorDetail[],
  pointer: string,
  value: unknown
): string {
  if (typeof value !== 'string') {
    errors.push({ pointer, detail: 'Must be a string.' });
    return '';
  }
  if (value.trim().length === 0) errors.push({ pointer, detail: 'Must not be blank.' });
  else if (value.length > APPEAL_TEXT_MAX) {
    errors.push({ pointer, detail: `At most ${APPEAL_TEXT_MAX} characters.` });
  }
  return value;
}

export function validateNewAppeal(
  body: unknown
): Result<{ constraintId: string; explanation: string }> {
  if (!isObject(body)) return notAnObject;
  const errors: ProblemErrorDetail[] = [];
  const { constraintId } = body;
  if (typeof constraintId !== 'string' || !UUID_V4_REGEX.test(constraintId)) {
    errors.push({
      pointer: '/constraintId',
      detail: 'Must be a canonical UUID v4 string.'
    });
  }
  const explanation = requiredText(errors, '/explanation', body.explanation);
  return errors.length > 0
    ? { ok: false, errors }
    : { ok: true, value: { constraintId: constraintId as string, explanation } };
}

export function validateAppealDecision(
  body: unknown
): Result<{ decision: AppealDecision; reason: string }> {
  if (!isObject(body)) return notAnObject;
  const errors: ProblemErrorDetail[] = [];
  const { decision } = body;
  if (
    typeof decision !== 'string' ||
    !(APPEAL_DECISIONS as readonly string[]).includes(decision)
  ) {
    errors.push({
      pointer: '/decision',
      detail: `Must be one of ${APPEAL_DECISIONS.join(', ')}.`
    });
  }
  const reason = requiredText(errors, '/reason', body.reason);
  return errors.length > 0
    ? { ok: false, errors }
    : { ok: true, value: { decision: decision as AppealDecision, reason } };
}

export function validateMarkAdjustment(
  body: unknown
): Result<{ score: number; reason: string }> {
  if (!isObject(body)) return notAnObject;
  const errors: ProblemErrorDetail[] = [];
  const { score } = body;
  if (
    typeof score !== 'number' ||
    !Number.isInteger(score) ||
    score < 0 ||
    score > MAX_SCORE
  ) {
    errors.push({
      pointer: '/score',
      detail: `Must be an integer from 0 to ${MAX_SCORE}.`
    });
  }
  const reason = requiredText(errors, '/reason', body.reason);
  return errors.length > 0
    ? { ok: false, errors }
    : { ok: true, value: { score: score as number, reason } };
}
