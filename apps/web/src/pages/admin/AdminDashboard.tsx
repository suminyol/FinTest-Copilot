import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { api } from '../../lib/api';
import { formatDate, formatINR, humanize } from '../../lib/format';
import type { AdminStats, Application, ApplicationStatus } from '../../lib/types';
import {
  Alert,
  Card,
  EligibilityBadge,
  EmptyState,
  PageLoader,
  Stat,
  StatusBadge,
} from '../../components/ui';

const FILTERS: Array<{ label: string; value: ApplicationStatus | '' }> = [
  { label: 'Awaiting review', value: 'SUBMITTED' },
  { label: 'Approved', value: 'APPROVED' },
  { label: 'Rejected', value: 'REJECTED' },
  { label: 'Closed', value: 'CLOSED' },
  { label: 'All', value: '' },
];

export function AdminDashboard() {
  const [params, setParams] = useSearchParams();
  const raw = params.get('status');
  const status = (raw === 'ALL' ? '' : (raw ?? 'SUBMITTED')) as ApplicationStatus | '';

  const stats = useQuery({
    queryKey: ['admin-stats'],
    queryFn: () => api<AdminStats>('/admin/stats'),
  });
  const list = useQuery({
    queryKey: ['applications', status],
    queryFn: () => api<Application[]>(`/applications${status ? `?status=${status}` : ''}`),
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Loan review queue</h1>
        <p className="text-sm text-slate-500">
          Review submitted applications and record decisions.
        </p>
      </div>

      {stats.data && (
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-5" data-testid="admin-stats">
          <Stat
            label="Total applications"
            value={stats.data.totalApplications}
            testId="stat-total"
          />
          <Stat
            label="Awaiting review"
            value={stats.data.byStatus.SUBMITTED}
            testId="stat-submitted"
          />
          <Stat label="Approved" value={stats.data.byStatus.APPROVED} testId="stat-approved" />
          <Stat label="Rejected" value={stats.data.byStatus.REJECTED} testId="stat-rejected" />
          <Stat
            label="Sanctioned amount"
            value={formatINR(stats.data.sanctionedAmount)}
            testId="stat-sanctioned"
          />
        </dl>
      )}
      {stats.error && <Alert tone="error">Could not load statistics.</Alert>}

      <Card>
        <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="Filter by status">
          {FILTERS.map((f) => (
            <button
              key={f.label}
              type="button"
              role="tab"
              aria-selected={status === f.value}
              data-testid={`filter-${f.value || 'ALL'}`}
              onClick={() => setParams(f.value === 'SUBMITTED' ? {} : { status: f.value || 'ALL' })}
              className={`rounded-full px-3 py-1 text-sm font-medium ring-1 ring-inset ${status === f.value ? 'bg-indigo-700 text-white ring-indigo-700' : 'bg-white text-slate-600 ring-slate-300 hover:bg-slate-50'}`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {list.isLoading && <PageLoader />}
        {list.error && <Alert tone="error">Could not load applications.</Alert>}
        {list.data && list.data.length === 0 && <EmptyState title="No applications in this view" />}
        {list.data && list.data.length > 0 && (
          <div className="-mx-5 overflow-x-auto sm:-mx-6">
            <table className="min-w-full text-sm" data-testid="admin-applications-table">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-2 sm:px-6">Reference</th>
                  <th className="px-3 py-2">Applicant</th>
                  <th className="px-3 py-2 text-right">Amount</th>
                  <th className="px-3 py-2">Tenure</th>
                  <th className="px-3 py-2">Eligibility</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2">Submitted</th>
                  <th className="px-5 py-2 sm:px-6">
                    <span className="sr-only">Action</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {list.data.map((a) => (
                  <tr key={a.id} data-testid={`admin-row-${a.referenceNo}`}>
                    <td className="px-5 py-2 font-medium sm:px-6">{a.referenceNo}</td>
                    <td className="px-3 py-2">
                      <div>{a.applicant.fullName}</div>
                      <div className="text-xs text-slate-500">{humanize(a.loan.purpose)}</div>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {formatINR(a.loan.amount)}
                    </td>
                    <td className="px-3 py-2">{a.loan.tenureMonths} mo</td>
                    <td className="px-3 py-2">
                      <EligibilityBadge status={a.eligibility.status} />
                    </td>
                    <td className="px-3 py-2">
                      <StatusBadge status={a.status} />
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">{formatDate(a.createdAt)}</td>
                    <td className="px-5 py-2 text-right sm:px-6">
                      <Link
                        to={`/admin/applications/${a.id}`}
                        className="font-semibold text-indigo-700 hover:underline"
                        data-testid={`review-${a.referenceNo}`}
                      >
                        {a.status === 'SUBMITTED' ? 'Review' : 'View'}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
