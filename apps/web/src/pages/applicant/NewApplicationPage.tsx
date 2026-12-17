import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { api, ApiError } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import {
  EMPLOYMENT_TYPES,
  LOAN_LIMITS,
  LOAN_PURPOSES,
  loanApplicationSchema,
  type LoanApplicationForm,
} from '../../lib/loanSchema';
import type { Application, EligibilityResult } from '../../lib/types';
import { EligibilityPanel } from '../../components/EligibilityPanel';
import { Alert, Button, Card, SelectField, TextField } from '../../components/ui';

const ELIGIBILITY_FIELDS = [
  'dateOfBirth',
  'monthlyIncome',
  'existingMonthlyEmi',
  'creditScore',
  'loanAmount',
  'tenureMonths',
] as const;

export function NewApplicationPage() {
  const { state } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const [preview, setPreview] = useState<EligibilityResult | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    trigger,
    getValues,
    formState: { errors },
  } = useForm<LoanApplicationForm>({
    resolver: zodResolver(loanApplicationSchema),
    mode: 'onTouched',
    defaultValues: { fullName: state.user?.fullName ?? '', existingMonthlyEmi: 0 },
  });

  const applyServerErrors = (err: unknown) => {
    if (err instanceof ApiError && err.details) {
      for (const d of err.details) {
        setError(d.path as keyof LoanApplicationForm, { message: d.message });
      }
    }
  };

  const submit = useMutation({
    mutationFn: (values: LoanApplicationForm) =>
      api<Application>('/applications', { method: 'POST', body: values }),
    onSuccess: (app) => {
      queryClient.invalidateQueries({ queryKey: ['applications'] });
      navigate(`/applications/${app.id}`, { state: { justSubmitted: true } });
    },
    onError: (err) => {
      applyServerErrors(err);
      setFormError(err instanceof ApiError ? err.message : 'Submission failed');
    },
  });

  const checkEligibility = useMutation({
    mutationFn: () => {
      const v = getValues();
      return api<EligibilityResult>('/eligibility/check', {
        method: 'POST',
        body: Object.fromEntries(ELIGIBILITY_FIELDS.map((k) => [k, v[k]])),
      });
    },
    onSuccess: (r) => {
      setPreview(r);
      setPreviewError(null);
    },
    onError: (err) => {
      applyServerErrors(err);
      setPreviewError(err instanceof ApiError ? err.message : 'Could not check eligibility');
    },
  });

  async function onCheckEligibility() {
    if (await trigger([...ELIGIBILITY_FIELDS])) checkEligibility.mutate();
  }

  const num = { valueAsNumber: true } as const;

  return (
    <form
      onSubmit={handleSubmit((values) => {
        setFormError(null);
        submit.mutate(values);
      })}
      noValidate
      className="space-y-6"
      data-testid="application-form"
    >
      <div>
        <h1 className="text-2xl font-semibold text-slate-900">Apply for a loan</h1>
        <p className="text-sm text-slate-500">
          All fields are required. Use fictional details — this is a test system.
        </p>
      </div>

      {formError && (
        <Alert tone="error" data-testid="form-error">
          {formError}
        </Alert>
      )}

      <Card title="1. Personal details">
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="Full name" {...register('fullName')} error={errors.fullName?.message} />
          <TextField
            label="Date of birth"
            type="date"
            {...register('dateOfBirth')}
            error={errors.dateOfBirth?.message}
          />
          <TextField
            label="Mobile number"
            inputMode="numeric"
            maxLength={10}
            placeholder="9876543210"
            {...register('phone')}
            error={errors.phone?.message}
          />
          <TextField
            label="PIN code"
            inputMode="numeric"
            maxLength={6}
            placeholder="411001"
            {...register('pincode')}
            error={errors.pincode?.message}
          />
          <div className="sm:col-span-2">
            <TextField
              label="Address"
              placeholder="House, street, locality"
              {...register('addressLine')}
              error={errors.addressLine?.message}
            />
          </div>
          <TextField label="City" {...register('city')} error={errors.city?.message} />
          <TextField label="State" {...register('state')} error={errors.state?.message} />
        </div>
      </Card>

      <Card title="2. Financial details">
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            label="Employment type"
            options={EMPLOYMENT_TYPES}
            {...register('employmentType')}
            error={errors.employmentType?.message}
          />
          <TextField
            label="Employer / business name"
            {...register('employerName')}
            error={errors.employerName?.message}
          />
          <TextField
            label="Monthly income (₹)"
            type="number"
            min={0}
            step="0.01"
            {...register('monthlyIncome', num)}
            error={errors.monthlyIncome?.message}
          />
          <TextField
            label="Existing monthly EMIs (₹)"
            type="number"
            min={0}
            step="0.01"
            {...register('existingMonthlyEmi', num)}
            error={errors.existingMonthlyEmi?.message}
            hint="Enter 0 if you have no other loans."
          />
          <TextField
            label="Credit score (simulated, 300-900)"
            type="number"
            min={300}
            max={900}
            {...register('creditScore', num)}
            error={errors.creditScore?.message}
          />
        </div>
      </Card>

      <Card title="3. Loan details">
        <div className="grid gap-4 sm:grid-cols-3">
          <SelectField
            label="Purpose"
            options={LOAN_PURPOSES}
            {...register('loanPurpose')}
            error={errors.loanPurpose?.message}
          />
          <TextField
            label="Loan amount (₹)"
            type="number"
            min={LOAN_LIMITS.minAmount}
            max={LOAN_LIMITS.maxAmount}
            step={1000}
            {...register('loanAmount', num)}
            error={errors.loanAmount?.message}
            hint="₹10,000 to ₹10,00,000"
          />
          <TextField
            label="Tenure (months)"
            type="number"
            min={LOAN_LIMITS.minTenure}
            max={LOAN_LIMITS.maxTenure}
            {...register('tenureMonths', num)}
            error={errors.tenureMonths?.message}
            hint="6 to 60 months"
          />
        </div>
      </Card>

      <Card
        title="Eligibility check"
        actions={
          <Button
            type="button"
            variant="secondary"
            onClick={onCheckEligibility}
            loading={checkEligibility.isPending}
            data-testid="check-eligibility-button"
          >
            Check eligibility
          </Button>
        }
      >
        {previewError && <Alert tone="error">{previewError}</Alert>}
        {preview ? (
          <EligibilityPanel result={preview} />
        ) : (
          <p className="text-sm text-slate-500">
            Optional: preview your eligibility, rate and EMI before submitting. Nothing is saved.
          </p>
        )}
      </Card>

      <div className="flex justify-end gap-3">
        <Button type="button" variant="secondary" onClick={() => navigate('/dashboard')}>
          Cancel
        </Button>
        <Button type="submit" loading={submit.isPending} data-testid="submit-application">
          Submit application
        </Button>
      </div>
    </form>
  );
}
