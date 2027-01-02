import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, FULL_MARKS } from '../../api';
import type { Constraint, StudentResult } from '../../api';
import { CloseLab } from '../../components/CloseLab';
import { ErrorNote, Loading } from '../../components/Feedback';
import { Empty, Icon, PageHead } from '../../components/ui';
import { formatDue, pollWhileOpen, timeLeft } from '../../lib/deadline';
import { formatTime } from '../../lib/format';
import { publishSummary } from '../../lib/publishSummary';
import type { PublishSummary } from '../../lib/publishSummary';
import { useAllLabs } from '../../lib/useAllLabs';

/**
 * The one place marks are published. The TA reads the whole outcome first; the button is
 * at the end, and the page itself is the confirmation.
 */
export function PublishPage() {
  const { labId = '' } = useParams();
  const queryClient = useQueryClient();
  const lab = useQuery({
    queryKey: ['lab', labId],
    queryFn: () => api.getLab(labId),
    refetchInterval: (q) => pollWhileOpen(q.state.data)
  });
  // Polled: a late submission can add a review, or a mark, while the TA is reading.
  const results = useQuery({
    queryKey: ['results', labId],
    queryFn: () => api.getResults(labId),
    refetchInterval: 5000
  });
  const queue = useQuery({
    queryKey: ['review-queue', labId],
    queryFn: () => api.getReviewQueue(labId),
    refetchInterval: 5000
  });
  const { labs } = useAllLabs();
  const listed = labs.find((l) => l.id === labId);

  const publish = useMutation({
    mutationFn: () => api.publish(labId),
    onSettled: () => {
      for (const key of [
        ['review-queue', labId],
        ['results', labId],
        ['lab', labId]
      ])
        queryClient.invalidateQueries({ queryKey: key });
      queryClient.invalidateQueries({ queryKey: ['labs'] });
    }
  });

  // Keep what is already on screen when one background refresh fails.
  if (!lab.data || !results.data || !queue.data) {
    const error = lab.error ?? results.error ?? queue.error;
    return error ? (
      <ErrorNote error={error} title="Không mở được bảng tổng hợp" />
    ) : (
      <Loading what="bảng tổng hợp" />
    );
  }

  const back = (
    <Link to="/publish">
      <Icon name="back" size={16} />
      Công bố điểm
    </Link>
  );

  if (publish.isSuccess || lab.data.status === 'PUBLISHED')
    return (
      <>
        <PageHead back={back} title="Đã công bố điểm" sub={lab.data.title} />
        <Empty
          title="Sinh viên đã thấy điểm của mình"
          action={
            <Link className="btn btn-primary" to={`/labs/${labId}/results`}>
              Xem bảng điểm
            </Link>
          }
        >
          Lab không nhận thêm bài. Sinh viên khiếu nại được trong 7 ngày.
        </Empty>
      </>
    );

  const items = results.data.items;
  const summary = publishSummary(items, lab.data.constraints);
  const pending = queue.data.pendingCount;
  const rechecking = queue.data.items
    .flatMap((i) => i.verdicts)
    .filter((v) => v.isRechecking).length;
  const stats = listed?.stats;
  const { isOpen, dueAt } = lab.data;

  return (
    <div className="publish-page">
      <PageHead
        back={back}
        title="Xem lại trước khi công bố"
        sub={`${lab.data.title}${listed ? `, lớp ${listed.cls.code}` : ''}. Sinh viên chưa thấy điểm nào ở đây.`}
      />

      <dl className="panel publish-stats">
        <Stat
          value={stats ? `${stats.studentsSubmitted}/${stats.students}` : '–'}
          label="sinh viên đã nộp"
        />
        <Stat
          value={summary.average === null ? '–' : summary.average.toFixed(1)}
          label={
            isOpen ? 'điểm trung bình tạm tính' : `điểm trung bình, thang ${FULL_MARKS}`
          }
        />
        <Stat value={String(summary.deducted)} label="sinh viên bị trừ điểm" />
        <Stat
          value={
            stats ? `${stats.requiredReviews - pending}/${stats.requiredReviews}` : '–'
          }
          label="verdict bắt buộc đã review"
        />
      </dl>

      <section className="publish-section">
        <h2>Khoản trừ theo ràng buộc</h2>
        <ConstraintTable rows={summary.perConstraint} />
      </section>

      <section className="publish-section">
        <h2>Điểm từng sinh viên</h2>
        <MarksPreview items={items} constraints={lab.data.constraints} />
      </section>

      <section className="publish-section publish-end">
        {isOpen ? (
          <>
            <h2>Lab còn nhận bài</h2>
            <p>
              <strong className="publish-warn">
                {dueAt
                  ? `Hạn nộp ${formatDue(dueAt)}, còn ${timeLeft(dueAt)}.`
                  : 'Lab chưa đặt hạn nộp.'}
              </strong>{' '}
              Bạn công bố được sau khi {dueAt ? 'hết hạn' : 'đóng nhận bài'}. Điểm ở trên
              là tạm tính vì sinh viên còn nộp lại được.
            </p>
          </>
        ) : (
          <>
            <h2>Khi bạn công bố</h2>
            <ul>
              <li>
                Sinh viên thấy điểm và lý do trừ điểm ngay, và có 7 ngày để khiếu nại.
              </li>
              <li>Sinh viên không nộp, hoặc có bài cuối không Accepted, nhận 0 điểm.</li>
              <li>
                Không thu hồi được. Sau đó chỉ đổi điểm qua khiếu nại hoặc sửa điểm có lý
                do.
              </li>
            </ul>
          </>
        )}
        {rechecking > 0 && (
          <p className="publish-blocked">
            Ràng buộc vừa thay đổi: đang soát lại {rechecking} verdict.
          </p>
        )}
        {pending > rechecking && (
          <p className="publish-blocked">
            Còn {pending - rechecking} verdict cần review nên chưa công bố được.
          </p>
        )}
        <div className="publish-actions">
          <button
            type="button"
            className="btn btn-primary"
            disabled={isOpen || pending > 0 || publish.isPending}
            onClick={() => publish.mutate()}
          >
            {publish.isPending
              ? 'Đang công bố…'
              : `Công bố điểm cho ${items.length} sinh viên`}
          </button>
          {isOpen && (
            <CloseLab
              lab={lab.data}
              notSubmitted={stats && stats.students - stats.studentsSubmitted}
            />
          )}
        </div>
        <ErrorNote error={publish.error} title="Chưa công bố được" />
      </section>
    </div>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd className="num">{value}</dd>
    </div>
  );
}

function ConstraintTable({ rows }: { rows: PublishSummary['perConstraint'] }) {
  return (
    <div className="table-wrap publish-table">
      <table className="table">
        <thead>
          <tr>
            <th scope="col">Mã</th>
            <th scope="col">Ràng buộc</th>
            <th scope="col" className="num-col">
              Mức trừ
            </th>
            <th scope="col" className="num-col">
              Sinh viên bị trừ
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ constraint: c, students }) => (
            <tr key={c.id}>
              <td>
                <span className="code-chip">{c.code}</span>
              </td>
              <td>{c.text}</td>
              <td className="num-col num">−{c.deduction}</td>
              <td className="num-col num">
                <strong>{students}</strong>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MarksPreview({
  items,
  constraints
}: {
  items: StudentResult[];
  constraints: Constraint[];
}) {
  return (
    <div className="table-wrap publish-table">
      <table className="table">
        <thead>
          <tr>
            <th scope="col">Sinh viên</th>
            <th scope="col">Bài tính điểm</th>
            {constraints.map((c) => (
              <th scope="col" key={c.id} className="num-col">
                {c.code}
              </th>
            ))}
            <th scope="col" className="num-col">
              Điểm
            </th>
            <th scope="col" className="num-col">
              Chi tiết
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((r) => (
            <tr key={r.studentId}>
              <th scope="row">{r.studentName}</th>
              <td className="num">
                {r.submittedAt ? (
                  formatTime(r.submittedAt)
                ) : (
                  <span className="publish-warn">Chưa nộp bài</span>
                )}
                {r.submittedAt && r.status !== 'SCORED' && (
                  <span className="publish-warn">, không Accepted</span>
                )}
              </td>
              {constraints.map((c) => {
                const lost = r.constraints.find((x) => x.constraintId === c.id)?.deducted;
                return (
                  <td key={c.id} className="num-col num">
                    {lost ? <span className="cell-bad">−{lost}</span> : (lost ?? '–')}
                  </td>
                );
              })}
              <td className="num-col num">
                <strong>{r.score}</strong>
              </td>
              <td className="num-col">
                {r.submissionId && (
                  <Link to={`/submissions/${r.submissionId}`}>
                    Xem bài<span className="sr-only">: {r.studentName}</span>
                  </Link>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
