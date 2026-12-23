import { Fragment, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, FULL_MARKS } from '../api';
import type { FinalOutcome, ResultConstraint, StudentResult } from '../api';
import { AppealDialog, AppealStatusBox, MarkHistory } from '../components/Appeals';
import { appealDeadline, canAppeal } from '../lib/appeals';
import { useMe } from '../auth/AuthContext';
import { ErrorNote, Loading } from '../components/Feedback';
import { Empty, Icon, PageHead } from '../components/ui';
import { formatTime } from '../lib/format';

const outcomeLabel: Record<FinalOutcome, string> = {
  PASS: 'Đạt',
  VIOLATION: 'Vi phạm',
  PENDING_REVIEW: 'Chờ review'
};

export function ResultsPage() {
  const { labId = '' } = useParams();
  const me = useMe();
  const staff = me.user.role !== 'STUDENT';
  const lab = useQuery({ queryKey: ['lab', labId], queryFn: () => api.getLab(labId) });
  const results = useQuery({
    queryKey: ['results', labId],
    queryFn: () => api.getResults(labId)
  });

  if (lab.isPending) return <Loading what="lab" />;
  if (lab.error) return <ErrorNote error={lab.error} title="Không mở được lab" />;

  const back = (
    <Link to={`/labs/${labId}`}>
      <Icon name="back" size={16} />
      {lab.data.title}
    </Link>
  );

  return (
    <>
      <PageHead
        back={back}
        title={staff ? 'Bảng điểm' : 'Điểm của bạn'}
        sub={
          lab.data.status === 'PUBLISHED'
            ? `Đã công bố lúc ${formatTime(lab.data.publishedAt)}. Thang điểm ${FULL_MARKS}, trừ theo các ràng buộc vi phạm.`
            : staff
              ? 'Bản xem trước: sinh viên chưa thấy bảng này cho tới khi bạn công bố.'
              : undefined
        }
      />
      {results.isPending && <Loading what="điểm" />}
      {results.error && <ErrorNote error={results.error} />}
      {results.data &&
        (staff ? (
          <MarksTable
            labId={labId}
            published={lab.data.status === 'PUBLISHED'}
            items={results.data.items}
          />
        ) : (
          results.data.items[0] && (
            <ResultDetail
              labId={labId}
              publishedAt={lab.data.publishedAt}
              result={results.data.items[0]}
            />
          )
        ))}
    </>
  );
}

function MarksTable({
  labId,
  published,
  items
}: {
  labId: string;
  published: boolean;
  items: StudentResult[];
}) {
  const [open, setOpen] = useState<string | null>(null);
  if (items.length === 0) {
    return (
      <Empty title="Lớp chưa có sinh viên">Bảng điểm sẽ có khi lớp có sinh viên.</Empty>
    );
  }
  const codes =
    items.find((i) => i.constraints.length)?.constraints.map((c) => c.code) ?? [];
  const accepted = items.filter((i) => i.status === 'SCORED').length;
  const average = items.reduce((sum, i) => sum + i.score, 0) / items.length;

  return (
    <section className="panel">
      <div className="panel-head">
        <h2>{items.length} sinh viên</h2>
        <p className="panel-meta">
          {accepted} có bài tính điểm Accepted, điểm trung bình{' '}
          <strong className="num">{average.toFixed(1)}</strong>
        </p>
      </div>
      <div className="table-wrap">
        <table className="table marks-table">
          <thead>
            <tr>
              <th scope="col">Sinh viên</th>
              <th scope="col">Bài tính điểm</th>
              {codes.map((c) => (
                <th scope="col" key={c} className="num-col">
                  {c}
                </th>
              ))}
              <th scope="col" className="num-col">
                Tổng trừ
              </th>
              <th scope="col" className="num-col">
                Điểm
              </th>
              <th scope="col">
                <span className="sr-only">Chi tiết</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((r) => (
              <Fragment key={r.studentId}>
                <tr>
                  <th scope="row">{r.studentName}</th>
                  <td className="num">
                    {r.submittedAt ? formatTime(r.submittedAt) : 'Chưa nộp bài'}
                    {r.submittedAt && r.status !== 'SCORED' && (
                      <span className="publish-warn">, không Accepted</span>
                    )}
                  </td>
                  {codes.map((code) => {
                    const c = r.constraints.find((x) => x.code === code);
                    return (
                      <td key={code} className="num-col">
                        {c ? <OutcomeCell c={c} /> : '–'}
                      </td>
                    );
                  })}
                  <td className="num-col num">
                    {r.status === 'SCORED' ? r.totalDeduction : '–'}
                  </td>
                  <td className="num-col">
                    <strong className="score-cell num">{r.score}</strong>
                    {r.markChanges.at(-1)?.kind === 'MANUAL_ADJUSTMENT' && (
                      <span className="tag tag-edited" title="Điểm đã sửa tay">
                        đã sửa
                      </span>
                    )}
                  </td>
                  <td>
                    {r.constraints.length > 0 && (
                      <button
                        type="button"
                        className="btn-link"
                        aria-expanded={open === r.studentId}
                        onClick={() => setOpen(open === r.studentId ? null : r.studentId)}
                      >
                        {open === r.studentId
                          ? 'Thu gọn'
                          : published && r.status === 'SCORED'
                            ? 'Chi tiết, sửa điểm'
                            : 'Chi tiết'}
                        <span className="sr-only">: {r.studentName}</span>
                      </button>
                    )}
                  </td>
                </tr>
                {open === r.studentId && (
                  <tr className="detail-row">
                    <td colSpan={codes.length + 5}>
                      <div className="mark-detail">
                        <Breakdown constraints={r.constraints} staff />
                        {published && r.submissionId && (
                          <div className="mark-side">
                            <MarkEditor
                              labId={labId}
                              submissionId={r.submissionId}
                              studentName={r.studentName}
                              current={r.score}
                            />
                            {r.markChanges.length > 0 && (
                              <section
                                aria-label="Lịch sử điểm"
                                className="mark-history-box"
                              >
                                <h3>Lịch sử điểm</h3>
                                <MarkHistory changes={r.markChanges} />
                              </section>
                            )}
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function OutcomeCell({ c }: { c: ResultConstraint }) {
  const tag =
    c.appeal?.status === 'ACCEPTED' ? (
      <span className="tag tag-accepted" title="Khiếu nại được chấp nhận">
        KN
      </span>
    ) : c.appeal?.status === 'PENDING' ? (
      <span className="tag tag-pending" title="Khiếu nại đang chờ">
        chờ KN
      </span>
    ) : null;
  if (c.outcome === 'VIOLATION') {
    return (
      <>
        <span className="cell-bad num">−{c.deducted}</span>
        {tag}
      </>
    );
  }
  if (c.outcome === 'PENDING_REVIEW') return <span className="cell-wait">chờ</span>;
  return (
    <>
      <span className="cell-ok">đạt</span>
      {tag}
    </>
  );
}

/** TA, after publish: set the mark by hand, with a reason the student sees. */
function MarkEditor({
  labId,
  submissionId,
  studentName,
  current
}: {
  labId: string;
  submissionId: string;
  studentName: string;
  current: number;
}) {
  const queryClient = useQueryClient();
  const [score, setScore] = useState(String(current));
  const [reason, setReason] = useState('');
  const save = useMutation({
    mutationFn: () => api.adjustMark(submissionId, Number(score), reason),
    onSuccess: () => {
      setReason('');
      queryClient.invalidateQueries({ queryKey: ['results', labId] });
    }
  });
  const n = Number(score);
  const validScore = score !== '' && Number.isInteger(n) && n >= 0 && n <= FULL_MARKS;
  const ready = validScore && reason.trim().length > 0 && !save.isPending;

  return (
    <form
      className="mark-editor"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) save.mutate();
      }}
    >
      <h3>Sửa điểm · {studentName}</h3>
      <div className="mark-editor-row">
        <p className="mark-now">
          <span>Điểm hiện tại</span>
          <strong className="num">{current}</strong>
        </p>
        <label className="field mark-input">
          <span>Điểm mới (0–{FULL_MARKS})</span>
          <input
            type="number"
            min={0}
            max={FULL_MARKS}
            step={1}
            inputMode="numeric"
            value={score}
            aria-invalid={!validScore}
            onChange={(e) => setScore(e.target.value)}
          />
        </label>
      </div>
      <label className="field">
        <span>Lý do (sinh viên sẽ thấy)</span>
        <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>
      <p className="hint">
        Chỉ sửa được bài được tính điểm. Mỗi lần sửa được ghi lại, không xoá được.
      </p>
      <ErrorNote error={save.error} title="Chưa lưu được" />
      {save.isSuccess && (
        <p className="note" role="status">
          Đã lưu: {save.data.oldScore} → {save.data.newScore}.
        </p>
      )}
      <div>
        <button type="submit" className="btn btn-primary" disabled={!ready}>
          {save.isPending ? 'Đang lưu…' : validScore ? `Lưu điểm ${n}` : 'Lưu điểm'}
        </button>
      </div>
    </form>
  );
}

/** A student's own result: the score first, then why, then how to appeal. */
export function ResultDetail({
  labId,
  publishedAt,
  result
}: {
  labId: string;
  publishedAt: string | null;
  result: StudentResult;
}) {
  const [appealing, setAppealing] = useState<ResultConstraint | null>(null);
  if (result.status === 'NO_ACCEPTED_SUBMISSION') {
    return (
      <section className="panel result">
        <div className="result-score">
          <p className="result-figure">
            <span className="score-num num">{result.score}</span>
            <span className="score-of">/ {FULL_MARKS}</span>
          </p>
          <p className="result-caption">
            {result.submittedAt
              ? `Bài nộp cuối cùng của bạn, lúc ${formatTime(result.submittedAt)}, không qua hết test nên được ${result.score} điểm.`
              : `Bạn không nộp bài cho lab này nên được ${result.score} điểm.`}
          </p>
        </div>
      </section>
    );
  }
  const deadline = appealDeadline(publishedAt);
  const open = !!deadline && Date.now() <= deadline.getTime();
  const daysLeft = deadline
    ? Math.max(0, Math.ceil((deadline.getTime() - Date.now()) / 86_400_000))
    : 0;
  const hasDeduction = result.constraints.some((c) => c.deducted > 0 || c.appeal);
  const first = result.markChanges[0];

  return (
    <>
      {deadline && hasDeduction && (
        <p className={`note ${open ? '' : 'note-muted'}`}>
          {open ? (
            <span>
              <strong>Còn {daysLeft} ngày để khiếu nại.</strong> Hạn chót{' '}
              {formatTime(deadline.toISOString())}. Mỗi khoản trừ chỉ khiếu nại được một
              lần.
            </span>
          ) : (
            <span>Đã hết hạn khiếu nại lúc {formatTime(deadline.toISOString())}.</span>
          )}
        </p>
      )}
      <section className="panel result">
        <div className="result-score">
          <p className="result-figure">
            <span className="score-num num">{result.score}</span>
            <span className="score-of">/ {FULL_MARKS}</span>
          </p>
          <p className="result-caption">
            {result.totalDeduction === 0
              ? 'Không bị trừ điểm ràng buộc nào.'
              : `Bị trừ ${result.totalDeduction} điểm do vi phạm ràng buộc.`}
            {first &&
              ` Điểm lúc công bố là ${first.oldScore}, đã đổi sau đó: xem lịch sử điểm.`}
            <br />
            Tính trên bài nộp lúc {formatTime(result.submittedAt)}, bài nộp cuối cùng của
            bạn.
          </p>
        </div>
        <Breakdown
          constraints={result.constraints}
          action={(c) =>
            result.submissionId && canAppeal(c, deadline) ? (
              <button
                type="button"
                className="btn btn-secondary btn-small"
                onClick={() => setAppealing(c)}
              >
                Khiếu nại khoản này<span className="sr-only">: {c.code}</span>
              </button>
            ) : null
          }
        />
      </section>
      {result.markChanges.length > 0 && (
        <section className="panel" aria-labelledby="history-h">
          <h2 id="history-h">Lịch sử điểm</h2>
          <MarkHistory changes={result.markChanges} />
        </section>
      )}
      {appealing && result.submissionId && (
        <AppealDialog
          labId={labId}
          submissionId={result.submissionId}
          row={appealing}
          deadline={deadline}
          onClose={() => setAppealing(null)}
        />
      )}
    </>
  );
}

export function Breakdown({
  constraints,
  staff = false,
  action
}: {
  constraints: ResultConstraint[];
  staff?: boolean;
  action?: (c: ResultConstraint) => ReactNode;
}) {
  return (
    <ol className="breakdown">
      {constraints.map((c) => {
        const removed = c.appeal?.status === 'ACCEPTED';
        return (
          <li
            key={c.constraintId}
            className={`breakdown-row is-${c.outcome.toLowerCase()}${removed ? ' is-refunded' : ''}`}
          >
            <span className="code-chip">{c.code}</span>
            <div className="breakdown-body">
              <p className="breakdown-text">{c.text}</p>
              {c.evidence.length > 0 && (
                <ul className="evidence-list">
                  {c.evidence.map((e) => (
                    <li key={`${e.line}-${e.text}`}>
                      <span className="num">dòng {e.line}</span>
                      <code>{e.text}</code>
                    </li>
                  ))}
                </ul>
              )}
              {c.reason && (
                <p className="breakdown-note">
                  <strong>Lý do trừ:</strong> {c.reason}
                </p>
              )}
              {c.appeal && <AppealStatusBox appeal={c.appeal} staff={staff} />}
              {action?.(c)}
            </div>
            {removed ? (
              <div className="breakdown-side">
                <span className="refund num">+{c.deduction}</span>
                <span className="refund-label">đã hoàn điểm</span>
              </div>
            ) : (
              <div className="breakdown-side">
                <span className={`outcome outcome-${c.outcome.toLowerCase()}`}>
                  {outcomeLabel[c.outcome]}
                </span>
                <span className="breakdown-points num">
                  {c.outcome === 'VIOLATION' ? `−${c.deducted}` : '0'}
                </span>
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
