import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ApiError, qaApi } from '../../lib/api';
import { formatDateTime, humanize } from '../../lib/format';
import { toQuery, useMeta, usePermissions } from '../../lib/qa';
import type {
  AiStatus,
  Assignee,
  Defect,
  DefectAnalysis,
  DefectDetail,
  DefectStatus,
  ExecutionDetail,
  Page,
} from '../../lib/qaTypes';
import {
  Alert,
  Button,
  Card,
  DescriptionList,
  EmptyState,
  SelectField,
  TextField,
} from '../../components/ui';
import {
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
  errorMessage,
  td,
  th,
  useToast,
} from '../../components/qa/QaUi';

export function DefectsPage() {
  const meta = useMeta();
  const [filters, setFilters] = useState({
    q: '',
    status: '',
    severity: '',
    priority: '',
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
    queryKey: ['qa', 'defects', filters, page],
    queryFn: () => qaApi<Page<Defect>>(`/defects${toQuery({ ...filters, page, pageSize: 25 })}`),
    placeholderData: (p) => p,
  });
  return (
    <>
      <PageHeader
        title="Defects"
        description="Defects are logged from failed executions. A repeated failure is linked to the existing open defect instead of creating a duplicate."
      />
      <FilterBar>
        <FilterInput
          label="Search"
          name="q"
          placeholder="Code or title"
          value={filters.q}
          onChange={(e) => set('q')(e.target.value)}
        />
        <FilterSelect
          label="Status"
          name="status"
          value={filters.status}
          onChange={set('status')}
          options={meta.data?.defectStatuses ?? []}
        />
        <FilterSelect
          label="Severity"
          name="severity"
          value={filters.severity}
          onChange={set('severity')}
          options={meta.data?.defectSeverities ?? []}
        />
        <FilterSelect
          label="Priority"
          name="priority"
          value={filters.priority}
          onChange={set('priority')}
          options={meta.data?.defectPriorities ?? []}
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
        empty={
          <EmptyState title="No defects">
            Defects are created from failed executions on the execution page.
          </EmptyState>
        }
      >
        {(d) => (
          <>
            <Table testId="defects-table">
              <thead className="bg-slate-50">
                <tr>
                  <th className={th}>Defect</th>
                  <th className={th}>Title</th>
                  <th className={th}>Severity</th>
                  <th className={th}>Priority</th>
                  <th className={th}>Status</th>
                  <th className={th}>Assignee</th>
                  <th className={th}>Failures</th>
                  <th className={th}>Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {d.items.map((x) => (
                  <tr key={x.id} data-testid="defect-row" data-code={x.code}>
                    <td className={td}>
                      <Link to={`/qa/defects/${x.id}`} className="font-medium text-indigo-700">
                        {x.code}
                      </Link>
                    </td>
                    <td className={`${td} max-w-xs`}>
                      {x.title}
                      <span className="block text-xs text-slate-500">{x.feature}</span>
                    </td>
                    <td className={td}>
                      <LevelBadge level={x.severity} />
                    </td>
                    <td className={td}>
                      <LevelBadge level={x.priority} />
                    </td>
                    <td className={td}>
                      <QaStatusBadge status={x.status} />
                    </td>
                    <td className={td}>{x.assignee?.fullName ?? '—'}</td>
                    <td className={td}>{x.linkedExecutionCount}</td>
                    <td className={td}>{formatDateTime(x.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <Pagination page={page} pageSize={25} total={d.total} onPage={setPage} />
          </>
        )}
      </QueryState>
    </>
  );
}

function useAssignees(enabled: boolean) {
  return useQuery({
    queryKey: ['qa', 'assignees'],
    queryFn: () => qaApi<Assignee[]>('/assignees'),
    enabled,
  });
}

/** Logs a defect for a failed execution, pre-filled from the execution's stored evidence. */
export function CreateDefectDialog({
  execution,
  onClose,
}: {
  execution: ExecutionDetail;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const meta = useMeta();
  const assignees = useAssignees(true);
  const [duplicate, setDuplicate] = useState<{ defectId: string; code: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [v, setV] = useState({
    title: `${execution.testCase.title} fails`,
    description: '',
    feature: execution.testCase.feature,
    preconditions: '',
    stepsToReproduce: `Run ${execution.testCase.code}${execution.scenarioKey ? ` (scenario ${execution.scenarioKey})` : ''}; see ${execution.code}.`,
    expectedResult: execution.expectedResult,
    actualResult: (execution.actualResult ?? execution.errorMessage ?? '').slice(0, 8000),
    environment: execution.runCode ? `Automated run ${execution.runCode}` : 'Manual execution',
    severity: execution.testCase.priority,
    priority:
      execution.testCase.priority === 'LOW'
        ? 'LOW'
        : execution.testCase.priority === 'MEDIUM'
          ? 'MEDIUM'
          : 'HIGH',
    assigneeId: '',
  });
  const set = (k: keyof typeof v) => (value: string) => setV((p) => ({ ...p, [k]: value }));

  const create = useMutation({
    mutationFn: () =>
      qaApi<Defect>('/defects', {
        method: 'POST',
        body: {
          ...v,
          testCaseId: execution.testCase.id,
          executionId: execution.id,
          ...(v.assigneeId ? { assigneeId: v.assigneeId } : { assigneeId: undefined }),
        },
      }),
    onSuccess: async (d) => {
      await qc.invalidateQueries({ queryKey: ['qa'] });
      toast.success(`${d.code} logged`);
      navigate(`/qa/defects/${d.id}`);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'DUPLICATE_DEFECT') {
        const details = e.details as unknown as { defectId: string; code: string } | undefined;
        if (details?.defectId) setDuplicate({ defectId: details.defectId, code: details.code });
      }
      setError(errorMessage(e));
    },
  });
  const link = useMutation({
    mutationFn: (defectId: string) =>
      qaApi(`/defects/${defectId}/executions`, {
        method: 'POST',
        body: { executionId: execution.id },
      }),
    onSuccess: async (_d, defectId) => {
      await qc.invalidateQueries({ queryKey: ['qa'] });
      toast.success('Failure linked to the existing defect');
      navigate(`/qa/defects/${defectId}`);
    },
    onError: (e) => setError(errorMessage(e)),
  });

  return (
    <Modal title={`Log defect for ${execution.code}`} open onClose={onClose} wide>
      {error && (
        <div className="mb-3 space-y-2">
          <Alert tone={duplicate ? 'warning' : 'error'} data-testid="defect-error">
            {error}
          </Alert>
          {duplicate && (
            <Button
              data-testid="link-to-existing"
              loading={link.isPending}
              onClick={() => link.mutate(duplicate.defectId)}
            >
              Link this failure to {duplicate.code}
            </Button>
          )}
        </div>
      )}
      <div className="space-y-3">
        <TextField
          label="Title"
          name="defectTitle"
          value={v.title}
          onChange={(e) => set('title')(e.target.value)}
        />
        <div className="grid gap-3 sm:grid-cols-3">
          <SelectField
            label="Severity"
            name="severity"
            value={v.severity}
            onChange={(e) => set('severity')(e.target.value)}
            options={meta.data?.defectSeverities ?? []}
          />
          <SelectField
            label="Priority"
            name="defectPriority"
            value={v.priority}
            onChange={(e) => set('priority')(e.target.value)}
            options={meta.data?.defectPriorities ?? []}
          />
          <div>
            <label htmlFor="assigneeId" className="block text-sm font-medium text-slate-700">
              Assignee
            </label>
            <select
              id="assigneeId"
              value={v.assigneeId}
              onChange={(e) => set('assigneeId')(e.target.value)}
              className="mt-1 block w-full rounded-lg border-0 px-3 py-2 text-sm shadow-sm ring-1 ring-slate-300 ring-inset"
            >
              <option value="">Unassigned</option>
              {assignees.data?.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.fullName} ({humanize(a.role)})
                </option>
              ))}
            </select>
          </div>
        </div>
        <TextField
          label="Environment"
          name="environment"
          value={v.environment}
          onChange={(e) => set('environment')(e.target.value)}
        />
        <TextArea
          label="Description"
          name="defectDescription"
          value={v.description}
          onChange={(e) => set('description')(e.target.value)}
        />
        <TextArea
          label="Steps to reproduce"
          name="stepsToReproduce"
          value={v.stepsToReproduce}
          onChange={(e) => set('stepsToReproduce')(e.target.value)}
        />
        <TextArea
          label="Expected result"
          name="defectExpected"
          value={v.expectedResult}
          onChange={(e) => set('expectedResult')(e.target.value)}
        />
        <TextArea
          label="Actual result"
          name="defectActual"
          value={v.actualResult}
          onChange={(e) => set('actualResult')(e.target.value)}
          rows={4}
        />
        <Button
          data-testid="submit-defect"
          loading={create.isPending}
          onClick={() => {
            setError(null);
            setDuplicate(null);
            create.mutate();
          }}
        >
          Log defect
        </Button>
      </div>
    </Modal>
  );
}

const NOTE_REQUIRED = (from: DefectStatus, to: DefectStatus) =>
  to === 'REOPENED' || (to === 'CLOSED' && from !== 'RETEST');

export function DefectDetailPage() {
  const { id } = useParams();
  const qc = useQueryClient();
  const toast = useToast();
  const { can } = usePermissions();
  const canWrite = can('defects:write');
  const [transition, setTransition] = useState<DefectStatus | null>(null);
  const [note, setNote] = useState('');
  const [transitionAssignee, setTransitionAssignee] = useState('');
  const [comment, setComment] = useState('');
  const [editOpen, setEditOpen] = useState(false);

  const defect = useQuery({
    queryKey: ['qa', 'defect', id],
    queryFn: () => qaApi<DefectDetail>(`/defects/${id}`),
  });
  const assignees = useAssignees(canWrite);

  const mutate = useMutation({
    mutationFn: ({
      path,
      body,
      method = 'POST',
    }: {
      path: string;
      body: unknown;
      method?: string;
    }) => qaApi(`/defects/${id}${path}`, { method, body }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['qa'] });
      toast.success('Defect updated');
      setTransition(null);
      setNote('');
      setTransitionAssignee('');
      setComment('');
      setEditOpen(false);
    },
    onError: (e) => toast.error(e),
  });

  return (
    <QueryState query={defect}>
      {(d) => (
        <>
          <PageHeader
            title={
              <span className="flex flex-wrap items-center gap-2">
                {d.code} <QaStatusBadge status={d.status} testId="defect-status" />
              </span>
            }
            description={d.title}
            actions={
              canWrite && (
                <Button
                  variant="secondary"
                  onClick={() => setEditOpen(true)}
                  data-testid="edit-defect"
                >
                  Edit
                </Button>
              )
            }
          />
          {canWrite && d.allowedTransitions.length > 0 && (
            <div
              className="mb-4 flex flex-wrap items-center gap-2"
              data-testid="defect-transitions"
            >
              <span className="text-sm text-slate-600">Move to:</span>
              {d.allowedTransitions.map((t) => (
                <Button
                  key={t}
                  variant={t === 'CLOSED' ? 'success' : t === 'REOPENED' ? 'danger' : 'secondary'}
                  data-testid={`transition-${t}`}
                  onClick={() => setTransition(t)}
                >
                  {humanize(t)}
                </Button>
              ))}
            </div>
          )}
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="space-y-4 lg:col-span-2">
              <Card title="Report">
                <DescriptionList
                  items={[
                    ['Feature', d.feature],
                    ['Severity', <LevelBadge key="s" level={d.severity} />],
                    ['Priority', <LevelBadge key="p" level={d.priority} />],
                    ['Environment', d.environment],
                    [
                      'Test case',
                      d.testCase ? (
                        <Link
                          key="t"
                          to={`/qa/test-cases/${d.testCase.id}`}
                          className="text-indigo-700"
                        >
                          {d.testCase.code} · {d.testCase.title}
                        </Link>
                      ) : (
                        '—'
                      ),
                    ],
                    [
                      'First failure',
                      d.executionId ? (
                        <Link
                          key="e"
                          to={`/qa/executions/${d.executionId}`}
                          className="text-indigo-700"
                        >
                          {d.executionCode}
                        </Link>
                      ) : (
                        '—'
                      ),
                    ],
                  ]}
                />
                {d.description && <p className="mt-4 text-sm text-slate-700">{d.description}</p>}
                <h3 className="mt-4 text-xs font-semibold text-slate-500 uppercase">
                  Steps to reproduce
                </h3>
                <p className="text-sm whitespace-pre-wrap text-slate-800">{d.stepsToReproduce}</p>
                <h3 className="mt-4 text-xs font-semibold text-slate-500 uppercase">Expected</h3>
                <p className="text-sm text-slate-800">{d.expectedResult}</p>
                <h3 className="mt-4 text-xs font-semibold text-slate-500 uppercase">Actual</h3>
                <Pre>{d.actualResult}</Pre>
              </Card>
              <AiAnalysisPanel defect={d} />
              <Card title={`Failures linked (${d.executions.length})`}>
                {d.executions.length === 0 ? (
                  <EmptyState title="No linked executions" />
                ) : (
                  <Table testId="defect-executions">
                    <thead className="bg-slate-50">
                      <tr>
                        <th className={th}>Execution</th>
                        <th className={th}>Run</th>
                        <th className={th}>Status</th>
                        <th className={th}>Finished</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {d.executions.map((x) => (
                        <tr key={x.id}>
                          <td className={td}>
                            <Link to={`/qa/executions/${x.id}`} className="text-indigo-700">
                              {x.code}
                            </Link>
                          </td>
                          <td className={td}>{x.runCode ?? humanize(x.executionType)}</td>
                          <td className={td}>
                            <QaStatusBadge status={x.status} />
                          </td>
                          <td className={td}>
                            {x.finishedAt ? formatDateTime(x.finishedAt) : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                )}
              </Card>
            </div>
            <div className="space-y-4">
              <Card title="People">
                <DescriptionList
                  items={[
                    ['Reporter', d.reporter.fullName],
                    ['Assignee', d.assignee?.fullName ?? 'Unassigned'],
                    ['Created', formatDateTime(d.createdAt)],
                    ['Closed', d.closedAt ? formatDateTime(d.closedAt) : '—'],
                  ]}
                />
                {canWrite && (
                  <div className="mt-4">
                    <label htmlFor="assign" className="block text-xs font-medium text-slate-600">
                      Assign to
                    </label>
                    <select
                      id="assign"
                      data-testid="assign-defect"
                      value={d.assignee?.id ?? ''}
                      onChange={(e) =>
                        mutate.mutate({
                          path: '/assign',
                          body: { assigneeId: e.target.value || null },
                        })
                      }
                      className="mt-1 block w-full rounded-lg border-0 px-3 py-2 text-sm shadow-sm ring-1 ring-slate-300 ring-inset"
                    >
                      <option value="">Unassigned</option>
                      {assignees.data?.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.fullName}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </Card>
              <Card title="History">
                <ul className="space-y-3 text-sm" data-testid="defect-history">
                  {d.history.map((h) => (
                    <li key={h.id} className="border-l-2 border-slate-200 pl-3">
                      <p className="font-medium text-slate-800">
                        {humanize(h.action)}
                        {h.field && h.action !== 'COMMENT' && (
                          <span className="font-normal text-slate-600">
                            {' '}
                            {h.field}: {h.fromValue ?? '—'} → {h.toValue ?? '—'}
                          </span>
                        )}
                      </p>
                      {h.note && <p className="text-slate-700">{h.note}</p>}
                      <p className="text-xs text-slate-500">
                        {h.changedBy.fullName} · {formatDateTime(h.changedAt)}
                      </p>
                    </li>
                  ))}
                </ul>
                {canWrite && (
                  <div className="mt-4 space-y-2">
                    <TextArea
                      label="Add a comment"
                      name="comment"
                      value={comment}
                      onChange={(e) => setComment(e.target.value)}
                      rows={2}
                    />
                    <Button
                      variant="secondary"
                      disabled={!comment.trim()}
                      loading={mutate.isPending}
                      onClick={() => mutate.mutate({ path: '/comments', body: { note: comment } })}
                    >
                      Comment
                    </Button>
                  </div>
                )}
              </Card>
            </div>
          </div>

          <Modal
            title={transition ? `Move ${d.code} to ${humanize(transition)}` : ''}
            open={transition !== null}
            onClose={() => setTransition(null)}
          >
            {transition && (
              <>
                <TextArea
                  label={
                    NOTE_REQUIRED(d.status, transition) ? 'Note (required)' : 'Note (optional)'
                  }
                  name="transitionNote"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
                {transition === 'ASSIGNED' && (
                  <div className="mt-3">
                    <label
                      htmlFor="transitionAssignee"
                      className="block text-sm font-medium text-slate-700"
                    >
                      Assignee (required)
                    </label>
                    <select
                      id="transitionAssignee"
                      data-testid="transition-assignee"
                      value={transitionAssignee || d.assignee?.id || ''}
                      onChange={(e) => setTransitionAssignee(e.target.value)}
                      className="mt-1 block w-full rounded-lg border-0 px-3 py-2 text-sm shadow-sm ring-1 ring-slate-300 ring-inset"
                    >
                      <option value="">Choose…</option>
                      {assignees.data?.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.fullName}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <Button
                  className="mt-4"
                  data-testid="confirm-transition"
                  disabled={
                    (NOTE_REQUIRED(d.status, transition) && !note.trim()) ||
                    (transition === 'ASSIGNED' && !(transitionAssignee || d.assignee))
                  }
                  loading={mutate.isPending}
                  onClick={() =>
                    mutate.mutate({
                      path: '/transition',
                      body: {
                        to: transition,
                        ...(note.trim() ? { note } : {}),
                        ...(transition === 'ASSIGNED' && transitionAssignee
                          ? { assigneeId: transitionAssignee }
                          : {}),
                      },
                    })
                  }
                >
                  Confirm
                </Button>
              </>
            )}
          </Modal>
          {editOpen && (
            <EditDefectDialog
              defect={d}
              onClose={() => setEditOpen(false)}
              onSave={(body) => mutate.mutate({ path: '', method: 'PATCH', body })}
              saving={mutate.isPending}
            />
          )}
        </>
      )}
    </QueryState>
  );
}

function EditDefectDialog({
  defect,
  onClose,
  onSave,
  saving,
}: {
  defect: Defect;
  onClose: () => void;
  onSave: (body: Record<string, string>) => void;
  saving: boolean;
}) {
  const meta = useMeta();
  const [v, setV] = useState({
    title: defect.title,
    severity: defect.severity as string,
    priority: defect.priority as string,
    description: defect.description,
    actualResult: defect.actualResult,
  });
  const changed = Object.fromEntries(
    Object.entries(v).filter(([k, val]) => defect[k as keyof Defect] !== val),
  );
  return (
    <Modal title={`Edit ${defect.code}`} open onClose={onClose} wide>
      <div className="space-y-3">
        <TextField
          label="Title"
          name="editTitle"
          value={v.title}
          onChange={(e) => setV({ ...v, title: e.target.value })}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField
            label="Severity"
            name="editSeverity"
            value={v.severity}
            onChange={(e) => setV({ ...v, severity: e.target.value })}
            options={meta.data?.defectSeverities ?? []}
          />
          <SelectField
            label="Priority"
            name="editPriority"
            value={v.priority}
            onChange={(e) => setV({ ...v, priority: e.target.value })}
            options={meta.data?.defectPriorities ?? []}
          />
        </div>
        <TextArea
          label="Description"
          name="editDescription"
          value={v.description}
          onChange={(e) => setV({ ...v, description: e.target.value })}
        />
        <TextArea
          label="Actual result"
          name="editActual"
          value={v.actualResult}
          onChange={(e) => setV({ ...v, actualResult: e.target.value })}
          rows={4}
        />
        <Button
          disabled={Object.keys(changed).length === 0}
          loading={saving}
          onClick={() => onSave(changed)}
        >
          Save
        </Button>
      </div>
    </Modal>
  );
}

function AiAnalysisPanel({ defect }: { defect: DefectDetail }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { can } = usePermissions();
  const status = useQuery({
    queryKey: ['qa', 'ai-status'],
    queryFn: () => qaApi<AiStatus>('/ai/status'),
    retry: false,
    staleTime: 30_000,
  });
  const analyses = useQuery({
    queryKey: ['qa', 'defect', defect.id, 'analyses'],
    queryFn: () => qaApi<DefectAnalysis[]>(`/defects/${defect.id}/analyses`),
    retry: false,
  });
  const analyze = useMutation({
    mutationFn: () =>
      qaApi<DefectAnalysis>(`/defects/${defect.id}/analyze`, { method: 'POST', body: {} }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['qa', 'defect', defect.id, 'analyses'] });
      toast.success('AI analysis stored');
    },
    onError: async (e) => {
      await qc.invalidateQueries({ queryKey: ['qa', 'defect', defect.id, 'analyses'] });
      toast.error(e);
    },
  });
  const notMounted = analyses.error instanceof ApiError && analyses.error.status === 404;
  if (notMounted) return null;

  return (
    <Card
      title="AI failure analysis"
      data-testid="ai-analysis"
      actions={
        can('ai:use') && (
          <Button
            variant="secondary"
            data-testid="analyze-defect"
            loading={analyze.isPending}
            disabled={status.data ? !status.data.reachable : false}
            onClick={() => analyze.mutate()}
          >
            Analyse with AI
          </Button>
        )
      }
    >
      <Alert tone="warning">
        Suggestions only. AI analysis never changes this defect, its status or any execution result;
        a person decides what to do.
        {status.data?.provider === 'mock' && (
          <strong>
            {' '}
            The AI service is running the deterministic mock provider, not a real LLM.
          </strong>
        )}
        {status.data && !status.data.reachable && (
          <strong> The AI service is not reachable.</strong>
        )}
      </Alert>
      <QueryState
        query={analyses}
        isEmpty={(d) => d.length === 0}
        empty={<p className="mt-3 text-sm text-slate-500">No analysis requested yet.</p>}
      >
        {(rows) => (
          <ul className="mt-4 space-y-4" data-testid="analysis-list">
            {rows.map((a) => (
              <li
                key={a.id}
                className="rounded-lg p-4 ring-1 ring-slate-200"
                data-testid="analysis"
              >
                <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <QaStatusBadge status={a.status} />
                  <span>
                    {formatDateTime(a.createdAt)} · {a.createdBy.fullName}
                    {a.model && ` · model ${a.model}`}
                    {a.executionCode && ` · based on ${a.executionCode}`}
                  </span>
                </div>
                {a.status === 'FAILED' || !a.output ? (
                  <p className="text-sm text-rose-700">
                    {a.errorCode}: {a.errorMessage}
                  </p>
                ) : (
                  <div className="space-y-3 text-sm text-slate-800">
                    <p data-testid="failure-summary">{a.output.failure_summary}</p>
                    <div>
                      <h4 className="text-xs font-semibold text-slate-500 uppercase">
                        Possible root causes
                      </h4>
                      <ul className="list-disc pl-5">
                        {a.output.possible_root_causes.map((c, i) => (
                          <li key={i}>{c}</li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <h4 className="text-xs font-semibold text-slate-500 uppercase">
                        Suggested debugging steps
                      </h4>
                      <ol className="list-decimal pl-5">
                        {a.output.suggested_debugging_steps.map((c, i) => (
                          <li key={i}>{c}</li>
                        ))}
                      </ol>
                    </div>
                    <p>
                      <span className="text-xs font-semibold text-slate-500 uppercase">
                        Suggested severity:{' '}
                      </span>
                      <LevelBadge level={a.output.suggested_severity} />{' '}
                      <span className="text-xs text-slate-500">
                        (current: {humanize(defect.severity)})
                      </span>
                    </p>
                    <p>
                      <span className="text-xs font-semibold text-slate-500 uppercase">
                        Recommended action:{' '}
                      </span>
                      {a.output.recommended_action}
                    </p>
                    {a.output.input_warnings.length > 0 && (
                      <Alert tone="info">{a.output.input_warnings.join(' ')}</Alert>
                    )}
                    <p className="text-xs text-slate-500 italic">{a.output.disclaimer}</p>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </QueryState>
      {!can('ai:use') && (
        <p className="mt-2 text-xs text-slate-500">
          <Badge>Read only</Badge> Your role can view analyses but not request them.
        </p>
      )}
    </Card>
  );
}
