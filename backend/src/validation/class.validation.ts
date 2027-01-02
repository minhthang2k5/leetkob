import { ProblemErrorDetail } from '../types/problem';

export type ValidationResult<T> =
  { ok: true; value: T } | { ok: false; errors: ProblemErrorDetail[] };

export interface NewClassInput {
  code: string;
  name: string;
}

export interface MemberUsernameInput {
  username: string;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** PA#6 section 2: code 1-32, name 1-200, both trimmed and not blank. */
export function validateNewClass(body: unknown): ValidationResult<NewClassInput> {
  if (!isObject(body)) {
    return {
      ok: false,
      errors: [{ pointer: '', detail: 'Request body must be a JSON object.' }]
    };
  }
  const errors: ProblemErrorDetail[] = [];

  const code = typeof body.code === 'string' ? body.code.trim() : '';
  if (typeof body.code !== 'string' || code.length < 1 || code.length > 32) {
    errors.push({
      pointer: '/code',
      detail: 'code must be a non-blank string between 1 and 32 characters.'
    });
  }

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (typeof body.name !== 'string' || name.length < 1 || name.length > 200) {
    errors.push({
      pointer: '/name',
      detail: 'name must be a non-blank string between 1 and 200 characters.'
    });
  }

  return errors.length ? { ok: false, errors } : { ok: true, value: { code, name } };
}

/** PA#6 section 2: username 1-100 characters, trimmed and not blank. */
export function validateMemberUsername(
  body: unknown
): ValidationResult<MemberUsernameInput> {
  if (!isObject(body)) {
    return {
      ok: false,
      errors: [{ pointer: '', detail: 'Request body must be a JSON object.' }]
    };
  }
  const username = typeof body.username === 'string' ? body.username.trim() : '';
  if (typeof body.username !== 'string' || username.length < 1 || username.length > 100) {
    return {
      ok: false,
      errors: [
        {
          pointer: '/username',
          detail: 'username must be a non-blank string between 1 and 100 characters.'
        }
      ]
    };
  }
  return { ok: true, value: { username } };
}
