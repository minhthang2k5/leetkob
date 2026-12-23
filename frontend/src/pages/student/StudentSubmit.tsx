import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { FormEvent, KeyboardEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../../api';
import type { Lab, Submission } from '../../api';
import { ErrorNote, Loading } from '../../components/Feedback';
import { SubmissionState } from '../../components/Badges';
import { countedId } from '../../lib/deadline';
import { formatTime } from '../../lib/format';
import { testOutcomes } from '../../lib/testOutcomes';

const MAX_BYTES = 64 * 1024;

export function StudentSubmit({
  lab,
  subs,
  loading,
  error
}: {
  lab: Lab;
  subs?: Submission[];
  loading: boolean;
  error: unknown;
}) {
  const [code, setCode] = useState('');
  const queryClient = useQueryClient();
  const size = new Blob([code]).size;
  const published = lab.status === 'PUBLISHED';
  const closed = !lab.isOpen;
  const counted = countedId(subs);

  const submit = useMutation({
    mutationFn: () => api.submit(lab.id, code),
    onSuccess: (s) => {
      queryClient.setQueryData<Submission[]>(['submissions', lab.id], (old) => [
        s,
        ...(old ?? [])
      ]);
      queryClient.invalidateQueries({ queryKey: ['submissions', lab.id] });
    },
    onError: (err) => {
      // Closed while the student was writing: show that instead of the form.
      if (err instanceof ApiError && err.code === 'LAB_CLOSED')
        queryClient.invalidateQueries({ queryKey: ['lab', lab.id] });
    }
  });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!code.trim() || size > MAX_BYTES || closed) return;
    submit.mutate();
  }

  // Tab inserts four spaces instead of leaving the editor; Esc then Tab still moves on.
  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key !== 'Tab' || e.shiftKey) return;
    e.preventDefault();
    const t = e.currentTarget;
    const { selectionStart: a, selectionEnd: b } = t;
    const next = `${code.slice(0, a)}    ${code.slice(b)}`;
    setCode(next);
    requestAnimationFrame(() => t.setSelectionRange(a + 4, a + 4));
  }

  return (
    <>
      <form className="panel" onSubmit={onSubmit} aria-labelledby="submit-h">
        <h2 id="submit-h">Nộp bài</h2>
        {closed ? (
          <p className="hint">
            {published
              ? 'Lab đã công bố điểm nên không nhận bài nữa.'
              : 'Lab không nhận bài nữa. Điểm sẽ hiện ở đây khi trợ giảng công bố.'}
          </p>
        ) : (
          <>
            <label className="field">
              <span>Mã nguồn C++</span>
              <textarea
                className="editor"
                rows={16}
                spellCheck={false}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                onKeyDown={onKeyDown}
                placeholder={'#include <iostream>\nint main() {\n    \n}'}
              />
            </label>
            <p className="hint">
              Bài nộp cuối cùng trước hạn là bài tính điểm, dù kết quả là gì.
            </p>
            {/* What FAQ-06 asks students to be told before they submit. */}
            <div className="note review-notice">
              <strong>Bài của bạn được soát thế nào</strong>
              <ul>
                <li>Bài Accepted được soát ràng buộc bằng luật cứng và mô hình AI.</li>
                <li>
                  AI chỉ nhận đề, ràng buộc và code đã bỏ chú thích, tên và mã số sinh
                  viên.
                </li>
                <li>AI không quyết điểm. Trợ giảng duyệt trước khi công bố.</li>
              </ul>
            </div>
            {size > MAX_BYTES && (
              <p className="note note-error">Bài nộp vượt quá 64 KB.</p>
            )}
            <ErrorNote error={submit.error} title="Chưa nộp được" />
            <div className="actions">
              <button
                className="btn btn-primary"
                type="submit"
                disabled={!code.trim() || submit.isPending || size > MAX_BYTES}
              >
                {submit.isPending ? 'Đang nộp…' : 'Nộp bài'}
              </button>
              {submit.isSuccess && (
                <span className="saved">Đã nộp. Bài đang vào hàng đợi chấm.</span>
              )}
            </div>
          </>
        )}
      </form>

      <section className="panel" aria-labelledby="mine-h">
        <h2 id="mine-h">Bài bạn đã nộp</h2>
        {loading && <Loading what="bài nộp" />}
        <ErrorNote error={error} />
        {subs && subs.length === 0 && (
          <p className="hint">Bạn chưa nộp bài nào cho lab này.</p>
        )}
        {subs && subs.length > 0 && (
          <ol className="sub-list">
            {subs.map((s) => (
              <SubmissionRow
                key={s.id}
                s={s}
                tag={
                  s.id !== counted ? null : closed ? 'Bài tính điểm' : 'Bài sẽ tính điểm'
                }
              />
            ))}
          </ol>
        )}
      </section>
    </>
  );
}

function SubmissionRow({ s, tag }: { s: Submission; tag: string | null }) {
  const failed = testOutcomes(s).find((t) => t.state === 'FAILED');
  return (
    <li>
      <span className="num">{formatTime(s.createdAt)}</span>
      <SubmissionState s={s} />
      {failed && <span className="sub-failed">dừng ở test {failed.number}</span>}
      {tag && <span className="counted-tag">{tag}</span>}
      <Link className="btn-link sub-toggle" to={`/submissions/${s.id}`}>
        Xem code
        <span className="sr-only"> của bài nộp lúc {formatTime(s.createdAt)}</span>
      </Link>
      {s.compileOutput && <pre className="compile-out">{s.compileOutput}</pre>}
    </li>
  );
}
