import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { homePathFor, useAuth } from '../lib/auth';
import type { Role } from '../lib/types';
import { Alert, Button, PageLoader } from './ui';

/** Client-side guard for navigation only. The API enforces access on every request. */
export function RequireAuth({
  role,
  children,
}: {
  role?: Role | readonly Role[];
  children: ReactNode;
}) {
  const { state } = useAuth();
  const location = useLocation();
  if (state.status === 'loading') return <PageLoader />;
  if (state.status === 'unavailable') return <SessionUnavailable />;
  if (state.status === 'anonymous')
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  const allowed = role === undefined ? null : typeof role === 'string' ? [role] : role;
  if (allowed && !allowed.includes(state.user.role))
    return <Navigate to={homePathFor(state.user)} replace />;
  return <>{children}</>;
}

export function PublicOnly({ children }: { children: ReactNode }) {
  const { state } = useAuth();
  if (state.status === 'loading') return <PageLoader />;
  if (state.status === 'unavailable') return <SessionUnavailable />;
  if (state.status === 'authenticated') return <Navigate to={homePathFor(state.user)} replace />;
  return <>{children}</>;
}

/** Shown when a stored session could not be checked; the session is kept. */
function SessionUnavailable() {
  const { retry, logout } = useAuth();
  return (
    <div className="mx-auto max-w-md space-y-4 py-16" data-testid="session-unavailable">
      <Alert tone="error">
        Cannot reach the server to check your session. You are still signed in; try again in a
        moment.
      </Alert>
      <div className="flex gap-3">
        <Button onClick={retry} data-testid="session-retry">
          Try again
        </Button>
        <Button variant="secondary" onClick={logout}>
          Sign out
        </Button>
      </div>
    </div>
  );
}
