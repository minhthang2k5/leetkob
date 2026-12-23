import type {
  JudgeResult,
  ReviewDecision,
  Role,
  SubmissionStatus,
  VerdictSource,
  VerdictValue
} from '../api';

export const roleLabel: Record<Role, string> = {
  ADMIN: 'Quản trị',
  TA: 'Trợ giảng',
  STUDENT: 'Sinh viên'
};

export const statusLabel: Record<SubmissionStatus, string> = {
  QUEUED: 'Đang chờ chấm',
  RUNNING: 'Đang chấm',
  JUDGED: 'Đã chấm',
  FAILED: 'Lỗi hệ thống'
};

export const resultLabel: Record<JudgeResult, string> = {
  ACCEPTED: 'Accepted',
  WRONG_ANSWER: 'Sai kết quả',
  TIME_LIMIT: 'Quá thời gian',
  MEMORY_LIMIT: 'Quá bộ nhớ',
  RUNTIME_ERROR: 'Lỗi khi chạy',
  COMPILE_ERROR: 'Lỗi biên dịch',
  OUTPUT_LIMIT: 'Output quá dài'
};

export const verdictLabel: Record<VerdictValue, string> = {
  PASS: 'Đạt',
  VIOLATION: 'Vi phạm',
  UNSURE: 'Chưa chắc'
};

export const sourceLabel: Record<VerdictSource, string> = {
  HARD_RULE: 'Luật cứng',
  MODEL: 'Model',
  GUARDRAIL: 'Guardrail'
};

export const decisionLabel: Record<ReviewDecision, string> = {
  CONFIRMED: 'Giữ nguyên',
  OVERRIDDEN_PASS: 'Đổi thành đạt',
  OVERRIDDEN_VIOLATION: 'Đổi thành vi phạm'
};

const dateFmt = new Intl.DateTimeFormat('vi-VN', {
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit'
});

export function formatTime(iso: string | null): string {
  return iso ? dateFmt.format(new Date(iso)) : '';
}

/** The verdict in force: what the TA decided, else the automatic one. */
export function verdictInForce(v: {
  verdict: VerdictValue;
  decision: ReviewDecision | null;
}): VerdictValue {
  if (v.decision === 'OVERRIDDEN_PASS') return 'PASS';
  if (v.decision === 'OVERRIDDEN_VIOLATION') return 'VIOLATION';
  return v.verdict;
}

/** The deduction a verdict leads to after review. Only the TA's decision counts. */
export function effectiveDeduction(v: {
  verdict: VerdictValue;
  decision: ReviewDecision | null;
  deduction: number;
}): number {
  return verdictInForce(v) === 'VIOLATION' ? v.deduction : 0;
}

const relFmt = new Intl.RelativeTimeFormat('vi', { numeric: 'auto' });

/** "2 ngày trước", "hôm qua", "vừa xong": for card metadata, where the exact time is noise. */
export function relativeTime(iso: string | null, now: number = Date.now()): string {
  // Used mid-sentence ("Tạo hôm qua"), so the browser's capitalised "Hôm qua" is lowered.
  const text = relativeText(iso, now);
  return text.charAt(0).toLocaleLowerCase('vi') + text.slice(1);
}

function relativeText(iso: string | null, now: number): string {
  if (!iso) return '';
  const seconds = Math.round((new Date(iso).getTime() - now) / 1000);
  const abs = Math.abs(seconds);
  if (abs < 60) return 'vừa xong';
  if (abs < 3600) return relFmt.format(Math.round(seconds / 60), 'minute');
  if (abs < 86400) return relFmt.format(Math.round(seconds / 3600), 'hour');
  if (abs < 86400 * 30) return relFmt.format(Math.round(seconds / 86400), 'day');
  return dateFmt.format(new Date(iso));
}

/** Initials for the avatar: "Nguyễn Thu Hà" -> "NH". */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? parts[parts.length - 1][0] : '';
  return (first + last).toUpperCase();
}
