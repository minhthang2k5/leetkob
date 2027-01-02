import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';
import { useAuth } from './auth/AuthContext';
import type { Role } from './api';
import { Layout } from './components/Layout';
import { Loading } from './components/Feedback';
import { LoginPage } from './pages/LoginPage';
import { LabsPage } from './pages/LabsPage';
import { ClassesPage } from './pages/ClassesPage';
import {
  AppealsOverviewPage,
  MarksOverviewPage,
  NotFoundPage,
  PublishOverviewPage,
  ReviewOverviewPage
} from './pages/OverviewPages';
import { LabPage } from './pages/LabPage';
import { ResultsPage } from './pages/ResultsPage';
import { SubmissionPage } from './pages/SubmissionPage';
import { CreateLabPage } from './pages/ta/CreateLabPage';
import { PublishPage } from './pages/ta/PublishPage';
import { ReviewQueuePage } from './pages/ta/ReviewQueuePage';
import { AppealsPage } from './pages/ta/AppealsPage';

function RequireAuth({ children }: { children: ReactNode }) {
  const { me, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Loading what="phiên đăng nhập" />;
  if (!me) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <>{children}</>;
}

/** Hides screens a role cannot use. The server still refuses on its own; this is not the guard. */
function RequireRole({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { me } = useAuth();
  if (!me || !roles.includes(me.user.role)) return <NotFoundPage />;
  return <>{children}</>;
}

const STAFF: Role[] = ['TA', 'ADMIN'];
const staffOnly = (page: ReactNode) => <RequireRole roles={STAFF}>{page}</RequireRole>;

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        element={
          <RequireAuth>
            <Layout />
          </RequireAuth>
        }
      >
        <Route index element={<LabsPage />} />
        <Route path="classes" element={staffOnly(<ClassesPage />)} />
        <Route path="classes/:classId" element={<LabsPage />} />
        <Route path="review" element={staffOnly(<ReviewOverviewPage />)} />
        <Route path="publish" element={staffOnly(<PublishOverviewPage />)} />
        <Route path="appeals" element={staffOnly(<AppealsOverviewPage />)} />
        <Route path="marks" element={<MarksOverviewPage />} />
        <Route path="labs/new" element={staffOnly(<CreateLabPage />)} />
        <Route path="classes/:classId/labs/new" element={staffOnly(<CreateLabPage />)} />
        <Route path="labs/:labId" element={<LabPage />} />
        <Route path="labs/:labId/review" element={staffOnly(<ReviewQueuePage />)} />
        <Route path="labs/:labId/publish" element={staffOnly(<PublishPage />)} />
        <Route path="labs/:labId/results" element={<ResultsPage />} />
        <Route path="labs/:labId/appeals" element={staffOnly(<AppealsPage />)} />
        <Route path="submissions/:submissionId" element={<SubmissionPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
