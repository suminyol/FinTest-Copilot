import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { homePathFor, useAuth } from '../lib/auth';
import type { Role } from '../lib/types';

const ROLE_LABELS: Record<Role, string> = {
  ADMIN: 'Admin',
  APPLICANT: 'Applicant',
  QA_ENGINEER: 'QA engineer',
  VIEWER: 'Viewer',
};

export function Layout() {
  const { state, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const user = state.user;
  const wide = location.pathname.startsWith('/qa');

  const navClass = ({ isActive }: { isActive: boolean }) =>
    `rounded-md px-3 py-2 text-sm font-medium ${isActive ? 'bg-indigo-50 text-indigo-800' : 'text-slate-600 hover:text-slate-900'}`;

  return (
    <div className="flex min-h-screen flex-col">
      <div
        className="bg-slate-900 px-4 py-1.5 text-center text-xs text-slate-300"
        data-testid="demo-banner"
      >
        Demo system for software testing — all people, loans and payments are fictional. No real
        money moves.
      </div>
      <header className="border-b border-slate-200 bg-white">
        <div
          className={`mx-auto flex ${wide ? 'max-w-7xl' : 'max-w-6xl'} flex-wrap items-center justify-between gap-3 px-4 py-3`}
        >
          <Link to={user ? homePathFor(user) : '/login'} className="flex items-center gap-2">
            <img src="/favicon.svg" alt="" className="h-8 w-8" />
            <span className="text-lg font-semibold text-slate-900">FinTest Lending</span>
          </Link>
          {user && (
            <nav className="flex flex-wrap items-center gap-1" aria-label="Main">
              {user.role === 'APPLICANT' ? (
                <>
                  <NavLink to="/dashboard" className={navClass} end data-testid="nav-dashboard">
                    My applications
                  </NavLink>
                  <NavLink
                    to="/applications/new"
                    className={navClass}
                    data-testid="nav-new-application"
                  >
                    Apply for a loan
                  </NavLink>
                </>
              ) : (
                <>
                  {user.role === 'ADMIN' && (
                    <NavLink to="/admin" className={navClass} end data-testid="nav-admin">
                      Review queue
                    </NavLink>
                  )}
                  <NavLink to="/qa" className={navClass} data-testid="nav-qa">
                    QA platform
                  </NavLink>
                </>
              )}
              <span
                className="ml-2 hidden text-sm text-slate-500 sm:inline"
                data-testid="current-user"
              >
                {user.fullName} · {ROLE_LABELS[user.role]}
              </span>
              <button
                type="button"
                data-testid="logout-button"
                onClick={() => {
                  logout();
                  navigate('/login');
                }}
                className="ml-2 rounded-md px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100"
              >
                Log out
              </button>
            </nav>
          )}
        </div>
      </header>
      <main
        className={`mx-auto w-full ${wide ? 'max-w-7xl' : 'max-w-6xl'} flex-1 px-4 py-6 sm:py-8`}
      >
        <Outlet />
      </main>
      <footer className="border-t border-slate-200 py-4 text-center text-xs text-slate-500">
        FinTest Lending · simulated loan origination system · part of FinTest Copilot
      </footer>
    </div>
  );
}
