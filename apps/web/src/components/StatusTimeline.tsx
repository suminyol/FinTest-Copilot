import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { formatDateTime } from '../lib/format';
import type { StatusHistoryEntry } from '../lib/types';
import { StatusBadge } from './ui';

export function StatusTimeline({ applicationId }: { applicationId: string }) {
  const { data, isLoading, error } = useQuery({
    queryKey: ['history', applicationId],
    queryFn: () => api<StatusHistoryEntry[]>(`/applications/${applicationId}/history`),
  });
  if (isLoading) return <p className="text-sm text-slate-500">Loading history…</p>;
  if (error) return <p className="text-sm text-rose-600">Could not load history.</p>;

  return (
    <ol className="relative space-y-4 border-l border-slate-200 pl-5" data-testid="status-timeline">
      {data!.map((entry, i) => (
        <li key={i} className="relative" data-testid="timeline-entry">
          <span className="absolute -left-[26px] top-1 h-3 w-3 rounded-full bg-indigo-600 ring-4 ring-white" />
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={entry.toStatus} />
            <span className="text-xs text-slate-500">{formatDateTime(entry.changedAt)}</span>
          </div>
          <p className="mt-1 text-sm text-slate-700">{entry.note}</p>
          <p className="text-xs text-slate-500">
            by {entry.changedBy.name} ({entry.changedBy.role === 'ADMIN' ? 'admin' : 'applicant'})
          </p>
        </li>
      ))}
    </ol>
  );
}
