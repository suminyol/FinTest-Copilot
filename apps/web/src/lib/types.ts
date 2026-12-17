export type Role = 'APPLICANT' | 'ADMIN' | 'QA_ENGINEER' | 'VIEWER';
export const STAFF_ROLES: readonly Role[] = ['ADMIN', 'QA_ENGINEER', 'VIEWER'];
export type ApplicationStatus = 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'CLOSED';
export type EligibilityStatus = 'ELIGIBLE' | 'NOT_ELIGIBLE';

export interface User {
  id: string;
  email: string;
  fullName: string;
  role: Role;
}

export interface AuthResponse {
  user: User;
  token: string;
  expiresAt: string;
}

export interface EligibilityCheck {
  rule: 'AGE' | 'MIN_INCOME' | 'CREDIT_SCORE' | 'DEBT_TO_INCOME';
  passed: boolean;
  message: string;
}

export interface EligibilityResult {
  status: EligibilityStatus;
  annualInterestRate: number;
  emiAmount: number;
  debtToIncomeRatio: number;
  applicantAge: number;
  evaluatedOn: string;
  checks: EligibilityCheck[];
}

export interface Application {
  id: string;
  referenceNo: string;
  applicantId: string;
  applicantEmail: string;
  status: ApplicationStatus;
  applicant: {
    fullName: string;
    dateOfBirth: string;
    phone: string;
    addressLine: string;
    city: string;
    state: string;
    pincode: string;
  };
  financials: {
    employmentType: string;
    employerName: string;
    monthlyIncome: number;
    existingMonthlyEmi: number;
    creditScore: number;
  };
  loan: {
    purpose: string;
    amount: number;
    tenureMonths: number;
    annualInterestRate: number;
    emiAmount: number;
  };
  eligibility: EligibilityResult;
  decision: { note: string | null; decidedBy: string | null; decidedAt: string } | null;
  createdAt: string;
  updatedAt: string;
}

export interface StatusHistoryEntry {
  fromStatus: ApplicationStatus | null;
  toStatus: ApplicationStatus;
  note: string | null;
  changedAt: string;
  changedBy: { name: string; role: Role };
}

export interface ScheduleRow {
  installmentNo: number;
  dueDate: string;
  openingBalance: number;
  principal: number;
  interest: number;
  emiAmount: number;
  closingBalance: number;
  status: 'DUE' | 'PAID';
  paidAt: string | null;
}

export interface RepaymentTransaction {
  id: string;
  transactionRef: string;
  installmentNo: number;
  amount: number;
  paidAt: string;
  simulated: true;
}

export interface Repayments {
  applicationId: string;
  status: ApplicationStatus;
  summary: {
    installments: number;
    paidInstallments: number;
    totalPayable: number;
    totalPaid: number;
    outstanding: number;
    nextDue: { installmentNo: number; dueDate: string; amount: number } | null;
  };
  schedule: ScheduleRow[];
  transactions: RepaymentTransaction[];
}

export interface PaymentOutcome {
  transaction: RepaymentTransaction;
  replayed: boolean;
  loanClosed: boolean;
}

export interface AdminStats {
  totalApplications: number;
  byStatus: Record<ApplicationStatus, number>;
  pendingReview: { eligible: number; notEligible: number };
  sanctionedAmount: number;
}
