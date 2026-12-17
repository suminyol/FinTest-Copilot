import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { qaApi } from '../../lib/api';
import { formatDateTime, humanize } from '../../lib/format';
import { formatDuration, toQuery, useMeta, usePermissions } from '../../lib/qa';
import type { Execution, FeatureSummary, Page, Revision, TestCase } from '../../lib/qaTypes';
import { Alert, Button, Card, DescriptionList, EmptyState } from '../../components/ui';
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
  QaStatusBadge,
  QueryState,
  Table,
  TextArea,
  td,
  th,
  useToast,
} from '../../components/qa/QaUi';
import { ManualExecutionDialog } from './ExecutionsPage';
import { TestCaseForm, blankTestCase, fromTestCase, type TestCaseFormValues } from './TestCaseForm';

const PAGE_SIZE = 25;

function useFeatures() {
  return useQuery({
    queryKey: ['qa', 'features'],
    queryFn: () => qaApi<FeatureSummary[]>('/test-cases/features'),
  });
}

export function TestCasesPage() {
  const meta = useMeta();
  const features = useFeatures();
  const { can } = usePermissions();
  const [filters, setFilters] = useState({
    q: '',
    status: '',
    feature: '',
    priority: '',
    testType: '',
    source: '',
    automated: '',
  });
  const [page, setPage] = useState(1);
  const [grouped, setGrouped] = useState(false);
  const set = (k: keyof typeof filters) => (v: string) => {
    setFilters((f) => ({ ...f, [k]: v }));
    setPage(1);
  };

  const list = useQuery({
    queryKey: ['qa', 'test-cases', filters, page, grouped],
    queryFn: () =>
      qaApi<Page<TestCase>>(
        `/test-cases${toQuery({ ...filters, page: grouped ? 1 : page, pageSize: grouped ? 200 : PAGE_SIZE })}`,
      ),
    placeholderData: (prev) => prev,
  });

  return (
    <>
      <PageHeader
        title="Test cases"
        description="AI-generated cases stay in Draft until a reviewer approves them. Only approved cases can be executed."
        actions={
          can('testcases:write') && (
            <Link to="/qa/test-cases/new">
              <Button data-testid="new-test-case">New test case</Button>
            </Link>
          )
        }
      />
      {features.data && features.data.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-2" data-testid="feature-chips">
          {features.data.map((f) => (
            <button
              key={f.feature}
              type="button"
              onClick={() => set('feature')(filters.feature === f.feature ? '' : f.feature)}
              className={`rounded-full px-3 py-1 text-xs font-medium ring-1 ${
                filters.feature === f.feature
                  ? 'bg-indigo-700 text-white ring-indigo-700'
                  : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'
              }`}
            >
              {f.feature} · {f.approved}/{f.total} approved · {f.automated} automated
            </button>
          ))}
        </div>
      )}
      <FilterBar>
        <FilterInput
          label="Search"
          name="q"
          placeholder="Code, title, scenario…"
          value={filters.q}
          onChange={(e) => set('q')(e.target.value)}
        />
        <FilterSelect
          label="Status"
          name="status"
          value={filters.status}
          onChange={set('status')}
          options={meta.data?.testCaseStatuses ?? []}
          anyLabel="Active (not archived)"
        />
        <FilterSelect
          label="Priority"
          name="priority"
          value={filters.priority}
          onChange={set('priority')}
          options={meta.data?.priorities ?? []}
        />
        <FilterSelect
          label="Type"
          name="testType"
          value={filters.testType}
          onChange={set('testType')}
          options={meta.data?.testTypes ?? []}
        />
        <FilterSelect
          label="Source"
          name="source"
          value={filters.source}
          onChange={set('source')}
          options={[
            { value: 'MANUAL', label: 'Written by hand' },
            { value: 'AI', label: 'AI generated' },
          ]}
        />
        <FilterSelect
          label="Automation"
          name="automated"
          value={filters.automated}
          onChange={set('automated')}
          options={[
            { value: 'true', label: 'Automated' },
            { value: 'false', label: 'Manual only' },
          ]}
        />
        <label className="flex items-center gap-2 pb-2 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={grouped}
            onChange={(e) => setGrouped(e.target.checked)}
            data-testid="group-by-feature"
          />
          Group by feature
        </label>
      </FilterBar>

      <QueryState
        query={list}
        isEmpty={(d) => d.items.length === 0}
        empty={<EmptyState title="No test cases match these filters" />}
      >
        {(data) => (
          <>
            {grouped ? (
              Object.entries(
                data.items.reduce<Record<string, TestCase[]>>((acc, tc) => {
                  (acc[tc.feature] ??= []).push(tc);
                  return acc;
                }, {}),
              ).map(([feature, items]) => (
                <div key={feature} className="mb-5" data-testid="feature-group">
                  <h2 className="mb-2 text-sm font-semibold text-slate-800">
                    {feature} <span className="font-normal text-slate-500">({items.length})</span>
                  </h2>
                  <TestCaseTable items={items} />
                </div>
              ))
            ) : (
              <TestCaseTable items={data.items} />
            )}
            {!grouped && (
              <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} onPage={setPage} />
            )}
          </>
        )}
      </QueryState>
    </>
  );
}

function TestCaseTable({ items }: { items: TestCase[] }) {
  return (
    <Table testId="test-case-table">
      <thead className="bg-slate-50">
        <tr>
          <th className={th}>Code</th>
          <th className={th}>Title</th>
          <th className={th}>Feature</th>
          <th className={th}>Priority</th>
          <th className={th}>Status</th>
          <th className={th}>Automation</th>
          <th className={th}>Last result</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {items.map((tc) => (
          <tr key={tc.id} data-testid="test-case-row" data-code={tc.code}>
            <td className={td}>
              <Link to={`/qa/test-cases/${tc.id}`} className="font-medium text-indigo-700">
                {tc.code}
              </Link>
            </td>
            <td className={`${td} max-w-xs`}>
              {tc.title}
              {tc.source === 'AI' && (
                <span className="ml-2">
                  <Badge tone="violet">AI</Badge>
                </span>
              )}
            </td>
            <td className={td}>{tc.feature}</td>
            <td className={td}>
              <LevelBadge level={tc.priority} />
            </td>
            <td className={td}>
              <QaStatusBadge status={tc.status} />
            </td>
            <td className={td}>
              <AutomationBadge automated={tc.automated} scenarioKey={null} />
            </td>
            <td className={td}>
              {tc.lastExecution ? (
                <Link to={`/qa/executions/${tc.lastExecution.id}`}>
                  <QaStatusBadge status={tc.lastExecution.status} />
                </Link>
              ) : (
                <span className="text-xs text-slate-400">Not run</span>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

export function NewTestCasePage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  return (
    <>
      <PageHeader title="New test case" description="New cases start as Draft." />
      <Card>
        <TestCaseForm
          initial={blankTestCase}
          submitLabel="Create draft"
          onCancel={() => navigate('/qa/test-cases')}
          onSubmit={async (v) => {
            const tc = await qaApi<TestCase>('/test-cases', { method: 'POST', body: v });
            await qc.invalidateQueries({ queryKey: ['qa'] });
            toast.success(`${tc.code} created as draft`);
            navigate(`/qa/test-cases/${tc.id}`);
          }}
        />
      </Card>
    </>
  );
}

export function EditTestCasePage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const tc = useQuery({
    queryKey: ['qa', 'test-case', id],
    queryFn: () => qaApi<TestCase>(`/test-cases/${id}`),
  });
  return (
    <QueryState query={tc}>
      {(t) => (
        <>
          <PageHeader title={`Edit ${t.code}`} />
          <Card>
            <TestCaseForm
              initial={fromTestCase(t)}
              submitLabel="Save changes"
              note={
                t.status === 'APPROVED'
                  ? 'Editing an approved case returns it to Draft; it must be approved again before it can run.'
                  : undefined
              }
              onCancel={() => navigate(`/qa/test-cases/${t.id}`)}
              onSubmit={async (v: TestCaseFormValues) => {
                await qaApi<TestCase>(`/test-cases/${t.id}`, {
                  method: 'PATCH',
                  body: { ...v, version: t.version },
                });
                await qc.invalidateQueries({ queryKey: ['qa'] });
                toast.success(`${t.code} saved`);
                navigate(`/qa/test-cases/${t.id}`);
              }}
            />
          </Card>
        </>
      )}
    </QueryState>
  );
}

export function TestCaseDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const { can } = usePermissions();
  const [rejectOpen, setRejectOpen] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [note, setNote] = useState('');

  const tc = useQuery({
    queryKey: ['qa', 'test-case', id],
    queryFn: () => qaApi<TestCase>(`/test-cases/${id}`),
  });
  const history = useQuery({
    queryKey: ['qa', 'test-case', id, 'executions'],
    queryFn: () => qaApi<Execution[]>(`/test-cases/${id}/executions`),
  });
  const revisions = useQuery({
    queryKey: ['qa', 'test-case', id, 'revisions'],
    queryFn: () => qaApi<Revision[]>(`/test-cases/${id}/revisions`),
    enabled: can('testcases:read-drafts'),
  });

  const action = useMutation({
    mutationFn: ({
      path,
      body,
      method = 'POST',
    }: {
      path: string;
      body?: unknown;
      method?: string;
    }) => qaApi<TestCase>(`/test-cases/${id}${path}`, { method, body }),
    onSuccess: async (_d, v) => {
      await qc.invalidateQueries({ queryKey: ['qa'] });
      if (v.method === 'DELETE') {
        toast.success('Test case deleted');
        navigate('/qa/test-cases');
      } else toast.success('Test case updated');
    },
    onError: (e) => toast.error(e),
  });

  return (
    <QueryState query={tc}>
      {(t) => (
        <>
          <PageHeader
            title={
              <span className="flex flex-wrap items-center gap-2">
                {t.code} <QaStatusBadge status={t.status} testId="test-case-status" />
                {t.source === 'AI' && <Badge tone="violet">AI generated</Badge>}
              </span>
            }
            description={t.title}
            actions={
              <>
                {can('testcases:review') && t.status === 'DRAFT' && (
                  <>
                    <Button
                      variant="success"
                      data-testid="approve-test-case"
                      loading={action.isPending}
                      onClick={() => action.mutate({ path: '/approve', body: {} })}
                    >
                      Approve
                    </Button>
                    <Button
                      variant="danger"
                      data-testid="reject-test-case"
                      onClick={() => setRejectOpen(true)}
                    >
                      Reject
                    </Button>
                  </>
                )}
                {can('executions:run') && t.status === 'APPROVED' && (
                  <Button
                    variant="secondary"
                    data-testid="record-manual-execution"
                    onClick={() => setManualOpen(true)}
                  >
                    Record manual execution
                  </Button>
                )}
                {can('testcases:write') && t.status !== 'ARCHIVED' && (
                  <Link to={`/qa/test-cases/${t.id}/edit`}>
                    <Button variant="secondary" data-testid="edit-test-case">
                      Edit
                    </Button>
                  </Link>
                )}
                {can('testcases:write') && t.status !== 'ARCHIVED' && (
                  <Button
                    variant="secondary"
                    data-testid="archive-test-case"
                    onClick={() => action.mutate({ path: '/archive' })}
                  >
                    Archive
                  </Button>
                )}
                {can('testcases:write') && t.status === 'ARCHIVED' && (
                  <Button variant="secondary" onClick={() => action.mutate({ path: '/restore' })}>
                    Restore to draft
                  </Button>
                )}
                {can('testcases:review') && (
                  <Button
                    variant="secondary"
                    data-testid="delete-test-case"
                    onClick={() => {
                      if (
                        window.confirm(
                          `Delete ${t.code}? Only never-executed cases can be deleted.`,
                        )
                      )
                        action.mutate({ path: '', method: 'DELETE' });
                    }}
                  >
                    Delete
                  </Button>
                )}
              </>
            }
          />
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="space-y-4 lg:col-span-2">
              <Card title="Specification">
                <DescriptionList
                  items={[
                    ['Feature', t.feature],
                    ['Priority', <LevelBadge key="p" level={t.priority} />],
                    ['Type', humanize(t.testType)],
                    [
                      'Automation',
                      <AutomationBadge
                        key="a"
                        automated={t.automated}
                        scenarioKey={t.scenarioKey}
                      />,
                    ],
                    ['Objective', t.objective],
                    ['Preconditions', t.preconditions || '—'],
                    ['Test data', t.testData || '—'],
                    ['Expected result', t.expectedResult],
                  ]}
                />
                {t.description && <p className="mt-4 text-sm text-slate-700">{t.description}</p>}
                <h3 className="mt-5 mb-2 text-sm font-semibold text-slate-800">Steps</h3>
                <ol
                  className="list-decimal space-y-1 pl-5 text-sm text-slate-700"
                  data-testid="steps"
                >
                  {t.steps.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ol>
                {t.status === 'APPROVED' && !t.automated && (
                  <Alert tone="info">
                    This case has no allowlisted automation scenario, so it is Manual only.
                  </Alert>
                )}
              </Card>
              <Card title="Execution history">
                <QueryState
                  query={history}
                  isEmpty={(d) => d.length === 0}
                  empty={<EmptyState title="Never executed" />}
                >
                  {(rows) => (
                    <Table testId="execution-history">
                      <thead className="bg-slate-50">
                        <tr>
                          <th className={th}>Execution</th>
                          <th className={th}>Run</th>
                          <th className={th}>Type</th>
                          <th className={th}>Status</th>
                          <th className={th}>Duration</th>
                          <th className={th}>Finished</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {rows.map((x) => (
                          <tr key={x.id}>
                            <td className={td}>
                              <Link to={`/qa/executions/${x.id}`} className="text-indigo-700">
                                {x.code}
                              </Link>
                            </td>
                            <td className={td}>{x.runCode ?? '—'}</td>
                            <td className={td}>{humanize(x.executionType)}</td>
                            <td className={td}>
                              <QaStatusBadge status={x.status} />
                            </td>
                            <td className={td}>{formatDuration(x.durationMs)}</td>
                            <td className={td}>
                              {x.finishedAt ? formatDateTime(x.finishedAt) : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </Table>
                  )}
                </QueryState>
              </Card>
            </div>
            <div className="space-y-4">
              <Card title="Review">
                <DescriptionList
                  items={[
                    ['Created by', `${t.createdBy.fullName} · ${formatDateTime(t.createdAt)}`],
                    ['Version', String(t.version)],
                    [
                      'Reviewed by',
                      t.reviewedBy
                        ? `${t.reviewedBy.fullName} · ${formatDateTime(t.reviewedAt!)}`
                        : '—',
                    ],
                    ['Review note', t.reviewNote || '—'],
                  ]}
                />
                {t.generationId && can('ai:use') && (
                  <Link
                    to={`/qa/ai/${t.generationId}`}
                    className="mt-3 inline-block text-sm text-indigo-700"
                  >
                    View the AI generation it came from
                  </Link>
                )}
              </Card>
              {can('testcases:read-drafts') && (
                <Card title="Revisions">
                  <QueryState query={revisions} isEmpty={(d) => d.length === 0}>
                    {(rows) => (
                      <ul className="space-y-2 text-sm" data-testid="revisions">
                        {rows.map((r) => (
                          <li key={r.id} className="border-l-2 border-slate-200 pl-3">
                            <p className="font-medium text-slate-800">
                              v{r.version} · {humanize(r.action)}
                            </p>
                            <p className="text-xs text-slate-500">
                              {r.changedBy.fullName} · {formatDateTime(r.changedAt)}
                            </p>
                          </li>
                        ))}
                      </ul>
                    )}
                  </QueryState>
                </Card>
              )}
            </div>
          </div>

          <Modal title={`Reject ${t.code}`} open={rejectOpen} onClose={() => setRejectOpen(false)}>
            <TextArea
              label="Reason"
              name="rejectNote"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            <div className="mt-4 flex gap-2">
              <Button
                variant="danger"
                data-testid="confirm-reject"
                disabled={!note.trim()}
                loading={action.isPending}
                onClick={() =>
                  action.mutate(
                    { path: '/reject', body: { note } },
                    { onSuccess: () => setRejectOpen(false) },
                  )
                }
              >
                Reject
              </Button>
              <Button variant="secondary" onClick={() => setRejectOpen(false)}>
                Cancel
              </Button>
            </div>
          </Modal>
          {manualOpen && (
            <ManualExecutionDialog testCase={t} onClose={() => setManualOpen(false)} />
          )}
        </>
      )}
    </QueryState>
  );
}
