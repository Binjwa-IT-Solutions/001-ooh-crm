'use client';

import { useEffect, useMemo, useState } from 'react';
import { Landmark, ShoppingCart, TrendingDown, TrendingUp } from 'lucide-react';

import { currentFyStart, fyName, fyRange, recentFys } from '@/modules/finance/financial-year';
import { dashboardApi } from '../api';
import type { OpsMoneyFigure, OpsSummary } from '../role-types';
import { LoadError, SectionTitle, Stat } from './dashboard-kit';

/**
 * Operations Manager → summary cards: total sales, total purchase and profit for a
 * month, a financial year (Apr–Mar) or custom dates. Billed amounts, whole company.
 * GST included by default (the GST amount is shown); untick to see amounts without GST.
 */

type Mode = 'month' | 'fy' | 'custom';

const pad = (n: number) => String(n).padStart(2, '0');
const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** "2026-12" → 1–31 Dec 2026. */
function monthRange(ym: string): { from: string; to: string } {
  const [y, m] = ym.split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  return { from: `${ym}-01`, to: `${ym}-${pad(last)}` };
}

const thisMonth = () => isoDay(new Date()).slice(0, 7);

const inr = (paise: number) => {
  const r = paise / 100;
  return `${r < 0 ? '−' : ''}₹${Math.abs(r).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
};

const fmtDay = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

export function OpsSummaryCards() {
  const [mode, setMode] = useState<Mode>('month');
  const [month, setMonth] = useState(thisMonth());
  const [fy, setFy] = useState(currentFyStart());
  const [customFrom, setCustomFrom] = useState(`${thisMonth()}-01`);
  const [customTo, setCustomTo] = useState(isoDay(new Date()));
  const [withGst, setWithGst] = useState(true);

  const [data, setData] = useState<OpsSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const range = useMemo(() => {
    if (mode === 'month') return monthRange(month);
    if (mode === 'fy') return fyRange(fy);
    return { from: customFrom, to: customTo };
  }, [mode, month, fy, customFrom, customTo]);

  const rangeError =
    mode === 'custom' && (!range.from || !range.to)
      ? 'Pick both dates'
      : range.from > range.to
      ? 'The From date is after the To date'
      : null;

  useEffect(() => {
    if (rangeError) return;
    let cancelled = false;
    dashboardApi
      .getOpsSummary(range.from, range.to)
      .then((res) => {
        if (cancelled) return;
        setData(res);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load the summary');
      });
    return () => {
      cancelled = true;
    };
  }, [range.from, range.to, rangeError, reloadTick]);

  // Showing the period asked for (a reply for an earlier pick is not shown as current).
  const current = data && data.from === range.from && data.to === range.to ? data : null;
  const loading = !current && !error && !rangeError;

  const amount = (f: OpsMoneyFigure) => (withGst ? f.withGst : f.withoutGst);
  const gstNote = (f: OpsMoneyFigure) =>
    withGst ? `Incl. GST ${inr(f.gst)}` : `Excl. GST (GST ${inr(f.gst)})`;

  const field =
    'h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-800 focus:border-[#6E1D1D] focus:outline-none';

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <SectionTitle>Sales, purchase &amp; profit</SectionTitle>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs font-semibold">
            {(
              [
                ['month', 'Month'],
                ['fy', 'Financial year'],
                ['custom', 'Custom'],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={`rounded-md px-2.5 py-1 transition-colors ${
                  mode === m ? 'bg-[#6E1D1D] text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {mode === 'month' && (
            <input
              type="month"
              value={month}
              max={thisMonth()}
              onChange={(e) => e.target.value && setMonth(e.target.value)}
              className={field}
              aria-label="Month"
            />
          )}
          {mode === 'fy' && (
            <select value={fy} onChange={(e) => setFy(Number(e.target.value))} className={field} aria-label="Financial year">
              {recentFys().map((y) => (
                <option key={y} value={y}>
                  {fyName(y)}
                </option>
              ))}
            </select>
          )}
          {mode === 'custom' && (
            <>
              <input type="date" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} className={field} aria-label="From" />
              <span className="text-xs text-slate-400">to</span>
              <input type="date" value={customTo} onChange={(e) => setCustomTo(e.target.value)} className={field} aria-label="To" />
            </>
          )}

          <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-slate-600">
            <input
              type="checkbox"
              checked={withGst}
              onChange={(e) => setWithGst(e.target.checked)}
              className="h-3.5 w-3.5 accent-[#6E1D1D]"
            />
            Include GST
          </label>
        </div>
      </div>

      <p className="text-[11px] text-slate-500">
        {rangeError
          ? rangeError
          : `${fmtDay(range.from)} – ${fmtDay(range.to)} · billed amounts (sales invoices and purchase invoices), whole company`}
      </p>

      {error && !rangeError ? (
        <LoadError message={error} onRetry={() => setReloadTick((t) => t + 1)} />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Stat
            icon={TrendingUp}
            tone="emerald"
            label="Total sales"
            value={current ? inr(amount(current.sales)) : loading ? '…' : '—'}
            hint={
              current
                ? `${current.sales.count} sales invoice${current.sales.count === 1 ? '' : 's'} · ${gstNote(current.sales)}`
                : undefined
            }
          />
          <Stat
            icon={ShoppingCart}
            tone="amber"
            label="Total purchase"
            value={current ? inr(amount(current.purchase)) : loading ? '…' : '—'}
            hint={
              current
                ? `${current.purchase.count} purchase invoice${current.purchase.count === 1 ? '' : 's'} · ${gstNote(current.purchase)}`
                : undefined
            }
          />
          <Stat
            icon={current && (withGst ? current.profit.withGst : current.profit.withoutGst) < 0 ? TrendingDown : Landmark}
            tone={current && (withGst ? current.profit.withGst : current.profit.withoutGst) < 0 ? 'rose' : 'brand'}
            label="Total profit"
            value={current ? inr(withGst ? current.profit.withGst : current.profit.withoutGst) : loading ? '…' : '—'}
            hint={current ? `Sales − Purchase · ${withGst ? 'GST included' : 'without GST'}` : undefined}
          />
        </div>
      )}
    </div>
  );
}
