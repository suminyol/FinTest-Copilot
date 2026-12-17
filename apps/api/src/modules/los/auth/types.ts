export const ROLES = ['APPLICANT', 'ADMIN', 'QA_ENGINEER', 'VIEWER'] as const;
export type Role = (typeof ROLES)[number];

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: Role;
}
