import { Fragment, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, FULL_MARKS } from '../api';
import type { FinalOutcome, ResultConstraint, StudentResult } from '../api';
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
          <MarksTable items={results.data.items} />
        ) : (
          results.data.items[0] && <ResultDetail result={results.data.items[0]} />
        ))}
    </>
  );
}

function MarksTable({ items }: { items: StudentResult[] }) {
  const [open, setOpen] = useState<string | null>(null);
  if (items.length === 0) {
    return (
      <Empty title="Lớp chưa có sinh viên">Bảng điểm sẽ có khi lớp có sinh viên.</Empty>
    );
  }
  const codes =
    items.find((i) => i.constraints.length)?.constraints.map((c) => c.code) ?? [];
  const scored = items.filter((i) => i.score !== null);
  const average =
    scored.length === 0
      ? null
      : scored.reduce((sum, i) => sum + (i.score ?? 0), 0) / scored.length;

  return (
    <section className="panel">
      <div className="panel-head">
        <h2>{items.length} sinh viên</h2>
        <p className="panel-meta">
          {scored.length} có bài tính điểm
          {average !== null && (
            <>
              , điểm trung bình <strong className="num">{average.toFixed(1)}</strong>
            </>
          )}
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
                    {r.submittedAt ? formatTime(r.submittedAt) : 'Chưa có bài Accepted'}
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
                    {r.score === null ? '–' : r.totalDeduction}
                  </td>
                  <td className="num-col">
                    {r.score === null ? (
                      '–'
                    ) : (
                      <strong className="score-cell num">{r.score}</strong>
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
                        {open === r.studentId ? 'Thu gọn' : 'Chi tiết'}
                        <span className="sr-only">: {r.studentName}</span>
                      </button>
                    )}
                  </td>
                </tr>
                {open === r.studentId && (
                  <tr className="detail-row">
                    <td colSpan={codes.length + 5}>
                      <Breakdown constraints={r.constraints} />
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
  if (c.outcome === 'VIOLATION') {
    return <span className="cell-bad num">−{c.deducted}</span>;
  }
  if (c.outcome === 'PENDING_REVIEW') return <span className="cell-wait">chờ</span>;
  return <span className="cell-ok">đạt</span>;
}

/** A student's own result: the score first, then why. */
export function ResultDetail({ result }: { result: StudentResult }) {
  if (result.status === 'NO_ACCEPTED_SUBMISSION') {
    return (
      <Empty title="Không có bài để tính điểm">
        Điểm tính trên bài Accepted mới nhất của bạn, và bạn chưa có bài nào qua hết test
        của lab này.
      </Empty>
    );
  }
  return (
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
          <br />
          Tính trên bài nộp lúc {formatTime(result.submittedAt)}, bài Accepted mới nhất
          của bạn.
        </p>
      </div>
      <Breakdown constraints={result.constraints} />
    </section>
  );
}

export function Breakdown({ constraints }: { constraints: ResultConstraint[] }) {
  return (
    <ol className="breakdown">
      {constraints.map((c) => (
        <li
          key={c.constraintId}
          className={`breakdown-row is-${c.outcome.toLowerCase()}`}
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
            {c.note && <p className="breakdown-note">Trợ giảng: {c.note}</p>}
          </div>
          <div className="breakdown-side">
            <span className={`outcome outcome-${c.outcome.toLowerCase()}`}>
              {outcomeLabel[c.outcome]}
            </span>
            <span className="breakdown-points num">
              {c.outcome === 'VIOLATION' ? `−${c.deducted}` : '0'}
            </span>
          </div>
        </li>
      ))}
    </ol>
  );
}
