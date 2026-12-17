import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { qaApi } from '../../lib/api';
import { formatDate, formatDateTime, humanize } from '../../lib/format';
import { toQuery, useMeta } from '../../lib/qa';
import type { Summary } from '../../lib/qaTypes';
import { Card, EmptyState, Stat } from '../../components/ui';
import {
  FilterBar,
  FilterInput,
  FilterSelect,
  PageHeader,
  QaStatusBadge,
  QueryState,
  Table,
  td,
  th,
} from '../../components/qa/QaUi';

/** Status palette (reference instance): reserved for outcome state, always paired with a label. */
export const OUTCOME_COLORS = {
  passed: '#0aac23',
  failed: '#dc3c3d',
  blocked: '#f18a59',
  skipped: '#94a3b8',
} as const;
const SEVERITY_COLORS: Record<string, string> = {
  CRITICAL: '#dc3c3d',
  HIGH: '#f18a59',
  MEDIUM: '#fbb315',
  LOW: '#94a3b8',
};
const SERIES_BLUE = '#257de0';
const AXIS = { stroke: '#94a3b8', fontSize: 12, tickLine: false, axisLine: false } as const;

export interface ReportFilters {
  from: string;
  to: string;
  feature: string;
  testType: string;
  priority: string;
  status: string;
  executionType: string;
}
export const emptyFilters: ReportFilters = {
  from: '',
  to: '',
  feature: '',
  testType: '',
  priority: '',
  status: '',
  executionType: '',
};

export function useSummary(filters: ReportFilters) {
  return useQuery({
    queryKey: ['qa', 'summary', filters],
    queryFn: () => qaApi<Summary>(`/reports/summary${toQuery({ ...filters })}`),
  });
}

export function ReportFilterBar({
  filters,
  onChange,
  features,
}: {
  filters: ReportFilters;
  onChange: (f: ReportFilters) => void;
  features: string[];
}) {
  const meta = useMeta();
  const set = (k: keyof ReportFilters) => (v: string) => onChange({ ...filters, [k]: v });
  return (
    <FilterBar>
      <FilterInput
        label="From"
        name="from"
        type="date"
        value={filters.from}
        onChange={(e) => set('from')(e.target.value)}
      />
      <FilterInput
        label="To"
        name="to"
        type="date"
        value={filters.to}
        onChange={(e) => set('to')(e.target.value)}
      />
      <FilterSelect
        label="Feature"
        name="feature"
        value={filters.feature}
        onChange={set('feature')}
        options={features.map((f) => ({ value: f, label: f }))}
      />
      <FilterSelect
        label="Test type"
        name="testType"
        value={filters.testType}
        onChange={set('testType')}
        options={meta.data?.testTypes ?? []}
      />
      <FilterSelect
        label="Priority"
        name="priority"
        value={filters.priority}
        onChange={set('priority')}
        options={meta.data?.priorities ?? []}
      />
      <FilterSelect
        label="Execution status"
        name="status"
        value={filters.status}
        onChange={set('status')}
        options={meta.data?.executionStatuses ?? []}
      />
      <FilterSelect
        label="Execution type"
        name="executionType"
        value={filters.executionType}
        onChange={set('executionType')}
        options={['AUTOMATED', 'MANUAL']}
      />
      <button
        type="button"
        className="pb-2 text-sm font-medium text-indigo-700 hover:underline"
        onClick={() => onChange(emptyFilters)}
      >
        Clear
      </button>
    </FilterBar>
  );
}

function ChartTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: { name: string; value: number; color: string }[];
  label?: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg bg-white px-3 py-2 text-xs shadow-lg ring-1 ring-slate-200">
      {label && <p className="mb-1 font-semibold text-slate-900">{label}</p>}
      {payload.map((p) => (
        <p key={p.name} className="flex items-center gap-2 text-slate-700">
          <span className="inline-block h-2 w-2 rounded-sm" style={{ background: p.color }} />
          {p.name}: <span className="font-semibold text-slate-900">{p.value}</span>
        </p>
      ))}
    </div>
  );
}

export function SummaryCharts({ summary }: { summary: Summary }) {
  const [showTable, setShowTable] = useState(false);
  const trend = summary.trend.map((t) => ({ ...t, label: formatDate(t.date) }));
  const severity = (['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'] as const).map((s) => ({
    severity: humanize(s),
    key: s,
    open: summary.defects.bySeverity[s] ?? 0,
  }));
  const hasOpenDefects = severity.some((s) => s.open > 0);

  return (
    <div className="grid gap-4 xl:grid-cols-3">
      <Card
        title="Execution results by day"
        className="xl:col-span-3"
        data-testid="chart-trend"
        actions={
          <button
            type="button"
            className="text-sm font-medium text-indigo-700 hover:underline"
            onClick={() => setShowTable((v) => !v)}
          >
            {showTable ? 'Show chart' : 'Show table'}
          </button>
        }
      >
        {trend.length === 0 ? (
          <EmptyState title="No finished executions in this period">
            Results appear here once tests have actually been run.
          </EmptyState>
        ) : showTable ? (
          <Table testId="trend-table">
            <thead>
              <tr>
                <th className={th}>Date</th>
                <th className={th}>Passed</th>
                <th className={th}>Failed</th>
                <th className={th}>Blocked</th>
                <th className={th}>Skipped</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {trend.map((t) => (
                <tr key={t.date}>
                  <td className={td}>{t.label}</td>
                  <td className={td}>{t.passed}</td>
                  <td className={td}>{t.failed}</td>
                  <td className={td}>{t.blocked}</td>
                  <td className={td}>{t.skipped}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        ) : (
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={trend} barCategoryGap="30%">
                <CartesianGrid vertical={false} stroke="#e2e8f0" />
                <XAxis dataKey="label" {...AXIS} />
                <YAxis allowDecimals={false} {...AXIS} width={32} />
                <Tooltip content={<ChartTooltip />} cursor={{ fill: '#f1f5f9' }} />
                <Legend
                  iconType="square"
                  itemSorter={null}
                  wrapperStyle={{ fontSize: 12 }}
                  formatter={(value: string) => <span className="text-slate-700">{value}</span>}
                />
                {(['passed', 'failed', 'blocked', 'skipped'] as const).map((k, i, all) => (
                  <Bar
                    key={k}
                    dataKey={k}
                    name={humanize(k)}
                    stackId="s"
                    fill={OUTCOME_COLORS[k]}
                    stroke="#fff"
                    strokeWidth={2}
                    maxBarSize={40}
                    radius={i === all.length - 1 ? [4, 4, 0, 0] : 0}
                  />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </Card>

      <Card title="Coverage by feature" className="xl:col-span-2" data-testid="chart-coverage">
        <p className="mb-3 text-xs text-slate-500">
          Share of approved test cases whose latest execution finished (passed or failed).
        </p>
        <Table testId="coverage-table">
          <thead>
            <tr>
              <th className={th}>Feature</th>
              <th className={th}>Approved</th>
              <th className={th}>Automated</th>
              <th className={th}>Last pass / fail</th>
              <th className={th}>Coverage</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {summary.coverageByFeature.map((f) => (
              <tr key={f.feature}>
                <td className={td}>{f.feature}</td>
                <td className={td}>{f.approved}</td>
                <td className={td}>{f.automated}</td>
                <td className={td}>
                  {f.lastPassed} / {f.lastFailed}
                </td>
                <td className={td}>
                  <div className="flex items-center gap-2">
                    <div className="h-2 w-20 rounded-full bg-slate-100">
                      <div
                        className="h-2 rounded-full"
                        style={{ width: `${f.coverage}%`, background: SERIES_BLUE }}
                      />
                    </div>
                    <span className="text-xs text-slate-700">{f.coverage}%</span>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>

      <Card title="Open defects by severity" data-testid="chart-defects">
        {!hasOpenDefects ? (
          <EmptyState title="No open defects" />
        ) : (
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={severity} layout="vertical" margin={{ left: 8, right: 24 }}>
                <CartesianGrid horizontal={false} stroke="#e2e8f0" />
                <XAxis type="number" allowDecimals={false} {...AXIS} />
                <YAxis type="category" dataKey="severity" {...AXIS} width={64} />
                <Tooltip content={<ChartTooltip />} cursor={{ fill: '#f1f5f9' }} />
                <Bar
                  dataKey="open"
                  name="Open defects"
                  radius={[0, 4, 4, 0]}
                  maxBarSize={24}
                  label={{ position: 'right', fontSize: 12, fill: '#334155' }}
                >
                  {severity.map((s) => (
                    <Cell key={s.key} fill={SEVERITY_COLORS[s.key]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </Card>
    </div>
  );
}

export function SummaryStats({ summary }: { summary: Summary }) {
  const e = summary.executions;
  const t = summary.testCases;
  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6" data-testid="kpis">
      <Stat label="Test cases" value={t.total} testId="kpi-test-cases" />
      <Stat label="Approved" value={t.approved} testId="kpi-approved" />
      <Stat
        label="Automated / manual"
        value={`${t.automated} / ${t.manualOnly}`}
        testId="kpi-automation"
      />
      <Stat label="Executions" value={e.total} testId="kpi-executions" />
      <Stat
        label="Pass rate"
        value={e.passRate === null ? '—' : `${e.passRate}%`}
        testId="kpi-pass-rate"
      />
      <Stat label="Open defects" value={summary.defects.open} testId="kpi-open-defects" />
    </dl>
  );
}

export function QaOverviewPage() {
  const [filters, setFilters] = useState<ReportFilters>(emptyFilters);
  const summary = useSummary(filters);
  const features = useSummary(emptyFilters).data?.coverageByFeature.map((f) => f.feature) ?? [];

  return (
    <>
      <PageHeader
        title="QA overview"
        description="Every number below is computed from stored test cases, executions and defects."
      />
      <ReportFilterBar filters={filters} onChange={setFilters} features={features} />
      <QueryState query={summary}>
        {(s) => (
          <div className="space-y-4">
            <SummaryStats summary={s} />
            <SummaryCharts summary={s} />
            <div className="grid gap-4 lg:grid-cols-3">
              <Card title="Recent runs">
                {s.recentRuns.length === 0 ? (
                  <EmptyState title="No runs yet" />
                ) : (
                  <ul className="divide-y divide-slate-100 text-sm" data-testid="recent-runs">
                    {s.recentRuns.map((r) => (
                      <li key={r.id} className="flex items-center justify-between gap-2 py-2">
                        <Link to={`/qa/runs/${r.id}`} className="font-medium text-indigo-700">
                          {r.code}
                        </Link>
                        <span className="text-xs text-slate-500">
                          {r.passed}/{r.total} passed
                        </span>
                        <QaStatusBadge status={r.status} />
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
              <Card title="Recent executions">
                {s.recentExecutions.length === 0 ? (
                  <EmptyState title="No executions yet" />
                ) : (
                  <ul className="divide-y divide-slate-100 text-sm">
                    {s.recentExecutions.slice(0, 6).map((x) => (
                      <li key={x.id} className="flex items-center justify-between gap-2 py-2">
                        <Link
                          to={`/qa/executions/${x.id}`}
                          className="truncate font-medium text-indigo-700"
                        >
                          {x.code} · {x.testCase.code}
                        </Link>
                        <QaStatusBadge status={x.status} />
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
              <Card title="Recent defects">
                {s.recentDefects.length === 0 ? (
                  <EmptyState title="No defects logged" />
                ) : (
                  <ul className="divide-y divide-slate-100 text-sm">
                    {s.recentDefects.map((d) => (
                      <li key={d.id} className="flex items-center justify-between gap-2 py-2">
                        <Link to={`/qa/defects/${d.id}`} className="truncate text-indigo-700">
                          {d.code} · {d.title}
                        </Link>
                        <QaStatusBadge status={d.status} />
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>
            <p className="text-xs text-slate-500">Generated {formatDateTime(s.generatedAt)}</p>
          </div>
        )}
      </QueryState>
    </>
  );
}
