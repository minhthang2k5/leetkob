import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api, FULL_MARKS } from '../../api';
import type { Appeal, Constraint, StudentResult } from '../../api';
import { CodeListing } from '../../components/CodeListing';
import type { Mark } from '../../components/CodeListing';
import { ErrorNote, Loading } from '../../components/Feedback';
import { Empty, Icon, PageHead } from '../../components/ui';
import { appealDeadline, groupByStudent } from '../../lib/appeals';
import type { AppealGroup } from '../../lib/appeals';
import { formatDue } from '../../lib/deadline';
import { formatTime } from '../../lib/format';

type Tab = 'todo' | 'done';

/**
 * Appeals of one lab (pa5-interfaces.md section 2). The TA picks a student, reads the whole
 * submission, then decides each appeal below it, once.
 */
export function AppealsPage() {
  const { labId = '' } = useParams();
  const [tab, setTab] = useState<Tab>('todo');
  const [selectedId, setSelectedId] = useState<string | null>(null);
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
  const groups = groupByStudent(appeals.data ?? []);
  const inTab = (g: AppealGroup, t: Tab) =>
    t === 'todo' ? g.pending > 0 : g.pending === 0;
  // A student just finished stays in the list until the TA moves on, with the outcome.
  const shown = groups.filter((g) => inTab(g, tab) || g.submissionId === selectedId);
  const selected = shown.find((g) => g.submissionId === selectedId) ?? shown[0];
  const waiting = groups.filter((g) => g.pending > 0);
  const total = waiting.reduce((sum, g) => sum + g.pending, 0);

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
            ? `${total > 0 ? `${total} khoản của ${waiting.length} sinh viên đang chờ.` : 'Không còn khoản nào đang chờ.'} Nhận khiếu nại tới ${formatDue(deadline.toISOString())}.`
            : 'Chưa công bố nên chưa có khiếu nại.'
        }
      />
      {appeals.isPending && <Loading what="khiếu nại" />}
      <ErrorNote error={appeals.error} />
      {appeals.data && groups.length === 0 && (
        <Empty title="Chưa có khiếu nại nào">
          {lab.data.status === 'PUBLISHED'
            ? 'Sinh viên khiếu nại được trong 7 ngày sau khi công bố, mỗi khoản trừ một lần.'
            : 'Khiếu nại mở sau khi bạn công bố điểm lab này.'}
        </Empty>
      )}
      {groups.length > 0 && (
        <div className="review-grid">
          <nav className="queue" aria-label="Sinh viên khiếu nại">
            <div className="queue-filter" role="group" aria-label="Lọc theo trạng thái">
              {(['todo', 'done'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  aria-pressed={tab === t}
                  className={tab === t ? 'is-on' : ''}
                  onClick={() => {
                    setTab(t);
                    setSelectedId(null);
                  }}
                >
                  {t === 'todo' ? 'Cần xử lý' : 'Đã xong'} (
                  {groups.filter((g) => inTab(g, t)).length})
                </button>
              ))}
            </div>
            {shown.length === 0 ? (
              <p className="hint queue-empty">
                {tab === 'todo'
                  ? 'Bạn đã xử lý hết. Chuyển sang “Đã xong” để xem lại.'
                  : 'Chưa xử lý xong sinh viên nào.'}
              </p>
            ) : (
              <ol>
                {shown.map((g) => (
                  <li key={g.submissionId}>
                    <button
                      type="button"
                      className={`queue-row${g === selected ? ' is-active' : ''}`}
                      aria-current={g === selected}
                      onClick={() => setSelectedId(g.submissionId)}
                    >
                      <span className="queue-name">{g.studentName}</span>
                      <span className={g.pending > 0 ? 'queue-open' : 'queue-done'}>
                        {g.pending > 0 ? `${g.pending} đang chờ` : 'Xong'}
                      </span>
                      <span className="queue-time num">{g.appeals.length} khoản</span>
                    </button>
                  </li>
                ))}
              </ol>
            )}
          </nav>
          {selected && (
            <StudentAppeals
              key={selected.submissionId}
              group={selected}
              labId={labId}
              constraints={lab.data.constraints}
              result={results.data?.items.find(
                (r) => r.submissionId === selected.submissionId
              )}
              onDecided={() => setSelectedId(selected.submissionId)}
            />
          )}
        </div>
      )}
    </>
  );
}

function StudentAppeals({
  group,
  labId,
  constraints,
  result,
  onDecided
}: {
  group: AppealGroup;
  labId: string;
  constraints: Constraint[];
  result?: StudentResult;
  onDecided: () => void;
}) {
  const [focus, setFocus] = useState<string | null>(null);
  const sub = useQuery({
    queryKey: ['submission', group.submissionId],
    queryFn: () => api.getSubmission(group.submissionId)
  });
  const marks: Mark[] = (result?.constraints ?? []).flatMap((c) =>
    c.evidence.map((e) => ({
      line: e.line,
      label: c.code,
      tone: 'VIOLATION',
      matches: true
    }))
  );
  const atPublish = result?.markChanges[0]?.oldScore;
  const gained =
    result && atPublish !== undefined ? Math.max(0, result.score - atPublish) : 0;

  function show(code: string) {
    setFocus(code);
    const line = marks.find((m) => m.label === code)?.line;
    if (line) document.getElementById(`L${line}`)?.scrollIntoView({ block: 'nearest' });
  }

  return (
    <section className="sheet appeal-sheet" aria-label={`Bài của ${group.studentName}`}>
      <div className="sheet-head">
        <div>
          <h2>{group.studentName}</h2>
          {sub.data && (
            <p className="panel-meta">
              Nộp lúc {formatTime(sub.data.createdAt)}, bài tính điểm
            </p>
          )}
        </div>
        {result && (
          <p className="sheet-total">
            <span className="sheet-score">
              <strong className="num">{result.score}</strong>
              <span>/ {FULL_MARKS}</span>
            </span>
            {gained > 0 && <span className="appeal-gained num">+{gained}</span>}
          </p>
        )}
      </div>
      {sub.isPending && <Loading what="bài nộp" />}
      <ErrorNote error={sub.error} title="Không mở được bài nộp" />
      {sub.data && <CodeListing code={sub.data.code} marks={marks} focus={focus} />}
      <h3 className="appeal-count">{group.appeals.length} khoản khiếu nại</h3>
      <div className="appeal-list">
        {group.appeals.map((a) => (
          <AppealCard
            key={a.id}
            appeal={a}
            labId={labId}
            constraint={constraints.find((c) => c.id === a.constraintId)}
            result={result}
            onShow={() => show(a.constraintCode)}
            onDecided={onDecided}
          />
        ))}
      </div>
    </section>
  );
}

function AppealCard({
  appeal,
  labId,
  constraint,
  result,
  onShow,
  onDecided
}: {
  appeal: Appeal;
  labId: string;
  constraint?: Constraint;
  result?: StudentResult;
  /** Points at this deduction's lines in the code above. */
  onShow: () => void;
  onDecided: () => void;
}) {
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const [raced, setRaced] = useState(false);
  const row = result?.constraints.find((c) => c.constraintId === appeal.constraintId);
  const deduction = constraint?.deduction ?? row?.deduction ?? '?';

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
    <article className="appeal-card" aria-labelledby={`appeal-${appeal.id}`}>
      {raced && (
        <p className="note note-warn" role="alert">
          <span>
            <strong>Khiếu nại này vừa được xử lý ở nơi khác.</strong> Đã tải lại kết quả
            mới.
          </span>
        </p>
      )}
      <h4 id={`appeal-${appeal.id}`} className="appeal-card-title">
        {row && row.evidence.length > 0 ? (
          <button
            type="button"
            className="code-chip appeal-show"
            title="Chỉ dòng code bị trừ"
            onClick={onShow}
          >
            {appeal.constraintCode}
          </button>
        ) : (
          <span className="code-chip">{appeal.constraintCode}</span>
        )}
        <span className="appeal-card-text">{constraint?.text}</span>
        <span className="cell-bad num">−{deduction}</span>
      </h4>
      <p>
        <span className="appeal-meta-label">Sinh viên viết:</span> “{appeal.explanation}”
      </p>
      {row?.reason && (
        <p>
          <span className="appeal-meta-label">Lý do đã trừ:</span> {row.reason}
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
              Chấp nhận, bỏ khoản −{deduction}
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
              {after !== null && `Chấp nhận thì điểm ${current} → ${after}. `}
              Không sửa lại được.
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
