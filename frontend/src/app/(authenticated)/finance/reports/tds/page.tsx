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
import type { TdsReport, TdsReportRow } from '@/modules/finance/types';

const rs = (paise: number) => paise / 100;

/**
 * Reports → TDS: TDS deducted by clients on their payments (TDS Receivable), to match
 * with Form 26AS / AIS. Tick "Matched" once a row shows up there.
 */
export default function TdsReportPage() {
  const [range, setRange] = useState<LedgerRange>(() => fyRange(currentFyStart()));
  const [search, setSearch] = useState('');
  const [match, setMatch] = useState<'all' | 'matched' | 'pending'>('all');

  const [data, setData] = useState<TdsReport | null>(null);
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
      .getTdsReport(range.from, range.to)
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

  const toggle = async (row: TdsReportRow) => {
    setBusyId(row.paymentId);
    try {
      await financeApi.setTdsMatched(row.paymentId, !row.matched);
      setReloadTick((t) => t + 1);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Could not update the match');
    } finally {
      setBusyId(null);
    }
  };

  const columns: GstColumn<TdsReportRow>[] = [
    { label: 'Date', value: (r) => dmy(r.date), width: 12 },
    { label: 'Party', value: (r) => r.partyName, width: 30 },
    { label: 'PAN', value: (r) => r.pan, width: 14 },
    { label: 'GSTIN', value: (r) => r.gstin, width: 18 },
    { label: 'Bill(s)', value: (r) => r.invoices.join(', '), width: 26 },
    { label: 'Base (excl. GST)', value: (r) => rs(r.base), money: true, width: 16 },
    { label: 'TDS %', value: (r) => r.rate, num: true, width: 8 },
    { label: 'TDS Amount', value: (r) => rs(r.tdsAmount), money: true, width: 14 },
    { label: 'Bank Received', value: (r) => rs(r.bank), money: true, width: 15 },
    { label: 'Reference', value: (r) => r.transactionId, width: 20 },
    {
      label: 'Matched in 26AS',
      value: (r) => (r.matched ? 'Yes' : 'No'),
      width: 14,
      render: (r) => (
        <input
          type="checkbox"
          checked={r.matched}
          disabled={busyId === r.paymentId}
          onChange={() => toggle(r)}
          title={r.matched && r.matchedAt ? `Matched ${dmy(r.matchedAt.slice(0, 10))}` : 'Tick when this TDS shows in 26AS / AIS'}
          className="h-4 w-4 cursor-pointer accent-[#8B2424]"
        />
      ),
    },
  ];

  const q = search.trim().toLowerCase();
  const rows = useMemo(
    () =>
      (data?.rows ?? []).filter((r) => {
        if (match !== 'all' && r.matched !== (match === 'matched')) return false;
        if (!q) return true;
        return [r.partyName, r.pan, r.gstin, r.transactionId, ...r.invoices].join(' ').toLowerCase().includes(q);
      }),
    [data, match, q],
  );

  const sum = (f: (r: TdsReportRow) => number) => rows.reduce((s, r) => s + f(r), 0);
  const totals = columns.map((c) => {
    switch (c.label) {
      case 'Date':
        return 'Total';
      case 'Base (excl. GST)':
        return rs(sum((r) => r.base));
      case 'TDS Amount':
        return rs(sum((r) => r.tdsAmount));
      case 'Bank Received':
        return rs(sum((r) => r.bank));
      default:
        return null;
    }
  });
  const matchedAmt = sum((r) => (r.matched ? r.tdsAmount : 0));

  const handleExport = () => {
    const sheet: XlsxSheet = {
      name: 'TDS',
      widths: columns.map((c) => c.width ?? 12),
      rows: [
        [{ v: 'TDS Receivable (deducted by clients)', s: 'title' }],
        [{ v: `Period: ${rangeLabel(range)} (by received date)`, s: 'muted' }],
        ...tableRows(columns, rows),
        toCells(columns, totals, true),
      ],
    };
    downloadXlsx(`tds_${range.from ?? 'start'}_to_${range.to ?? 'today'}`, [sheet]);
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
              title="26AS match"
            >
              <option value="all">All entries</option>
              <option value="matched">Matched in 26AS</option>
              <option value="pending">Not matched yet</option>
            </select>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search party, PAN, bill…"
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
            { label: 'TDS Receivable', value: `₹${money(rs(sum((r) => r.tdsAmount)))}` },
            { label: 'Matched in 26AS', value: `₹${money(rs(matchedAmt))}` },
            { label: 'Not matched yet', value: `₹${money(rs(sum((r) => r.tdsAmount) - matchedAmt))}` },
          ]}
        />

        <GstTable
          columns={columns}
          rows={rows}
          totals={totals}
          rowKey={(r) => r.paymentId}
          empty={loading ? 'Loading…' : `No TDS recorded — ${rangeLabel(range)}.`}
        />

        <p className="text-[11px] text-gray-400">
          {rangeLabel(range)}. TDS entered on Record Payment (client), by received date. Base is each bill&apos;s taxable value
          without GST. Tick Matched once the entry appears in Form 26AS / AIS.
        </p>
      </div>
    </RequireAuth>
  );
}
