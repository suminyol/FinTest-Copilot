import type { ReactNode } from 'react';
import { NavLink, Outlet } from 'react-router';
import { Alert, PageLoader } from '../ui';
import { usePermissions } from '../../lib/qa';
import type { Permission } from '../../lib/qaTypes';
import { ToastProvider, cx } from './QaUi';

const NAV: { to: string; label: string; testId: string; end?: boolean; perm?: Permission }[] = [
  { to: '/qa', label: 'Overview', testId: 'qa-nav-overview', end: true },
  { to: '/qa/test-cases', label: 'Test cases', testId: 'qa-nav-test-cases' },
  { to: '/qa/executions', label: 'Test execution', testId: 'qa-nav-executions' },
  { to: '/qa/defects', label: 'Defects', testId: 'qa-nav-defects' },
  { to: '/qa/ai', label: 'AI test generator', testId: 'qa-nav-ai', perm: 'ai:use' },
  { to: '/qa/reports', label: 'Reports', testId: 'qa-nav-reports', perm: 'reports:read' },
  { to: '/qa/settings', label: 'Settings', testId: 'qa-nav-settings' },
];

export function QaLayout() {
  const { can } = usePermissions();
  const items = NAV.filter((n) => !n.perm || can(n.perm));
  return (
    <ToastProvider>
      <div className="flex flex-col gap-6 lg:flex-row">
        <aside className="lg:w-52 lg:shrink-0">
          <nav
            aria-label="QA platform"
            className="flex gap-1 overflow-x-auto rounded-xl bg-white p-2 shadow-sm ring-1 ring-slate-200 lg:sticky lg:top-4 lg:flex-col"
          >
            <p className="hidden px-3 pt-1 pb-2 text-xs font-semibold tracking-wide text-slate-400 uppercase lg:block">
              FinTest Copilot
            </p>
            {items.map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                end={n.end}
                data-testid={n.testId}
                className={({ isActive }) =>
                  cx(
                    'rounded-md px-3 py-2 text-sm font-medium whitespace-nowrap',
                    isActive
                      ? 'bg-indigo-50 text-indigo-800'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900',
                  )
                }
              >
                {n.label}
              </NavLink>
            ))}
          </nav>
        </aside>
        <div className="min-w-0 flex-1" data-testid="qa-content">
          <Outlet />
        </div>
      </div>
    </ToastProvider>
  );
}

/** Hides a page the role cannot use. Cosmetic only: the API checks the same permission. */
export function RequirePermission({ perm, children }: { perm: Permission; children: ReactNode }) {
  const { can, loading } = usePermissions();
  if (loading) return <PageLoader />;
  if (!can(perm))
    return (
      <Alert tone="warning" data-testid="no-permission">
        Your role does not have access to this page.
      </Alert>
    );
  return <>{children}</>;
}
