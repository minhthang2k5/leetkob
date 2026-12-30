import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import type { Lab, Submission } from '../api';
import { useMe } from '../auth/AuthContext';
import { ErrorNote, Loading } from '../components/Feedback';
import { SubmissionState } from '../components/Badges';
import { DueLine } from '../components/DueLine';
import { Icon, PageHead, Progress, StateBadge } from '../components/ui';
import { pollWhileOpen } from '../lib/deadline';
import { formatTime } from '../lib/format';
import { labState, pendingReviews } from '../lib/labState';
import { useAllLabs } from '../lib/useAllLabs';
import { useAppealCounts } from '../lib/useAppealCounts';
import { pollWhileInFlight } from '../lib/polling';
import { StudentSubmit } from './student/StudentSubmit';
import { ResultDetail } from './ResultsPage';

export function LabPage() {
  const { labId = '' } = useParams();
  const me = useMe();
  const staff = me.user.role !== 'STUDENT';
  const { labs } = useAllLabs();
  const summary = labs.find((l) => l.id === labId);
  const appealsWaiting = useAppealCounts().pendingByLab.get(labId) ?? 0;

  const lab = useQuery({
    queryKey: ['lab', labId],
    queryFn: () => api.getLab(labId),
    // The page must notice the deadline, and a TA closing early, without a reload.
    refetchInterval: (q) => pollWhileOpen(q.state.data)
  });
  const subs = useQuery({
    queryKey: ['submissions', labId],
    queryFn: () => api.listSubmissions(labId),
    enabled: lab.isSuccess,
    // Results arrive from the worker; poll only while something is still in the queue.
    refetchInterval: (q) => pollWhileInFlight(q.state.data)
  });
  const published = lab.data?.status === 'PUBLISHED';
  const myResult = useQuery({
    queryKey: ['results', labId],
    queryFn: () => api.getResults(labId),
    enabled: !staff && published
  });

  if (lab.isPending) return <Loading what="lab" />;
  if (lab.error) return <ErrorNote error={lab.error} title="Không mở được lab" />;

  const cls = me.classes.find((c) => c.id === lab.data.classId);
  // The lab itself is polled, so its own open flag is newer than the list's.
  const state = labState({ ...lab.data, stats: summary?.stats });
  const pending = summary ? pendingReviews(summary) : 0;

  return (
    <>
      <PageHead
        back={
          <Link to="/">
            <Icon name="back" size={16} />
            Labs
          </Link>
        }
        title={lab.data.title}
        sub={
          <span className="sub-row">
            <span>{cls?.code ?? 'Lớp'}</span>
            <StateBadge state={state} />
            {published && <span>Công bố lúc {formatTime(lab.data.publishedAt)}</span>}
          </span>
        }
        actions={
          staff ? (
            <>
              <Link className="btn btn-secondary" to={`/labs/${labId}/results`}>
                Bảng điểm
              </Link>
              {published && (
                <Link
                  className={`btn ${appealsWaiting > 0 ? 'btn-primary' : 'btn-secondary'}`}
                  to={`/labs/${labId}/appeals`}
                >
                  Khiếu nại
                  {appealsWaiting > 0 && (
                    <span className="btn-count num">{appealsWaiting}</span>
                  )}
                </Link>
              )}
              <Link
                className={`btn ${pending > 0 && !lab.data.isOpen ? 'btn-primary' : 'btn-secondary'}`}
                to={`/labs/${labId}/review`}
              >
                Hàng đợi review
                {pending > 0 && <span className="btn-count num">{pending}</span>}
              </Link>
            </>
          ) : undefined
          // A student's score and its breakdown are already on this page, below the title.
        }
      />

      <DueLine lab={lab.data} />

      {staff && summary?.stats && (
        <section className="stat-strip" aria-label="Tiến độ lab">
          <Progress
            label="Sinh viên đã nộp"
            done={summary.stats.studentsSubmitted}
            total={summary.stats.students}
          />
          <Progress
            label="Review bắt buộc đã xong"
            done={summary.stats.reviewedRequired}
            total={summary.stats.requiredReviews}
            tone={pending > 0 ? 'review' : 'published'}
          />
        </section>
      )}

      <div className="two-col">
        <div className="col-main">
          {!staff && published && (
            <>
              {myResult.isPending && <Loading what="điểm" />}
              <ErrorNote error={myResult.error} />
              {myResult.data?.items[0] && (
                <ResultDetail
                  labId={labId}
                  publishedAt={lab.data.publishedAt}
                  result={myResult.data.items[0]}
                />
              )}
            </>
          )}
          <Statement lab={lab.data} />
          {staff ? (
            <StaffSubmissions
              subs={subs.data}
              loading={subs.isPending}
              error={subs.error}
            />
          ) : (
            <StudentSubmit
              lab={lab.data}
              subs={subs.data}
              loading={subs.isPending}
              error={subs.error}
            />
          )}
        </div>
        <ConstraintsAside lab={lab.data} staff={staff} />
      </div>
    </>
  );
}

function Statement({ lab }: { lab: Lab }) {
  return (
    <section className="panel" aria-labelledby="statement-h">
      <h2 id="statement-h">Đề bài</h2>
      <div className="prose">
        {lab.statement.split(/\n{2,}/).map((p, i) => (
          <p key={i}>{p}</p>
        ))}
      </div>
    </section>
  );
}

function ConstraintsAside({ lab, staff }: { lab: Lab; staff: boolean }) {
  return (
    <aside className="col-side">
      <section className="panel" aria-labelledby="constraints-h">
        <h2 id="constraints-h">Ràng buộc</h2>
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
              </div>
            </li>
          ))}
        </ol>
        <p className="hint">
          {lab.status === 'PUBLISHED'
            ? 'Điểm đã công bố; lab không nhận thêm bài.'
            : 'Bài tính điểm phải Accepted thì mới được kiểm tra các ràng buộc này. Điểm chỉ công bố sau khi trợ giảng review.'}
        </p>
        <p className="hint">
          Giới hạn mỗi test: {lab.limits.cpuSeconds}s CPU, {lab.limits.wallSeconds}s wall,{' '}
          {lab.limits.memoryMb} MB RAM.
        </p>
        {staff && (
          <p className="hint">
            {lab.tests.length} test ẩn với sinh viên.
            {lab.costCapUsd !== undefined && lab.costCapUsd !== null
              ? ` Trần chi phí AI: $${lab.costCapUsd}.`
              : ''}
          </p>
        )}
      </section>
    </aside>
  );
}

function StaffSubmissions({
  subs,
  loading,
  error
}: {
  subs?: Submission[];
  loading: boolean;
  error: unknown;
}) {
  return (
    <section className="panel" aria-labelledby="subs-h">
      <div className="panel-head">
        <h2 id="subs-h">Bài nộp</h2>
        {subs && <p className="panel-meta">{subs.length} bài, mới nhất trước</p>}
      </div>
      {loading && <Loading what="bài nộp" />}
      <ErrorNote error={error} />
      {subs && subs.length === 0 && (
        <p className="hint">Chưa có sinh viên nào nộp bài.</p>
      )}
      {subs && subs.length > 0 && (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Sinh viên</th>
                <th scope="col">Nộp lúc</th>
                <th scope="col">Kết quả chấm</th>
                <th scope="col">
                  <span className="sr-only">Code</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {subs.map((s) => (
                <tr key={s.id}>
                  <th scope="row">{s.studentName ?? 'Ẩn danh'}</th>
                  <td className="num">{formatTime(s.createdAt)}</td>
                  <td>
                    <SubmissionState s={s} />
                  </td>
                  <td className="num-col">
                    <Link className="btn-link" to={`/submissions/${s.id}`}>
                      Xem code
                      <span className="sr-only">: {s.studentName ?? 'bài nộp'}</span>
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
