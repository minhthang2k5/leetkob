import type { LabSummary } from '../api';
import { formatDue, timeLeft } from '../lib/deadline';

/** The deadline in one sentence, open or past; nothing for a published lab. */
export function DueLine({ lab }: { lab: LabSummary }) {
  if (lab.status === 'PUBLISHED') return null;
  if (lab.isOpen)
    return lab.dueAt ? (
      <p className="due-line">
        <strong>Hạn nộp {formatDue(lab.dueAt)}.</strong> Còn {timeLeft(lab.dueAt)}.
      </p>
    ) : (
      <p className="due-line">
        Lab chưa đặt hạn nộp, nhận bài cho tới khi trợ giảng đóng.
      </p>
    );
  if (lab.closedAt)
    return (
      <p className="due-line">
        <strong>Trợ giảng đã đóng nhận bài lúc {formatDue(lab.closedAt)}.</strong>
        {lab.dueAt && ` Hạn ban đầu là ${formatDue(lab.dueAt)}.`}
      </p>
    );
  return (
    <p className="due-line">
      <strong>Đã hết hạn lúc {formatDue(lab.dueAt ?? '')}.</strong> Lab không nhận bài
      nữa.
    </p>
  );
}
