import { useQuery } from '@tanstack/react-query';
import { qaApi } from './api';
import type { Meta, Permission, PersonRef } from './qaTypes';

export const qaKeys = {
  me: ['qa', 'me'] as const,
  meta: ['qa', 'meta'] as const,
  all: ['qa'] as const,
};

/** Builds a query string, dropping empty values and joining arrays with commas. */
export function toQuery(params: Record<string, unknown>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue;
    if (Array.isArray(v)) {
      if (v.length) q.set(k, v.join(','));
    } else q.set(k, String(v));
  }
  const s = q.toString();
  return s ? `?${s}` : '';
}

export function useQaMe() {
  return useQuery({
    queryKey: qaKeys.me,
    queryFn: () => qaApi<{ user: PersonRef & { role: string }; permissions: Permission[] }>('/me'),
    staleTime: 60_000,
  });
}

/**
 * Permission check for hiding controls. Purely cosmetic: the API enforces every
 * permission again on each request.
 */
export function usePermissions() {
  const me = useQaMe();
  const perms = new Set(me.data?.permissions ?? []);
  return { can: (p: Permission) => perms.has(p), loading: me.isLoading };
}

export function useMeta() {
  return useQuery({
    queryKey: qaKeys.meta,
    queryFn: () => qaApi<Meta>('/meta'),
    staleTime: Infinity,
  });
}

export function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return '—';
  if (ms < 1000) return `${ms} ms`;
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(1)} s`;
  return `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`;
}
