import type pg from 'pg';

/**
 * Controlled application bugs for regression-testing demos (Workflow 5).
 * Each flag, when switched on by an admin, makes the loan API misbehave in
 * one specific, documented way so an automated test can detect it. They only
 * work when ALLOW_FAULT_INJECTION=true, which the config refuses in production.
 */
export const FAULT_FLAGS = {
  ELIGIBILITY_CREDIT_SCORE_OFF_BY_ONE: {
    title: 'Credit score boundary off by one',
    description: 'A credit score of 649 is treated as meeting the 650 minimum.',
    detectedBy: ['LOAN-ELIG-002'],
  },
  MISSING_OWNERSHIP_CHECK: {
    title: 'Missing ownership check',
    description: "Applicants can read other applicants' loan applications.",
    detectedBy: ['RBAC-API-003', 'RBAC-UI-001'],
  },
  REPAYMENT_IDEMPOTENCY_DISABLED: {
    title: 'Repayment idempotency disabled',
    description: 'A repeated repayment request is not replayed; it fails with a conflict instead.',
    detectedBy: ['REPAY-API-001'],
  },
} as const;

export type FaultFlag = keyof typeof FAULT_FLAGS;
export const FAULT_FLAG_NAMES = Object.keys(FAULT_FLAGS) as FaultFlag[];
export const FAULT_SETTING_KEY = 'fault_flags';

export interface FaultService {
  readonly allowed: boolean;
  isActive(flag: FaultFlag): Promise<boolean>;
  active(): Promise<FaultFlag[]>;
  /** Drop the cache, e.g. right after an admin changes the flags. */
  invalidate(): void;
}

export const noFaults: FaultService = {
  allowed: false,
  isActive: async () => false,
  active: async () => [],
  invalidate: () => {},
};

export function createFaultService(pool: pg.Pool, allowed: boolean, cacheMs = 1000): FaultService {
  if (!allowed) return noFaults;
  let cache: { at: number; flags: FaultFlag[] } | null = null;

  async function load(): Promise<FaultFlag[]> {
    if (cache && Date.now() - cache.at < cacheMs) return cache.flags;
    try {
      const { rows } = await pool.query<{ value: unknown }>(
        'SELECT value FROM qa.settings WHERE key = $1',
        [FAULT_SETTING_KEY],
      );
      const raw = rows[0]?.value;
      const flags = Array.isArray(raw)
        ? raw.filter((f): f is FaultFlag => FAULT_FLAG_NAMES.includes(f as FaultFlag))
        : [];
      cache = { at: Date.now(), flags };
      return flags;
    } catch {
      return [];
    }
  }

  return {
    allowed: true,
    isActive: async (flag) => (await load()).includes(flag),
    active: load,
    invalidate: () => {
      cache = null;
    },
  };
}
