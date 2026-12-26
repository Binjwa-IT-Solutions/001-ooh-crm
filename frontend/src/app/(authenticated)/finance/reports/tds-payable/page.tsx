'use client';

import { useEffect, useMemo, useState } from 'react';
import { Download, RefreshCw, Search } from 'lucide-react';

import { RequireAuth } from '@/shared/auth/require-auth';
import { downloadXlsx, type XlsxSheet } from '@/shared/xlsx';
import { currentFyStart, fyRange } from '@/modules/finance/financial-year';
import { ReportsTabs } from '@/modules/finance/components/reports/ReportsTabs';
import { GstTable, SummaryStrip, dmy, tableRows, toCells, type GstColumn } from '@/modules/finance/components/reports/gst-report';
import { LedgerPeriod, iconBtn, money, rangeLabel, toolBtn } from '@/modules/finance/components/reports/ledger';
import { financeApi, type LedgerRange } from '@/modules/finance/api';
import type { TdsPayableReport, TdsPayableRow } from '@/modules/finance/types';

const rs = (paise: number) => paise / 100;

/**
 * Reports → TDS Payable: the TDS we deducted when paying vendors (TDS Payable), to deposit with
 * the government. Tick "Deposited" once the challan is paid.
 */
export default function TdsPayableReportPage() {
  const [range, setRange] = useState<LedgerRange>(() => fyRange(currentFyStart()));
  const [search, setSearch] = useState('');
  const [match, setMatch] = useState<'all' | 'deposited' | 'pending'>('all');

  const [data, setData] = useState<TdsPayableReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadedKey, setLoadedKey] = useState('');
  const [reloadTick, setReloadTick] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const badRange = Boolean(range.from && range.to && range.from > range.to);
  const wantedKey = `${range.from ?? ''}|${range.to ?? ''}|${reloadTick}`;
  const loading = !badRange && loadedKey !== wantedKey;

  useEffect(() => {
    if (badRange) return;
    let cancelled = false;
    const key = `${range.from ?? ''}|${range.to ?? ''}|${reloadTick}`;
    financeApi
      .getTdsPayableReport(range.from, range.to)
      .then((res) => {
        if (cancelled) return;
        setData(res);
        setError(null);
      })
      .catch((e: unknown) => !cancelled && setError(e instanceof Error ? e.message : 'Could not load the TDS report'))
      .finally(() => !cancelled && setLoadedKey(key));
    return () => {
      cancelled = true;
    };
  }, [range.from, range.to, reloadTick, badRange]);

  // Ticking "Deposited" asks for the challan number (and date); unticking clears them.
  const [challanFor, setChallanFor] = useState<TdsPayableRow | null>(null);
  const [challanNo, setChallanNo] = useState('');
  const [challanDate, setChallanDate] = useState('');

  const toggle = async (row: TdsPayableRow, challan?: { challanNo: string; depositedAt?: string }) => {
    if (!row.deposited && !challan) {
      setChallanFor(row);
      setChallanNo('');
      setChallanDate(new Date().toISOString().slice(0, 10));
      return;
    }
    setBusyId(row.paymentId);
    try {
      await financeApi.setTdsDeposited(row.paymentId, !row.deposited, challan);
      setChallanFor(null);
      setReloadTick((t) => t + 1);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Could not update the deposit mark');
    } finally {
      setBusyId(null);
    }
  };

  const columns: GstColumn<TdsPayableRow>[] = [
    { label: 'Date', value: (r) => dmy(r.date), width: 12 },
    { label: 'Vendor', value: (r) => r.vendorName, width: 30 },
    { label: 'PAN', value: (r) => r.pan, width: 14 },
    { label: 'GSTIN', value: (r) => r.gstin, width: 18 },
    { label: 'Section', value: (r) => r.section, width: 10 },
    { label: 'Bill(s)', value: (r) => r.invoices.join(', '), width: 26 },
    { label: 'Base (excl. GST)', value: (r) => rs(r.base), money: true, width: 16 },
    { label: 'TDS %', value: (r) => r.rate, num: true, width: 8 },
    { label: 'TDS Amount', value: (r) => rs(r.tdsAmount), money: true, width: 14 },
    { label: 'Paid to Vendor', value: (r) => rs(r.paid), money: true, width: 15 },
    { label: 'Reference', value: (r) => r.transactionId, width: 20 },
    { label: 'Challan No.', value: (r) => r.challanNo, width: 24 },
    {
      label: 'Deposited',
      value: (r) => (r.deposited ? 'Yes' : 'No'),
      width: 14,
      render: (r) => (
        <input
          type="checkbox"
          checked={r.deposited}
          disabled={busyId === r.paymentId}
          onChange={() => (r.deposited && !confirm('Remove the deposited mark and challan number?') ? undefined : toggle(r))}
          title={r.deposited && r.depositedAt ? `Deposited ${dmy(r.depositedAt.slice(0, 10))}` : 'Tick once this TDS is deposited with the government'}
          className="h-4 w-4 cursor-pointer accent-[#8B2424]"
        />
      ),
    },
  ];

  const q = search.trim().toLowerCase();
  const rows = useMemo(
    () =>
      (data?.rows ?? []).filter((r) => {
        if (match !== 'all' && r.deposited !== (match === 'deposited')) return false;
        if (!q) return true;
        return [r.vendorName, r.pan, r.gstin, r.section, r.transactionId, ...r.invoices].join(' ').toLowerCase().includes(q);
      }),
    [data, match, q],
  );

  const sum = (f: (r: TdsPayableRow) => number) => rows.reduce((s, r) => s + f(r), 0);
  const totals = columns.map((c) => {
    switch (c.label) {
      case 'Date':
        return 'Total';
      case 'Base (excl. GST)':
        return rs(sum((r) => r.base));
      case 'TDS Amount':
        return rs(sum((r) => r.tdsAmount));
      case 'Paid to Vendor':
        return rs(sum((r) => r.paid));
      default:
        return null;
    }
  });
  const depositedAmt = sum((r) => (r.deposited ? r.tdsAmount : 0));

  const handleExport = () => {
    const sheet: XlsxSheet = {
      name: 'TDS Payable',
      widths: columns.map((c) => c.width ?? 12),
      rows: [
        [{ v: 'TDS Payable (deducted by us on vendor payments)', s: 'title' }],
        [{ v: `Period: ${rangeLabel(range)} (by received date)`, s: 'muted' }],
        ...tableRows(columns, rows),
        toCells(columns, totals, true),
      ],
    };
    downloadXlsx(`tds_payable_${range.from ?? 'start'}_to_${range.to ?? 'today'}`, [sheet]);
  };

  return (
    <RequireAuth permission="finance.view_reports">
      <div className="p-6 max-w-7xl mx-auto space-y-5">
        <div>
          <h1 className="text-2xl font-black text-gray-900 tracking-tight">Reports</h1>
          <p className="text-xs text-gray-500 mt-1">Tax returns and ledgers from the invoices in the CRM, ready to export to Excel.</p>
        </div>

        <ReportsTabs />

        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <select
              value={match}
              onChange={(e) => setMatch(e.target.value as typeof match)}
              className="h-9! box-border py-0! pl-3! pr-8! text-xs! leading-none! border-gray-200! w-auto!"
              title="Deposit status"
            >
              <option value="all">All entries</option>
              <option value="deposited">Deposited</option>
              <option value="pending">Not deposited yet</option>
            </select>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search vendor, PAN, bill…"
                maxLength={100}
                className="h-9 box-border w-52 rounded-lg border border-gray-200 bg-white pl-8 pr-2.5 text-xs text-gray-900 outline-none focus:border-[#8B2424]"
              />
            </div>
          </div>

          <div className="lg:shrink-0">
            <LedgerPeriod
              range={range}
              onChange={setRange}
              trailing={
                <>
                  <button type="button" onClick={() => setReloadTick((t) => t + 1)} disabled={loading} className={iconBtn} title="Refresh">
                    <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                  </button>
                  <button type="button" onClick={handleExport} disabled={!data || loading} className={toolBtn} title="Download this table as an Excel file">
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
            { label: 'Base (excl. GST)', value: `₹${money(rs(sum((r) => r.base)))}` },
            { label: 'TDS Payable', value: `₹${money(rs(sum((r) => r.tdsAmount)))}` },
            { label: 'Deposited', value: `₹${money(rs(depositedAmt))}` },
            { label: 'Still to deposit', value: `₹${money(rs(sum((r) => r.tdsAmount) - depositedAmt))}` },
          ]}
        />

        {challanFor && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!challanNo.trim()) return;
                void toggle(challanFor, { challanNo: challanNo.trim(), depositedAt: challanDate || undefined });
              }}
              className="w-full max-w-sm space-y-3 rounded-2xl bg-white p-5 shadow-2xl"
            >
              <div>
                <h3 className="text-base font-bold text-gray-900">TDS deposited with the government</h3>
                <p className="text-xs text-gray-500">
                  {challanFor.vendorName} · ₹{money(rs(challanFor.tdsAmount))}
                </p>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-gray-700">
                  Challan number <span className="text-red-500">*</span>
                </label>
                <input
                  autoFocus
                  value={challanNo}
                  onChange={(e) => setChallanNo(e.target.value)}
                  maxLength={60}
                  placeholder="e.g. BSR code + challan serial no."
                  className="w-full rounded-lg border border-gray-200 px-3 py-2 text-xs font-mono outline-none focus:border-[#8B2424]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-gray-700">Deposit date</label>
                <input
                  type="date"
                  value={challanDate}
                  max={new Date().toISOString().slice(0, 10)}
                  onChange={(e) => setChallanDate(e.target.value)}
                  className="w-full rounded-lg border border-gray-200 px-3 py-2 text-xs outline-none focus:border-[#8B2424]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button type="button" onClick={() => setChallanFor(null)} className="rounded-lg bg-gray-100 px-4 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-200">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!challanNo.trim() || busyId === challanFor.paymentId}
                  className="rounded-lg bg-[#8B2424] px-4 py-2 text-xs font-semibold text-white hover:bg-[#6E1D1D] disabled:opacity-50"
                >
                  Mark deposited
                </button>
              </div>
            </form>
          </div>
        )}

        <GstTable
          columns={columns}
          rows={rows}
          totals={totals}
          rowKey={(r) => r.paymentId}
          empty={loading ? 'Loading…' : `No TDS deducted on vendor payments — ${rangeLabel(range)}.`}
        />

        <p className="text-[11px] text-gray-400">
          {rangeLabel(range)}. TDS we deducted on Record Vendor Payment, by payment date. Base is each purchase invoice&apos;s
          taxable value without GST. Tick Deposited once the TDS is paid to the government; the challan number is saved with it.
        </p>
      </div>
    </RequireAuth>
  );
}
