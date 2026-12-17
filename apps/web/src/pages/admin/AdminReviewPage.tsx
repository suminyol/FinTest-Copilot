import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { api, ApiError } from '../../lib/api';
import type { Application } from '../../lib/types';
import { ApplicationSummary } from '../../components/ApplicationSummary';
import { EligibilityPanel } from '../../components/EligibilityPanel';
import { RepaymentSection } from '../../components/RepaymentSection';
import { StatusTimeline } from '../../components/StatusTimeline';
import { Alert, Button, Card, PageLoader, StatusBadge } from '../../components/ui';

export function AdminReviewPage() {
  const { id = '' } = useParams();
  const queryClient = useQueryClient();
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const {
    data: app,
    isLoading,
    error: loadError,
  } = useQuery({
    queryKey: ['application', id],
    queryFn: () => api<Application>(`/applications/${id}`),
  });

  const decide = useMutation({
    mutationFn: (action: 'approve' | 'reject') =>
      api<Application>(`/admin/applications/${id}/${action}`, {
        method: 'POST',
        body: note.trim() ? { note: note.trim() } : {},
      }),
    onSuccess: (updated) => {
      setError(null);
      setSuccess(
        `Application ${updated.referenceNo} ${updated.status === 'APPROVED' ? 'approved' : 'rejected'}.`,
      );
      setNote('');
      queryClient.setQueryData(['application', id], updated);
      queryClient.invalidateQueries({ queryKey: ['history', id] });
      queryClient.invalidateQueries({ queryKey: ['repayments', id] });
      queryClient.invalidateQueries({ queryKey: ['applications'] });
      queryClient.invalidateQueries({ queryKey: ['admin-stats'] });
    },
    onError: (err) => {
      setSuccess(null);
      setError(
        err instanceof ApiError ? (err.details?.[0]?.message ?? err.message) : 'Action failed',
      );
    },
  });

  if (isLoading) return <PageLoader />;
  if (loadError || !app)
    return (
      <Alert tone="error">
        Application not found.{' '}
        <Link to="/admin" className="underline">
          Back to queue
        </Link>
      </Alert>
    );

  const eligible = app.eligibility.status === 'ELIGIBLE';
  const pending = app.status === 'SUBMITTED';

  return (
    <div className="space-y-6">
      <div>
        <Link to="/admin" className="text-sm text-indigo-700 hover:underline">
          ← Review queue
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold text-slate-900" data-testid="application-reference">
            {app.referenceNo}
          </h1>
          <StatusBadge status={app.status} />
        </div>
        <p className="text-sm text-slate-600">
          {app.applicant.fullName} · {app.applicantEmail}
        </p>
      </div>

      {success && (
        <Alert tone="success" data-testid="decision-success">
          {success}
        </Alert>
      )}
      {error && (
        <Alert tone="error" data-testid="decision-error">
          {error}
        </Alert>
      )}

      {pending ? (
        <Card title="Decision" data-testid="decision-panel">
          {!eligible && (
            <div className="mb-4">
              <Alert tone="warning" data-testid="not-eligible-warning">
                This application fails one or more eligibility rules, so it cannot be approved. You
                can reject it with a reason.
              </Alert>
            </div>
          )}
          <label htmlFor="decision-note" className="block text-sm font-medium text-slate-700">
            Note to applicant{' '}
            <span className="font-normal text-slate-500">
              (required to reject, minimum 5 characters)
            </span>
          </label>
          <textarea
            id="decision-note"
            data-testid="decision-note-input"
            rows={3}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="mt-1 block w-full rounded-lg border-0 px-3 py-2 text-sm shadow-sm ring-1 ring-inset ring-slate-300 focus:ring-2 focus:ring-indigo-600"
          />
          <div className="mt-4 flex flex-wrap justify-end gap-3">
            <Button
              variant="danger"
              loading={decide.isPending && decide.variables === 'reject'}
              disabled={decide.isPending}
              onClick={() => {
                if (note.trim().length < 5)
                  return setError('Enter a rejection reason of at least 5 characters.');
                if (window.confirm(`Reject ${app.referenceNo}?`)) decide.mutate('reject');
              }}
              data-testid="reject-button"
            >
              Reject
            </Button>
            <Button
              variant="success"
              disabled={!eligible || decide.isPending}
              loading={decide.isPending && decide.variables === 'approve'}
              title={eligible ? undefined : 'Not eligible: cannot be approved'}
              onClick={() => {
                if (window.confirm(`Approve ${app.referenceNo} for disbursement?`))
                  decide.mutate('approve');
              }}
              data-testid="approve-button"
            >
              Approve
            </Button>
          </div>
        </Card>
      ) : (
        app.decision && (
          <Alert tone={app.status === 'REJECTED' ? 'error' : 'info'} data-testid="decision-note">
            Decided by {app.decision.decidedBy}.{' '}
            {app.decision.note && <>Note: {app.decision.note}</>}
          </Alert>
        )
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
        <RepaymentSection applicationId={app.id} canPay={false} />
      )}
    </div>
  );
}
