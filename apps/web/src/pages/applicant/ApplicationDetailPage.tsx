import { useQuery } from '@tanstack/react-query';
import { Link, useLocation, useParams } from 'react-router';
import { api, ApiError } from '../../lib/api';
import type { Application } from '../../lib/types';
import { ApplicationSummary } from '../../components/ApplicationSummary';
import { EligibilityPanel } from '../../components/EligibilityPanel';
import { RepaymentSection } from '../../components/RepaymentSection';
import { StatusTimeline } from '../../components/StatusTimeline';
import { Alert, Card, PageLoader, StatusBadge } from '../../components/ui';

const STATUS_MESSAGES: Record<Application['status'], string> = {
  SUBMITTED: 'Your application is with our review team.',
  APPROVED: 'Your loan is approved. Repay instalments from the schedule below.',
  REJECTED: 'Your application was not approved.',
  CLOSED: 'All instalments are repaid. This loan is closed.',
};

export function ApplicationDetailPage() {
  const { id = '' } = useParams();
  const location = useLocation();
  const justSubmitted = (location.state as { justSubmitted?: boolean } | null)?.justSubmitted;
  const {
    data: app,
    isLoading,
    error,
  } = useQuery({
    queryKey: ['application', id],
    queryFn: () => api<Application>(`/applications/${id}`),
    retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 2,
  });

  if (isLoading) return <PageLoader />;
  if (error || !app) {
    return (
      <Alert tone="error" data-testid="application-error">
        {error instanceof ApiError && error.status === 404
          ? 'Application not found.'
          : 'Could not load the application.'}{' '}
        <Link to="/dashboard" className="font-semibold underline">
          Back to my applications
        </Link>
      </Alert>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <Link to="/dashboard" className="text-sm text-indigo-700 hover:underline">
          ← My applications
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold text-slate-900" data-testid="application-reference">
            {app.referenceNo}
          </h1>
          <StatusBadge status={app.status} />
        </div>
        <p className="text-sm text-slate-600" data-testid="status-message">
          {STATUS_MESSAGES[app.status]}
        </p>
      </div>

      {justSubmitted && (
        <Alert tone="success" data-testid="submit-success">
          Application {app.referenceNo} submitted. Eligibility was evaluated automatically; an admin
          will review it.
        </Alert>
      )}
      {app.decision?.note && (
        <Alert tone={app.status === 'REJECTED' ? 'error' : 'info'} data-testid="decision-note">
          <strong>Reviewer note:</strong> {app.decision.note}
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title="Eligibility result">
            <EligibilityPanel result={app.eligibility} />
          </Card>
          <ApplicationSummary application={app} />
        </div>
        <Card title="Status history" className="h-fit">
          <StatusTimeline applicationId={app.id} />
        </Card>
      </div>

      {(app.status === 'APPROVED' || app.status === 'CLOSED') && (
        <RepaymentSection applicationId={app.id} canPay={app.status === 'APPROVED'} />
      )}
    </div>
  );
}
