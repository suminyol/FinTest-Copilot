import { formatDate, formatINR, humanize } from '../lib/format';
import type { Application } from '../lib/types';
import { Card, DescriptionList } from './ui';

export function ApplicationSummary({ application: a }: { application: Application }) {
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card title="Loan request" data-testid="loan-card">
        <DescriptionList
          items={[
            ['Amount', <span data-testid="detail-amount">{formatINR(a.loan.amount)}</span>],
            ['Tenure', <span data-testid="detail-tenure">{a.loan.tenureMonths} months</span>],
            ['Purpose', humanize(a.loan.purpose)],
            ['Interest rate', `${a.loan.annualInterestRate}% p.a.`],
            ['Monthly EMI', <span data-testid="detail-emi">{formatINR(a.loan.emiAmount)}</span>],
            ['Submitted', formatDate(a.createdAt)],
          ]}
        />
      </Card>
      <Card title="Financial details">
        <DescriptionList
          items={[
            ['Employment', humanize(a.financials.employmentType)],
            ['Employer / business', a.financials.employerName],
            ['Monthly income', formatINR(a.financials.monthlyIncome)],
            ['Existing monthly EMIs', formatINR(a.financials.existingMonthlyEmi)],
            ['Credit score (simulated)', a.financials.creditScore],
          ]}
        />
      </Card>
      <Card title="Applicant" className="lg:col-span-2">
        <DescriptionList
          items={[
            ['Name', a.applicant.fullName],
            ['Email', a.applicantEmail],
            ['Date of birth', formatDate(a.applicant.dateOfBirth)],
            ['Mobile', a.applicant.phone],
            [
              'Address',
              `${a.applicant.addressLine}, ${a.applicant.city}, ${a.applicant.state} ${a.applicant.pincode}`,
            ],
          ]}
        />
      </Card>
    </div>
  );
}
