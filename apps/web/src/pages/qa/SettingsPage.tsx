import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { qaApi } from '../../lib/api';
import { formatDateTime, humanize } from '../../lib/format';
import { usePermissions } from '../../lib/qa';
import type { FaultFlag, IntegrityReport, StaffUser } from '../../lib/qaTypes';
import { Alert, Button, Card, SelectField, TextField } from '../../components/ui';
import {
  Badge,
  PageHeader,
  QaStatusBadge,
  QueryState,
  Table,
  errorMessage,
  td,
  th,
  useToast,
} from '../../components/qa/QaUi';
import { AiStatusBanner } from './AiGeneratorPage';
import { useScenarios } from './TestCaseForm';

export function SettingsPage() {
  const { can } = usePermissions();
  return (
    <>
      <PageHeader
        title="Settings"
        description="Platform status, automation registry and administration."
      />
      <div className="space-y-4">
        <Card title="AI service">
          <AiStatusBanner />
          <p className="mt-2 text-xs text-slate-500">
            Provider, model and keys are configured through environment variables on the AI service
            (LLM_PROVIDER, GROQ_API_KEY, GROQ_MODEL); they are never stored in the database or shown
            here.
          </p>
        </Card>
        {can('settings:manage') && <FaultsCard />}
        <IntegrityCard />
        <RegistryCard />
        {can('users:manage') && <UsersCard />}
      </div>
    </>
  );
}

function FaultsCard() {
  const qc = useQueryClient();
  const toast = useToast();
  const faults = useQuery({
    queryKey: ['qa', 'faults'],
    queryFn: () => qaApi<{ allowed: boolean; flags: FaultFlag[] }>('/settings/faults'),
  });
  const save = useMutation({
    mutationFn: (active: string[]) =>
      qaApi('/settings/faults', { method: 'PUT', body: { active } }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['qa', 'faults'] });
      toast.success('Fault flags updated');
    },
    onError: (e) => toast.error(e),
  });
  return (
    <Card title="Controlled bug injection" data-testid="faults-card">
      <QueryState query={faults}>
        {(f) => (
          <>
            <Alert tone={f.allowed ? 'warning' : 'info'}>
              {f.allowed
                ? 'Each flag deliberately breaks one loan rule so the matching automated test can be shown to catch it. Turn flags off after the demonstration.'
                : 'Fault injection is disabled on this server (ALLOW_FAULT_INJECTION is not true). It is always refused in production.'}
            </Alert>
            <ul className="mt-3 divide-y divide-slate-100">
              {f.flags.map((flag) => {
                const active = f.flags.filter((x) => x.active).map((x) => x.name);
                return (
                  <li
                    key={flag.name}
                    className="flex flex-wrap items-start justify-between gap-3 py-3"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900">
                        {flag.title} {flag.active && <Badge tone="red">Active</Badge>}
                      </p>
                      <p className="text-sm text-slate-600">{flag.description}</p>
                      <p className="text-xs text-slate-500">
                        <code>{flag.name}</code> · detected by {flag.detectedBy.join(', ')}
                      </p>
                    </div>
                    <Button
                      variant={flag.active ? 'secondary' : 'danger'}
                      disabled={!f.allowed}
                      loading={save.isPending}
                      data-testid={`fault-${flag.name}`}
                      onClick={() =>
                        save.mutate(
                          flag.active
                            ? active.filter((n) => n !== flag.name)
                            : [...active, flag.name],
                        )
                      }
                    >
                      {flag.active ? 'Turn off' : 'Inject'}
                    </Button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </QueryState>
    </Card>
  );
}

function IntegrityCard() {
  const [enabled, setEnabled] = useState(false);
  const report = useQuery({
    queryKey: ['qa', 'integrity'],
    queryFn: () => qaApi<IntegrityReport>('/db-integrity'),
    enabled,
  });
  return (
    <Card
      title="Database validation"
      actions={
        <Button
          variant="secondary"
          data-testid="run-integrity"
          loading={report.isFetching}
          onClick={() => (enabled ? report.refetch() : setEnabled(true))}
        >
          Run read-only checks
        </Button>
      }
    >
      {!enabled ? (
        <p className="text-sm text-slate-600">
          Runs the read-only SQL consistency checks (schedules, balances, transactions, status
          history) against the current database.
        </p>
      ) : (
        <QueryState query={report}>
          {(r) => (
            <>
              <Alert tone={r.passed ? 'success' : 'error'} data-testid="integrity-result">
                {r.passed ? 'All checks passed' : 'Some checks found violations'} ·{' '}
                {formatDateTime(r.checkedAt)}
              </Alert>
              <ul className="mt-3 divide-y divide-slate-100 text-sm">
                {r.checks.map((c) => (
                  <li key={c.key} className="flex items-start justify-between gap-3 py-2">
                    <div>
                      <p className="font-medium text-slate-800">{c.title}</p>
                      <p className="text-xs text-slate-500">{c.description}</p>
                    </div>
                    <QaStatusBadge status={c.passed ? 'PASSED' : 'FAILED'} />
                  </li>
                ))}
              </ul>
            </>
          )}
        </QueryState>
      )}
    </Card>
  );
}

function RegistryCard() {
  const scenarios = useScenarios();
  return (
    <Card title="Automation scenario registry">
      <p className="mb-3 text-sm text-slate-600">
        The only automated tests the platform can execute. Each maps to a tagged Playwright test in
        the repository; AI output can reference these keys but cannot add new ones.
      </p>
      <QueryState query={scenarios}>
        {(rows) => (
          <Table testId="registry-table">
            <thead className="bg-slate-50">
              <tr>
                <th className={th}>Key</th>
                <th className={th}>Scenario</th>
                <th className={th}>Layer</th>
                <th className={th}>Spec</th>
                <th className={th}>Test cases</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((s) => (
                <tr key={s.key}>
                  <td className={`${td} font-mono text-xs`}>{s.key}</td>
                  <td className={td}>
                    {s.title}
                    <span className="block text-xs text-slate-500">{s.feature}</span>
                  </td>
                  <td className={td}>{s.layer}</td>
                  <td className={`${td} font-mono text-xs`}>{s.specFile}</td>
                  <td className={td}>{s.testCases.map((t) => t.code).join(', ') || '—'}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </QueryState>
    </Card>
  );
}

const STAFF = ['ADMIN', 'QA_ENGINEER', 'VIEWER'] as const;

function UsersCard() {
  const qc = useQueryClient();
  const toast = useToast();
  const users = useQuery({
    queryKey: ['qa', 'users'],
    queryFn: () => qaApi<StaffUser[]>('/users'),
  });
  const [form, setForm] = useState({ fullName: '', email: '', password: '', role: '' });
  const [error, setError] = useState<string | null>(null);
  const create = useMutation({
    mutationFn: () => qaApi<StaffUser>('/users', { method: 'POST', body: form }),
    onSuccess: async (u) => {
      await qc.invalidateQueries({ queryKey: ['qa', 'users'] });
      toast.success(`${u.fullName} added`);
      setForm({ fullName: '', email: '', password: '', role: '' });
      setError(null);
    },
    onError: (e) => setError(errorMessage(e)),
  });
  const update = useMutation({
    mutationFn: ({ id, body }: { id: string; body: unknown }) =>
      qaApi(`/users/${id}`, { method: 'PATCH', body }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['qa', 'users'] });
      toast.success('User updated');
    },
    onError: (e) => toast.error(e),
  });
  return (
    <Card title="Users and roles">
      <QueryState query={users}>
        {(rows) => (
          <Table testId="users-table">
            <thead className="bg-slate-50">
              <tr>
                <th className={th}>Name</th>
                <th className={th}>Email</th>
                <th className={th}>Role</th>
                <th className={th}>Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows
                .filter((u) => u.role !== 'APPLICANT')
                .map((u) => (
                  <tr key={u.id}>
                    <td className={td}>{u.fullName}</td>
                    <td className={td}>{u.email}</td>
                    <td className={td}>
                      <select
                        aria-label={`Role of ${u.fullName}`}
                        value={u.role}
                        onChange={(e) =>
                          update.mutate({ id: u.id, body: { role: e.target.value } })
                        }
                        className="rounded-md border-0 py-1 text-sm ring-1 ring-slate-300"
                      >
                        {STAFF.map((r) => (
                          <option key={r} value={r}>
                            {humanize(r)}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className={td}>
                      <button
                        type="button"
                        className="text-sm text-indigo-700"
                        onClick={() => update.mutate({ id: u.id, body: { isActive: !u.isActive } })}
                      >
                        {u.isActive ? 'Active · deactivate' : 'Inactive · activate'}
                      </button>
                    </td>
                  </tr>
                ))}
            </tbody>
          </Table>
        )}
      </QueryState>
      <h3 className="mt-5 mb-2 text-sm font-semibold text-slate-800">Add a staff user</h3>
      {error && (
        <div className="mb-2">
          <Alert tone="error">{error}</Alert>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-4">
        <TextField
          label="Full name"
          name="newFullName"
          value={form.fullName}
          onChange={(e) => setForm({ ...form, fullName: e.target.value })}
        />
        <TextField
          label="Email"
          name="newEmail"
          type="email"
          value={form.email}
          onChange={(e) => setForm({ ...form, email: e.target.value })}
        />
        <TextField
          label="Temporary password"
          name="newPassword"
          type="password"
          autoComplete="new-password"
          value={form.password}
          onChange={(e) => setForm({ ...form, password: e.target.value })}
        />
        <SelectField
          label="Role"
          name="newRole"
          value={form.role}
          onChange={(e) => setForm({ ...form, role: e.target.value })}
          options={STAFF}
        />
      </div>
      <Button className="mt-3" loading={create.isPending} onClick={() => create.mutate()}>
        Add user
      </Button>
    </Card>
  );
}
