import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ApiError, downloadQaFile, qaApi } from '../../lib/api';
import { formatDateTime, humanize } from '../../lib/format';
import { formatDuration, toQuery, useMeta, usePermissions } from '../../lib/qa';
import type {
  Execution,
  ExecutionDetail,
  Page,
  Run,
  RunDetail,
  StartRunResult,
  TestCase,
} from '../../lib/qaTypes';
import { Alert, Button, Card, DescriptionList, EmptyState, SelectField } from '../../components/ui';
import {
  AutomationBadge,
  Badge,
  FilterBar,
  FilterInput,
  FilterSelect,
  LevelBadge,
  Modal,
  PageHeader,
  Pagination,
  Pre,
  QaStatusBadge,
  QueryState,
  Table,
  TextArea,
  cx,
  errorMessage,
  td,
  th,
  useToast,
} from '../../components/qa/QaUi';
import { CreateDefectDialog } from './DefectsPage';

const ACTIVE_RUN = (r: { status: string }) => r.status === 'PENDING' || r.status === 'RUNNING';

export function useRuns() {
  return useQuery({
    queryKey: ['qa', 'runs'],
    queryFn: () => qaApi<Run[]>('/runs'),
    // Poll while a run is in progress so results appear as soon as the runner stores them.
    refetchInterval: (q) => (q.state.data?.some(ACTIVE_RUN) ? 2000 : false),
  });
}

export function ExecutionsPage() {
  const [tab, setTab] = useState<'runs' | 'executions'>('runs');
  const { can } = usePermissions();
  const [launcherOpen, setLauncherOpen] = useState(false);
  return (
    <>
      <PageHeader
        title="Test execution"
        description="Results come only from the Playwright runner or from a tester recording a manual execution."
        actions={
          can('executions:run') && (
            <Button data-testid="open-run-launcher" onClick={() => setLauncherOpen(true)}>
              Run automated tests
            </Button>
          )
        }
      />
      <div className="mb-4 flex gap-1 border-b border-slate-200" role="tablist">
        {(['runs', 'executions'] as const).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            data-testid={`tab-${t}`}
            onClick={() => setTab(t)}
            className={cx(
              '-mb-px border-b-2 px-4 py-2 text-sm font-medium',
              tab === t
                ? 'border-indigo-700 text-indigo-800'
                : 'border-transparent text-slate-500 hover:text-slate-800',
            )}
          >
            {t === 'runs' ? 'Automated runs' : 'All executions'}
          </button>
        ))}
      </div>
      {tab === 'runs' ? <RunsList /> : <ExecutionsList />}
      {launcherOpen && <RunLauncher onClose={() => setLauncherOpen(false)} />}
    </>
  );
}

function RunsList() {
  const runs = useRuns();
  return (
    <QueryState
      query={runs}
      isEmpty={(d) => d.length === 0}
      empty={
        <EmptyState title="No automated runs yet">
          Start one with “Run automated tests”, or from the command line with{' '}
          <code>npm run qa:run -- --all</code>.
        </EmptyState>
      }
    >
      {(rows) => (
        <Table testId="runs-table">
          <thead className="bg-slate-50">
            <tr>
              <th className={th}>Run</th>
              <th className={th}>Status</th>
              <th className={th}>Results</th>
              <th className={th}>Trigger</th>
              <th className={th}>Fault flags</th>
              <th className={th}>Started</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r) => (
              <tr key={r.id} data-testid="run-row" data-code={r.code}>
                <td className={td}>
                  <Link to={`/qa/runs/${r.id}`} className="font-medium text-indigo-700">
                    {r.code}
                  </Link>
                </td>
                <td className={td}>
                  <QaStatusBadge status={r.status} />
                </td>
                <td className={td}>
                  <RunCounts counts={r.counts} />
                </td>
                <td className={td}>
                  {r.trigger}
                  {r.triggeredBy && (
                    <span className="block text-xs text-slate-500">{r.triggeredBy.fullName}</span>
                  )}
                </td>
                <td className={td}>
                  {r.faultFlags.length ? (
                    r.faultFlags.map((f) => (
                      <Badge key={f} tone="orange">
                        {f}
                      </Badge>
                    ))
                  ) : (
                    <span className="text-xs text-slate-400">none</span>
                  )}
                </td>
                <td className={td}>{formatDateTime(r.startedAt ?? r.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </QueryState>
  );
}

function RunCounts({ counts }: { counts: Run['counts'] }) {
  return (
    <span className="flex flex-wrap gap-1 text-xs" data-testid="run-counts">
      <Badge tone="green">{counts.passed} passed</Badge>
      {counts.failed > 0 && <Badge tone="red">{counts.failed} failed</Badge>}
      {counts.blocked > 0 && <Badge tone="orange">{counts.blocked} blocked</Badge>}
      {counts.skipped > 0 && <Badge tone="slate">{counts.skipped} skipped</Badge>}
      {counts.pending > 0 && <Badge tone="blue">{counts.pending} pending</Badge>}
    </span>
  );
}

function RunLauncher({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const approved = useQuery({
    queryKey: ['qa', 'test-cases', 'approved-all'],
    queryFn: () => qaApi<Page<TestCase>>('/test-cases?status=APPROVED&pageSize=200'),
  });
  const automated = useMemo(
    () => approved.data?.items.filter((t) => t.automated) ?? [],
    [approved.data],
  );
  const manualOnly = approved.data?.items.filter((t) => !t.automated) ?? [];

  const start = useMutation({
    mutationFn: (body: unknown) => qaApi<StartRunResult>('/runs', { method: 'POST', body }),
    onSuccess: async (res) => {
      await qc.invalidateQueries({ queryKey: ['qa'] });
      toast.success(
        `Run queued with ${res.queued} automated case(s)` +
          (res.manualOnly.length ? `; ${res.manualOnly.length} manual-only case(s) skipped` : ''),
      );
      onClose();
      navigate(`/qa/runs/${res.runId}`);
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <Modal title="Run automated tests" open onClose={onClose} wide>
      <p className="mb-3 text-sm text-slate-600">
        Only approved test cases mapped to an allowlisted Playwright scenario can run. Manual-only
        cases are listed for reference and must be executed by a tester.
      </p>
      {error && (
        <div className="mb-3">
          <Alert tone="error" data-testid="run-error">
            {error}
          </Alert>
        </div>
      )}
      <QueryState query={approved}>
        {() => (
          <>
            <div className="mb-2 flex items-center justify-between text-sm">
              <span>
                {selected.size} of {automated.length} automated cases selected
              </span>
              <button
                type="button"
                className="font-medium text-indigo-700"
                onClick={() =>
                  setSelected(
                    selected.size === automated.length
                      ? new Set()
                      : new Set(automated.map((t) => t.id)),
                  )
                }
              >
                {selected.size === automated.length ? 'Clear' : 'Select all'}
              </button>
            </div>
            <ul
              className="max-h-80 divide-y divide-slate-100 overflow-y-auto rounded-lg ring-1 ring-slate-200"
              data-testid="run-launcher-cases"
            >
              {automated.map((t) => (
                <li key={t.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                  <input
                    type="checkbox"
                    checked={selected.has(t.id)}
                    onChange={() => toggle(t.id)}
                    data-testid={`select-${t.code}`}
                    aria-label={`Select ${t.code}`}
                  />
                  <span className="w-16 font-medium">{t.code}</span>
                  <span className="flex-1">{t.title}</span>
                  <Badge tone="indigo">{t.scenarioKey}</Badge>
                </li>
              ))}
              {manualOnly.map((t) => (
                <li
                  key={t.id}
                  className="flex items-center gap-3 bg-slate-50 px-3 py-2 text-sm text-slate-500"
                >
                  <input type="checkbox" disabled aria-label={`${t.code} is manual only`} />
                  <span className="w-16 font-medium">{t.code}</span>
                  <span className="flex-1">{t.title}</span>
                  <AutomationBadge automated={false} scenarioKey={null} />
                </li>
              ))}
            </ul>
          </>
        )}
      </QueryState>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button
          data-testid="run-selected"
          disabled={selected.size === 0}
          loading={start.isPending}
          onClick={() => start.mutate({ testCaseIds: [...selected] })}
        >
          Run selected ({selected.size})
        </Button>
        <Button
          variant="secondary"
          data-testid="run-all"
          loading={start.isPending}
          onClick={() => start.mutate({ all: true })}
        >
          Run all approved automated cases
        </Button>
      </div>
    </Modal>
  );
}

function ExecutionsList() {
  const meta = useMeta();
  const [filters, setFilters] = useState({
    status: '',
    executionType: '',
    feature: '',
    from: '',
    to: '',
  });
  const [page, setPage] = useState(1);
  const set = (k: keyof typeof filters) => (v: string) => {
    setFilters((f) => ({ ...f, [k]: v }));
    setPage(1);
  };
  const list = useQuery({
    queryKey: ['qa', 'executions', filters, page],
    queryFn: () =>
      qaApi<Page<Execution>>(`/executions${toQuery({ ...filters, page, pageSize: 25 })}`),
    placeholderData: (p) => p,
  });
  return (
    <>
      <FilterBar>
        <FilterSelect
          label="Status"
          name="status"
          value={filters.status}
          onChange={set('status')}
          options={meta.data?.executionStatuses ?? []}
        />
        <FilterSelect
          label="Type"
          name="executionType"
          value={filters.executionType}
          onChange={set('executionType')}
          options={['AUTOMATED', 'MANUAL']}
        />
        <FilterInput
          label="Feature"
          name="feature"
          value={filters.feature}
          onChange={(e) => set('feature')(e.target.value)}
        />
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
      </FilterBar>
      <QueryState
        query={list}
        isEmpty={(d) => d.items.length === 0}
        empty={<EmptyState title="No executions match these filters" />}
      >
        {(d) => (
          <>
            <ExecutionTable rows={d.items} />
            <Pagination page={page} pageSize={25} total={d.total} onPage={setPage} />
          </>
        )}
      </QueryState>
    </>
  );
}

export function ExecutionTable({ rows }: { rows: Execution[] }) {
  return (
    <Table testId="executions-table">
      <thead className="bg-slate-50">
        <tr>
          <th className={th}>Execution</th>
          <th className={th}>Test case</th>
          <th className={th}>Type</th>
          <th className={th}>Status</th>
          <th className={th}>Duration</th>
          <th className={th}>Defects</th>
          <th className={th}>Finished</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {rows.map((x) => (
          <tr key={x.id} data-testid="execution-row" data-code={x.code} data-status={x.status}>
            <td className={td}>
              <Link to={`/qa/executions/${x.id}`} className="font-medium text-indigo-700">
                {x.code}
              </Link>
              {x.runCode && <span className="block text-xs text-slate-500">{x.runCode}</span>}
            </td>
            <td className={`${td} max-w-xs`}>
              <span className="font-medium">{x.testCase.code}</span> {x.testCase.title}
            </td>
            <td className={td}>{humanize(x.executionType)}</td>
            <td className={td}>
              <QaStatusBadge status={x.status} />
            </td>
            <td className={td}>{formatDuration(x.durationMs)}</td>
            <td className={td}>
              {x.defects.length
                ? x.defects.map((d) => (
                    <Link key={d.id} to={`/qa/defects/${d.id}`} className="mr-1 text-indigo-700">
                      {d.code}
                    </Link>
                  ))
                : '—'}
            </td>
            <td className={td}>{x.finishedAt ? formatDateTime(x.finishedAt) : '—'}</td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

export function RunDetailPage() {
  const { id } = useParams();
  const run = useQuery({
    queryKey: ['qa', 'run', id],
    queryFn: () => qaApi<RunDetail>(`/runs/${id}`),
    refetchInterval: (q) => (q.state.data && ACTIVE_RUN(q.state.data) ? 2000 : false),
  });
  const executions = useQuery({
    queryKey: ['qa', 'executions', 'run', id, run.data?.status],
    queryFn: () => qaApi<Page<Execution>>(`/executions?runId=${id}&pageSize=200`),
  });
  return (
    <QueryState query={run}>
      {(r) => (
        <>
          <PageHeader
            title={
              <span className="flex items-center gap-2">
                {r.code} <QaStatusBadge status={r.status} testId="run-status" />
              </span>
            }
            description={r.environment}
            actions={
              r.reportUrl && (
                <a
                  href={r.reportUrl}
                  target="_blank"
                  rel="noreferrer"
                  data-testid="html-report-link"
                >
                  <Button variant="secondary">Open Playwright HTML report</Button>
                </a>
              )
            }
          />
          {ACTIVE_RUN(r) && (
            <div className="mb-4">
              <Alert tone="info">
                The runner is executing Playwright. Results are stored and shown as soon as it
                finishes.
              </Alert>
            </div>
          )}
          {r.errorMessage && (
            <div className="mb-4">
              <Alert tone="error">{r.errorMessage}</Alert>
            </div>
          )}
          <div className="grid gap-4 lg:grid-cols-3">
            <Card title="Summary">
              <DescriptionList
                items={[
                  ['Results', <RunCounts key="c" counts={r.counts} />],
                  ['Trigger', `${r.trigger}${r.triggeredBy ? ` · ${r.triggeredBy.fullName}` : ''}`],
                  ['Started', r.startedAt ? formatDateTime(r.startedAt) : '—'],
                  ['Finished', r.finishedAt ? formatDateTime(r.finishedAt) : '—'],
                  ['Exit code', r.exitCode === null ? '—' : String(r.exitCode)],
                  ['Fault flags', r.faultFlags.length ? r.faultFlags.join(', ') : 'none'],
                ]}
              />
            </Card>
            <div className="lg:col-span-2">
              <Card title="Executions">
                <QueryState query={executions} isEmpty={(d) => d.items.length === 0}>
                  {(d) => <ExecutionTable rows={d.items} />}
                </QueryState>
              </Card>
            </div>
          </div>
          {r.logOutput && (
            <div className="mt-4">
              <Card title="Runner output">
                <Pre testId="run-log">{r.logOutput}</Pre>
              </Card>
            </div>
          )}
        </>
      )}
    </QueryState>
  );
}

export function ExecutionDetailPage() {
  const { id } = useParams();
  const { can } = usePermissions();
  const toast = useToast();
  const [defectOpen, setDefectOpen] = useState(false);
  const exe = useQuery({
    queryKey: ['qa', 'execution', id],
    queryFn: () => qaApi<ExecutionDetail>(`/executions/${id}`),
    refetchInterval: (q) =>
      q.state.data && ACTIVE_RUN(q.state.data) && q.state.data.executionType === 'AUTOMATED'
        ? 2000
        : false,
  });
  return (
    <QueryState query={exe}>
      {(x) => {
        const screenshots = x.artifacts.filter((a) => a.contentType.startsWith('image/'));
        const others = x.artifacts.filter((a) => !a.contentType.startsWith('image/'));
        return (
          <>
            <PageHeader
              title={
                <span className="flex items-center gap-2">
                  {x.code} <QaStatusBadge status={x.status} testId="execution-status" />
                </span>
              }
              description={
                <>
                  <Link to={`/qa/test-cases/${x.testCase.id}`} className="text-indigo-700">
                    {x.testCase.code}
                  </Link>{' '}
                  {x.testCase.title}
                </>
              }
              actions={
                <>
                  {can('defects:write') && x.status === 'FAILED' && (
                    <Button
                      variant="danger"
                      data-testid="create-defect"
                      onClick={() => setDefectOpen(true)}
                    >
                      Log defect
                    </Button>
                  )}
                  {can('reports:read') && (
                    <Button
                      variant="secondary"
                      data-testid="execution-pdf"
                      onClick={() =>
                        downloadQaFile(
                          `/executions/${x.id}/report.pdf`,
                          `execution-${x.code}.pdf`,
                        ).catch(toast.error)
                      }
                    >
                      Download PDF report
                    </Button>
                  )}
                </>
              }
            />
            {x.executionType === 'MANUAL' && x.status === 'RUNNING' && can('executions:run') && (
              <div className="mb-4">
                <RecordResultCard execution={x} />
              </div>
            )}
            <div className="grid gap-4 lg:grid-cols-3">
              <div className="space-y-4 lg:col-span-2">
                <Card title="Expected vs actual">
                  <div className="grid gap-4 md:grid-cols-2">
                    <div>
                      <h3 className="mb-1 text-xs font-semibold text-slate-500 uppercase">
                        Expected
                      </h3>
                      <p className="text-sm text-slate-800" data-testid="expected-result">
                        {x.expectedResult}
                      </p>
                    </div>
                    <div>
                      <h3 className="mb-1 text-xs font-semibold text-slate-500 uppercase">
                        Actual
                      </h3>
                      <p className="text-sm break-words text-slate-800" data-testid="actual-result">
                        {x.actualResult ?? '—'}
                      </p>
                    </div>
                  </div>
                  {x.errorMessage && (
                    <div className="mt-4">
                      <h3 className="mb-1 text-xs font-semibold text-slate-500 uppercase">Error</h3>
                      <Pre testId="execution-error">{x.errorMessage}</Pre>
                    </div>
                  )}
                </Card>
                {(screenshots.length > 0 || others.length > 0) && (
                  <Card title="Artifacts">
                    {!x.artifactBaseUrl ? (
                      <p className="text-sm text-slate-500">Artifacts are not available.</p>
                    ) : (
                      <>
                        <div className="grid gap-3 sm:grid-cols-2">
                          {screenshots.map((a) => (
                            <a
                              key={a.path}
                              href={`${x.artifactBaseUrl}${a.path}`}
                              target="_blank"
                              rel="noreferrer"
                            >
                              <img
                                src={`${x.artifactBaseUrl}${a.path}`}
                                alt={`Screenshot: ${a.name}`}
                                data-testid="execution-screenshot"
                                className="rounded-lg ring-1 ring-slate-200"
                              />
                            </a>
                          ))}
                        </div>
                        <ul className="mt-3 space-y-1 text-sm">
                          {others.map((a) => (
                            <li key={a.path}>
                              <a
                                href={`${x.artifactBaseUrl}${a.path}`}
                                target="_blank"
                                rel="noreferrer"
                                className="text-indigo-700"
                              >
                                {a.kind === 'trace' ? 'Playwright trace (zip)' : a.name}
                              </a>{' '}
                              <span className="text-xs text-slate-400">{a.contentType}</span>
                            </li>
                          ))}
                        </ul>
                        {others.some((a) => a.kind === 'trace') && (
                          <p className="mt-2 text-xs text-slate-500">
                            Open a trace with <code>npx playwright show-trace &lt;file&gt;</code>.
                          </p>
                        )}
                      </>
                    )}
                  </Card>
                )}
                <Card title="Execution log">
                  {x.logs.length === 0 ? (
                    <EmptyState title="No log entries" />
                  ) : (
                    <ul className="space-y-2 text-sm" data-testid="execution-logs">
                      {x.logs.map((l) => (
                        <li key={l.id} className="flex items-start gap-2">
                          <Badge
                            tone={
                              l.level === 'ERROR' ? 'red' : l.level === 'WARN' ? 'amber' : 'slate'
                            }
                          >
                            {l.level}
                          </Badge>
                          <span
                            className={`min-w-0 flex-1 break-words whitespace-pre-wrap ${l.level === 'ERROR' ? 'font-mono text-xs' : ''}`}
                          >
                            {l.message}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              </div>
              <div className="space-y-4">
                <Card title="Details">
                  <DescriptionList
                    items={[
                      ['Type', humanize(x.executionType)],
                      [
                        'Run',
                        x.runId ? (
                          <Link key="r" to={`/qa/runs/${x.runId}`} className="text-indigo-700">
                            {x.runCode}
                          </Link>
                        ) : (
                          '—'
                        ),
                      ],
                      ['Scenario', x.scenarioKey ?? '—'],
                      ['Priority', <LevelBadge key="p" level={x.testCase.priority} />],
                      ['Test case version', String(x.testCaseVersion)],
                      ['Executed by', x.executedBy?.fullName ?? '—'],
                      ['Started', x.startedAt ? formatDateTime(x.startedAt) : '—'],
                      ['Finished', x.finishedAt ? formatDateTime(x.finishedAt) : '—'],
                      ['Duration', formatDuration(x.durationMs)],
                    ]}
                  />
                </Card>
                <Card title="Linked defects">
                  {x.defects.length === 0 ? (
                    <p className="text-sm text-slate-500">None</p>
                  ) : (
                    <ul className="space-y-1 text-sm" data-testid="linked-defects">
                      {x.defects.map((d) => (
                        <li key={d.id} className="flex items-center gap-2">
                          <Link to={`/qa/defects/${d.id}`} className="text-indigo-700">
                            {d.code}
                          </Link>
                          <QaStatusBadge status={d.status} />
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>
              </div>
            </div>
            {defectOpen && (
              <CreateDefectDialog execution={x} onClose={() => setDefectOpen(false)} />
            )}
          </>
        );
      }}
    </QueryState>
  );
}

function RecordResultCard({ execution }: { execution: Execution }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [status, setStatus] = useState('');
  const [actualResult, setActual] = useState('');
  const [errorMessageText, setError] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const record = useMutation({
    mutationFn: () =>
      qaApi<Execution>(`/executions/${execution.id}/result`, {
        method: 'POST',
        body: {
          status,
          actualResult,
          ...(errorMessageText ? { errorMessage: errorMessageText } : {}),
          ...(notes ? { notes } : {}),
        },
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['qa'] });
      toast.success('Result recorded');
    },
    onError: (e) => setFormError(errorMessage(e)),
  });
  return (
    <Card title="Record the result of this manual execution" data-testid="record-result">
      <p className="mb-3 text-sm text-slate-600">
        Record only what you observed. A result can be recorded once and is then final.
      </p>
      {formError && (
        <div className="mb-3">
          <Alert tone="error">{formError}</Alert>
        </div>
      )}
      <div className="space-y-3">
        <SelectField
          label="Outcome"
          name="manualStatus"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          options={['PASSED', 'FAILED', 'SKIPPED', 'BLOCKED']}
        />
        <TextArea
          label="Actual result"
          name="actualResult"
          value={actualResult}
          onChange={(e) => setActual(e.target.value)}
        />
        {status === 'FAILED' && (
          <TextArea
            label="Failure description"
            name="errorMessage"
            value={errorMessageText}
            onChange={(e) => setError(e.target.value)}
          />
        )}
        <TextArea
          label="Notes"
          name="notes"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
        <Button
          data-testid="submit-result"
          loading={record.isPending}
          disabled={
            !status || !actualResult.trim() || (status === 'FAILED' && !errorMessageText.trim())
          }
          onClick={() => record.mutate()}
        >
          Record result
        </Button>
      </div>
    </Card>
  );
}

/** Starts (or resumes) a manual execution for an approved test case. */
export function ManualExecutionDialog({
  testCase,
  onClose,
}: {
  testCase: TestCase;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const running = useQuery({
    queryKey: ['qa', 'executions', 'manual-running', testCase.id],
    queryFn: () =>
      qaApi<Page<Execution>>(
        `/executions?testCaseId=${testCase.id}&status=RUNNING&executionType=MANUAL&pageSize=1`,
      ),
  });
  const start = useMutation({
    mutationFn: () =>
      qaApi<Execution>('/executions/manual', { method: 'POST', body: { testCaseId: testCase.id } }),
    onSuccess: async (x) => {
      await qc.invalidateQueries({ queryKey: ['qa'] });
      navigate(`/qa/executions/${x.id}`);
    },
    onError: (e) =>
      setError(
        e instanceof ApiError && e.code === 'EXECUTION_IN_PROGRESS'
          ? 'A manual execution of this case is already in progress.'
          : errorMessage(e),
      ),
  });
  const existing = running.data?.items[0];
  return (
    <Modal title={`Manual execution · ${testCase.code}`} open onClose={onClose}>
      {error && (
        <div className="mb-3">
          <Alert tone="error">{error}</Alert>
        </div>
      )}
      {existing ? (
        <>
          <p className="text-sm text-slate-700">
            {existing.code} was started{' '}
            {existing.startedAt ? formatDateTime(existing.startedAt) : ''} and is waiting for its
            result.
          </p>
          <Button className="mt-4" onClick={() => navigate(`/qa/executions/${existing.id}`)}>
            Continue {existing.code}
          </Button>
        </>
      ) : (
        <>
          <p className="text-sm text-slate-700">
            Starting creates a Running execution. Perform the steps, then record what you observed.
          </p>
          <Button
            className="mt-4"
            data-testid="start-manual-execution"
            loading={start.isPending || running.isLoading}
            onClick={() => start.mutate()}
          >
            Start execution
          </Button>
        </>
      )}
    </Modal>
  );
}
