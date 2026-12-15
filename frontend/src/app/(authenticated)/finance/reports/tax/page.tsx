'use client';

import { useEffect, useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';

import { RequireAuth } from '@/shared/auth/require-auth';
import { downloadXlsx, type XlsxSheet } from '@/shared/xlsx';
import { reportsApi, type PurchaseGstReport, type SalesGstReport } from '@/modules/finance/api';
import { ReportsTabs } from '@/modules/finance/components/reports/ReportsTabs';
import { currentFyStart, fyLongName, fyName, fyRange, recentFys } from '@/modules/finance/financial-year';
import {
  B2B_COLUMNS,
  B2CS_COLUMNS,
  GSTR1_COLUMNS,
  GSTR2_COLUMNS,
  GstTable,
  SummaryStrip,
  b2bSheet,
  b2csSheet,
  formatRupees,
  gstr1Sheet,
  gstr1Totals,
  gstr2Sheet,
  gstr2Totals,
} from '@/modules/finance/components/reports/gst-report';

type Section = 'sales' | 'purchase';
type SalesTab = 'gstr1' | 'b2b' | 'b2cs';

const SALES_TABS: Array<{ key: SalesTab; label: string; hint: string }> = [
  { key: 'gstr1', label: 'GSTR-1', hint: 'Every sales invoice in the period' },
  { key: 'b2b', label: 'B2B', hint: 'Sales to parties with a GST number' },
  { key: 'b2cs', label: 'B2CS', hint: 'Sales to parties without a GST number, by state and rate' },
];

const pad = (n: number) => String(n).padStart(2, '0');

/** "2026-11" → first and last day of that month. */
function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${pad(last)}` };
}

/** This month (0) or an earlier one (-1 = last month) as "YYYY-MM". */
function monthAgo(offset: number): string {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() + offset);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

type PeriodMode = 'month' | 'fy' | 'custom';

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Month → "Dec 2026"; FY → "FY 2026-27 (01/04/2026 – 31/03/2027)"; custom → "01/12/2026 – 15/12/2026". */
function periodLabel(p: { from: string; to: string }, mode: PeriodMode): string {
  const dmy = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;
  if (mode === 'month') return `${MONTH_NAMES[Number(p.from.slice(5, 7)) - 1]} ${p.from.slice(0, 4)}`;
  if (mode === 'fy') return `${fyName(Number(p.from.slice(0, 4)))} (${dmy(p.from)} – ${dmy(p.to)})`;
  return `${dmy(p.from)} – ${dmy(p.to)}`;
}

/* Every control in the toolbar is the same height (h-9 = 36px). */
const segWrap = 'h-9 box-border bg-gray-100 p-1 rounded-lg flex items-stretch gap-1 border border-gray-200 w-fit';
const segBtn = (active: boolean) =>
  `px-3 text-xs font-semibold rounded-md transition-all ${
    active ? 'bg-white text-gray-900 shadow-xs' : 'text-gray-600 hover:text-gray-900'
  }`;
const fieldCls =
  'h-9 box-border rounded-lg border border-gray-200 bg-white px-2.5 text-xs text-gray-900 outline-none focus:border-[#8B2424]';
// The global select style (globals.css) sets its own padding / font, so these override it.
const selectCls = 'h-9! box-border py-0! pl-3! pr-8! text-xs! leading-none! border-gray-200!';
const quickBtn = (active: boolean) =>
  `h-9 px-3 rounded-lg text-xs font-semibold transition-colors ${
    active ? 'bg-[#8B2424] text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
  }`;
const toolBtn =
  'h-9 box-border px-3.5 text-xs font-semibold bg-white hover:bg-gray-50 text-gray-700 border border-gray-200 rounded-lg shadow-xs transition-colors flex items-center gap-1.5 disabled:opacity-50';

export default function TaxReportsPage() {
  const [section, setSection] = useState<Section>('sales');
  const [salesTab, setSalesTab] = useState<SalesTab>('gstr1');

  // Period: a month (default this month), a financial year (1 Apr – 31 Mar), or a custom From–To range.
  const [mode, setMode] = useState<PeriodMode>('month');
  const [month, setMonth] = useState(() => monthAgo(0));
  const [fy, setFy] = useState(currentFyStart);
  const [from, setFrom] = useState(() => monthRange(monthAgo(0)).from);
  const [to, setTo] = useState(() => monthRange(monthAgo(0)).to);
  const period = mode === 'custom' ? { from, to } : mode === 'fy' ? fyRange(fy) : monthRange(month);
  const validPeriod = Boolean(period.from && period.to && period.from <= period.to);
  const shownPeriod = validPeriod ? periodLabel(period, mode) : '';
  // The FY dropdown: this FY and the five before it.
  const fyOptions = recentFys();

  /** Switching to Custom starts from the period on screen. */
  const changeMode = (next: PeriodMode) => {
    if (next === 'custom') {
      setFrom(period.from);
      setTo(period.to);
    }
    setMode(next);
  };

  const [sales, setSales] = useState<SalesGstReport | null>(null);
  const [purchase, setPurchase] = useState<PurchaseGstReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Which request the shown data belongs to; loading = the wanted one isn't in yet.
  const [loadedKey, setLoadedKey] = useState('');
  const [reloadTick, setReloadTick] = useState(0);
  const wantedKey = `${section}|${period.from}|${period.to}|${reloadTick}`;
  const loading = validPeriod && loadedKey !== wantedKey;

  useEffect(() => {
    if (!validPeriod) return;
    let cancelled = false;
    const key = `${section}|${period.from}|${period.to}|${reloadTick}`;
    const request =
      section === 'sales'
        ? reportsApi.gstSales(period.from, period.to).then((r) => !cancelled && setSales(r))
        : reportsApi.gstPurchase(period.from, period.to).then((r) => !cancelled && setPurchase(r));
    request
      .then(() => !cancelled && setError(null))
      .catch((e: unknown) => !cancelled && setError(e instanceof Error ? e.message : 'Could not load the report'))
      .finally(() => !cancelled && setLoadedKey(key));
    return () => {
      cancelled = true;
    };
  }, [section, period.from, period.to, reloadTick, validPeriod]);

  const handleExport = () => {
    let sheets: XlsxSheet[] = [];
    let name = '';
    if (section === 'sales' && sales) {
      sheets = salesTab === 'gstr1' ? [gstr1Sheet(sales)] : salesTab === 'b2b' ? [b2bSheet(sales)] : [b2csSheet(sales)];
      name = salesTab === 'gstr1' ? 'GSTR-1' : salesTab;
    } else if (section === 'purchase' && purchase) {
      sheets = [gstr2Sheet(purchase)];
      name = 'GSTR-2';
    }
    if (sheets.length) downloadXlsx(`${name}_${period.from}_to_${period.to}`, sheets);
  };

  const exportAllSales = () => {
    if (sales) downloadXlsx(`GST-sales_${period.from}_to_${period.to}`, [gstr1Sheet(sales), b2bSheet(sales), b2csSheet(sales)]);
  };

  const current = section === 'sales' ? sales : purchase;

  return (
    <RequireAuth permission="finance.view_reports">
      <div className="p-6 max-w-7xl mx-auto space-y-5">
        <div>
          <h1 className="text-2xl font-black text-gray-900 tracking-tight">Reports</h1>
          <p className="text-xs text-gray-500 mt-1">Tax returns and ledgers from the invoices in the CRM, ready to export to Excel.</p>
        </div>

        <ReportsTabs />

        {/* Section + period + actions */}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className={segWrap}>
            <button type="button" onClick={() => setSection('sales')} className={segBtn(section === 'sales')}>
              Sales
            </button>
            <button type="button" onClick={() => setSection('purchase')} className={segBtn(section === 'purchase')}>
              Purchase
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className={segWrap}>
              {(
                [
                  ['month', 'Month'],
                  ['fy', 'Financial Year'],
                  ['custom', 'Custom'],
                ] as const
              ).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => changeMode(m)}
                  className={segBtn(mode === m)}
                >
                  {label}
                </button>
              ))}
            </div>
            {mode === 'fy' ? (
              <>
                <select
                  value={fy}
                  onChange={(e) => setFy(Number(e.target.value))}
                  className={selectCls}
                  title="Financial year: 1 April to 31 March"
                >
                  {fyOptions.map((y) => (
                    <option key={y} value={y}>
                      {fyLongName(y)}
                    </option>
                  ))}
                </select>
                {[
                  { label: 'This FY', value: currentFyStart() },
                  { label: 'Last FY', value: currentFyStart() - 1 },
                ].map((q) => (
                  <button
                    key={q.label}
                    type="button"
                    onClick={() => setFy(q.value)}
                    className={quickBtn(fy === q.value)}
                  >
                    {q.label}
                  </button>
                ))}
              </>
            ) : mode === 'custom' ? (
              <>
                <label className="text-xs text-gray-500">From</label>
                <input
                  type="date"
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                  className={fieldCls}
                />
                <label className="text-xs text-gray-500">To</label>
                <input
                  type="date"
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                  className={fieldCls}
                />
              </>
            ) : (
              <>
                <label className="text-xs text-gray-500">Month</label>
                <input
                  type="month"
                  value={month}
                  onChange={(e) => e.target.value && setMonth(e.target.value)}
                  className={fieldCls}
                />
                {[
                  { label: 'This month', value: monthAgo(0) },
                  { label: 'Last month', value: monthAgo(-1) },
                ].map((q) => (
                  <button
                    key={q.label}
                    type="button"
                    onClick={() => setMonth(q.value)}
                    className={quickBtn(month === q.value)}
                  >
                    {q.label}
                  </button>
                ))}
              </>
            )}
            <button
              type="button"
              onClick={() => setReloadTick((t) => t + 1)}
              disabled={loading}
              className="h-9 w-9 box-border flex items-center justify-center text-gray-600 hover:text-gray-900 bg-white hover:bg-gray-50 border border-gray-200 rounded-lg shadow-xs transition-colors"
              title="Refresh"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={handleExport}
              disabled={!current || loading}
              className={toolBtn}
              title="Download this table as an Excel file"
            >
              <Download className="w-4 h-4 text-emerald-600" />
              Export Excel
            </button>
            {section === 'sales' && (
              <button
                type="button"
                onClick={exportAllSales}
                disabled={!sales || loading}
                className={toolBtn}
                title="GSTR-1, B2B and B2CS in one Excel file (one sheet each)"
              >
                <Download className="w-4 h-4 text-emerald-600" />
                Export all 3
              </button>
            )}
          </div>
        </div>

        {!validPeriod && (
          <div className="p-3 bg-amber-50 border border-amber-200 text-amber-800 rounded-xl text-xs font-medium">
            Pick a From date on or before the To date.
          </div>
        )}
        {error && (
          <div className="p-3 bg-red-50 border border-red-200 text-red-800 rounded-xl text-xs font-medium">{error}</div>
        )}

        {section === 'sales' ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              {SALES_TABS.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setSalesTab(t.key)}
                  title={t.hint}
                  className={`rounded-full px-4 py-1.5 text-xs font-bold transition-colors ${
                    salesTab === t.key ? 'bg-[#8B2424] text-white' : 'bg-rose-50 text-[#8B2424] hover:bg-rose-100'
                  }`}
                >
                  {t.label}
                </button>
              ))}
              <span className="text-[11px] text-gray-500">{SALES_TABS.find((t) => t.key === salesTab)?.hint}</span>
            </div>

            {salesTab === 'gstr1' && (
              <GstTable
                columns={GSTR1_COLUMNS}
                rows={sales?.gstr1.rows ?? []}
                totals={sales ? gstr1Totals(sales.gstr1.totals) : undefined}
                rowKey={(r) => `${r.invoiceId}-${r.rate}`}
                empty={loading ? 'Loading…' : `No sales invoices dated ${shownPeriod}.`}
              />
            )}

            {salesTab === 'b2b' && (
              <>
                <SummaryStrip
                  items={[
                    { label: 'No. of Recipients', value: String(sales?.b2b.summary.recipients ?? 0) },
                    { label: 'No. of Invoices', value: String(sales?.b2b.summary.invoices ?? 0) },
                    { label: 'Total Invoice Value', value: `₹${formatRupees(sales?.b2b.summary.invoiceValue ?? 0)}` },
                    { label: 'Total Taxable', value: `₹${formatRupees(sales?.b2b.summary.taxable ?? 0)}` },
                    { label: 'Total Cess', value: `₹${formatRupees(sales?.b2b.summary.cess ?? 0)}` },
                  ]}
                />
                <GstTable
                  columns={B2B_COLUMNS}
                  rows={sales?.b2b.rows ?? []}
                  rowKey={(r) => `${r.invoiceId}-${r.rate}`}
                  empty={loading ? 'Loading…' : `No sales to parties with a GST number dated ${shownPeriod}.`}
                />
              </>
            )}

            {salesTab === 'b2cs' && (
              <>
                <SummaryStrip
                  items={[
                    { label: 'Total Taxable Value', value: `₹${formatRupees(sales?.b2cs.summary.taxable ?? 0)}` },
                    { label: 'Total Cess', value: `₹${formatRupees(sales?.b2cs.summary.cess ?? 0)}` },
                  ]}
                />
                <GstTable
                  columns={B2CS_COLUMNS}
                  rows={sales?.b2cs.rows ?? []}
                  rowKey={(r) => `${r.stateCode}-${r.rate}`}
                  empty={loading ? 'Loading…' : `No sales to parties without a GST number dated ${shownPeriod}.`}
                />
              </>
            )}
          </>
        ) : (
          <>
            <div className="flex items-center gap-2">
              <span className="rounded-full bg-[#8B2424] px-4 py-1.5 text-xs font-bold text-white">GSTR-2</span>
              <span className="text-[11px] text-gray-500">Purchase Invoices (from Purchase Orders) in the period</span>
            </div>
            <GstTable
              columns={GSTR2_COLUMNS}
              rows={purchase?.gstr2.rows ?? []}
              totals={purchase ? gstr2Totals(purchase.gstr2.totals) : undefined}
              rowKey={(r) => `${r.invoiceId}-${r.rate}`}
              empty={loading ? 'Loading…' : `No purchase invoices dated ${shownPeriod}.`}
            />
          </>
        )}

        <p className="text-[11px] text-gray-400">
          By invoice date. Sales: Sales Invoices only (no proformas), cancelled ones left out. An invoice with more than
          one tax rate has one row per rate. Cess is 0 — the CRM has no cess.
        </p>
      </div>
    </RequireAuth>
  );
}
