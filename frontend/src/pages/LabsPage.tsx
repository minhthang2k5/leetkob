import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMe } from '../auth/AuthContext';
import { ErrorNote, Loading } from '../components/Feedback';
import { Empty, Icon, PageHead, Progress, StateBadge } from '../components/ui';
import type { LabState } from '../lib/labState';
import { labState, pendingReviews, stateLabel } from '../lib/labState';
import { formatDue } from '../lib/deadline';
import { relativeTime } from '../lib/format';
import type { LabWithClass } from '../lib/useAllLabs';
import { useAllLabs } from '../lib/useAllLabs';
import { FULL_MARKS } from '../api';

type Filter = 'ALL' | LabState;

export function LabsPage() {
  const me = useMe();
  const staff = me.user.role !== 'STUDENT';
  const { classId: routeClass } = useParams();
  const { labs, isPending, error } = useAllLabs();

  const [filter, setFilter] = useState<Filter>('ALL');
  const [query, setQuery] = useState('');
  const [classId, setClassId] = useState<string>(routeClass ?? 'ALL');

  const filters: Filter[] = staff
    ? ['ALL', 'REVIEW', 'OPEN', 'CLOSED', 'PUBLISHED']
    : ['ALL', 'OPEN', 'CLOSED', 'PUBLISHED'];

  const shown = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('vi');
    return labs.filter(
      (l) =>
        (classId === 'ALL' || l.classId === classId) &&
        (filter === 'ALL' || labState(l) === filter) &&
        (!q || l.title.toLocaleLowerCase('vi').includes(q))
    );
  }, [labs, classId, filter, query]);

  const countOf = (f: Filter) =>
    f === 'ALL' ? labs.length : labs.filter((l) => labState(l) === f).length;

  const classNames = me.classes.map((c) => c.code).join(', ');
  const newLabHref = classId !== 'ALL' ? `/labs/new?class=${classId}` : '/labs/new';

  return (
    <>
      <PageHead
        title="Labs"
        sub={
          me.classes.length === 0
            ? 'Bạn chưa thuộc lớp nào.'
            : `${staff ? 'Lớp bạn phụ trách' : 'Lớp của bạn'}: ${classNames}`
        }
        actions={
          staff &&
          me.classes.length > 0 && (
            <Link className="btn btn-primary" to={newLabHref}>
              <Icon name="plus" />
              Tạo lab
            </Link>
          )
        }
      />

      {me.classes.length > 0 && (
        <div className="toolbar">
          <label className="search">
            <Icon name="search" />
            <span className="sr-only">Tìm lab theo tên</span>
            <input
              type="search"
              placeholder="Tìm lab theo tên"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          {me.classes.length > 1 && (
            <label className="select">
              <span className="sr-only">Lọc theo lớp</span>
              <select value={classId} onChange={(e) => setClassId(e.target.value)}>
                <option value="ALL">Mọi lớp</option>
                {me.classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="chips" role="radiogroup" aria-label="Lọc theo trạng thái">
            {filters.map((f) => (
              <button
                key={f}
                type="button"
                role="radio"
                aria-checked={filter === f}
                className={`chip${filter === f ? ' is-on' : ''}`}
                onClick={() => setFilter(f)}
              >
                {f === 'ALL' ? 'Tất cả' : stateLabel[f]}
                <span className="chip-count num">{countOf(f)}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {isPending && <Loading what="danh sách lab" />}
      <ErrorNote error={error} />

      {!isPending && me.classes.length === 0 && (
        <Empty title="Chưa có lớp nào">
          Nhờ quản trị viên thêm bạn vào lớp, rồi tải lại trang.
        </Empty>
      )}

      {!isPending && me.classes.length > 0 && shown.length === 0 && (
        <Empty
          title={labs.length === 0 ? 'Chưa có lab nào' : 'Không có lab khớp bộ lọc'}
          action={
            labs.length === 0 && staff ? (
              <Link className="btn btn-primary" to={newLabHref}>
                Tạo lab đầu tiên
              </Link>
            ) : undefined
          }
        >
          {labs.length === 0
            ? staff
              ? 'Tạo lab: nhập đề, các test ẩn và những ràng buộc kèm mức trừ điểm.'
              : 'Khi trợ giảng mở lab, lab sẽ hiện ở đây.'
            : 'Thử bỏ bớt bộ lọc hoặc đổi từ khoá tìm kiếm.'}
        </Empty>
      )}

      {shown.length > 0 && (
        <ul className="card-grid">
          {shown.map((lab) => (
            <li key={lab.id}>
              {staff ? <StaffCard lab={lab} /> : <StudentCard lab={lab} />}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function CardTop({ lab, state }: { lab: LabWithClass; state: LabState }) {
  return (
    <div className="card-top">
      <span className="card-class">{lab.cls.code}</span>
      <StateBadge state={state} />
    </div>
  );
}

function StaffCard({ lab }: { lab: LabWithClass }) {
  const state = labState(lab);
  const s = lab.stats;
  const pending = pendingReviews(lab);

  return (
    <article className="lab-card" aria-labelledby={`lab-${lab.id}`}>
      <CardTop lab={lab} state={state} />
      <h2 id={`lab-${lab.id}`} className="card-title">
        <Link to={`/labs/${lab.id}`}>{lab.title}</Link>
      </h2>
      {s && (
        <p className="card-meta">
          <span>{s.submissions} bài nộp</span>
          <span>{s.constraints} ràng buộc</span>
          <span>
            {state === 'PUBLISHED'
              ? `Công bố ${relativeTime(lab.publishedAt)}`
              : lab.closedAt
                ? `Đóng nhận bài ${relativeTime(lab.closedAt)}`
                : lab.dueAt
                  ? `Hạn ${formatDue(lab.dueAt)}`
                  : `Tạo ${relativeTime(lab.createdAt)}`}
          </span>
        </p>
      )}
      {s && state === 'REVIEW' && (
        <Progress
          label="Review bắt buộc đã xong"
          done={s.reviewedRequired}
          total={s.requiredReviews}
          tone="review"
        />
      )}
      {s && state !== 'REVIEW' && (
        <Progress
          label="Sinh viên đã nộp"
          done={s.studentsSubmitted}
          total={s.students}
          tone={state === 'PUBLISHED' ? 'published' : 'primary'}
        />
      )}
      <div className="card-actions">
        {state === 'REVIEW' && (
          <Link className="btn btn-secondary" to={`/labs/${lab.id}/review`}>
            {s && s.reviewedRequired > 0 ? 'Tiếp tục review' : 'Bắt đầu review'}
            <span className="sr-only">: {lab.title}</span>
          </Link>
        )}
        {state === 'OPEN' && (
          <Link className="btn btn-secondary" to={`/labs/${lab.id}`}>
            Xem bài nộp<span className="sr-only">: {lab.title}</span>
          </Link>
        )}
        {state === 'CLOSED' && (
          <Link className="btn btn-secondary" to={`/labs/${lab.id}/publish`}>
            Xem và công bố<span className="sr-only">: {lab.title}</span>
          </Link>
        )}
        {state === 'PUBLISHED' && (
          <Link className="btn btn-secondary" to={`/labs/${lab.id}/results`}>
            Xem bảng điểm<span className="sr-only">: {lab.title}</span>
          </Link>
        )}
        {pending > 0 && <span className="card-note">{pending} verdict đang chờ</span>}
      </div>
    </article>
  );
}

function StudentCard({ lab }: { lab: LabWithClass }) {
  const state = labState(lab);
  const m = lab.mine;

  return (
    <article className="lab-card" aria-labelledby={`lab-${lab.id}`}>
      <CardTop lab={lab} state={state} />
      <h2 id={`lab-${lab.id}`} className="card-title">
        <Link to={`/labs/${lab.id}`}>{lab.title}</Link>
      </h2>
      {m && (
        <p className="card-meta">
          <span>{m.constraints} ràng buộc</span>
          <span>{m.submissions === 0 ? 'Chưa nộp' : `Đã nộp ${m.submissions} lần`}</span>
          {state === 'OPEN' && lab.dueAt && <span>Hạn {formatDue(lab.dueAt)}</span>}
        </p>
      )}
      {state === 'PUBLISHED' && m && (
        <p className="card-score">
          <span className="score-num num">{m.score}</span>
          <span className="score-of">/ {FULL_MARKS} điểm</span>
        </p>
      )}
      <div className="card-actions">
        {/* Same page as the title link: the lab, with the score panel once published. */}
        <Link className="btn btn-secondary" to={`/labs/${lab.id}`}>
          {state === 'OPEN' ? 'Mở lab và nộp bài' : 'Xem chi tiết'}
          <span className="sr-only">: {lab.title}</span>
        </Link>
      </div>
    </article>
  );
}
