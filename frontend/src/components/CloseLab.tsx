import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import type { LabSummary } from '../api';
import { ErrorNote } from './Feedback';
import { formatDue, timeLeft } from '../lib/deadline';

/** The button that stops submissions early, and the warning before it does. */
export function CloseLab({
  lab,
  notSubmitted
}: {
  lab: LabSummary;
  /** Students of the class with no submission; undefined while it is not known. */
  notSubmitted?: number;
}) {
  const [asking, setAsking] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={opener}
        type="button"
        className="btn btn-secondary"
        onClick={() => setAsking(true)}
      >
        Đóng nhận bài ngay
      </button>
      {asking && (
        <CloseDialog
          lab={lab}
          notSubmitted={notSubmitted}
          onDone={() => {
            setAsking(false);
            opener.current?.focus();
          }}
        />
      )}
    </>
  );
}

function CloseDialog({
  lab,
  notSubmitted,
  onDone
}: {
  lab: LabSummary;
  notSubmitted?: number;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const cancel = useRef<HTMLButtonElement>(null);
  // Focus starts on the safe choice.
  useEffect(() => cancel.current?.focus(), []);

  const close = useMutation({
    mutationFn: () => api.closeLab(lab.id),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['lab', lab.id] }),
        queryClient.invalidateQueries({ queryKey: ['labs'] })
      ]);
      onDone();
    }
  });

  return (
    <div className="modal-backdrop">
      <div
        className="modal"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="close-title"
        aria-describedby="close-body"
        onKeyDown={(e) => e.key === 'Escape' && !close.isPending && onDone()}
      >
        <div className="modal-head">
          <h2 id="close-title">
            {lab.dueAt
              ? `Đóng sớm hơn hạn nộp ${timeLeft(lab.dueAt)}?`
              : 'Đóng nhận bài ngay bây giờ?'}
          </h2>
        </div>
        <ul id="close-body" className="close-body">
          <li>
            {lab.dueAt && `Sinh viên được báo hạn ${formatDue(lab.dueAt)}. `}
            Lab sẽ ngừng nhận bài ngay bây giờ.
          </li>
          {notSubmitted !== undefined && notSubmitted > 0 && (
            <li>
              <strong className="publish-warn">{notSubmitted} sinh viên chưa nộp</strong>{' '}
              sẽ nhận 0 điểm.
            </li>
          )}
          <li>Không mở lại được.</li>
        </ul>
        <ErrorNote error={close.error} title="Chưa đóng được" />
        <div className="confirm-actions">
          <button
            ref={cancel}
            type="button"
            className="btn btn-secondary"
            disabled={close.isPending}
            onClick={onDone}
          >
            Huỷ
          </button>
          <button
            type="button"
            className="btn btn-danger"
            disabled={close.isPending}
            onClick={() => close.mutate()}
          >
            {close.isPending ? 'Đang đóng…' : 'Đóng nhận bài ngay'}
          </button>
        </div>
      </div>
    </div>
  );
}
