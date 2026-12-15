'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, Download, FileText, RefreshCw } from 'lucide-react';

import { RequireAuth } from '@/shared/auth/require-auth';
import { downloadXlsx } from '@/shared/xlsx';
import { reportsApi, type LedgerRange, type LedgerStatement } from '@/modules/finance/api';
import { ReportsTabs } from '@/modules/finance/components/reports/ReportsTabs';
import {
  LedgerPeriod,
  LedgerPrintDocument,
  LedgerStatementTable,
  iconBtn,
  toolBtn,
  drCr,
  ledgerListHref,
  ledgerStatementSheet,
  money,
  rangeFromSearch,
  rangeLabel,
  statementHref,
} from '@/modules/finance/components/reports/ledger';

/** Reports → Ledger → one party: every voucher with its Vch Type and Vch No. */
export default function LedgerStatementPage() {
  // useSearchParams needs a Suspense boundary.
  return (
    <Suspense fallback={<div className="p-8 text-center text-xs text-slate-500">Loading ledger...</div>}>
      <LedgerStatementContent />
    </Suspense>
  );
}

function LedgerStatementContent() {
  const params = useParams<{ key: string }>();
  const key = decodeURIComponent(String(params.key ?? ''));
  const router = useRouter();
  // The period lives in the URL (?from=&to=) so the list and this page share it.
  const range: LedgerRange = rangeFromSearch(useSearchParams());
  const badRange = Boolean(range.from && range.to && range.from > range.to);

  const [data, setData] = useState<LedgerStatement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadedKey, setLoadedKey] = useState('');
  const [reloadTick, setReloadTick] = useState(0);
  const wantedKey = `${key}|${range.from ?? ''}|${range.to ?? ''}|${reloadTick}`;
  const loading = !badRange && loadedKey !== wantedKey;

  useEffect(() => {
    if (badRange || !key) return;
    let cancelled = false;
    const k = `${key}|${range.from ?? ''}|${range.to ?? ''}|${reloadTick}`;
    reportsApi
      .ledgerStatement(key, range)
      .then((r) => {
        if (cancelled) return;
        setData(r);
        setError(null);
      })
      .catch((e: unknown) => !cancelled && setError(e instanceof Error ? e.message : 'Could not load the ledger'))
      .finally(() => !cancelled && setLoadedKey(k));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, range.from, range.to, reloadTick, badRange]);

  const p = data?.party;
  const listHref = ledgerListHref(range);

  return (
    <RequireAuth permission="finance.view_reports">
      {data && <LedgerPrintDocument statement={data} />}
      <div className="p-6 max-w-7xl mx-auto space-y-5 print:hidden">
        <div>
          <h1 className="text-2xl font-black text-gray-900 tracking-tight">Reports</h1>
          <p className="text-xs text-gray-500 mt-1">Tax returns and ledgers from the invoices in the CRM, ready to export to Excel.</p>
        </div>

        <ReportsTabs />

        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <Link href={listHref} className="inline-flex items-center gap-1 text-xs font-semibold text-gray-500 hover:text-[#8B2424]">
              <ArrowLeft className="h-3.5 w-3.5" />
              All parties
            </Link>
            <h2 className="mt-1 text-lg font-bold text-gray-900">{p?.name ?? (loading ? 'Loading…' : 'Party')}</h2>
            {p && (
              <p className="text-xs text-gray-500">
                <span
                  className={`mr-1.5 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                    p.kind === 'client' ? 'bg-rose-50 text-[#8B2424]' : 'bg-amber-50 text-amber-800'
                  }`}
                >
                  {p.kind === 'client' ? 'Client' : 'Vendor'}
                </span>
                {p.gstin ? <>GSTIN <span className="font-mono">{p.gstin}</span> · </> : null}
                {rangeLabel(range)}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <LedgerPeriod range={range} onChange={(r) => router.replace(statementHref(key, r))} />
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
              onClick={() => data && downloadXlsx(`ledger_${data.party.name.replace(/[^\w-]+/g, '-')}_${new Date().toISOString().slice(0, 10)}`, [ledgerStatementSheet(data)])}
              disabled={!data || loading}
              className={toolBtn}
              title="Download this ledger as an Excel file"
            >
              <Download className="w-4 h-4 text-emerald-600" />
              Export Excel
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              disabled={!data || loading}
              className={toolBtn}
              title="Print or save this ledger as a PDF (choose “Save as PDF” as the printer)"
            >
              <FileText className="w-4 h-4 text-[#8B2424]" />
              Export PDF
            </button>
          </div>
        </div>

        {badRange && (
          <div className="p-3 bg-amber-50 border border-amber-200 text-amber-800 rounded-xl text-xs font-medium">
            Pick a From date on or before the To date.
          </div>
        )}
        {error && <div className="p-3 bg-red-50 border border-red-200 text-red-800 rounded-xl text-xs font-medium">{error}</div>}

        {data && (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {[
                ...(range.from ? [{ label: 'Opening Balance', value: drCr(data.opening) }] : []),
                { label: 'Debit', value: `₹${money(data.totals.debit)}` },
                { label: 'Credit', value: `₹${money(data.totals.credit)}` },
                { label: 'Closing Balance', value: drCr(data.closing) },
              ].map((c) => (
                <div key={c.label} className="rounded-xl border border-gray-200 bg-white px-4 py-3 shadow-2xs">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-gray-400">{c.label}</p>
                  <p className="mt-1 text-base font-bold text-gray-900">{c.value}</p>
                </div>
              ))}
            </div>

            <LedgerStatementTable statement={data} />

            <p className="text-[11px] text-gray-400">
              Amounts in (brackets) are Proforma Invoices or Purchase Orders — listed for reference, not counted in the
              totals or balance. Dr = they owe us, Cr = we owe them. Click a Vch No. to open the document.
            </p>
          </>
        )}
      </div>
    </RequireAuth>
  );
}
