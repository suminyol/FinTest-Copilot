import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { ApiError, qaApi } from '../../lib/api';
import { useMeta } from '../../lib/qa';
import type { Priority, Scenario, TestCase, TestType } from '../../lib/qaTypes';
import { groupScenarioOptions } from '../../lib/scenarioOptions';
import { Alert, Button, SelectField, TextField } from '../../components/ui';
import { TextArea } from '../../components/qa/QaUi';

export interface TestCaseFormValues {
  title: string;
  description: string;
  feature: string;
  objective: string;
  preconditions: string;
  steps: string[];
  testData: string;
  expectedResult: string;
  priority: Priority | '';
  testType: TestType | '';
  automationEligible: boolean;
  scenarioKey: string | null;
}

export const blankTestCase: TestCaseFormValues = {
  title: '',
  description: '',
  feature: '',
  objective: '',
  preconditions: '',
  steps: [],
  testData: '',
  expectedResult: '',
  priority: '',
  testType: '',
  automationEligible: false,
  scenarioKey: null,
};

export const fromTestCase = (tc: TestCase): TestCaseFormValues => ({
  title: tc.title,
  description: tc.description,
  feature: tc.feature,
  objective: tc.objective,
  preconditions: tc.preconditions,
  steps: tc.steps,
  testData: tc.testData,
  expectedResult: tc.expectedResult,
  priority: tc.priority,
  testType: tc.testType,
  automationEligible: tc.automationEligible,
  scenarioKey: tc.scenarioKey,
});

/** Client-side checks mirroring the API schema; the API validates again. */
function validate(v: TestCaseFormValues): Record<string, string> {
  const e: Record<string, string> = {};
  if (!v.title.trim()) e.title = 'Title is required';
  if (!v.feature.trim()) e.feature = 'Feature is required';
  if (!v.objective.trim()) e.objective = 'Objective is required';
  if (!v.steps.length) e.steps = 'At least one step is required';
  if (!v.expectedResult.trim()) e.expectedResult = 'Expected result is required';
  if (!v.priority) e.priority = 'Choose a priority';
  if (!v.testType) e.testType = 'Choose a test type';
  return e;
}

export function useScenarios() {
  return useQuery({
    queryKey: ['qa', 'scenarios'],
    queryFn: () => qaApi<Scenario[]>('/scenarios'),
    staleTime: 60_000,
  });
}

export function TestCaseForm({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
  note,
}: {
  initial: TestCaseFormValues;
  submitLabel: string;
  onSubmit: (values: TestCaseFormValues) => Promise<unknown>;
  onCancel?: () => void;
  note?: string;
}) {
  const meta = useMeta();
  const scenarios = useScenarios();
  const [values, setValues] = useState(initial);
  const [stepsText, setStepsText] = useState(initial.steps.join('\n'));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const set = <K extends keyof TestCaseFormValues>(k: K, v: TestCaseFormValues[K]) =>
    setValues((prev) => ({ ...prev, [k]: v }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const steps = stepsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    const next = {
      ...values,
      steps,
      scenarioKey: values.automationEligible ? values.scenarioKey : null,
    };
    const found = validate(next);
    setErrors(found);
    setFormError(null);
    if (Object.keys(found).length) return;
    setSaving(true);
    try {
      await onSubmit(next);
    } catch (err) {
      if (err instanceof ApiError && err.details?.length) {
        const mapped: Record<string, string> = {};
        for (const d of err.details) mapped[d.path.split('.')[0] || 'form'] = d.message;
        setErrors(mapped);
      }
      setFormError(err instanceof Error ? err.message : 'Could not save the test case');
    } finally {
      setSaving(false);
    }
  }

  // Every allowlisted scenario stays selectable; the test case's own feature is listed first.
  const scenarioGroups = groupScenarioOptions(scenarios.data ?? [], values.feature);

  return (
    <form onSubmit={submit} className="space-y-4" noValidate data-testid="test-case-form">
      {note && <Alert tone="info">{note}</Alert>}
      {formError && (
        <Alert tone="error" data-testid="form-error">
          {formError}
        </Alert>
      )}
      <TextField
        label="Title"
        name="title"
        value={values.title}
        onChange={(e) => set('title', e.target.value)}
        error={errors.title}
      />
      <div className="grid gap-4 sm:grid-cols-3">
        <TextField
          label="Feature"
          name="feature"
          value={values.feature}
          onChange={(e) => set('feature', e.target.value)}
          error={errors.feature}
          list="feature-options"
        />
        <datalist id="feature-options">
          {[...new Set((scenarios.data ?? []).map((s) => s.feature))].map((f) => (
            <option key={f} value={f} />
          ))}
        </datalist>
        <SelectField
          label="Priority"
          name="priority"
          value={values.priority}
          onChange={(e) => set('priority', e.target.value as Priority)}
          options={meta.data?.priorities ?? []}
          error={errors.priority}
        />
        <SelectField
          label="Test type"
          name="testType"
          value={values.testType}
          onChange={(e) => set('testType', e.target.value as TestType)}
          options={meta.data?.testTypes ?? []}
          error={errors.testType}
        />
      </div>
      <TextArea
        label="Objective"
        name="objective"
        value={values.objective}
        onChange={(e) => set('objective', e.target.value)}
        error={errors.objective}
        rows={2}
      />
      <TextArea
        label="Description"
        name="description"
        value={values.description}
        onChange={(e) => set('description', e.target.value)}
        rows={2}
      />
      <TextArea
        label="Preconditions"
        name="preconditions"
        value={values.preconditions}
        onChange={(e) => set('preconditions', e.target.value)}
        rows={2}
      />
      <TextArea
        label="Steps"
        name="steps"
        hint="One step per line."
        value={stepsText}
        onChange={(e) => setStepsText(e.target.value)}
        error={errors.steps}
        rows={5}
      />
      <TextArea
        label="Test data"
        name="testData"
        value={values.testData}
        onChange={(e) => set('testData', e.target.value)}
        rows={2}
      />
      <TextArea
        label="Expected result"
        name="expectedResult"
        value={values.expectedResult}
        onChange={(e) => set('expectedResult', e.target.value)}
        error={errors.expectedResult}
        rows={2}
      />
      <fieldset className="rounded-lg p-4 ring-1 ring-slate-200">
        <legend className="px-1 text-sm font-medium text-slate-700">Automation</legend>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input
            type="checkbox"
            data-testid="input-automationEligible"
            checked={values.automationEligible}
            onChange={(e) => set('automationEligible', e.target.checked)}
          />
          Eligible for automation
        </label>
        {values.automationEligible && (
          <div className="mt-3">
            <label htmlFor="scenarioKey" className="block text-sm font-medium text-slate-700">
              Allowlisted automation scenario
            </label>
            <select
              id="scenarioKey"
              data-testid="input-scenarioKey"
              value={values.scenarioKey ?? ''}
              onChange={(e) => set('scenarioKey', e.target.value || null)}
              className="mt-1 block w-full rounded-lg border-0 px-3 py-2 text-sm shadow-sm ring-1 ring-slate-300 ring-inset"
            >
              <option value="">None — run manually</option>
              {scenarioGroups.groups.map((g) => (
                <optgroup key={g.label} label={g.label}>
                  {g.options.map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.key} · {s.title} ({s.layer})
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            {scenarios.isError && (
              <p className="mt-1 text-xs text-rose-700" data-testid="scenario-hint">
                The automation registry could not be loaded, so no scenario can be chosen. Check
                that the API is running and reload the page.
              </p>
            )}
            {scenarios.isSuccess && !scenarioGroups.matched && (
              <p className="mt-1 text-xs text-amber-700" data-testid="scenario-hint">
                No scenario belongs to the feature "{values.feature.trim()}". All scenarios are
                listed by feature; pick one that tests this case, or use a feature name such as{' '}
                {scenarioGroups.groups.map((g) => g.label).join(', ')}.
              </p>
            )}
            <p className="mt-1 text-xs text-slate-500">
              Only predefined Playwright scenarios can run automatically. Without one the case stays
              Manual only. {errors.scenarioKey}
            </p>
          </div>
        )}
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={saving} data-testid="submit-test-case">
          {submitLabel}
        </Button>
        {onCancel && (
          <Button type="button" variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}
