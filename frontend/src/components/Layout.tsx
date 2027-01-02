import { NavLink, Outlet } from 'react-router-dom';
import { useAuth, useMe } from '../auth/AuthContext';
import { isMock } from '../api';
import { initials, roleLabel } from '../lib/format';
import { dueReviews, readyToPublish } from '../lib/labState';
import { useAllLabs } from '../lib/useAllLabs';
import { useAppealCounts } from '../lib/useAppealCounts';
import { Icon } from './ui';

/** Sidebar + page. The sidebar names jobs (labs, reviews, marks), not system objects. */
export function Layout() {
  const me = useMe();
  const { signOut } = useAuth();
  const staff = me.user.role !== 'STUDENT';
  const { labs } = useAllLabs();
  const waiting = labs.reduce((sum, l) => sum + dueReviews(l), 0);
  const ready = labs.filter(readyToPublish).length;
  const appeals = useAppealCounts();

  return (
    <div className="app">
      <a className="skip" href="#main">
        Bỏ qua điều hướng
      </a>
      <aside className="sidebar">
        <NavLink to="/" className="brand" end aria-label="LeeTKOB, trang chủ">
          <span className="brand-mark" aria-hidden="true">
            LK
          </span>
          <span className="brand-name">LeeTKOB</span>
        </NavLink>

        <nav className="nav" aria-label="Điều hướng chính">
          <NavLink to="/" end className="nav-item">
            <Icon name="labs" />
            <span>Labs</span>
          </NavLink>
          {staff && (
            <NavLink to="/classes" className="nav-item">
              <Icon name="users" />
              <span>Lớp học</span>
            </NavLink>
          )}
          {staff && (
            <NavLink to="/review" className="nav-item">
              <Icon name="review" />
              <span>Hàng đợi review</span>
              {waiting > 0 && (
                <span className="nav-count" aria-label={`${waiting} verdict cần review`}>
                  {waiting}
                </span>
              )}
            </NavLink>
          )}
          {staff && (
            <NavLink to="/publish" className="nav-item">
              <Icon name="publish" />
              <span>Công bố điểm</span>
              {ready > 0 && (
                <span
                  className="nav-count is-ready"
                  aria-label={`${ready} lab sẵn sàng công bố`}
                >
                  {ready}
                </span>
              )}
            </NavLink>
          )}
          {staff && (
            <NavLink to="/appeals" className="nav-item">
              <Icon name="appeal" />
              <span>Khiếu nại</span>
              {appeals.total > 0 && (
                <span
                  className="nav-count"
                  aria-label={`${appeals.total} khiếu nại đang chờ`}
                >
                  {appeals.total}
                </span>
              )}
            </NavLink>
          )}
          <NavLink to="/marks" className="nav-item">
            <Icon name="marks" />
            <span>{staff ? 'Bảng điểm' : 'Điểm của tôi'}</span>
          </NavLink>
        </nav>

        <div className="sidebar-foot">
          {isMock && <p className="mock-flag">Dữ liệu giả lập, chưa nối backend</p>}
          <div className="who">
            <span className="avatar" aria-hidden="true">
              {initials(me.user.name)}
            </span>
            <span className="who-text">
              <strong>{me.user.name}</strong>
              <span>{roleLabel[me.user.role]}</span>
            </span>
            <button
              type="button"
              className="icon-btn"
              onClick={signOut}
              aria-label="Đăng xuất"
              title="Đăng xuất"
            >
              <Icon name="out" />
            </button>
          </div>
        </div>
      </aside>
      <main id="main" className="main" tabIndex={-1}>
        <Outlet />
      </main>
    </div>
  );
}
