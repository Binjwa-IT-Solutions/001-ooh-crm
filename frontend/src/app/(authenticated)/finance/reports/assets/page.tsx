'use client';

import { useEffect, useMemo, useState } from 'react';
import { Download, RefreshCw, Search } from 'lucide-react';

import { RequireAuth } from '@/shared/auth/require-auth';
import { downloadXlsx, type XlsxSheet } from '@/shared/xlsx';
import {
  EXPENSE_CATEGORIES,
  EXPENSE_METHODS,
  expenseCategoryLabel,
  expensesApi,
  isPresetCategory,
  type Expense,
} from '@/modules/finance/expenses';
import { currentFyStart, fyRange } from '@/modules/finance/financial-year';
import { ReportsTabs } from '@/modules/finance/components/reports/ReportsTabs';
import { GstTable, SummaryStrip, dmy, tableRows, toCells, type GstColumn } from '@/modules/finance/components/reports/gst-report';
import { LedgerPeriod, iconBtn, money, rangeLabel, toolBtn } from '@/modules/finance/components/reports/ledger';
import type { LedgerRange } from '@/modules/finance/api';

/** Paise → rupees for the report tables. */
const rs = (paise: number) => paise / 100;
const methodLabel = (m: string) => EXPENSE_METHODS.find((x) => x.value === m)?.label ?? m;
const dateOf = (iso: string | null) => (iso ? dmy(iso.slice(0, 10)) : '');

/** One list drives both the on-screen table and the Excel sheet. */
const COLUMNS: GstColumn<Expense>[] = [
  { label: 'Payment Date', value: (e) => dateOf(e.paidAt), width: 13 },
  { label: 'Expense', value: (e) => e.title, width: 38 },
  { label: 'Category', value: (e) => expenseCategoryLabel(e.category), width: 24 },
  { label: 'Paid To', value: (e) => e.paidTo || '', width: 26 },
  { label: 'Vendor GSTIN', value: (e) => e.vendorGstin || '', width: 18 },
  { label: 'Bill No.', value: (e) => e.billNumber || '', width: 14 },
  { label: 'Bill Date', value: (e) => dateOf(e.billDate), width: 12 },
  { label: 'Items', value: (e) => e.items.length, num: true, width: 7 },
  { label: 'Taxable Value', value: (e) => rs(e.subtotal), money: true, width: 15 },
  { label: 'GST', value: (e) => rs(e.taxAmount), money: true, width: 13 },
  { label: 'Other Charges', value: (e) => rs(e.otherCharges), money: true, width: 14 },
  { label: 'Discount', value: (e) => rs(e.discount), money: true, width: 13 },
  { label: 'Total Amount', value: (e) => rs(e.amount), money: true, width: 15 },
  { label: 'Method', value: (e) => methodLabel(e.method), width: 22 },
  { label: 'Reference', value: (e) => e.transactionId || '', width: 20 },
  { label: 'Asset', value: (e) => (e.isAsset ? 'Yes' : 'No'), width: 8 },
  { label: 'Status', value: (e) => (e.reconciled ? 'Reconciled' : 'Pending Audit'), width: 14 },
  { label: 'Recorded By', value: (e) => e.recordedByName || '', width: 18 },
  { label: 'Notes', value: (e) => e.notes || '', width: 36 },
];

function totalsRow(rows: Expense[]) {
  const sum = (f: (e: Expense) => number) => rs(rows.reduce((s, e) => s + f(e), 0));
  return COLUMNS.map((c) => {
    switch (c.label) {
      case 'Payment Date':
        return 'Total';
      case 'Taxable Value':
        return sum((e) => e.subtotal);
      case 'GST':
        return sum((e) => e.taxAmount);
      case 'Other Charges':
        return sum((e) => e.otherCharges);
      case 'Discount':
        return sum((e) => e.discount);
      case 'Total Amount':
        return sum((e) => e.amount);
      default:
        return null;
    }
  });
}

/** Every expense paid in the period, newest first (the API returns up to 200 a page). */
async function loadAllExpenses(range: LedgerRange): Promise<Expense[]> {
  const out: Expense[] = [];
  for (let page = 1; page <= 100; page++) {
    const res = await expensesApi.list({
      page,
      limit: 200,
      fromDate: range.from ? `${range.from}T00:00:00.000Z` : undefined,
      toDate: range.to ? `${range.to}T23:59:59.999Z` : undefined,
    });
    out.push(...res.expenses);
    if (page >= res.totalPages) break;
  }
  return out;
}

// The global select style (globals.css) sets its own padding / font, so these override it (same as Tax).
const selectCls = 'h-9! box-border py-0! pl-3! pr-8! text-xs! leading-none! border-gray-200! w-auto!';

/**
 * Reports → Assets: every expense recorded under Payments → Expenses, with the same
 * period (financial year / custom dates), category filter and Excel export as the
 * other reports.
 */
export default function AssetsReportPage() {
  // Default: the current financial year.
  const [range, setRange] = useState<LedgerRange>(() => fyRange(currentFyStart()));
  const [category, setCategory] = useState('all');
  const [method, setMethod] = useState('all');
  const [status, setStatus] = useState<'all' | 'reconciled' | 'pending'>('all');
  const [kind, setKind] = useState<'all' | 'asset'>('all');
  const [search, setSearch] = useState('');

  const [data, setData] = useState<Expense[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadedKey, setLoadedKey] = useState('');
  const [reloadTick, setReloadTick] = useState(0);
  const badRange = Boolean(range.from && range.to && range.from > range.to);
  const wantedKey = `${range.from ?? ''}|${range.to ?? ''}|${reloadTick}`;
  const loading = !badRange && loadedKey !== wantedKey;

  useEffect(() => {
    if (badRange) return;
    let cancelled = false;
    const key = `${range.from ?? ''}|${range.to ?? ''}|${reloadTick}`;
    loadAllExpenses(range)
      .then((rows) => {
        if (cancelled) return;
        setData(rows);
        setError(null);
      })
      .catch((e: unknown) => !cancelled && setError(e instanceof Error ? e.message : 'Could not load the expenses'))
      .finally(() => !cancelled && setLoadedKey(key));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range.from, range.to, reloadTick, badRange]);

  // Categories typed in by hand on saved expenses are offered too.
  const customCategories = useMemo(
    () => [...new Set((data ?? []).map((e) => e.category).filter((c) => !isPresetCategory(c)))].sort((a, b) => a.localeCompare(b)),
    [data],
  );

  const q = search.trim().toLowerCase();
  const rows = useMemo(
    () =>
      (data ?? []).filter((e) => {
        if (category !== 'all' && e.category !== category) return false;
        if (method !== 'all' && e.method !== method) return false;
        if (status !== 'all' && e.reconciled !== (status === 'reconciled')) return false;
        if (kind === 'asset' && !e.isAsset) return false;
        if (!q) return true;
        return [e.title, e.paidTo, e.billNumber, e.transactionId, e.notes, e.vendorGstin, expenseCategoryLabel(e.category)]
          .join(' ')
          .toLowerCase()
          .includes(q);
      }),
    [data, category, method, status, kind, q],
  );

  const narrowed = category !== 'all' || method !== 'all' || status !== 'all' || kind !== 'all' || q !== '';
  const total = rows.reduce((s, e) => s + e.amount, 0);
  const assetRows = rows.filter((e) => e.isAsset);
  const totals = totalsRow(rows);

  const handleExport = () => {
    const filters = [
      category !== 'all' ? `Category: ${expenseCategoryLabel(category)}` : null,
      method !== 'all' ? `Method: ${methodLabel(method)}` : null,
      status !== 'all' ? `Status: ${status === 'reconciled' ? 'Reconciled' : 'Pending Audit'}` : null,
      kind === 'asset' ? 'Marked as asset only' : null,
      q ? `Search: ${search.trim()}` : null,
    ].filter(Boolean);
    const sheet: XlsxSheet = {
      name: 'Assets',
      widths: COLUMNS.map((c) => c.width ?? 12),
      rows: [
        [{ v: 'Expenses / Assets', s: 'title' }],
        [{ v: `Period: ${rangeLabel(range)} (by payment date)${filters.length ? ` · ${filters.join(' · ')}` : ''}`, s: 'muted' }],
        ...tableRows(COLUMNS, rows),
        toCells(COLUMNS, totals, true),
      ],
    };
    downloadXlsx(`assets_${range.from ?? 'start'}_to_${range.to ?? 'today'}`, [sheet]);
  };

  return (
    <RequireAuth permission="finance.view_reports">
      <div className="p-6 max-w-7xl mx-auto space-y-5">
        <div>
          <h1 className="text-2xl font-black text-gray-900 tracking-tight">Reports</h1>
          <p className="text-xs text-gray-500 mt-1">Tax returns and ledgers from the invoices in the CRM, ready to export to Excel.</p>
        </div>

        <ReportsTabs />

        {/* Left: filters. Right: the period on line 1, quick picks + refresh / export on line 2. */}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <select value={category} onChange={(e) => setCategory(e.target.value)} className={selectCls} title="Category">
              <option value="all">All Categories</option>
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
              {customCategories.map((c) => (
                <option key={`custom-${c}`} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select value={method} onChange={(e) => setMethod(e.target.value)} className={selectCls} title="Payment method">
              <option value="all">All Methods</option>
              {EXPENSE_METHODS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
            <select value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className={selectCls} title="Status">
              <option value="all">All Statuses</option>
              <option value="reconciled">Reconciled</option>
              <option value="pending">Pending Audit</option>
            </select>
            <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} className={selectCls} title="Type">
              <option value="all">All entries</option>
              <option value="asset">Marked as asset</option>
            </select>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search item, paid to, bill…"
                maxLength={100}
                className="h-9 box-border w-52 rounded-lg border border-gray-200 bg-white pl-8 pr-2.5 text-xs text-gray-900 outline-none focus:border-[#8B2424]"
              />
            </div>
          </div>

          {/* Never squeezed: the period stays on 2 lines, the filters wrap instead. */}
          <div className="lg:shrink-0">
          <LedgerPeriod
            range={range}
            onChange={setRange}
            trailing={
              <>
                <button type="button" onClick={() => setReloadTick((t) => t + 1)} disabled={loading} className={iconBtn} title="Refresh">
                  <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={handleExport}
                  disabled={!data || loading}
                  className={toolBtn}
                  title="Download this table as an Excel file"
                >
                  <Download className="w-4 h-4 text-emerald-600" />
                  Export Excel
                </button>
              </>
            }
          />
          </div>
        </div>

        {badRange && (
          <div className="p-3 bg-amber-50 border border-amber-200 text-amber-800 rounded-xl text-xs font-medium">
            Pick a From date on or before the To date.
          </div>
        )}
        {error && <div className="p-3 bg-red-50 border border-red-200 text-red-800 rounded-xl text-xs font-medium">{error}</div>}

        <SummaryStrip
          items={[
            { label: 'Entries', value: String(rows.length) },
            { label: 'Total Spent', value: `₹${money(rs(total))}` },
            { label: 'Taxable Value', value: `₹${money(rs(rows.reduce((s, e) => s + e.subtotal, 0)))}` },
            { label: 'GST Paid', value: `₹${money(rs(rows.reduce((s, e) => s + e.taxAmount, 0)))}` },
            { label: 'Marked as Asset', value: `${assetRows.length} · ₹${money(rs(assetRows.reduce((s, e) => s + e.amount, 0)))}` },
          ]}
        />

        <GstTable
          columns={COLUMNS}
          rows={rows}
          totals={totals}
          rowKey={(e) => e.id}
          empty={loading ? 'Loading…' : narrowed ? 'No expense matches these filters.' : `No expenses recorded — ${rangeLabel(range)}.`}
        />

        <p className="text-[11px] text-gray-400">
          {rangeLabel(range)}. Every expense recorded under Payments → Expenses, by payment date. Amounts include GST, other
          charges and discount, as saved on the bill.
        </p>
      </div>
    </RequireAuth>
  );
}
