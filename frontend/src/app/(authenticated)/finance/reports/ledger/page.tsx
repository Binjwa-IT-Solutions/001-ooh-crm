'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Download, RefreshCw, Search } from 'lucide-react';

import { RequireAuth } from '@/shared/auth/require-auth';
import { downloadXlsx } from '@/shared/xlsx';
import { reportsApi, type LedgerPartiesResponse, type LedgerRange } from '@/modules/finance/api';
import { ReportsTabs } from '@/modules/finance/components/reports/ReportsTabs';
import {
  LedgerPartiesTable,
  LedgerPeriod,
  iconBtn,
  ledgerListHref,
  segBtn,
  toolBtn,
  ledgerPartiesSheet,
  money,
  rangeFromSearch,
  rangeLabel,
} from '@/modules/finance/components/reports/ledger';

type KindFilter = 'all' | 'client' | 'vendor';

/**
 * Reports → Ledger: every client (sales / proforma invoices) and vendor (purchase
 * orders / invoices) in one list with debit, credit and balance. Click a party for
 * its full account.
 */
export default function LedgerReportsPage() {
  // useSearchParams needs a Suspense boundary.
  return (
    <Suspense fallback={<div className="p-8 text-center text-xs text-slate-500">Loading ledger...</div>}>
      <LedgerPartiesContent />
    </Suspense>
  );
}

function LedgerPartiesContent() {
  const router = useRouter();
  // The period lives in the URL (?from=&to=), shared with each party's page.
  const range: LedgerRange = rangeFromSearch(useSearchParams());
  const setRange = (r: LedgerRange) => router.replace(ledgerListHref(r));
  const [kind, setKind] = useState<KindFilter>('all');
  const [search, setSearch] = useState('');
  const [data, setData] = useState<LedgerPartiesResponse | null>(null);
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
    reportsApi
      .ledgerParties(range)
      .then((r) => {
        if (cancelled) return;
        setData(r);
        setError(null);
      })
      .catch((e: unknown) => !cancelled && setError(e instanceof Error ? e.message : 'Could not load the ledger'))
      .finally(() => !cancelled && setLoadedKey(key));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range.from, range.to, reloadTick, badRange]);

  const q = search.trim().toLowerCase();
  const parties = (data?.parties ?? []).filter(
    (p) => (kind === 'all' || p.kind === kind) && (!q || p.name.toLowerCase().includes(q) || p.gstin.toLowerCase().includes(q)),
  );
  const shownTotals = parties.reduce((t, p) => ({ debit: t.debit + p.debit, credit: t.credit + p.credit }), { debit: 0, credit: 0 });
  const receivable = parties.filter((p) => p.balance > 0).reduce((s, p) => s + p.balance, 0);
  const payable = parties.filter((p) => p.balance < 0).reduce((s, p) => s - p.balance, 0);

  const kindBtn = (k: KindFilter, label: string) => (
    <button
      type="button"
      onClick={() => setKind(k)}
      className={segBtn(kind === k)}
    >
      {label}
    </button>
  );

  return (
    <RequireAuth permission="finance.view_reports">
      <div className="p-6 max-w-7xl mx-auto space-y-5">
        <div>
          <h1 className="text-2xl font-black text-gray-900 tracking-tight">Reports</h1>
          <p className="text-xs text-gray-500 mt-1">Tax returns and ledgers from the invoices in the CRM, ready to export to Excel.</p>
        </div>

        <ReportsTabs />

        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <div className="h-9 box-border bg-gray-100 p-1 rounded-lg flex items-stretch gap-1 border border-gray-200">
              {kindBtn('all', 'All parties')}
              {kindBtn('client', 'Clients')}
              {kindBtn('vendor', 'Vendors')}
            </div>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search party or GSTIN…"
                className="h-9 box-border w-56 rounded-lg border border-gray-200 bg-white pl-8 pr-2.5 text-xs text-gray-900 outline-none focus:border-[#8B2424]"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <LedgerPeriod range={range} onChange={setRange} />
            <button
              type="button"
              onClick={() => setReloadTick((t) => t + 1)}
              disabled={loading}
              className={iconBtn}
              title="Refresh"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() =>
                downloadXlsx(`ledger-parties_${new Date().toISOString().slice(0, 10)}`, [ledgerPartiesSheet(parties, range, shownTotals)])
              }
              disabled={!data || loading}
              className={toolBtn}
              title="Download this list as an Excel file"
            >
              <Download className="w-4 h-4 text-emerald-600" />
              Export Excel
            </button>
          </div>
        </div>

        {badRange && (
          <div className="p-3 bg-amber-50 border border-amber-200 text-amber-800 rounded-xl text-xs font-medium">
            Pick a From date on or before the To date.
          </div>
        )}
        {error && <div className="p-3 bg-red-50 border border-red-200 text-red-800 rounded-xl text-xs font-medium">{error}</div>}

        {/* Totals of the parties shown */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            { label: 'Parties', value: String(parties.length), tone: 'text-gray-900' },
            { label: 'Total Debit', value: `₹${money(shownTotals.debit)}`, tone: 'text-gray-900' },
            { label: 'To receive (Dr)', value: `₹${money(receivable)}`, tone: 'text-[#8B2424]' },
            { label: 'To pay (Cr)', value: `₹${money(payable)}`, tone: 'text-amber-700' },
          ].map((c) => (
            <div key={c.label} className="rounded-xl border border-gray-200 bg-white px-4 py-3 shadow-2xs">
              <p className="text-[10px] font-bold uppercase tracking-wide text-gray-400">{c.label}</p>
              <p className={`mt-1 text-base font-bold ${c.tone}`}>{c.value}</p>
            </div>
          ))}
        </div>

        <LedgerPartiesTable
          parties={parties}
          range={range}
          empty={loading ? 'Loading…' : q || kind !== 'all' ? 'No party matches.' : `No vouchers — ${rangeLabel(range)}.`}
        />

        <p className="text-[11px] text-gray-400">
          {rangeLabel(range)}. Clients: Sales Invoices are debit, money received is credit. Vendors: Purchase Invoices are
          credit, money paid is debit. Proforma Invoices and Purchase Orders are listed in a party&apos;s account but are not
          bills, so they don&apos;t count. Balance Dr = they owe us, Cr = we owe them. Cancelled
          documents are left out.
        </p>
      </div>
    </RequireAuth>
  );
}
