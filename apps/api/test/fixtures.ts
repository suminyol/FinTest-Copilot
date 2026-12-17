/** A valid, eligible loan application (fictional applicant). */
export const validApplication = {
  fullName: 'Asha Verma',
  dateOfBirth: '1992-03-14',
  phone: '9876500011',
  addressLine: '12 Lotus Residency, MG Road',
  city: 'Pune',
  state: 'Maharashtra',
  pincode: '411001',
  employmentType: 'SALARIED',
  employerName: 'Northwind Analytics Pvt Ltd',
  monthlyIncome: 85_000,
  existingMonthlyEmi: 4_500,
  creditScore: 772,
  loanPurpose: 'HOME_RENOVATION',
  loanAmount: 300_000,
  tenureMonths: 36,
};

/** Valid input that fails the credit score rule. */
export const ineligibleApplication = { ...validApplication, creditScore: 610 };
