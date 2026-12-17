import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { homePathFor, useAuth } from '../lib/auth';
import type { Role } from '../lib/types';
import { PageLoader } from './ui';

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
  if (state.status === 'authenticated') return <Navigate to={homePathFor(state.user)} replace />;
  return <>{children}</>;
}
