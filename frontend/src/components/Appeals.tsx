import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ApiError, APPEAL_TEXT_MAX, api } from '../api';
import type { Appeal, MarkChange, ResultConstraint } from '../api';
import { formatTime } from '../lib/format';
import { ErrorNote } from './Feedback';

// docs/contract/pa5-interfaces.md, sections 2 and 3: the pieces shared by the student's
// result, the TA's marks table and the appeals page.

/** The state of one appeal, under the deduction it is about. */
export function AppealStatusBox({ appeal, staff }: { appeal: Appeal; staff: boolean }) {
  const who = staff ? 'Sinh viên' : 'Bạn';
  if (appeal.status === 'PENDING') {
    return (
      <div className="appeal appeal-pending">
        <strong>
          Khiếu nại đang chờ trợ giảng xem · gửi {formatTime(appeal.createdAt)}
        </strong>
        <span>
          {who} viết: “{appeal.explanation}”
        </span>
      </div>
    );
  }
  if (appeal.status === 'ACCEPTED') {
    // Design option A: the TA's answer as a signed message; the refund sits on the right.
    return (
      <div className="appeal-granted">
        <span className="appeal-granted-icon" aria-hidden="true">
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={3}
            strokeLinecap="round"
            strokeLinejoin="round"
            focusable="false"
          >
            <path d="M5 12l5 5L20 7" />
          </svg>
        </span>
        <div className="appeal-granted-body">
          <strong>
            {staff ? 'Đã chấp nhận khiếu nại' : 'Trợ giảng chấp nhận khiếu nại của bạn'}
          </strong>
          {appeal.reason && (
            <span className="appeal-granted-quote">“{appeal.reason}”</span>
          )}
          <span className="appeal-meta">
            {(staff && appeal.decidedBy) || 'Trợ giảng'} · {formatTime(appeal.decidedAt)}
          </span>
          <span className="appeal-meta">
            {who} đã viết: “{appeal.explanation}”
          </span>
        </div>
      </div>
    );
  }
  return (
    <div className="appeal appeal-rejected">
      <strong>Khiếu nại bị bác · {formatTime(appeal.decidedAt)}</strong>
      {appeal.reason && (
        <span>
          {staff && appeal.decidedBy ? appeal.decidedBy : 'Trợ giảng'}: {appeal.reason}
        </span>
      )}
      {staff && (
        <span className="appeal-meta">
          {who} viết: “{appeal.explanation}”
        </span>
      )}
      {!staff && (
        <span className="appeal-meta">Khoản này đã khiếu nại, không gửi lại được.</span>
      )}
    </div>
  );
}

/** Every change of a mark after publish, oldest first. Names are for staff only. */
export function MarkHistory({ changes }: { changes: MarkChange[] }) {
  if (changes.length === 0) return null;
  return (
    <ol className="mark-history">
      {changes.map((m) => (
        <li key={m.id}>
          <span className="mark-history-top">
            <strong className="num">
              {m.oldScore} → {m.newScore}
            </strong>
            <span>
              {m.kind === 'APPEAL_ACCEPTED' ? 'Chấp nhận khiếu nại' : 'Sửa tay'}
              {m.changedBy ? ` · ${m.changedBy}` : ''}
            </span>
          </span>
          <span className="mark-history-reason">{m.reason}</span>
          <span className="mark-history-time num">{formatTime(m.createdAt)}</span>
        </li>
      ))}
    </ol>
  );
}

/** The student's appeal form for one deduction, as a modal dialog. */
export function AppealDialog({
  labId,
  submissionId,
  row,
  deadline,
  onClose
}: {
  labId: string;
  submissionId: string;
  row: ResultConstraint;
  deadline: Date | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [text, setText] = useState('');
  const opener = useRef<Element | null>(null);

  // Focus goes back to the button that opened the dialog.
  useEffect(() => {
    opener.current = document.activeElement;
    return () => (opener.current as HTMLElement | null)?.focus?.();
  }, []);

  const send = useMutation({
    mutationFn: () => api.createAppeal(submissionId, row.constraintId, text),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['results', labId] });
      queryClient.invalidateQueries({ queryKey: ['appeals', labId] });
      onClose();
    },
    onError: (err) => {
      // The page is behind the server: show what is true now.
      if (err instanceof ApiError && err.status === 409) {
        queryClient.invalidateQueries({ queryKey: ['results', labId] });
      }
    }
  });

  const blank = text.trim().length === 0;
  const tooLong = text.length > APPEAL_TEXT_MAX;

  return (
    <div className="modal-backdrop">
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="appeal-title"
        onKeyDown={(e) => e.key === 'Escape' && !send.isPending && onClose()}
      >
        <div className="modal-head">
          <p className="modal-kicker">Khiếu nại</p>
          <h2 id="appeal-title">
            {row.code} · {row.text}
          </h2>
        </div>

        <div className="appeal-target">
          <strong>Bị trừ {row.deducted} điểm</strong>
          {row.evidence.map((e) => (
            <span key={`${e.line}-${e.text}`} className="evidence-inline">
              <span className="num">dòng {e.line}</span>
              <code>{e.text}</code>
            </span>
          ))}
          {row.reason && (
            <span>
              <strong>Lý do trừ:</strong> {row.reason}
            </span>
          )}
        </div>

        <form
          className="modal-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!blank && !tooLong) send.mutate();
          }}
        >
          <label className="field">
            <span>Vì sao khoản trừ này sai?</span>
            <textarea
              rows={6}
              autoFocus
              value={text}
              aria-describedby="appeal-help appeal-count"
              onChange={(e) => setText(e.target.value)}
              disabled={send.isPending}
            />
          </label>
          <p id="appeal-help" className="hint">
            Chỉ ra dòng code và giải thích. Trợ giảng đọc phần này cùng bài nộp của bạn.
          </p>
          <p
            id="appeal-count"
            className={`counter num ${tooLong ? 'is-over' : ''}`}
            aria-live="polite"
          >
            {text.length} / {APPEAL_TEXT_MAX}
          </p>
          <p className="note note-warn">
            <span>
              Mỗi khoản trừ chỉ khiếu nại được <strong>một lần</strong>. Nếu bị bác, bạn
              không gửi lại được.
              {deadline && ` Hạn chót ${formatTime(deadline.toISOString())}.`}
            </span>
          </p>
          <ErrorNote error={send.error} title="Chưa gửi được" />
          <div className="confirm-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={onClose}
              disabled={send.isPending}
            >
              Huỷ
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={blank || tooLong || send.isPending}
            >
              {send.isPending ? 'Đang gửi…' : 'Gửi khiếu nại'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
