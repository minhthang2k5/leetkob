import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, FULL_MARKS } from '../../api';
import type {
  ReviewDecision,
  ReviewItem,
  ReviewQueue,
  Verdict,
  VerdictChange
} from '../../api';
import { CodeListing } from '../../components/CodeListing';
import type { Mark } from '../../components/CodeListing';
import { ErrorNote, Loading } from '../../components/Feedback';
import { VerdictMark } from '../../components/Badges';
import { quoteMatchesLine, reviewEvidenceFromLines } from '../../lib/review-evidence';
import { Icon, PageHead } from '../../components/ui';
import { formatDue } from '../../lib/deadline';
import {
  decisionLabel,
  effectiveDeduction,
  formatTime,
  sourceLabel,
  verdictInForce,
  verdictLabel
} from '../../lib/format';

type Filter = 'pending' | 'all';

/** An "unsure" is decided, not changed. CONFIRMED only on reviews older than FAQ-09. */
const unsureDecisionLabel: Record<ReviewDecision, string> = {
  CONFIRMED: 'Giữ nguyên, không trừ điểm',
  OVERRIDDEN_PASS: 'Đạt',
  OVERRIDDEN_VIOLATION: 'Vi phạm'
};

const needsReview = (v: Verdict) => v.requiresReview && !v.isReviewed;

export function ReviewQueuePage() {
  const { labId = '' } = useParams();
  const lab = useQuery({ queryKey: ['lab', labId], queryFn: () => api.getLab(labId) });
  const queue = useQuery({
    queryKey: ['review-queue', labId],
    queryFn: () => api.getReviewQueue(labId),
    refetchInterval: 5000
  });

  const [filter, setFilter] = useState<Filter>('pending');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const items = useMemo(() => {
    const all = queue.data?.items ?? [];
    return filter === 'pending' ? all.filter((i) => i.verdicts.some(needsReview)) : all;
  }, [queue.data, filter]);

  const selected =
    items.find((i) => i.submission.id === selectedId) ??
    queue.data?.items.find((i) => i.submission.id === selectedId) ??
    items[0];

  // j / k walk the queue, the way a TA reads 80 submissions in a row.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, [contenteditable]')) return;
      if (e.key !== 'j' && e.key !== 'k') return;
      const idx = items.findIndex((i) => i.submission.id === selected?.submission.id);
      const next =
        items[Math.max(0, Math.min(items.length - 1, idx + (e.key === 'j' ? 1 : -1)))];
      if (next) setSelectedId(next.submission.id);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [items, selected]);

  if (queue.isPending || lab.isPending) return <Loading what="hàng đợi review" />;
  if (queue.error)
    return <ErrorNote error={queue.error} title="Không mở được hàng đợi review" />;
  if (lab.error) return <ErrorNote error={lab.error} />;

  const q = queue.data;
  const published = q.labStatus === 'PUBLISHED';

  return (
    <div className="review">
      <PageHead
        back={
          <Link to={`/labs/${labId}`}>
            <Icon name="back" size={16} />
            {lab.data.title}
          </Link>
        }
        title="Hàng đợi review"
        actions={<ReviewStatus queue={q} published={published} />}
      />

      {lab.data.isOpen && (
        <p className="note due-line">
          <span>
            <strong>
              Lab còn nhận bài{lab.data.dueAt && ` tới ${formatDue(lab.data.dueAt)}`}.
            </strong>{' '}
            Sinh viên nộp lại thì bạn phải review bài mới.
          </span>
        </p>
      )}

      <div className="review-grid">
        <nav className="queue" aria-label="Bài nộp cần review">
          <div className="queue-filter" role="radiogroup" aria-label="Lọc">
            {(['pending', 'all'] as const).map((f) => (
              <button
                key={f}
                type="button"
                role="radio"
                aria-checked={filter === f}
                className={filter === f ? 'is-on' : ''}
                onClick={() => setFilter(f)}
              >
                {f === 'pending' ? 'Cần review' : `Tất cả (${q.items.length})`}
              </button>
            ))}
          </div>
          {items.length === 0 ? (
            <p className="hint queue-empty">
              {q.items.length === 0
                ? 'Chưa có bài nào chấm xong.'
                : 'Bạn đã review hết. Chuyển sang “Tất cả” để xem lại.'}
            </p>
          ) : (
            <ol>
              {items.map((it) => (
                <QueueRow
                  key={it.submission.id}
                  item={it}
                  active={it.submission.id === selected?.submission.id}
                  onSelect={() => setSelectedId(it.submission.id)}
                />
              ))}
            </ol>
          )}
          <p className="kbd-hint">
            Phím <kbd>j</kbd> và <kbd>k</kbd> để chuyển bài
          </p>
        </nav>

        {selected ? (
          <SubmissionReview
            key={selected.submission.id}
            item={selected}
            labId={labId}
            locked={published}
          />
        ) : (
          <section className="empty">
            <h2>Chọn một bài nộp</h2>
            <p>Chọn bài ở cột bên trái để xem verdict và các dòng bằng chứng.</p>
          </section>
        )}
      </div>
    </div>
  );
}

/** Where the review stands. Publishing lives on its own page (PublishPage). */
function ReviewStatus({ queue, published }: { queue: ReviewQueue; published: boolean }) {
  if (published)
    return (
      <p className="publish-done">
        Điểm đã được công bố.{' '}
        <Link to={`/labs/${queue.labId}/results`}>Xem bảng điểm</Link>
      </p>
    );
  if (queue.pendingCount > 0)
    return (
      <p className="publish-status">
        Còn <strong>{queue.pendingCount}</strong> verdict cần review trước khi công bố
      </p>
    );
  return <p className="publish-done">Đã review đủ.</p>;
}

function QueueRow({
  item,
  active,
  onSelect
}: {
  item: ReviewItem;
  active: boolean;
  onSelect: () => void;
}) {
  const open = item.verdicts.filter((v) => needsReview(v) && !v.isRechecking).length;
  const rechecking = item.verdicts.some((v) => v.isRechecking);
  return (
    <li>
      <button
        type="button"
        className={`queue-row${active ? ' is-active' : ''}`}
        onClick={onSelect}
        aria-current={active}
      >
        <span className="queue-name">{item.submission.studentName ?? 'Ẩn danh'}</span>
        <span className="queue-time num">{formatTime(item.submission.createdAt)}</span>
        <span className="queue-ticks">
          {item.verdicts.map((v) => (
            <span
              key={v.id}
              className={`tick tone-${verdictInForce(v).toLowerCase()}${v.isReviewed ? ' is-done' : ''}`}
              title={`${v.constraintCode}: ${v.verdict}${v.isReviewed ? ', đã review' : ''}`}
            >
              {v.constraintCode}
            </span>
          ))}
        </span>
        {rechecking && <span className="queue-changed">Đang soát lại</span>}
        {open > 0 ? (
          <span className="queue-open">{open} cần review</span>
        ) : (
          !rechecking &&
          item.verdicts.some((v) => v.changes.length > 0) && (
            <span className="queue-changed">Đã đổi</span>
          )
        )}
      </button>
    </li>
  );
}

function SubmissionReview({
  item,
  labId,
  locked
}: {
  item: ReviewItem;
  labId: string;
  locked: boolean;
}) {
  const [focus, setFocus] = useState<string | null>(null);

  const marks: Mark[] = item.verdicts.flatMap((v) =>
    v.evidence.map((e) => ({
      line: e.line,
      label: v.constraintCode,
      tone: verdictInForce(v),
      matches: quoteMatchesLine(item.code, e)
    }))
  );
  const total = item.verdicts.reduce((sum, v) => sum + effectiveDeduction(v), 0);

  return (
    <section
      className="sheet"
      aria-label={`Bài của ${item.submission.studentName ?? 'sinh viên'}`}
    >
      <div className="sheet-head">
        <h2>{item.submission.studentName ?? 'Ẩn danh'}</h2>
        <p className="sheet-total">
          <span className="sheet-score">
            <strong className="num">{Math.max(0, FULL_MARKS - total)}</strong>
            <span>/ {FULL_MARKS}</span>
          </span>
          <span className="sheet-deduct">
            {total === 0 ? 'Chưa trừ điểm nào' : `Trừ ${total} điểm`}
            <small>theo quyết định review hiện tại</small>
          </span>
        </p>
      </div>
      <div className="sheet-body">
        <CodeListing
          code={item.code}
          marks={marks}
          focus={focus}
          caption="Bài nộp, đúng như sinh viên gửi"
        />
        <ul className="verdicts">
          {item.verdicts.map((v) => (
            <VerdictCard
              // A recheck starts the card over: a note typed for the old rule is not kept.
              key={`${v.id}:${v.isRechecking}:${v.changes.length}`}
              v={v}
              labId={labId}
              locked={locked}
              code={item.code}
              focused={focus === v.constraintCode}
              onFocus={() =>
                setFocus(focus === v.constraintCode ? null : v.constraintCode)
              }
            />
          ))}
        </ul>
      </div>
    </section>
  );
}

function VerdictCard({
  v,
  labId,
  locked,
  code,
  focused,
  onFocus
}: {
  v: Verdict;
  labId: string;
  locked: boolean;
  code: string;
  focused: boolean;
  onFocus: () => void;
}) {
  const queryClient = useQueryClient();
  const [note, setNote] = useState(v.reviewNote ?? '');
  const [editing, setEditing] = useState(false);
  const [evidenceLines, setEvidenceLines] = useState('');
  const selectedEvidence = reviewEvidenceFromLines(code, evidenceLines);
  const review = useMutation({
    mutationFn: (d: ReviewDecision) => {
      if (d === 'OVERRIDDEN_VIOLATION' && selectedEvidence.error)
        throw new Error(selectedEvidence.error);
      return api.review(
        v.id,
        d,
        note,
        d === 'OVERRIDDEN_VIOLATION' ? selectedEvidence.evidence : undefined
      );
    },
    onSuccess: () => {
      setEditing(false);
      // The counts in the sidebar come from the lab list.
      queryClient.invalidateQueries({ queryKey: ['labs'] });
      return queryClient.invalidateQueries({ queryKey: ['review-queue', labId] });
    }
  });
  // FAQ-09: an "unsure" proposes nothing, so there is nothing to keep and no default.
  const unsure = v.verdict === 'UNSURE';
  // FAQ-10: the queue is what a TA must look at, not all a TA may change.
  const optional = !v.requiresReview && !v.isReviewed;
  const showActions =
    !locked && !v.isRechecking && (editing || (v.requiresReview && !v.isReviewed));
  const current = verdictInForce(v);

  const jump = (line: number) => {
    onFocus();
    document
      .getElementById(`L${line}`)
      ?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };

  return (
    <li
      className={`verdict-card tone-${current.toLowerCase()}${focused ? ' is-focused' : ''}${v.isReviewed ? ' is-reviewed' : ''}`}
    >
      <div className="verdict-top">
        <button
          type="button"
          className="code-chip as-button"
          onClick={onFocus}
          aria-pressed={focused}
        >
          {v.constraintCode}
        </button>
        <p className="verdict-text">{v.constraintText}</p>
        {v.isRechecking ? (
          <span className="verdict tone-unsure">Đang soát lại</span>
        ) : (
          <VerdictMark v={current} />
        )}
      </div>
      <p className="verdict-meta">
        {sourceLabel[v.source]}
        {current !== v.verdict && ` đề xuất: ${verdictLabel[v.verdict]}`}
        {v.isSampled && ', mẫu ngẫu nhiên 10%'}, trừ {v.deduction} điểm nếu vi phạm
      </p>
      {v.isRechecking ? (
        <p className="hint">
          Ràng buộc vừa thay đổi nên kết quả cũ bị huỷ. Hệ thống soát xong thì bạn review
          được.
        </p>
      ) : (
        v.reason && <p className="verdict-reason">{v.reason}</p>
      )}
      {v.evidence.length > 0 ? (
        <ul className="evidence">
          {v.evidence.map((e) => (
            <li key={`${e.line}-${e.text}`}>
              <button
                type="button"
                className="evidence-line"
                onClick={() => jump(e.line)}
              >
                <span className="num">dòng {e.line}</span>
                <code>{e.text}</code>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        current !== 'PASS' &&
        !v.isRechecking && <p className="hint">Không có dòng bằng chứng.</p>
      )}

      {optional && (
        <p className="hint">
          {locked
            ? 'Ngoài hàng chờ nên không bắt buộc xem.'
            : 'Ngoài hàng chờ nên không bắt buộc xem. Bạn vẫn đổi được trước khi công bố.'}
        </p>
      )}
      {optional && !locked && !editing && (
        <button
          type="button"
          className="btn btn-secondary btn-small verdict-change"
          onClick={() => setEditing(true)}
        >
          Đổi kết quả<span className="sr-only">: {v.constraintCode}</span>
        </button>
      )}
      {v.isReviewed && v.decision ? (
        <p className="reviewed">
          Đã review: {(unsure ? unsureDecisionLabel : decisionLabel)[v.decision]}
          {v.reviewNote && <>. Ghi chú: {v.reviewNote}</>}
          {!locked && !editing && (
            <>
              {' '}
              <button type="button" className="btn-link" onClick={() => setEditing(true)}>
                Sửa quyết định
              </button>
            </>
          )}
        </p>
      ) : null}

      {showActions && (
        <div className="review-actions">
          <label className="field">
            <span>Ghi chú cho quyết định (sinh viên phúc khảo sẽ dựa vào đây)</span>
            <input value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          {unsure && (
            <p className="hint">
              Hệ thống không kết luận được. Bạn chọn <strong>Đạt</strong>, hoặc chỉ dòng
              code rồi chọn <strong>Vi phạm</strong>.
            </p>
          )}
          {v.verdict !== 'VIOLATION' && (
            <>
              <label className="field">
                <span>
                  {unsure
                    ? 'Dòng code vi phạm, bắt buộc khi chọn Vi phạm (ví dụ: 3, 7)'
                    : 'Dòng bằng chứng khi đổi thành vi phạm (ví dụ: 3, 7)'}
                </span>
                <input
                  value={evidenceLines}
                  onChange={(e) => setEvidenceLines(e.target.value)}
                  disabled={review.isPending}
                />
              </label>
              {selectedEvidence.error ? (
                evidenceLines.trim() && <p className="hint">{selectedEvidence.error}</p>
              ) : (
                <ul className="evidence">
                  {selectedEvidence.evidence.map((e) => (
                    <li key={e.line}>
                      Dòng {e.line}: <code>{e.text}</code>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
          <div className="actions">
            {!unsure && !optional && (
              <button
                type="button"
                className="btn btn-primary"
                disabled={review.isPending}
                onClick={() => review.mutate('CONFIRMED')}
              >
                {current === v.verdict
                  ? 'Giữ nguyên'
                  : `Đổi lại thành ${verdictLabel[v.verdict].toLowerCase()}`}
              </button>
            )}
            {v.verdict !== 'PASS' && (
              <button
                type="button"
                className="btn btn-secondary"
                disabled={review.isPending}
                onClick={() => review.mutate('OVERRIDDEN_PASS')}
              >
                {unsure ? 'Đạt' : 'Đổi thành đạt'}
              </button>
            )}
            {v.verdict !== 'VIOLATION' && (
              <button
                type="button"
                className="btn btn-secondary"
                disabled={review.isPending || selectedEvidence.error !== null}
                onClick={() => review.mutate('OVERRIDDEN_VIOLATION')}
              >
                {unsure ? 'Vi phạm' : `Đổi thành vi phạm, trừ ${v.deduction} điểm`}
              </button>
            )}
            {editing && (
              <button
                type="button"
                className="btn btn-secondary"
                disabled={review.isPending}
                onClick={() => setEditing(false)}
              >
                Huỷ
              </button>
            )}
          </div>
          <ErrorNote error={review.error} />
        </div>
      )}
      {v.changes.length > 0 && <VerdictHistory changes={v.changes} />}
    </li>
  );
}

/** Who changed the verdict, when, from what to what (FAQ-10); newest first. */
function VerdictHistory({ changes }: { changes: VerdictChange[] }) {
  return (
    <details className="verdict-history">
      <summary>Lịch sử ({changes.length} lần đổi)</summary>
      <ol>
        {[...changes].reverse().map((c) => (
          <li key={c.id}>
            <strong>
              {verdictLabel[c.from]} → {verdictLabel[c.to]}
            </strong>
            <span className="panel-meta">
              {formatTime(c.createdAt)}
              {c.changedBy && ` · ${c.changedBy}`}
            </span>
            {c.note && <span>“{c.note}”</span>}
          </li>
        ))}
      </ol>
      <p className="hint">Chỉ trợ giảng thấy phần này.</p>
    </details>
  );
}
