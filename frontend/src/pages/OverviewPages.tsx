import { Link } from 'react-router-dom';
import { useMe } from '../auth/AuthContext';
import { ErrorNote, Loading } from '../components/Feedback';
import { Empty, PageHead, Progress, StateBadge } from '../components/ui';
import { labState, pendingReviews, readyToPublish } from '../lib/labState';
import { formatDue } from '../lib/deadline';
import { relativeTime } from '../lib/format';
import { useAllLabs } from '../lib/useAllLabs';
import type { LabWithClass } from '../lib/useAllLabs';
import { useAppealCounts } from '../lib/useAppealCounts';
import { FULL_MARKS } from '../api';

/**
 * Staff: labs past their deadline that still need reviews, most work first; below them, labs
 * still open, whose list is provisional (FAQ-02) and adds nothing to the sidebar count.
 */
export function ReviewOverviewPage() {
  const { labs, isPending, error } = useAllLabs();
  const waiting = labs
    .filter((l) => pendingReviews(l) > 0)
    .sort((a, b) => pendingReviews(b) - pendingReviews(a));
  const due = waiting.filter((l) => !l.isOpen);
  const open = waiting.filter((l) => l.isOpen);
  const total = due.reduce((sum, l) => sum + pendingReviews(l), 0);

  return (
    <>
      <PageHead
        title="Hàng đợi review"
        sub={
          total > 0
            ? `${total} verdict ở ${due.length} lab đang chờ bạn trước khi công bố điểm.`
            : 'Mọi verdict bắt buộc đã được review.'
        }
      />
      {isPending && <Loading what="hàng đợi" />}
      <ErrorNote error={error} />
      {!isPending && due.length === 0 && (
        <Empty title="Không còn gì cần review">
          Khi lab hết hạn nộp, kết quả vi phạm, chưa chắc và mẫu 10% kết quả đạt sẽ hiện ở
          đây.
        </Empty>
      )}
      {due.length > 0 && <WaitingLabs labs={due} />}
      {open.length > 0 && (
        <section className="review-open" aria-labelledby="review-open-h">
          <h2 id="review-open-h">Còn nhận bài</h2>
          <p className="hint">
            Chưa cần review ngay. Bạn xem trước được, nhưng sinh viên nộp lại thì bạn phải
            review bài mới.
          </p>
          <WaitingLabs labs={open} />
        </section>
      )}
    </>
  );
}

function WaitingLabs({ labs }: { labs: LabWithClass[] }) {
  return (
    <ul className="row-list">
      {labs.map((lab) => (
        <li key={lab.id} className="row">
          <div className="row-main">
            <p className="row-kicker">{lab.cls.code}</p>
            <h3 className="row-title">
              <Link to={`/labs/${lab.id}/review`}>{lab.title}</Link>
            </h3>
            {lab.isOpen && (
              <p className="row-open num">
                {lab.dueAt
                  ? `Còn nhận bài tới ${formatDue(lab.dueAt)}`
                  : 'Còn nhận bài, chưa đặt hạn nộp'}
              </p>
            )}
            <Progress
              label="Review bắt buộc đã xong"
              done={lab.stats!.reviewedRequired}
              total={lab.stats!.requiredReviews}
              tone="review"
            />
          </div>
          <div className="row-side">
            <span className="row-figure num">{pendingReviews(lab)}</span>
            <span className="row-figure-label">
              {lab.isOpen ? 'tính tới lúc này' : 'đang chờ'}
            </span>
            <Link className="btn btn-secondary" to={`/labs/${lab.id}/review`}>
              {lab.isOpen ? 'Xem trước' : 'Mở hàng đợi'}
              <span className="sr-only">: {lab.title}</span>
            </Link>
          </div>
        </li>
      ))}
    </ul>
  );
}

/**
 * Staff: labs ready to publish first, then labs that still take submissions. Each links to the
 * lab's summary (PublishPage), where publishing happens; nothing is published from here.
 */
export function PublishOverviewPage() {
  const { labs, isPending, error } = useAllLabs();
  const ready = labs.filter(readyToPublish);
  const open = labs.filter((l) => l.isOpen && (l.stats?.submissions ?? 0) > 0);

  return (
    <>
      <PageHead
        title="Công bố điểm"
        sub={
          ready.length + open.length > 0
            ? `${ready.length} lab sẵn sàng công bố, ${open.length} lab còn nhận bài.`
            : 'Lab hết hạn nộp và review xong mà chưa công bố sẽ hiện ở đây.'
        }
      />
      {isPending && <Loading what="danh sách lab" />}
      <ErrorNote error={error} />
      {!isPending && !error && <PublishList labs={[...ready, ...open]} />}
    </>
  );
}

function PublishList({ labs }: { labs: LabWithClass[] }) {
  if (labs.length === 0)
    return (
      <Empty title="Chưa có lab nào sẵn sàng công bố">
        Lab cần có bài nộp, đã hết hạn và được review đủ các verdict bắt buộc.
      </Empty>
    );
  return (
    <ul className="row-list">
      {labs.map((lab) => {
        const { studentsSubmitted, students, requiredReviews } = lab.stats!;
        return (
          <li key={lab.id} className="row">
            <div className="row-main">
              <p className="row-kicker">{lab.cls.code}</p>
              <h2 className="row-title">
                <Link to={`/labs/${lab.id}/publish`}>{lab.title}</Link>
              </h2>
              <p className="row-meta num">
                {studentsSubmitted}/{students} sinh viên đã nộp{closedText(lab)}
              </p>
              {lab.isOpen ? (
                <p className="row-open num">
                  {lab.dueAt
                    ? `Còn nhận bài tới ${formatDue(lab.dueAt)}`
                    : 'Còn nhận bài, chưa đặt hạn nộp'}
                </p>
              ) : (
                <p className="row-ready num">
                  {requiredReviews > 0
                    ? `Đã review đủ ${requiredReviews}/${requiredReviews} verdict bắt buộc`
                    : 'Không có verdict nào bắt buộc review'}
                </p>
              )}
            </div>
            <div className="row-side">
              <Link
                className={`btn ${lab.isOpen ? 'btn-secondary' : 'btn-primary'}`}
                to={`/labs/${lab.id}/publish`}
              >
                {lab.isOpen ? 'Xem tổng hợp' : 'Xem và công bố'}
                <span className="sr-only">: {lab.title}</span>
              </Link>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function closedText(lab: LabWithClass): string {
  if (lab.isOpen) return '';
  if (lab.closedAt) return `, đóng lúc ${formatDue(lab.closedAt)}`;
  return lab.dueAt ? `, hết hạn ${formatDue(lab.dueAt)}` : '';
}

/** Staff: marks of every lab (published, or a preview). Student: their own scores. */
export function MarksOverviewPage() {
  const me = useMe();
  const staff = me.user.role !== 'STUDENT';
  const { labs, isPending, error } = useAllLabs();
  const shown = staff ? labs : labs.filter((l) => l.status === 'PUBLISHED');

  return (
    <>
      <PageHead
        title={staff ? 'Bảng điểm' : 'Điểm của tôi'}
        sub={
          staff
            ? `Điểm tính trên thang ${FULL_MARKS}: lấy bài nộp cuối cùng của mỗi sinh viên, trừ các ràng buộc vi phạm sau review.`
            : 'Điểm chỉ hiện sau khi trợ giảng review và công bố.'
        }
      />
      {isPending && <Loading what="bảng điểm" />}
      <ErrorNote error={error} />
      {!isPending && shown.length === 0 && (
        <Empty title={staff ? 'Chưa có lab nào' : 'Chưa có điểm nào được công bố'}>
          {staff
            ? 'Tạo lab và chờ sinh viên nộp bài.'
            : 'Khi trợ giảng công bố điểm một lab, điểm sẽ hiện ở đây.'}
        </Empty>
      )}
      {shown.length > 0 && (
        <ul className="row-list">
          {shown.map((lab) => {
            const state = labState(lab);
            return (
              <li key={lab.id} className="row">
                <div className="row-main">
                  <p className="row-kicker">
                    {lab.cls.code} <StateBadge state={state} />
                  </p>
                  <h2 className="row-title">
                    <Link to={`/labs/${lab.id}/results`}>{lab.title}</Link>
                  </h2>
                  <p className="row-meta">
                    {lab.status === 'PUBLISHED'
                      ? `Công bố ${relativeTime(lab.publishedAt)}`
                      : 'Chưa công bố: bảng điểm là bản xem trước, sinh viên chưa thấy'}
                  </p>
                </div>
                <div className="row-side">
                  {!staff && lab.mine && (
                    <>
                      <span className="row-figure num">{lab.mine.score ?? '–'}</span>
                      <span className="row-figure-label">/ {FULL_MARKS} điểm</span>
                    </>
                  )}
                  <Link className="btn btn-secondary" to={`/labs/${lab.id}/results`}>
                    {staff ? 'Xem bảng điểm' : 'Xem chi tiết'}
                    <span className="sr-only">: {lab.title}</span>
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

/** Staff: appeals still waiting, per published lab (pa5-interfaces.md section 2). */
export function AppealsOverviewPage() {
  const { labs, pendingByLab, total, isPending, error } = useAppealCounts();
  const sorted = [...labs].sort(
    (a, b) => (pendingByLab.get(b.id) ?? 0) - (pendingByLab.get(a.id) ?? 0)
  );

  return (
    <>
      <PageHead
        title="Khiếu nại"
        sub={
          total > 0
            ? `${total} khiếu nại đang chờ bạn xử lý.`
            : 'Không có khiếu nại nào đang chờ.'
        }
      />
      {isPending && <Loading what="khiếu nại" />}
      <ErrorNote error={error} />
      {!isPending && sorted.length === 0 && (
        <Empty title="Chưa có lab nào đã công bố">
          Sinh viên khiếu nại được trong 7 ngày sau khi bạn công bố điểm một lab.
        </Empty>
      )}
      {sorted.length > 0 && (
        <ul className="row-list">
          {sorted.map((lab) => (
            <li key={lab.id} className="row">
              <div className="row-main">
                <p className="row-kicker">{lab.cls.code}</p>
                <h2 className="row-title">
                  <Link to={`/labs/${lab.id}/appeals`}>{lab.title}</Link>
                </h2>
                <p className="row-meta">Công bố {relativeTime(lab.publishedAt)}</p>
              </div>
              <div className="row-side">
                <span className="row-figure num">{pendingByLab.get(lab.id) ?? 0}</span>
                <span className="row-figure-label">đang chờ</span>
                <Link className="btn btn-secondary" to={`/labs/${lab.id}/appeals`}>
                  Mở khiếu nại<span className="sr-only">: {lab.title}</span>
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export function NotFoundPage() {
  return (
    <Empty title="Không có trang này">
      Đường dẫn sai hoặc trang đã bị gỡ. Quay lại <Link to="/">danh sách lab</Link>.
    </Empty>
  );
}
