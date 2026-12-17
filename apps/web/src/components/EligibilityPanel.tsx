import { formatINR, RULE_LABELS } from '../lib/format';
import type { EligibilityResult } from '../lib/types';
import { EligibilityBadge } from './ui';

export function EligibilityPanel({ result }: { result: EligibilityResult }) {
  return (
    <div data-testid="eligibility-panel">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <EligibilityBadge status={result.status} />
        <span className="text-sm text-slate-600">
          Rate <strong data-testid="eligibility-rate">{result.annualInterestRate}% p.a.</strong> ·
          EMI <strong data-testid="eligibility-emi">{formatINR(result.emiAmount)}</strong> ·
          Debt-to-income <strong>{(result.debtToIncomeRatio * 100).toFixed(1)}%</strong>
        </span>
      </div>
      <ul className="divide-y divide-slate-100 rounded-lg ring-1 ring-slate-200">
        {result.checks.map((check) => (
          <li
            key={check.rule}
            className="flex items-start gap-3 px-3 py-2 text-sm"
            data-testid={`check-${check.rule}`}
            data-passed={check.passed}
          >
            <span
              aria-label={check.passed ? 'Passed' : 'Failed'}
              className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-bold ${check.passed ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}`}
            >
              {check.passed ? '✓' : '✕'}
            </span>
            <div>
              <p className="font-medium text-slate-800">{RULE_LABELS[check.rule] ?? check.rule}</p>
              <p className="text-slate-600">{check.message}</p>
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-slate-500">
        Evaluated on {result.evaluatedOn} using fixed, deterministic rules.
      </p>
    </div>
  );
}
