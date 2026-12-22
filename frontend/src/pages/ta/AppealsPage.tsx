import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api, FULL_MARKS } from '../../api';
import type { Appeal, AppealStatus, StudentResult } from '../../api';
import { ErrorNote, Loading } from '../../components/Feedback';
import { Empty, Icon, PageHead } from '../../components/ui';
import { appealDeadline } from '../../lib/appeals';
import { formatTime } from '../../lib/format';

// docs/contract/pa5-interfaces.md section 2: the TA reads each appeal and decides once.

const tabs: { status: AppealStatus; label: string }[] = [
  { status: 'PENDING', label: 'Chờ xử lý' },
  { status: 'ACCEPTED', label: 'Chấp nhận' },
  { status: 'REJECTED', label: 'Bác' }
];

export function AppealsPage() {
  const { labId = '' } = useParams();
  const [tab, setTab] = useState<AppealStatus>('PENDING');
  // Cards decided from this page stay in view until the tab changes, with the outcome.
  const [recent, setRecent] = useState<Set<string>>(new Set());
  const lab = useQuery({ queryKey: ['lab', labId], queryFn: () => api.getLab(labId) });
  const appeals = useQuery({
    queryKey: ['appeals', labId],
    queryFn: () => api.listAppeals(labId)
  });
  const results = useQuery({
    queryKey: ['results', labId],
    queryFn: () => api.getResults(labId)
  });

  if (lab.isPending) return <Loading what="lab" />;
  if (lab.error) return <ErrorNote error={lab.error} title="Không mở được lab" />;

  const deadline = appealDeadline(lab.data.publishedAt);
  const list = appeals.data ?? [];
  const shown = list.filter((a) => a.status === tab || recent.has(a.id));

  return (
    <>
      <PageHead
        back={
          <Link to={`/labs/${labId}`}>
            <Icon name="back" size={16} />
            {lab.data.title}
          </Link>
        }
        title="Khiếu nại"
        sub={
          deadline
            ? `Công bố ${formatTime(lab.data.publishedAt)} · nhận khiếu nại tới ${formatTime(deadline.toISOString())}.`
            : 'Chưa công bố nên chưa có khiếu nại.'
        }
        actions={
          <div className="chips" role="group" aria-label="Lọc theo trạng thái">
            {tabs.map((t) => (
              <button
                key={t.status}
                type="button"
                className={`chip ${tab === t.status ? 'is-on' : ''}`}
                aria-pressed={tab === t.status}
                onClick={() => {
                  setTab(t.status);
                  setRecent(new Set());
                }}
              >
                {t.label}
                <span className="chip-count num">
                  {list.filter((a) => a.status === t.status).length}
                </span>
              </button>
            ))}
          </div>
        }
      />
      {appeals.isPending && <Loading what="khiếu nại" />}
      <ErrorNote error={appeals.error} />
      {appeals.data && shown.length === 0 && (
        <Empty
          title={
            tab === 'PENDING'
              ? 'Không còn khiếu nại nào chờ xử lý'
              : 'Chưa có khiếu nại nào'
          }
        >
          {lab.data.status === 'PUBLISHED'
            ? 'Sinh viên khiếu nại được trong 7 ngày sau khi công bố, mỗi khoản trừ một lần.'
            : 'Khiếu nại mở sau khi bạn công bố điểm lab này.'}
        </Empty>
      )}
      <div className="appeal-list">
        {shown.map((a) => (
          <AppealCard
            key={a.id}
            appeal={a}
            labId={labId}
            result={results.data?.items.find((r) => r.submissionId === a.submissionId)}
            onDecided={() => setRecent((prev) => new Set(prev).add(a.id))}
          />
        ))}
      </div>
    </>
  );
}

function AppealCard({
  appeal,
  labId,
  result,
  onDecided
}: {
  appeal: Appeal;
  labId: string;
  result?: StudentResult;
  onDecided: () => void;
}) {
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const [raced, setRaced] = useState(false);
  const row = result?.constraints.find((c) => c.constraintId === appeal.constraintId);

  const decide = useMutation({
    mutationFn: (decision: 'ACCEPTED' | 'REJECTED') =>
      api.decideAppeal(appeal.id, decision, reason),
    onSuccess: () => {
      onDecided();
      queryClient.invalidateQueries({ queryKey: ['appeals', labId] });
      queryClient.invalidateQueries({ queryKey: ['results', labId] });
    },
    onError: (err) => {
      // Another tab or TA decided first (compare-and-set on PENDING): show theirs.
      if (err instanceof ApiError && err.code === 'APPEAL_DECIDED') {
        setRaced(true);
        onDecided();
        queryClient.invalidateQueries({ queryKey: ['appeals', labId] });
        queryClient.invalidateQueries({ queryKey: ['results', labId] });
      }
    }
  });

  // What accepting would do (section 3): never lowers a mark set by hand.
  const current = result?.score ?? null;
  const after =
    current !== null && result && row
      ? Math.max(
          current,
          Math.max(0, FULL_MARKS - (result.totalDeduction - row.deducted))
        )
      : null;
  const pending = appeal.status === 'PENDING';
  const ready = reason.trim().length > 0 && !decide.isPending;

  return (
    <article className="panel appeal-card" aria-labelledby={`appeal-${appeal.id}`}>
      {raced && (
        <p className="note note-warn" role="alert">
          <span>
            <strong>Khiếu nại này vừa được xử lý ở nơi khác.</strong> Đã tải lại kết quả
            mới.
          </span>
        </p>
      )}
      <div className="appeal-card-head">
        <h2 id={`appeal-${appeal.id}`} className="appeal-card-title">
          <span>{appeal.studentName}</span>
          <span className="code-chip">{appeal.constraintCode}</span>
          {row && <span className="appeal-card-text">{row.text}</span>}
          {row && row.deduction > 0 && (
            <span className="cell-bad num">−{row.deduction}</span>
          )}
        </h2>
        <p className="panel-meta">
          Gửi {formatTime(appeal.createdAt)} ·{' '}
          <Link to={`/submissions/${appeal.submissionId}`}>xem bài nộp</Link>
        </p>
      </div>
      <blockquote className="appeal-quote">“{appeal.explanation}”</blockquote>
      {row && row.evidence.length > 0 && (
        <ul className="evidence-list">
          {row.evidence.map((e) => (
            <li key={`${e.line}-${e.text}`}>
              <span className="num">dòng {e.line}</span>
              <code>{e.text}</code>
            </li>
          ))}
        </ul>
      )}
      {row?.reason && (
        <p className="breakdown-note">
          <strong>Lý do trừ ban đầu:</strong> {row.reason}
        </p>
      )}

      {pending ? (
        <form className="appeal-decide" onSubmit={(e) => e.preventDefault()}>
          <label className="field">
            <span>Lý do quyết định (sinh viên sẽ thấy)</span>
            <textarea
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              disabled={decide.isPending}
            />
          </label>
          <ErrorNote error={raced ? null : decide.error} title="Chưa lưu được" />
          <div className="actions">
            <button
              type="button"
              className="btn btn-success"
              disabled={!ready}
              onClick={() => decide.mutate('ACCEPTED')}
            >
              Chấp nhận, bỏ khoản −{row?.deduction ?? '?'}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-reject"
              disabled={!ready}
              onClick={() => decide.mutate('REJECTED')}
            >
              Bác khiếu nại
            </button>
            <span className="hint">
              {after !== null &&
                `Điểm hiện tại ${current} → sau khi chấp nhận ${after}. `}
              Quyết định không sửa lại được.
            </span>
          </div>
        </form>
      ) : (
        <div
          className={`appeal ${appeal.status === 'ACCEPTED' ? 'appeal-accepted' : 'appeal-rejected'}`}
        >
          <strong>
            {appeal.status === 'ACCEPTED' ? 'Đã chấp nhận' : 'Đã bác'} ·{' '}
            {formatTime(appeal.decidedAt)}
            {appeal.decidedBy ? ` · ${appeal.decidedBy}` : ''}
          </strong>
          {appeal.reason && <span>{appeal.reason}</span>}
        </div>
      )}
    </article>
  );
}
