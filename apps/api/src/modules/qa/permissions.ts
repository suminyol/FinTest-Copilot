import type { RequestHandler } from 'express';
import { AppError } from '../../lib/errors.js';
import type { Role } from '../los/auth/types.js';

/**
 * Role -> permission matrix for the QA platform. Every QA route checks one of
 * these on the server; hiding buttons in the UI is only a convenience.
 * APPLICANT has no QA permissions at all.
 */
export const PERMISSIONS = {
  'qa:read': ['ADMIN', 'QA_ENGINEER', 'VIEWER'],
  'testcases:read-drafts': ['ADMIN', 'QA_ENGINEER'],
  'testcases:write': ['ADMIN', 'QA_ENGINEER'],
  'testcases:review': ['ADMIN'],
  'executions:run': ['ADMIN', 'QA_ENGINEER'],
  'defects:write': ['ADMIN', 'QA_ENGINEER'],
  'ai:use': ['ADMIN', 'QA_ENGINEER'],
  'reports:read': ['ADMIN', 'QA_ENGINEER', 'VIEWER'],
  'settings:manage': ['ADMIN'],
  'users:manage': ['ADMIN'],
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: Role, permission: Permission): boolean {
  return (PERMISSIONS[permission] as readonly Role[]).includes(role);
}

export function permissionsFor(role: Role): Permission[] {
  return (Object.keys(PERMISSIONS) as Permission[]).filter((p) => can(role, p));
}

export function requirePermission(permission: Permission): RequestHandler {
  return (req, _res, next) => {
    if (!req.user || !can(req.user.role, permission)) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to perform this action');
    }
    next();
  };
}
