import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { qaApi } from '../../lib/api';
import { formatDateTime, humanize } from '../../lib/format';
import { useMeta } from '../../lib/qa';
import type {
  AiStatus,
  GenerateInput,
  GeneratedCase,
  GenerationDetail,
  GenerationResult,
  GenerationSummary,
  TestCase,
  TestType,
} from '../../lib/qaTypes';
import { Alert, Button, Card, EmptyState, TextField } from '../../components/ui';
import {
  Badge,
  LevelBadge,
  Modal,
  PageHeader,
  QaStatusBadge,
  QueryState,
  Table,
  TextArea,
  errorMessage,
  td,
  th,
  useToast,
} from '../../components/qa/QaUi';
import { TestCaseForm, type TestCaseFormValues } from './TestCaseForm';

const lines = (s: string) =>
  s
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

export function useAiStatus() {
  return useQuery({
    queryKey: ['qa', 'ai-status'],
    queryFn: () => qaApi<AiStatus>('/ai/status'),
    retry: false,
    staleTime: 30_000,
  });
}

export function AiStatusBanner() {
  const status = useAiStatus();
  if (status.isLoading) return null;
  if (status.isError)
    return (
      <Alert tone="warning">
        AI features are not enabled on this server ({errorMessage(status.error)}).
      </Alert>
    );
  const s = status.data!;
  if (!s.enabled)
    return (
      <Alert tone="warning">
        AI is not configured: the API needs both AI_SERVICE_URL and AI_SERVICE_TOKEN (the same token
        the AI service uses). Set them in .env and restart the API.
      </Alert>
    );
  if (!s.reachable)
    return <Alert tone="error">The AI service is not reachable. Start it and try again.</Alert>;
  return (
    <Alert tone={s.provider === 'mock' ? 'warning' : 'info'} data-testid="ai-provider">
      Provider: <strong>{s.provider}</strong> · model <strong>{s.model ?? 'n/a'}</strong>
      {s.provider === 'mock' &&
        ' — deterministic mock output for development and CI, not a real language model.'}
      {s.llmConfigured === false && ' — no API key configured for the provider.'}
    </Alert>
  );
}

export function AiGeneratorPage() {
  const meta = useMeta();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [form, setForm] = useState({
    featureName: '',
    description: '',
    userStory: '',
    acceptanceCriteria: '',
    businessRules: '',
    maxCases: 8,
  });
  const [types, setTypes] = useState<TestType[]>([]);
  const [error, setError] = useState<string | null>(null);
  const history = useQuery({
    queryKey: ['qa', 'generations'],
    queryFn: () => qaApi<GenerationSummary[]>('/ai/generations'),
  });

  const generate = useMutation({
    mutationFn: (input: GenerateInput) =>
      qaApi<GenerationResult>('/ai/generate', { method: 'POST', body: input }),
    onSuccess: async (res) => {
      await qc.invalidateQueries({ queryKey: ['qa', 'generations'] });
      navigate(`/qa/ai/${res.id}`);
    },
    onError: async (e) => {
      await qc.invalidateQueries({ queryKey: ['qa', 'generations'] });
      setError(errorMessage(e));
    },
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!form.featureName.trim()) return setError('Feature name is required');
    generate.mutate({
      featureName: form.featureName.trim(),
      description: form.description,
      userStory: form.userStory,
      acceptanceCriteria: lines(form.acceptanceCriteria),
      businessRules: lines(form.businessRules),
      testingTypes: types,
      maxCases: form.maxCases,
    });
  }

  return (
    <>
      <PageHeader
        title="AI test generator"
        description="Suggests test cases strictly from the requirements you enter. Nothing is saved or executed until you review it."
      />
      <div className="mb-4">
        <AiStatusBanner />
      </div>
      <div className="grid gap-4 xl:grid-cols-5">
        <Card title="Requirements" className="xl:col-span-3">
          <form onSubmit={submit} className="space-y-3" noValidate data-testid="ai-form">
            {error && (
              <Alert tone="error" data-testid="ai-error">
                {error}
              </Alert>
            )}
            <TextField
              label="Feature name"
              name="featureName"
              value={form.featureName}
              onChange={(e) => setForm({ ...form, featureName: e.target.value })}
            />
            <TextArea
              label="Feature description"
              name="aiDescription"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
            <TextArea
              label="User story"
              name="userStory"
              placeholder="As an applicant, I want…"
              value={form.userStory}
              onChange={(e) => setForm({ ...form, userStory: e.target.value })}
              rows={2}
            />
            <TextArea
              label="Acceptance criteria"
              name="acceptanceCriteria"
              hint="One per line. Referenced as AC-1, AC-2… in the output."
              value={form.acceptanceCriteria}
              onChange={(e) => setForm({ ...form, acceptanceCriteria: e.target.value })}
              rows={4}
            />
            <TextArea
              label="Business rules"
              name="businessRules"
              hint="One per line. Referenced as BR-1, BR-2…"
              value={form.businessRules}
              onChange={(e) => setForm({ ...form, businessRules: e.target.value })}
              rows={4}
            />
            <fieldset>
              <legend className="text-sm font-medium text-slate-700">Testing types</legend>
              <div className="mt-1 flex flex-wrap gap-3">
                {(meta.data?.testTypes ?? []).map((t) => (
                  <label key={t} className="flex items-center gap-1 text-sm text-slate-700">
                    <input
                      type="checkbox"
                      checked={types.includes(t)}
                      onChange={(e) =>
                        setTypes((prev) =>
                          e.target.checked ? [...prev, t] : prev.filter((x) => x !== t),
                        )
                      }
                    />
                    {humanize(t)}
                  </label>
                ))}
              </div>
            </fieldset>
            <TextField
              label="Maximum suggestions"
              name="maxCases"
              type="number"
              min={1}
              max={25}
              value={form.maxCases}
              onChange={(e) => setForm({ ...form, maxCases: Number(e.target.value) || 1 })}
            />
            <Button type="submit" loading={generate.isPending} data-testid="generate">
              Generate suggestions
            </Button>
          </form>
        </Card>
        <Card title="Generation history" className="xl:col-span-2">
          <QueryState
            query={history}
            isEmpty={(d) => d.length === 0}
            empty={<EmptyState title="No generations yet" />}
          >
            {(rows) => (
              <ul className="divide-y divide-slate-100 text-sm" data-testid="generation-history">
                {rows.map((g) => (
                  <li key={g.id} className="py-2">
                    <div className="flex items-center justify-between gap-2">
                      <Link to={`/qa/ai/${g.id}`} className="font-medium text-indigo-700">
                        {g.feature}
                      </Link>
                      <QaStatusBadge status={g.status} />
                    </div>
                    <p className="text-xs text-slate-500">
                      {formatDateTime(g.createdAt)} · {g.createdBy.fullName}
                      {g.model && ` · ${g.model}`} · {g.suggestedCount} suggested · {g.savedCount}{' '}
                      saved
                    </p>
                    {g.errorCode && (
                      <p className="text-xs text-rose-700">
                        {g.errorCode}: {g.errorMessage}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </QueryState>
        </Card>
      </div>
    </>
  );
}

const toFormValues = (c: GeneratedCase, feature: string): TestCaseFormValues => ({
  title: c.title,
  description: `${humanize(c.scenarioType)} case tracing to ${c.tracesTo.join(', ')}.`,
  feature,
  objective: c.objective,
  preconditions: c.preconditions,
  steps: c.steps,
  testData: c.testData,
  expectedResult: c.expectedResult,
  priority: c.priority,
  testType: c.testType,
  automationEligible: c.automationEligible || !!c.scenarioKey,
  scenarioKey: c.scenarioKey,
});

export function GenerationReviewPage() {
  const { id } = useParams();
  const qc = useQueryClient();
  const toast = useToast();
  const [editing, setEditing] = useState<GeneratedCase | null>(null);
  const [saved, setSaved] = useState<Record<string, string>>({});
  const gen = useQuery({
    queryKey: ['qa', 'generation', id],
    queryFn: () => qaApi<GenerationDetail>(`/ai/generations/${id}`),
  });

  async function save(values: TestCaseFormValues, ref: string) {
    const tc = await qaApi<TestCase>('/test-cases', {
      method: 'POST',
      body: { ...values, generationId: id },
    });
    setSaved((s) => ({ ...s, [ref]: tc.id }));
    await qc.invalidateQueries({ queryKey: ['qa'] });
    toast.success(`${tc.code} saved as draft — it needs approval before it can run`);
    setEditing(null);
  }

  return (
    <QueryState query={gen}>
      {(g) => {
        const out = g.output;
        // Suggestions already saved (in this or an earlier visit) link to their test case.
        const savedByTitle = new Map(g.savedTestCases.map((t) => [t.title, t.id]));
        const savedId = (c: GeneratedCase) => saved[c.ref] ?? savedByTitle.get(c.title);
        return (
          <>
            <PageHeader
              title={
                <span className="flex items-center gap-2">
                  {g.feature} <QaStatusBadge status={g.status} testId="generation-status" />
                </span>
              }
              description={`Generated ${formatDateTime(g.createdAt)}${g.model ? ` with ${g.model}` : ''}. Review each suggestion; saving creates a Draft test case.`}
              actions={
                <Link to="/qa/ai">
                  <Button variant="secondary">New generation</Button>
                </Link>
              }
            />
            {g.model?.startsWith('mock') && (
              <div className="mb-4">
                <Alert tone="warning">
                  These suggestions come from the deterministic mock provider, not a language model.
                </Alert>
              </div>
            )}
            {g.status === 'FAILED' && (
              <Alert tone="error">
                {g.errorCode}: {g.errorMessage}
              </Alert>
            )}
            {out && out.missingInformation.length > 0 && (
              <div className="mb-4">
                <Alert tone="warning" data-testid="missing-information">
                  <p className="font-semibold">
                    {g.status === 'INSUFFICIENT_REQUIREMENTS'
                      ? 'The requirements are not sufficient to derive test cases. Missing:'
                      : 'Information the requirements do not cover:'}
                  </p>
                  <ul className="mt-1 list-disc pl-5">
                    {out.missingInformation.map((m, i) => (
                      <li key={i}>{m}</li>
                    ))}
                  </ul>
                </Alert>
              </div>
            )}
            {out && out.discarded.length > 0 && (
              <div className="mb-4">
                <Alert tone="info">
                  {out.discarded.length} suggestion(s) were discarded by validation:{' '}
                  {out.discarded.map((d) => `${d.id} (${d.reason})`).join('; ')}
                </Alert>
              </div>
            )}
            {out && out.testCases.length > 0 && (
              <Table testId="suggestions">
                <thead className="bg-slate-50">
                  <tr>
                    <th className={th}>Ref</th>
                    <th className={th}>Suggestion</th>
                    <th className={th}>Traces to</th>
                    <th className={th}>Priority</th>
                    <th className={th}>Automation</th>
                    <th className={th} />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {out.testCases.map((c) => (
                    <tr key={c.ref} data-testid="suggestion-row">
                      <td className={td}>{c.ref}</td>
                      <td className={`${td} max-w-md`}>
                        <p className="font-medium text-slate-900">{c.title}</p>
                        <p className="text-xs text-slate-500">
                          {humanize(c.scenarioType)} · {humanize(c.testType)} · {c.steps.length}{' '}
                          steps
                        </p>
                        <p className="mt-1 text-xs text-slate-600">Expected: {c.expectedResult}</p>
                      </td>
                      <td className={td}>
                        {c.tracesTo.map((t) => (
                          <Badge key={t} tone="blue">
                            {t}
                          </Badge>
                        ))}
                      </td>
                      <td className={td}>
                        <LevelBadge level={c.priority} />
                      </td>
                      <td className={td}>
                        {c.scenarioKey ? (
                          <Badge tone="indigo">{c.scenarioKey}</Badge>
                        ) : (
                          <Badge>Manual only</Badge>
                        )}
                      </td>
                      <td className={td}>
                        {savedId(c) ? (
                          <Link
                            to={`/qa/test-cases/${savedId(c)}`}
                            className="text-sm text-emerald-700"
                          >
                            Saved ✓
                          </Link>
                        ) : (
                          <Button
                            variant="secondary"
                            data-testid={`review-${c.ref}`}
                            onClick={() => setEditing(c)}
                          >
                            Review & save
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
            {out && out.regressionSuggestions.length > 0 && (
              <div className="mt-4">
                <Card title="Regression suggestions">
                  <ul className="list-disc pl-5 text-sm text-slate-700">
                    {out.regressionSuggestions.map((r, i) => (
                      <li key={i}>{r}</li>
                    ))}
                  </ul>
                </Card>
              </div>
            )}
            {g.savedTestCases.length > 0 && (
              <div className="mt-4">
                <Card title="Saved from this generation">
                  <ul className="space-y-1 text-sm" data-testid="saved-from-generation">
                    {g.savedTestCases.map((t) => (
                      <li key={t.id} className="flex items-center gap-2">
                        <Link to={`/qa/test-cases/${t.id}`} className="text-indigo-700">
                          {t.code}
                        </Link>
                        {t.title}
                        <QaStatusBadge status={t.status} />
                      </li>
                    ))}
                  </ul>
                </Card>
              </div>
            )}
            <div className="mt-4">
              <Card title="Requirements used">
                <div className="space-y-2 text-sm text-slate-700">
                  {g.input.description && <p>{g.input.description}</p>}
                  {g.input.userStory && <p className="italic">STORY: {g.input.userStory}</p>}
                  {g.input.acceptanceCriteria.map((a, i) => (
                    <p key={`ac${i}`}>
                      <strong>AC-{i + 1}</strong> {a}
                    </p>
                  ))}
                  {g.input.businessRules.map((b, i) => (
                    <p key={`br${i}`}>
                      <strong>BR-{i + 1}</strong> {b}
                    </p>
                  ))}
                </div>
              </Card>
            </div>
            {editing && (
              <Modal title={`Review ${editing.ref}`} open onClose={() => setEditing(null)} wide>
                <TestCaseForm
                  initial={toFormValues(editing, g.feature)}
                  submitLabel="Save as draft"
                  note="Saved as a Draft. A reviewer must approve it before it can be executed; only allowlisted scenarios can run automatically."
                  onCancel={() => setEditing(null)}
                  onSubmit={(v) => save(v, editing.ref)}
                />
              </Modal>
            )}
          </>
        );
      }}
    </QueryState>
  );
}
