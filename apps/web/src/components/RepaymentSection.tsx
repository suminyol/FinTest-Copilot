import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../lib/api';
import { formatDate, formatDateTime, formatINR } from '../lib/format';
import type { PaymentOutcome, Repayments } from '../lib/types';
import { Alert, Button, Card, EmptyState, Stat } from './ui';

/**
 * Repayment schedule and simulated payments. `canPay` is true only for the
 * applicant who owns the loan; admins get a read-only view.
 */
export function RepaymentSection({
  applicationId,
  canPay,
}: {
  applicationId: string;
  canPay: boolean;
}) {
  const queryClient = useQueryClient();
  const [message, setMessage] = useState<{
    tone: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);
  // One idempotency key per instalment attempt: a retry after a network error
  // reuses the key, so the server can never record the payment twice.
  const pendingKeys = useRef(new Map<number, string>());

  const { data, isLoading, error } = useQuery({
    queryKey: ['repayments', applicationId],
    queryFn: () => api<Repayments>(`/applications/${applicationId}/repayments`),
  });

  const pay = useMutation({
    mutationFn: (installmentNo: number) => {
      let key = pendingKeys.current.get(installmentNo);
      if (!key) {
        key = crypto.randomUUID();
        pendingKeys.current.set(installmentNo, key);
      }
      return api<PaymentOutcome>(`/applications/${applicationId}/repayments`, {
        method: 'POST',
        body: { installmentNo },
        headers: { 'Idempotency-Key': key },
      });
    },
    onSuccess: (outcome, installmentNo) => {
      pendingKeys.current.delete(installmentNo);
      setMessage({
        tone: 'success',
        text: outcome.loanClosed
          ? `Final instalment paid (${outcome.transaction.transactionRef}). Your loan is now closed.`
          : `Instalment ${installmentNo} paid. Reference ${outcome.transaction.transactionRef}.`,
      });
    },
    onError: (err, installmentNo) => {
      // Keep the key only for network failures, where the request may have reached the server.
      if (!(err instanceof ApiError && err.status === 0)) pendingKeys.current.delete(installmentNo);
      setMessage({ tone: 'error', text: err instanceof ApiError ? err.message : 'Payment failed' });
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ['repayments', applicationId] });
      queryClient.invalidateQueries({ queryKey: ['application', applicationId] });
      queryClient.invalidateQueries({ queryKey: ['history', applicationId] });
      queryClient.invalidateQueries({ queryKey: ['applications'] });
    },
  });

  if (isLoading)
    return (
      <Card title="Repayments">
        <p className="text-sm text-slate-500">Loading…</p>
      </Card>
    );
  if (error || !data)
    return (
      <Card title="Repayments">
        <Alert tone="error">Could not load repayments.</Alert>
      </Card>
    );
  if (data.schedule.length === 0) {
    return (
      <Card title="Repayments">
        <EmptyState title="No repayment schedule yet">
          A schedule is created when the loan is approved.
        </EmptyState>
      </Card>
    );
  }

  const { summary } = data;
  return (
    <div className="space-y-6" data-testid="repayment-section">
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Total payable"
          value={formatINR(summary.totalPayable)}
          testId="summary-total"
        />
        <Stat label="Paid" value={formatINR(summary.totalPaid)} testId="summary-paid" />
        <Stat
          label="Outstanding"
          value={formatINR(summary.outstanding)}
          testId="summary-outstanding"
        />
        <Stat
          label="Instalments paid"
          value={`${summary.paidInstallments} / ${summary.installments}`}
          testId="summary-count"
        />
      </dl>

      {message && (
        <Alert tone={message.tone} data-testid="payment-message">
          {message.text}
        </Alert>
      )}

      <Card
        title="Repayment schedule"
        actions={
          canPay && summary.nextDue ? (
            <Button
              variant="success"
              loading={pay.isPending}
              onClick={() => pay.mutate(summary.nextDue!.installmentNo)}
              data-testid="pay-next-button"
            >
              Pay instalment {summary.nextDue.installmentNo} · {formatINR(summary.nextDue.amount)}
            </Button>
          ) : null
        }
      >
        <p className="mb-3 text-xs text-slate-500">
          Payments are simulated. No bank, card or payment gateway is contacted.
        </p>
        <div className="-mx-5 overflow-x-auto sm:-mx-6">
          <table className="min-w-full text-sm" data-testid="schedule-table">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-5 py-2 sm:px-6">#</th>
                <th className="px-3 py-2">Due date</th>
                <th className="px-3 py-2 text-right">Principal</th>
                <th className="px-3 py-2 text-right">Interest</th>
                <th className="px-3 py-2 text-right">EMI</th>
                <th className="px-3 py-2 text-right">Balance after</th>
                <th className="px-5 py-2 sm:px-6">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.schedule.map((row) => (
                <tr
                  key={row.installmentNo}
                  data-testid={`schedule-row-${row.installmentNo}`}
                  data-status={row.status}
                >
                  <td className="px-5 py-2 sm:px-6">{row.installmentNo}</td>
                  <td className="px-3 py-2 whitespace-nowrap">{formatDate(row.dueDate)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatINR(row.principal)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatINR(row.interest)}</td>
                  <td className="px-3 py-2 text-right font-medium tabular-nums">
                    {formatINR(row.emiAmount)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {formatINR(row.closingBalance)}
                  </td>
                  <td className="px-5 py-2 sm:px-6">
                    {row.status === 'PAID' ? (
                      <span className="text-xs font-semibold text-emerald-700">Paid</span>
                    ) : (
                      <span className="text-xs font-semibold text-slate-500">Due</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="Repayment history">
        {data.transactions.length === 0 ? (
          <EmptyState title="No payments yet" />
        ) : (
          <div className="-mx-5 overflow-x-auto sm:-mx-6">
            <table className="min-w-full text-sm" data-testid="transactions-table">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-5 py-2 sm:px-6">Reference</th>
                  <th className="px-3 py-2">Instalment</th>
                  <th className="px-3 py-2 text-right">Amount</th>
                  <th className="px-5 py-2 sm:px-6">Paid at</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.transactions.map((t) => (
                  <tr key={t.id} data-testid="transaction-row">
                    <td className="px-5 py-2 font-mono text-xs sm:px-6">{t.transactionRef}</td>
                    <td className="px-3 py-2">{t.installmentNo}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatINR(t.amount)}</td>
                    <td className="px-5 py-2 whitespace-nowrap sm:px-6">
                      {formatDateTime(t.paidAt)}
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
