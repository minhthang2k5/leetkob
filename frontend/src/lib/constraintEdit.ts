import type { Constraint } from '../api';

export const CONSTRAINT_TEXT_MAX = 2000;

/** What a TA typed in the edit form, as what to send or why it cannot be sent. */
export function constraintEdit(
  before: Pick<Constraint, 'text' | 'deduction'>,
  text: string,
  deduction: string
): { error: string } | { body: { text?: string; deduction?: number } } {
  if (!text.trim()) return { error: 'Nội dung ràng buộc không được để trống.' };
  if (text.length > CONSTRAINT_TEXT_MAX)
    return { error: `Nội dung tối đa ${CONSTRAINT_TEXT_MAX} ký tự.` };
  const marks = Number(deduction);
  if (!deduction.trim() || !Number.isInteger(marks) || marks < 0)
    return { error: 'Mức trừ phải là số nguyên từ 0.' };
  // FAQ-07: students already submitted under the old rule, so it never gets harsher.
  if (marks > before.deduction)
    return { error: `Mức trừ chỉ được giảm, tối đa ${before.deduction} điểm.` };
  const body = {
    ...(text !== before.text ? { text } : {}),
    ...(marks !== before.deduction ? { deduction: marks } : {})
  };
  if (Object.keys(body).length === 0) return { error: 'Chưa có gì thay đổi.' };
  return { body };
}
