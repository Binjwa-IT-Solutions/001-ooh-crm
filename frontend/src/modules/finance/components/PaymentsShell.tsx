'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ArrowDownToLine, ArrowUpFromLine, FileText } from 'lucide-react';

import { financeApi } from '../api';
import { expensesApi } from '../expenses';

type PaymentsTab = 'in' | 'out' | 'expenses';

/**
 * In-memory cache shared by the three Payments tabs. Each tab is its own page,
 * so switching tabs remounts everything; without this, counts and cards start
 * at 0 and jump when the data lands. With it, a revisit shows the last data
 * instantly and refreshes quietly in the background.
 */
const paymentsCache = new Map<string, unknown>();
export function readPaymentsCache<T>(key: string): T | undefined {
  return paymentsCache.get(key) as T | undefined;
}
export function writePaymentsCache<T>(key: string, value: T) {
  paymentsCache.set(key, value);
}

const TABS: Array<{ id: PaymentsTab; href: string; label: string; icon: typeof ArrowDownToLine }> = [
  { id: 'in', href: '/finance/payments-in', label: 'Client Payments', icon: ArrowDownToLine },
  { id: 'out', href: '/finance/payments-out', label: 'Vendor Payments', icon: ArrowUpFromLine },
  { id: 'expenses', href: '/finance/expenses', label: 'Expenses', icon: FileText },
];

/**
 * The Payments page — laid out like Invoices: title + action on top, then tabs
 * (Client Payments | Vendor Payments) with counts, then the tab's own content.
 */
export function PaymentsShell({
  active,
  actions,
  refreshKey,
  children,
}: {
  active: PaymentsTab;
  /** Buttons on the right of the title (Refresh, Record…). */
  actions?: ReactNode;
  /** Change it after recording a payment to refresh the tab counts. */
  refreshKey?: unknown;
  children: ReactNode;
}) {
  const [counts, setCounts] = useState<Record<PaymentsTab, number> | null>(
    () => readPaymentsCache<Record<PaymentsTab, number>>('counts') ?? null,
  );

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      financeApi.getPaymentsIn({ limit: 1 }).then((r) => r.total || 0).catch(() => 0),
      financeApi.getPaymentsOut({ limit: 1 }).then((r) => r.total || 0).catch(() => 0),
      expensesApi.list({ limit: 1 }).then((r) => r.total || 0).catch(() => 0),
    ]).then(([inCount, outCount, expenseCount]) => {
      const next = { in: inCount, out: outCount, expenses: expenseCount };
      writePaymentsCache('counts', next);
      if (!cancelled) setCounts(next);
    });
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-16">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Payments</h1>
          <p className="text-xs text-slate-500 mt-1">
            Money in from clients, money out to vendors, and company expenses, with reconciliation tracking.
          </p>
        </div>
        {actions && <div className="flex items-center gap-2.5">{actions}</div>}
      </div>

      <div className="flex border-b border-slate-200 overflow-x-auto">
        {TABS.map(({ id, href, label, icon: Icon }) => (
          <Link
            key={id}
            href={href}
            className={`flex items-center gap-2 px-6 py-3 text-xs font-bold transition-all border-b-2 -mb-px whitespace-nowrap ${
              active === id
                ? 'border-[#6E1D1D] text-[#6E1D1D] bg-[#F8E6E6]/40'
                : 'border-transparent text-slate-500 hover:text-slate-900 hover:bg-slate-50'
            }`}
          >
            <Icon className="h-4 w-4" />
            <span>{label}</span>
            {/* Always render the badge (placeholder while loading) so tabs never change width. */}
            {counts ? (
              <span
                className={`ml-1.5 min-w-7 text-center rounded-full px-2 py-0.5 text-[10px] tabular-nums ${
                  counts[id] > 0 ? 'bg-[#6E1D1D] text-white' : 'bg-slate-100 text-slate-500'
                }`}
              >
                {counts[id]}
              </span>
            ) : (
              <span className="ml-1.5 inline-block h-4.75 w-7 rounded-full bg-slate-100 animate-pulse" />
            )}
          </Link>
        ))}
      </div>

      {children}
    </div>
  );
}

/** Summary card in the Invoices page style. */
export function PaymentStatCard({
  label,
  value,
  hint,
  icon,
  tone = 'slate',
  loading = false,
}: {
  label: string;
  value: ReactNode;
  hint: string;
  icon: ReactNode;
  tone?: 'slate' | 'emerald' | 'amber';
  /** First load with nothing cached: show a fixed-size placeholder instead of 0. */
  loading?: boolean;
}) {
  const chip =
    tone === 'emerald'
      ? 'bg-emerald-100 text-emerald-700'
      : tone === 'amber'
        ? 'bg-amber-100 text-amber-700'
        : 'bg-slate-100 text-slate-700';
  const valueCls = tone === 'emerald' ? 'text-emerald-600' : tone === 'amber' ? 'text-amber-700' : 'text-slate-900';
  const hintCls = tone === 'emerald' ? 'text-emerald-600 font-medium' : tone === 'amber' ? 'text-amber-600 font-medium' : 'text-slate-400';
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-slate-500">{label}</span>
        <span className={`flex h-8 w-8 items-center justify-center rounded-lg ${chip}`}>{icon}</span>
      </div>
      <p className={`mt-2 text-xl leading-7 font-bold tabular-nums ${valueCls}`}>
        {loading ? <span className="inline-block h-6 w-28 align-middle rounded-md bg-slate-100 animate-pulse" /> : value}
      </p>
      <p className={`mt-1 text-[11px] ${hintCls}`}>{hint}</p>
    </div>
  );
}

/** The row shown in place of the entries: load failed, nothing matches, or nothing yet. */
export function TableMessageRow({
  cols,
  emptyText,
  error,
  onRetry,
  onClear,
}: {
  cols: number;
  /** Text when the list itself is empty. */
  emptyText: string;
  error?: string | null;
  onRetry?: () => void;
  /** Given when a search or filter is on: offers to clear it. */
  onClear?: () => void;
}) {
  const action = error ? onRetry : onClear;
  return (
    <tr>
      <td colSpan={cols} className="px-5 py-8 text-center text-slate-500">
        <p className={error ? 'text-red-700' : undefined}>
          {error || (onClear ? 'Nothing in the full list matches this search and filters.' : emptyText)}
        </p>
        {action && (
          <button type="button" onClick={action} className="mt-2 font-semibold text-[#6E1D1D] hover:underline">
            {error ? 'Try again' : 'Clear search and filters'}
          </button>
        )}
      </td>
    </tr>
  );
}

/** Placeholder rows shown while a tab loads for the first time, so the table doesn't jump. */
export function TableSkeletonRows({ cols, rows = 6 }: { cols: number; rows?: number }) {
  return (
    <>
      {Array.from({ length: rows }).map((_, r) => (
        <tr key={r}>
          {Array.from({ length: cols }).map((__, c) => (
            <td key={c} className="px-4 sm:px-5 py-3.5">
              <span className="block h-4 rounded bg-slate-100 animate-pulse" style={{ width: `${55 + ((r + c) % 4) * 12}%` }} />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}
