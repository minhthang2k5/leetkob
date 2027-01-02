import { useEffect, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent, ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import type { Constraint, ConstraintRevision, Lab } from '../api';
import { constraintEdit } from '../lib/constraintEdit';
import { formatTime } from '../lib/format';
import { ErrorNote } from './Feedback';

type Target = { kind: 'edit' | 'delete'; constraint: Constraint };

/**
 * The constraints of a lab. Until publish a TA may reword one, lower its deduction or
 * delete it (FAQ-07); everyone in the class sees when that happened and what it was.
 */
export function Constraints({ lab, staff }: { lab: Lab; staff: boolean }) {
  const [target, setTarget] = useState<Target | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const editable = staff && lab.status !== 'PUBLISHED';

  const open = (next: Target) => {
    opener.current = document.activeElement as HTMLElement | null;
    setTarget(next);
  };
  const close = () => {
    setTarget(null);
    opener.current?.focus();
  };

  return (
    <>
      {lab.constraints.length === 0 && (
        <p className="hint">Lab không có ràng buộc nào.</p>
      )}
      <ol className="constraint-list">
        {lab.constraints.map((c) => (
          <li key={c.id}>
            <span className="code-chip">{c.code}</span>
            <div>
              <p>{c.text}</p>
              <p className="constraint-meta">
                Trừ <strong className="num">{c.deduction}</strong> điểm nếu vi phạm,{' '}
                {c.kind === 'BAN_LIST' ? 'luật cứng kiểm tra' : 'model đánh giá'}
              </p>
              {c.updatedAt && (
                <p className="constraint-changed">Đã sửa lúc {formatTime(c.updatedAt)}</p>
              )}
              {editable && (
                <p className="constraint-actions">
                  <button
                    type="button"
                    className="btn-link"
                    onClick={() => open({ kind: 'edit', constraint: c })}
                  >
                    Sửa<span className="sr-only"> {c.code}</span>
                  </button>
                  <button
                    type="button"
                    className="btn-link"
                    onClick={() => open({ kind: 'delete', constraint: c })}
                  >
                    Xoá<span className="sr-only"> {c.code}</span>
                  </button>
                </p>
              )}
            </div>
          </li>
        ))}
      </ol>
      {lab.constraintsChangedAt && (
        <History labId={lab.id} changedAt={lab.constraintsChangedAt} />
      )}
      {target?.kind === 'edit' && (
        <EditDialog labId={lab.id} constraint={target.constraint} onDone={close} />
      )}
      {target?.kind === 'delete' && (
        <DeleteDialog labId={lab.id} constraint={target.constraint} onDone={close} />
      )}
    </>
  );
}

/** Refetches by itself: the time of the latest change is part of the key. */
function History({ labId, changedAt }: { labId: string; changedAt: string }) {
  const [open, setOpen] = useState(false);
  const revisions = useQuery({
    queryKey: ['constraint-revisions', labId, changedAt],
    queryFn: () => api.listConstraintRevisions(labId),
    enabled: open
  });
  return (
    <details
      className="verdict-history"
      onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}
    >
      <summary>Ràng buộc đã thay đổi, lần cuối lúc {formatTime(changedAt)}</summary>
      {revisions.isLoading && <p className="hint">Đang tải lịch sử…</p>}
      <ErrorNote error={revisions.error} />
      {revisions.data && (
        <ol>
          {revisions.data.map((r) => (
            <Revision key={r.id} r={r} />
          ))}
        </ol>
      )}
    </details>
  );
}

function Revision({ r }: { r: ConstraintRevision }) {
  const deleted = r.action === 'DELETED';
  return (
    <li>
      <strong>
        {r.constraintCode}: {deleted ? 'đã xoá' : 'đã sửa'}
      </strong>
      <span className="panel-meta">
        {formatTime(r.createdAt)}
        {r.changedBy && ` · ${r.changedBy}`}
      </span>
      {(deleted || r.newText !== r.oldText) && (
        <span>
          <span className="sr-only">Nội dung cũ: </span>
          <del>{r.oldText}</del>
        </span>
      )}
      {!deleted && r.newText !== r.oldText && (
        <span>
          <span className="sr-only">Nội dung mới: </span>
          {r.newText}
        </span>
      )}
      {!deleted && r.newDeduction !== r.oldDeduction && (
        <span>
          Mức trừ: {r.oldDeduction} → {r.newDeduction} điểm
        </span>
      )}
    </li>
  );
}

/** Everything on screen that a changed constraint makes out of date. */
function useConstraintChange<T>(labId: string, change: (v: T) => Promise<unknown>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: change,
    // Also after a refusal: the lab may have been published, or the constraint deleted.
    onSettled: () =>
      Promise.all(
        [['lab', labId], ['review-queue', labId], ['results', labId], ['labs']].map(
          (queryKey) => queryClient.invalidateQueries({ queryKey })
        )
      )
  });
}

function Dialog({
  title,
  busy,
  alert = false,
  onDone,
  children
}: {
  title: string;
  busy: boolean;
  alert?: boolean;
  onDone: () => void;
  children: ReactNode;
}) {
  const onKeyDown = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onDone();
  return (
    <div className="modal-backdrop">
      <div
        className="modal"
        role={alert ? 'alertdialog' : 'dialog'}
        aria-modal="true"
        aria-labelledby="constraint-dialog-title"
        onKeyDown={onKeyDown}
      >
        <div className="modal-head">
          <h2 id="constraint-dialog-title">{title}</h2>
        </div>
        {children}
      </div>
    </div>
  );
}

function EditDialog({
  labId,
  constraint,
  onDone
}: {
  labId: string;
  constraint: Constraint;
  onDone: () => void;
}) {
  const [text, setText] = useState(constraint.text);
  const [deduction, setDeduction] = useState(String(constraint.deduction));
  const [problem, setProblem] = useState<string | null>(null);
  const first = useRef<HTMLTextAreaElement>(null);
  useEffect(() => first.current?.focus(), []);
  const save = useConstraintChange(labId, (body: { text?: string; deduction?: number }) =>
    api.editConstraint(labId, constraint.id, body)
  );

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = constraintEdit(constraint, text, deduction);
    if ('error' in parsed) return setProblem(parsed.error);
    setProblem(null);
    save.mutate(parsed.body, { onSuccess: onDone });
  };

  return (
    <Dialog
      title={`Sửa ràng buộc ${constraint.code}`}
      busy={save.isPending}
      onDone={onDone}
    >
      <form className="modal-form" onSubmit={submit} noValidate>
        <label className="field">
          <span>Nội dung</span>
          <textarea
            ref={first}
            rows={3}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        <label className="field mark-input">
          <span>Trừ (điểm), chỉ được giảm từ {constraint.deduction}</span>
          <input
            inputMode="numeric"
            value={deduction}
            onChange={(e) => setDeduction(e.target.value)}
          />
        </label>
        <ul className="close-body">
          <li>
            Chỉ làm rõ câu chữ, không đổi ý nghĩa. Sinh viên thấy cả nội dung cũ và mới.
          </li>
          <li>
            Các bài đang được tính điểm được soát lại ràng buộc này. Quyết định review cũ
            của nó bị huỷ, bạn phải review lại.
          </li>
        </ul>
        {problem && (
          <p className="note note-error" role="alert">
            {problem}
          </p>
        )}
        <ErrorNote error={save.error} title="Chưa sửa được" />
        <div className="confirm-actions">
          <button
            type="button"
            className="btn btn-secondary"
            disabled={save.isPending}
            onClick={onDone}
          >
            Huỷ
          </button>
          <button type="submit" className="btn btn-primary" disabled={save.isPending}>
            {save.isPending ? 'Đang lưu…' : 'Lưu và soát lại'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function DeleteDialog({
  labId,
  constraint,
  onDone
}: {
  labId: string;
  constraint: Constraint;
  onDone: () => void;
}) {
  const cancel = useRef<HTMLButtonElement>(null);
  // Focus starts on the safe choice.
  useEffect(() => cancel.current?.focus(), []);
  const remove = useConstraintChange(labId, () =>
    api.deleteConstraint(labId, constraint.id)
  );
  return (
    <Dialog
      title={`Xoá ràng buộc ${constraint.code}?`}
      busy={remove.isPending}
      alert
      onDone={onDone}
    >
      <ul className="close-body">
        <li>{constraint.text}</li>
        <li>Không bài nào bị trừ điểm vì ràng buộc này nữa, kể cả bài đã review.</li>
        <li>
          Không thêm lại được. Sinh viên vẫn thấy trong lịch sử là ràng buộc đã bị xoá.
        </li>
      </ul>
      <ErrorNote error={remove.error} title="Chưa xoá được" />
      <div className="confirm-actions">
        <button
          ref={cancel}
          type="button"
          className="btn btn-secondary"
          disabled={remove.isPending}
          onClick={onDone}
        >
          Huỷ
        </button>
        <button
          type="button"
          className="btn btn-danger"
          disabled={remove.isPending}
          onClick={() => remove.mutate(undefined, { onSuccess: onDone })}
        >
          {remove.isPending ? 'Đang xoá…' : `Xoá ${constraint.code}`}
        </button>
      </div>
    </Dialog>
  );
}
