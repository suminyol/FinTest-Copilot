import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { formatDate, formatINR, humanize } from '../../lib/format';
import type { Application } from '../../lib/types';
import { Alert, Card, EmptyState, PageLoader, StatusBadge } from '../../components/ui';

export function ApplicantDashboard() {
  const { state } = useAuth();
  const { data, isLoading, error } = useQuery({
    queryKey: ['applications'],
    queryFn: () => api<Application[]>('/applications'),
  });

  const hasPending = data?.some((a) => a.status === 'SUBMITTED');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">
            Welcome, {state.user?.fullName.split(' ')[0]}
          </h1>
          <p className="text-sm text-slate-500">Track your loan applications and repayments.</p>
        </div>
        {hasPending ? (
          <span className="text-sm text-slate-500" data-testid="pending-note">
            You can apply again once your current application is decided.
          </span>
        ) : (
          <Link
            to="/applications/new"
            data-testid="new-application-button"
            className="rounded-lg bg-indigo-700 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-800"
          >
            Apply for a loan
          </Link>
        )}
      </div>

      {isLoading && <PageLoader />}
      {error && <Alert tone="error">Could not load your applications.</Alert>}
      {data && data.length === 0 && (
        <EmptyState title="You have no loan applications yet">
          Personal loans from ₹10,000 to ₹10,00,000 over 6 to 60 months.
        </EmptyState>
      )}
      {data && data.length > 0 && (
        <Card title="My applications">
          <ul className="divide-y divide-slate-100" data-testid="application-list">
            {data.map((a) => (
              <li key={a.id}>
                <Link
                  to={`/applications/${a.id}`}
                  data-testid={`application-${a.referenceNo}`}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg px-2 py-3 hover:bg-slate-50"
                >
                  <div>
                    <p className="font-medium text-slate-900">
                      {formatINR(a.loan.amount)} · {a.loan.tenureMonths} months
                    </p>
                    <p className="text-xs text-slate-500">
                      {a.referenceNo} · {humanize(a.loan.purpose)} · submitted{' '}
                      {formatDate(a.createdAt)}
                    </p>
                  </div>
                  <StatusBadge status={a.status} />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
