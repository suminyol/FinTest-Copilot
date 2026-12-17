import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react';
import { ApiError } from '../../lib/api';
import { humanize } from '../../lib/format';
import { Alert, Button, EmptyState, PageLoader } from '../ui';

export const cx = (...classes: Array<string | false | null | undefined>) =>
  classes.filter(Boolean).join(' ');

// ---------- Badges ----------

const TONES = {
  green: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  red: 'bg-rose-50 text-rose-700 ring-rose-200',
  amber: 'bg-amber-50 text-amber-800 ring-amber-200',
  blue: 'bg-sky-50 text-sky-800 ring-sky-200',
  indigo: 'bg-indigo-50 text-indigo-800 ring-indigo-200',
  slate: 'bg-slate-100 text-slate-700 ring-slate-300',
  violet: 'bg-violet-50 text-violet-800 ring-violet-200',
  orange: 'bg-orange-50 text-orange-800 ring-orange-200',
} as const;
type Tone = keyof typeof TONES;

const STATUS_TONE: Record<string, Tone> = {
  // test cases
  DRAFT: 'amber',
  APPROVED: 'green',
  REJECTED: 'red',
  ARCHIVED: 'slate',
  // executions / runs
  PENDING: 'slate',
  RUNNING: 'blue',
  PASSED: 'green',
  FAILED: 'red',
  SKIPPED: 'slate',
  BLOCKED: 'orange',
  COMPLETED: 'green',
  ERROR: 'red',
  // defects
  NEW: 'violet',
  ASSIGNED: 'indigo',
  OPEN: 'blue',
  IN_PROGRESS: 'blue',
  FIXED: 'green',
  RETEST: 'amber',
  CLOSED: 'slate',
  REOPENED: 'red',
  // AI
  SUCCEEDED: 'green',
  INSUFFICIENT_REQUIREMENTS: 'amber',
};

const LEVEL_TONE: Record<string, Tone> = {
  CRITICAL: 'red',
  HIGH: 'orange',
  MEDIUM: 'amber',
  LOW: 'slate',
};

export function Badge({
  tone = 'slate',
  children,
  ...rest
}: {
  tone?: Tone;
  children: ReactNode;
  'data-testid'?: string;
  'data-status'?: string;
}) {
  return (
    <span
      className={cx(
        'inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset',
        TONES[tone],
      )}
      {...rest}
    >
      {children}
    </span>
  );
}

export function QaStatusBadge({ status, testId }: { status: string; testId?: string }) {
  return (
    <Badge tone={STATUS_TONE[status] ?? 'slate'} data-testid={testId} data-status={status}>
      {humanize(status)}
    </Badge>
  );
}

export function LevelBadge({ level, label }: { level: string; label?: string }) {
  return (
    <Badge tone={LEVEL_TONE[level] ?? 'slate'}>
      {label ? `${label}: ` : ''}
      {humanize(level)}
    </Badge>
  );
}

export function AutomationBadge({
  automated,
  scenarioKey,
}: {
  automated: boolean;
  scenarioKey: string | null;
}) {
  return automated ? (
    <Badge tone="indigo" data-testid="automation-badge" data-status="AUTOMATED">
      Automated{scenarioKey ? ` · ${scenarioKey}` : ''}
    </Badge>
  ) : (
    <Badge tone="slate" data-testid="automation-badge" data-status="MANUAL_ONLY">
      Manual only
    </Badge>
  );
}

// ---------- Query states ----------

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return 'Something went wrong';
}

/** Renders the loading / error / empty state of a query, or its content. */
export function QueryState<T>({
  query,
  empty,
  isEmpty,
  children,
}: {
  query: {
    isLoading: boolean;
    isError: boolean;
    error: unknown;
    data: T | undefined;
    refetch: () => unknown;
  };
  empty?: ReactNode;
  isEmpty?: (data: T) => boolean;
  children: (data: T) => ReactNode;
}) {
  if (query.isLoading) return <PageLoader />;
  if (query.isError || query.data === undefined)
    return (
      <Alert tone="error" data-testid="query-error">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span>{errorMessage(query.error)}</span>
          <Button variant="secondary" onClick={() => query.refetch()}>
            Retry
          </Button>
        </div>
      </Alert>
    );
  if (isEmpty?.(query.data)) return <>{empty ?? <EmptyState title="Nothing here yet" />}</>;
  return <>{children(query.data)}</>;
}

// ---------- Toasts ----------

interface Toast {
  id: number;
  tone: 'success' | 'error' | 'info';
  message: string;
}
const ToastContext = createContext<(tone: Toast['tone'], message: string) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const next = useRef(1);
  const push = useCallback((tone: Toast['tone'], message: string) => {
    const id = next.current++;
    setToasts((t) => [...t, { id, tone, message }]);
    setTimeout(
      () => setToasts((t) => t.filter((x) => x.id !== id)),
      tone === 'error' ? 8000 : 4000,
    );
  }, []);
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div
        className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2"
        aria-live="polite"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            data-testid={`toast-${t.tone}`}
            className={cx(
              'pointer-events-auto rounded-lg px-4 py-3 text-sm shadow-lg ring-1',
              t.tone === 'success' && 'bg-emerald-600 text-white ring-emerald-700',
              t.tone === 'error' && 'bg-rose-600 text-white ring-rose-700',
              t.tone === 'info' && 'bg-slate-800 text-white ring-slate-900',
            )}
          >
            {t.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const push = useContext(ToastContext);
  return {
    success: (m: string) => push('success', m),
    error: (e: unknown) => push('error', errorMessage(e)),
    info: (m: string) => push('info', m),
  };
}

// ---------- Modal ----------

export function Modal({
  title,
  open,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-4 sm:p-8"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cx(
          'w-full rounded-xl bg-white p-5 shadow-xl sm:p-6',
          wide ? 'max-w-3xl' : 'max-w-lg',
        )}
      >
        <div className="mb-4 flex items-start justify-between gap-4">
          <h2 className="text-base font-semibold text-slate-900">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded p-1 text-slate-500 hover:bg-slate-100"
          >
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

// ---------- Form controls ----------

const controlClass =
  'block w-full rounded-lg border-0 px-3 py-2 text-sm text-slate-900 shadow-sm ring-1 ring-inset ring-slate-300 placeholder:text-slate-400 focus:ring-2 focus:ring-inset focus:ring-indigo-600';

export function TextArea({
  label,
  name,
  error,
  hint,
  ...props
}: { label: string; name: string; error?: string; hint?: string } & ComponentProps<'textarea'>) {
  return (
    <div>
      <label htmlFor={name} className="block text-sm font-medium text-slate-700">
        {label}
      </label>
      <textarea
        id={name}
        name={name}
        rows={3}
        aria-invalid={error ? true : undefined}
        data-testid={`input-${name}`}
        className={cx('mt-1', controlClass, error && 'ring-rose-400')}
        {...props}
      />
      {error ? (
        <p className="mt-1 text-xs text-rose-600" data-testid={`error-${name}`}>
          {error}
        </p>
      ) : hint ? (
        <p className="mt-1 text-xs text-slate-500">{hint}</p>
      ) : null}
    </div>
  );
}

/** Compact select used in filter bars. An empty value means "any". */
export function FilterSelect({
  label,
  value,
  onChange,
  options,
  name,
  anyLabel = 'Any',
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: readonly string[] | readonly { value: string; label: string }[];
  name: string;
  anyLabel?: string;
}) {
  return (
    <label className="flex min-w-32 flex-col text-xs font-medium text-slate-600">
      {label}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        data-testid={`filter-${name}`}
        className={cx('mt-1', controlClass, 'py-1.5')}
      >
        <option value="">{anyLabel}</option>
        {options.map((o) => {
          const opt = typeof o === 'string' ? { value: o, label: humanize(o) } : o;
          return (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          );
        })}
      </select>
    </label>
  );
}

export function FilterInput({
  label,
  name,
  ...props
}: { label: string; name: string } & ComponentProps<'input'>) {
  return (
    <label className="flex min-w-32 flex-col text-xs font-medium text-slate-600">
      {label}
      <input
        data-testid={`filter-${name}`}
        className={cx('mt-1', controlClass, 'py-1.5')}
        {...props}
      />
    </label>
  );
}

export function FilterBar({ children }: { children: ReactNode }) {
  return (
    <div
      className="mb-4 flex flex-wrap items-end gap-3 rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200"
      data-testid="filter-bar"
    >
      {children}
    </div>
  );
}

export function Pagination({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (p: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="mt-4 flex items-center justify-between text-sm text-slate-600">
      <span data-testid="pagination-total">
        {total} result{total === 1 ? '' : 's'}
      </span>
      {pages > 1 && (
        <div className="flex items-center gap-2">
          <Button variant="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>
            Previous
          </Button>
          <span>
            Page {page} of {pages}
          </span>
          <Button variant="secondary" disabled={page >= pages} onClick={() => onPage(page + 1)}>
            Next
          </Button>
        </div>
      )}
    </div>
  );
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold text-slate-900 sm:text-2xl">{title}</h1>
        {description && <p className="mt-1 text-sm text-slate-600">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

/** Simple responsive table wrapper. */
export function Table({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <div className="overflow-x-auto rounded-xl bg-white shadow-sm ring-1 ring-slate-200">
      <table className="min-w-full divide-y divide-slate-200 text-sm" data-testid={testId}>
        {children}
      </table>
    </div>
  );
}
export const th =
  'px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-slate-500';
export const td = 'px-3 py-2 align-top text-slate-700';

export function Pre({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <pre
      data-testid={testId}
      className="max-h-96 overflow-auto rounded-lg bg-slate-900 p-3 text-xs whitespace-pre-wrap text-slate-100"
    >
      {children}
    </pre>
  );
}
