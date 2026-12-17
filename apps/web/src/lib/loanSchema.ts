import { z } from 'zod';

/**
 * Client-side mirror of the server rules, for immediate feedback. The API is
 * the source of truth and re-validates everything.
 */
export const LOAN_LIMITS = {
  minAmount: 10_000,
  maxAmount: 1_000_000,
  minTenure: 6,
  maxTenure: 60,
} as const;

export const EMPLOYMENT_TYPES = ['SALARIED', 'SELF_EMPLOYED'] as const;
export const LOAN_PURPOSES = [
  'PERSONAL',
  'EDUCATION',
  'MEDICAL',
  'HOME_RENOVATION',
  'VEHICLE',
  'BUSINESS',
  'OTHER',
] as const;

const text = (label: string, max: number) =>
  z
    .string()
    .trim()
    .min(1, `${label} cannot be empty`)
    .max(max, `${label} must be at most ${max} characters`);

/** Number inputs give NaN when empty; turn that into a clear "required" message. */
const num = (label: string) =>
  z
    .number({ error: `${label} is required` })
    .refine((n) => !Number.isNaN(n), `${label} is required`);

export const loanApplicationSchema = z.object({
  fullName: text('Full name', 100),
  dateOfBirth: z
    .string()
    .min(1, 'Date of birth cannot be empty')
    .refine((d) => d < new Date().toISOString().slice(0, 10), 'Date of birth must be in the past'),
  phone: z
    .string()
    .trim()
    .regex(/^[6-9]\d{9}$/, 'Enter a 10-digit mobile number'),
  addressLine: text('Address', 200),
  city: text('City', 60),
  state: text('State', 60),
  pincode: z
    .string()
    .trim()
    .regex(/^[1-9]\d{5}$/, 'PIN code must be 6 digits'),
  employmentType: z.enum(EMPLOYMENT_TYPES, { error: 'Select an employment type' }),
  employerName: text('Employer / business name', 120),
  monthlyIncome: num('Monthly income').pipe(
    z.number().positive('Monthly income must be greater than 0'),
  ),
  existingMonthlyEmi: num('Existing monthly EMI').pipe(z.number().min(0, 'Cannot be negative')),
  creditScore: num('Credit score').pipe(
    z.number().int('Whole number only').min(300, 'Must be 300-900').max(900, 'Must be 300-900'),
  ),
  loanPurpose: z.enum(LOAN_PURPOSES, { error: 'Select a loan purpose' }),
  loanAmount: num('Loan amount').pipe(
    z
      .number()
      .int('Loan amount must be a whole number of rupees')
      .min(LOAN_LIMITS.minAmount, 'Loan amount must be at least ₹10,000')
      .max(LOAN_LIMITS.maxAmount, 'Loan amount must be at most ₹10,00,000'),
  ),
  tenureMonths: num('Tenure').pipe(
    z
      .number()
      .int('Tenure must be a whole number of months')
      .min(LOAN_LIMITS.minTenure, 'Tenure must be at least 6 months')
      .max(LOAN_LIMITS.maxTenure, 'Tenure must be at most 60 months'),
  ),
});

export type LoanApplicationForm = z.infer<typeof loanApplicationSchema>;
