import { z } from 'zod';
import { isValidIsoDate, todayUtc } from '../domain/dates.js';
import { EMPLOYMENT_TYPES, LOAN_PURPOSES, LOAN_RULES } from '../domain/rules.js';

const inr = (n: number) => `INR ${n.toLocaleString('en-IN')}`;

/** Required, trimmed text: missing -> "is required", blank -> "cannot be empty". */
export const requiredText = (label: string, max: number) =>
  z
    .string({
      error: (issue) =>
        issue.input === undefined || issue.input === null
          ? `${label} is required`
          : `${label} must be text`,
    })
    .trim()
    .min(1, `${label} cannot be empty`)
    .max(max, `${label} must be at most ${max} characters`);

const money = (label: string, opts: { min: number; minMessage: string; max: number }) =>
  z
    .number({ error: `${label} must be a number` })
    .min(opts.min, opts.minMessage)
    .max(opts.max, `${label} must be at most ${inr(opts.max)}`)
    .refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6, {
      message: `${label} can have at most 2 decimal places`,
    });

export const loanAmountSchema = z
  .number({ error: 'Loan amount must be a number' })
  .int('Loan amount must be a whole number of rupees')
  .min(LOAN_RULES.minLoanAmount, `Loan amount must be at least ${inr(LOAN_RULES.minLoanAmount)}`)
  .max(LOAN_RULES.maxLoanAmount, `Loan amount must be at most ${inr(LOAN_RULES.maxLoanAmount)}`);

export const tenureSchema = z
  .number({ error: 'Tenure must be a number' })
  .int('Tenure must be a whole number of months')
  .min(LOAN_RULES.minTenureMonths, `Tenure must be at least ${LOAN_RULES.minTenureMonths} months`)
  .max(LOAN_RULES.maxTenureMonths, `Tenure must be at most ${LOAN_RULES.maxTenureMonths} months`);

export const dateOfBirthSchema = z
  .string({ error: 'Date of birth is required' })
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date of birth must be in YYYY-MM-DD format')
  .refine(isValidIsoDate, 'Date of birth is not a valid date')
  .refine((d) => d < todayUtc(), 'Date of birth must be in the past')
  .refine((d) => d >= '1900-01-01', 'Date of birth must be on or after 1900-01-01');

/** Fields used for eligibility. Shared by the preview and the submission. */
export const eligibilityInputSchema = z.strictObject({
  dateOfBirth: dateOfBirthSchema,
  monthlyIncome: money('Monthly income', {
    min: 0.01,
    minMessage: 'Monthly income must be greater than 0',
    max: 10_000_000,
  }),
  existingMonthlyEmi: money('Existing monthly EMI', {
    min: 0,
    minMessage: 'Existing monthly EMI cannot be negative',
    max: 10_000_000,
  }),
  creditScore: z
    .number({ error: 'Credit score must be a number' })
    .int('Credit score must be a whole number')
    .min(300, 'Credit score must be between 300 and 900')
    .max(900, 'Credit score must be between 300 and 900'),
  loanAmount: loanAmountSchema,
  tenureMonths: tenureSchema,
});

/**
 * Full loan application. strictObject rejects unknown keys, so clients cannot
 * set server-owned fields such as status, applicantId or interest rate.
 */
export const createApplicationSchema = eligibilityInputSchema.extend({
  fullName: requiredText('Full name', 100),
  phone: requiredText('Phone', 10).regex(/^[6-9]\d{9}$/, 'Phone must be a 10-digit mobile number'),
  addressLine: requiredText('Address', 200),
  city: requiredText('City', 60),
  state: requiredText('State', 60),
  pincode: requiredText('PIN code', 6).regex(/^[1-9]\d{5}$/, 'PIN code must be 6 digits'),
  employmentType: z.enum(EMPLOYMENT_TYPES, {
    error: 'Employment type must be SALARIED or SELF_EMPLOYED',
  }),
  employerName: requiredText('Employer / business name', 120),
  loanPurpose: z.enum(LOAN_PURPOSES, {
    error: `Loan purpose must be one of ${LOAN_PURPOSES.join(', ')}`,
  }),
});

export type CreateApplicationInput = z.infer<typeof createApplicationSchema>;

/** Partial update: same field rules, at least one field, unknown fields rejected. */
export const updateApplicationSchema = createApplicationSchema
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Provide at least one field to update');
export type UpdateApplicationInput = z.infer<typeof updateApplicationSchema>;
export type EligibilityInputBody = z.infer<typeof eligibilityInputSchema>;

export const listApplicationsQuerySchema = z.strictObject({
  status: z.enum(['SUBMITTED', 'APPROVED', 'REJECTED', 'CLOSED']).optional(),
});

export const uuidParamSchema = z.strictObject({ id: z.uuid('Application id must be a UUID') });
