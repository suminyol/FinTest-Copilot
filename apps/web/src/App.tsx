import { Navigate, Route, Routes } from 'react-router';
import { Layout } from './components/Layout';
import { PublicOnly, RequireAuth } from './components/RequireAuth';
import { PageLoader } from './components/ui';
import { homePathFor, useAuth } from './lib/auth';
import { LoginPage } from './pages/auth/LoginPage';
import { RegisterPage } from './pages/auth/RegisterPage';
import { ApplicantDashboard } from './pages/applicant/ApplicantDashboard';
import { NewApplicationPage } from './pages/applicant/NewApplicationPage';
import { ApplicationDetailPage } from './pages/applicant/ApplicationDetailPage';
import { AdminDashboard } from './pages/admin/AdminDashboard';
import { AdminReviewPage } from './pages/admin/AdminReviewPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { QaLayout, RequirePermission } from './components/qa/QaLayout';
import { STAFF_ROLES } from './lib/types';
import { QaOverviewPage } from './pages/qa/QaOverviewPage';
import {
  EditTestCasePage,
  NewTestCasePage,
  TestCaseDetailPage,
  TestCasesPage,
} from './pages/qa/TestCasesPage';
import { ExecutionDetailPage, ExecutionsPage, RunDetailPage } from './pages/qa/ExecutionsPage';
import { DefectDetailPage, DefectsPage } from './pages/qa/DefectsPage';
import { AiGeneratorPage, GenerationReviewPage } from './pages/qa/AiGeneratorPage';
import { ReportsPage } from './pages/qa/ReportsPage';
import { SettingsPage } from './pages/qa/SettingsPage';

function Home() {
  const { state } = useAuth();
  if (state.status === 'loading') return <PageLoader />;
  return <Navigate to={state.user ? homePathFor(state.user) : '/login'} replace />;
}

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route
          path="login"
          element={
            <PublicOnly>
              <LoginPage />
            </PublicOnly>
          }
        />
        <Route
          path="register"
          element={
            <PublicOnly>
              <RegisterPage />
            </PublicOnly>
          }
        />

        <Route
          path="dashboard"
          element={
            <RequireAuth role="APPLICANT">
              <ApplicantDashboard />
            </RequireAuth>
          }
        />
        <Route
          path="applications/new"
          element={
            <RequireAuth role="APPLICANT">
              <NewApplicationPage />
            </RequireAuth>
          }
        />
        <Route
          path="applications/:id"
          element={
            <RequireAuth role="APPLICANT">
              <ApplicationDetailPage />
            </RequireAuth>
          }
        />

        <Route
          path="admin"
          element={
            <RequireAuth role="ADMIN">
              <AdminDashboard />
            </RequireAuth>
          }
        />
        <Route
          path="admin/applications/:id"
          element={
            <RequireAuth role="ADMIN">
              <AdminReviewPage />
            </RequireAuth>
          }
        />

        <Route
          path="qa"
          element={
            <RequireAuth role={STAFF_ROLES}>
              <QaLayout />
            </RequireAuth>
          }
        >
          <Route index element={<QaOverviewPage />} />
          <Route path="test-cases" element={<TestCasesPage />} />
          <Route
            path="test-cases/new"
            element={
              <RequirePermission perm="testcases:write">
                <NewTestCasePage />
              </RequirePermission>
            }
          />
          <Route path="test-cases/:id" element={<TestCaseDetailPage />} />
          <Route
            path="test-cases/:id/edit"
            element={
              <RequirePermission perm="testcases:write">
                <EditTestCasePage />
              </RequirePermission>
            }
          />
          <Route path="executions" element={<ExecutionsPage />} />
          <Route path="executions/:id" element={<ExecutionDetailPage />} />
          <Route path="runs/:id" element={<RunDetailPage />} />
          <Route path="defects" element={<DefectsPage />} />
          <Route path="defects/:id" element={<DefectDetailPage />} />
          <Route
            path="ai"
            element={
              <RequirePermission perm="ai:use">
                <AiGeneratorPage />
              </RequirePermission>
            }
          />
          <Route
            path="ai/:id"
            element={
              <RequirePermission perm="ai:use">
                <GenerationReviewPage />
              </RequirePermission>
            }
          />
          <Route
            path="reports"
            element={
              <RequirePermission perm="reports:read">
                <ReportsPage />
              </RequirePermission>
            }
          />
          <Route path="settings" element={<SettingsPage />} />
        </Route>

        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
