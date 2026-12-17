import { useState } from 'react';
import { downloadQaFile } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { toQuery } from '../../lib/qa';
import { Button, Card } from '../../components/ui';
import { PageHeader, QueryState, useToast } from '../../components/qa/QaUi';
import { ExecutionTable } from './ExecutionsPage';
import {
  ReportFilterBar,
  SummaryCharts,
  SummaryStats,
  emptyFilters,
  useSummary,
  type ReportFilters,
} from './QaOverviewPage';

export function ReportsPage() {
  const toast = useToast();
  const [filters, setFilters] = useState<ReportFilters>(emptyFilters);
  const [busy, setBusy] = useState<'csv' | 'pdf' | null>(null);
  const summary = useSummary(filters);
  const features = useSummary(emptyFilters).data?.coverageByFeature.map((f) => f.feature) ?? [];

  async function download(kind: 'csv' | 'pdf') {
    setBusy(kind);
    try {
      const q = toQuery({ ...filters });
      if (kind === 'csv') await downloadQaFile(`/reports/executions.csv${q}`, 'executions.csv');
      else await downloadQaFile(`/reports/summary.pdf${q}`, 'qa-summary.pdf');
      toast.success(`${kind.toUpperCase()} report downloaded`);
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <PageHeader
        title="Reports"
        description="Summary, coverage, trends and manual vs automated results. Exports use the same filters."
        actions={
          <>
            <Button
              variant="secondary"
              data-testid="export-csv"
              loading={busy === 'csv'}
              onClick={() => download('csv')}
            >
              Export executions (CSV)
            </Button>
            <Button
              data-testid="export-pdf"
              loading={busy === 'pdf'}
              onClick={() => download('pdf')}
            >
              Summary report (PDF)
            </Button>
          </>
        }
      />
      <ReportFilterBar filters={filters} onChange={setFilters} features={features} />
      <QueryState query={summary}>
        {(s) => (
          <div className="space-y-4">
            <SummaryStats summary={s} />
            <div className="grid gap-4 md:grid-cols-3">
              <Card title="Manual vs automated" data-testid="manual-vs-automated">
                <dl className="grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <dt className="text-xs text-slate-500">Automated executions</dt>
                    <dd className="text-xl font-semibold">{s.executions.automated}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Manual executions</dt>
                    <dd className="text-xl font-semibold">{s.executions.manual}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Automated cases</dt>
                    <dd className="text-xl font-semibold">{s.testCases.automated}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Manual-only cases</dt>
                    <dd className="text-xl font-semibold">{s.testCases.manualOnly}</dd>
                  </div>
                </dl>
              </Card>
              <Card title="Execution outcomes">
                <dl className="grid grid-cols-3 gap-3 text-sm">
                  {(['passed', 'failed', 'blocked', 'skipped', 'running', 'pending'] as const).map(
                    (k) => (
                      <div key={k}>
                        <dt className="text-xs text-slate-500 capitalize">{k}</dt>
                        <dd className="text-xl font-semibold" data-testid={`outcome-${k}`}>
                          {s.executions[k]}
                        </dd>
                      </div>
                    ),
                  )}
                </dl>
              </Card>
              <Card title="Defects">
                <dl className="grid grid-cols-3 gap-3 text-sm">
                  <div>
                    <dt className="text-xs text-slate-500">Total</dt>
                    <dd className="text-xl font-semibold">{s.defects.total}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Open</dt>
                    <dd className="text-xl font-semibold">{s.defects.open}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Closed</dt>
                    <dd className="text-xl font-semibold">{s.defects.closed}</dd>
                  </div>
                </dl>
              </Card>
            </div>
            <SummaryCharts summary={s} />
            <Card title="Most recent executions">
              <p className="mb-2 text-xs text-slate-500">
                Open an execution for its individual report (with PDF download).
              </p>
              <ExecutionTable rows={s.recentExecutions} />
            </Card>
            <p className="text-xs text-slate-500">Generated {formatDateTime(s.generatedAt)}</p>
          </div>
        )}
      </QueryState>
    </>
  );
}
