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

        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
