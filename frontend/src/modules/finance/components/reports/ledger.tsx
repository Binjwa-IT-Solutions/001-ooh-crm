'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import type { LedgerEntry, LedgerParty, LedgerRange, LedgerStatement } from '../../api';
import { currentFyStart, fyLongName, fyOfRange, fyRange, recentFys } from '../../financial-year';
import type { XlsxCell, XlsxSheet } from '@/shared/xlsx';

/**
 * Reports → Ledger pieces: the party list and one party's account, in the layout of
 * a Tally ledger (Date, Particulars, Vch Type, Vch No., Debit, Credit).
 *
 * Balance = Debit − Credit. "Dr" = the party owes us; "Cr" = we owe the party.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const money = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** "2026-12-10" → "10-Dec-2026" (as in a Tally ledger). */
export const ledgerDate = (iso: string) => (iso ? `${iso.slice(8, 10)}-${MONTHS[Number(iso.slice(5, 7)) - 1]}-${iso.slice(0, 4)}` : '');
/** 45 → "₹45.00 Dr", −596.5 → "₹596.50 Cr", 0 → "Nil". */
export const drCr = (balance: number) =>
  balance === 0 ? 'Nil' : `₹${money(Math.abs(balance))} ${balance > 0 ? 'Dr' : 'Cr'}`;
export const rangeLabel = (r: LedgerRange) => {
  if (!r.from && !r.to) return 'All time';
  const fy = fyOfRange(r.from, r.to);
  if (fy !== null) return fyLongName(fy);
  return `${r.from ? ledgerDate(r.from) : 'Start'} to ${r.to ? ledgerDate(r.to) : 'Today'}`;
};

const rangeSearch = (range: LedgerRange) => {
  const q = new URLSearchParams();
  if (range.from) q.set('from', range.from);
  if (range.to) q.set('to', range.to);
  const s = q.toString();
  return s ? `?${s}` : '';
};

/** The party list, keeping the period. */
export const ledgerListHref = (range: LedgerRange) => `/finance/reports/ledger${rangeSearch(range)}`;
/** One party's account, keeping the period. */
export const statementHref = (key: string, range: LedgerRange) =>
  `/finance/reports/ledger/${encodeURIComponent(key)}${rangeSearch(range)}`;

/** The period from the URL (?from=&to=); none = all time. */
export function rangeFromSearch(search: { get(name: string): string | null }): LedgerRange {
  const from = search.get('from');
  const to = search.get('to');
  return { ...(from ? { from } : {}), ...(to ? { to } : {}) };
}

const VCH_STYLE: Record<string, string> = {
  'Sales Invoice': 'bg-rose-50 text-[#8B2424]',
  'Proforma Invoice': 'bg-gray-100 text-gray-500',
  'Purchase Order': 'bg-gray-100 text-gray-500',
  'Purchase Invoice': 'bg-amber-50 text-amber-800',
  Receipt: 'bg-emerald-50 text-emerald-700',
  TDS: 'bg-amber-50 text-amber-700',
  Payment: 'bg-sky-50 text-sky-700',
};

/* ------------------------------------------------------------ period bar */

type PeriodMode = 'all' | 'fy' | 'custom';

/* Every control in the toolbar is the same height (h-9 = 36px). */
const segWrap = 'h-9 box-border bg-gray-100 p-1 rounded-lg flex items-stretch gap-1 border border-gray-200 w-fit';
export const segBtn = (active: boolean) =>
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
export const toolBtn =
  'h-9 box-border px-3.5 text-xs font-semibold bg-white hover:bg-gray-50 text-gray-700 border border-gray-200 rounded-lg shadow-xs transition-colors flex items-center gap-1.5 disabled:opacity-50';
export const iconBtn =
  'h-9 w-9 box-border flex items-center justify-center text-gray-600 hover:text-gray-900 bg-white hover:bg-gray-50 border border-gray-200 rounded-lg shadow-xs transition-colors';

/** All time | Financial Year (1 Apr – 31 Mar) | Custom From–To. */
export function LedgerPeriod({
  range,
  onChange,
  trailing,
}: {
  range: LedgerRange;
  onChange: (r: LedgerRange) => void;
  /** Extra controls (e.g. refresh / export). When given, the bar is two lines: the period, then quick picks + these. */
  trailing?: ReactNode;
}) {
  const rangeFy = fyOfRange(range.from, range.to);
  const [mode, setMode] = useState<PeriodMode>(() =>
    !range.from && !range.to ? 'all' : rangeFy !== null ? 'fy' : 'custom',
  );
  const fy = rangeFy ?? currentFyStart();

  const changeMode = (next: PeriodMode) => {
    setMode(next);
    if (next === 'all') onChange({});
    if (next === 'fy') onChange(fyRange(fy));
    // Custom keeps the dates on screen (all time starts from this FY).
    if (next === 'custom' && !range.from && !range.to) onChange(fyRange(fy));
  };

  const modeButtons = (
    <div className={segWrap}>
      {(
        [
          ['all', 'All time'],
          ['fy', 'Financial Year'],
          ['custom', 'Custom'],
        ] as const
      ).map(([m, label]) => (
        <button key={m} type="button" onClick={() => changeMode(m)} className={segBtn(mode === m)}>
          {label}
        </button>
      ))}
    </div>
  );
  const fySelect = mode === 'fy' && (
    <select
      value={fy}
      onChange={(e) => onChange(fyRange(Number(e.target.value)))}
      className={selectCls}
      title="Financial year: 1 April to 31 March"
    >
      {recentFys().map((y) => (
        <option key={y} value={y}>
          {fyLongName(y)}
        </option>
      ))}
    </select>
  );
  const quickPicks =
    mode === 'fy' &&
    [
      { label: 'This FY', value: currentFyStart() },
      { label: 'Last FY', value: currentFyStart() - 1 },
    ].map((q) => (
      <button key={q.label} type="button" onClick={() => onChange(fyRange(q.value))} className={quickBtn(rangeFy === q.value)}>
        {q.label}
      </button>
    ));
  const customDates = mode === 'custom' && (
    <>
      <label className="text-xs text-gray-500">From</label>
      <input type="date" value={range.from ?? ''} onChange={(e) => onChange({ ...range, from: e.target.value || undefined })} className={fieldCls} />
      <label className="text-xs text-gray-500">To</label>
      <input type="date" value={range.to ?? ''} onChange={(e) => onChange({ ...range, to: e.target.value || undefined })} className={fieldCls} />
    </>
  );

  // With trailing controls: line 1 = the period, line 2 = quick picks + the trailing controls.
  if (trailing) {
    return (
      <div className="flex flex-col items-start gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {modeButtons}
          {fySelect}
          {customDates}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {quickPicks}
          {trailing}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {modeButtons}
      {fySelect}
      {quickPicks}
      {customDates}
    </div>
  );
}

/* ------------------------------------------------------------ party list */

export function LedgerPartiesTable({
  parties,
  range,
  empty,
}: {
  parties: LedgerParty[];
  range: LedgerRange;
  empty: string;
}) {
  return (
    <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-2xs">
      <table className="min-w-full text-xs">
        <thead className="bg-gray-50 text-[11px] text-gray-600">
          <tr>
            <th className="px-3 py-2.5 text-left font-bold">#</th>
            <th className="px-3 py-2.5 text-left font-bold">Party</th>
            <th className="px-3 py-2.5 text-left font-bold">Type</th>
            <th className="px-3 py-2.5 text-left font-bold">GSTIN</th>
            <th className="px-3 py-2.5 text-right font-bold">Vouchers</th>
            <th className="px-3 py-2.5 text-right font-bold">Debit (₹)</th>
            <th className="px-3 py-2.5 text-right font-bold">Credit (₹)</th>
            <th className="px-3 py-2.5 text-right font-bold">Balance</th>
            <th className="px-3 py-2.5 text-left font-bold">Last Entry</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {parties.length === 0 ? (
            <tr>
              <td colSpan={9} className="px-3 py-10 text-center text-gray-400">
                {empty}
              </td>
            </tr>
          ) : (
            parties.map((p, i) => (
              <tr key={p.key} className="hover:bg-rose-50/30">
                <td className="px-3 py-2.5 text-gray-400">{i + 1}</td>
                <td className="px-3 py-2.5">
                  <Link href={statementHref(p.key, range)} className="font-semibold text-gray-900 hover:text-[#8B2424] hover:underline">
                    {p.name}
                  </Link>
                </td>
                <td className="px-3 py-2.5">
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                      p.kind === 'client' ? 'bg-rose-50 text-[#8B2424]' : 'bg-amber-50 text-amber-800'
                    }`}
                  >
                    {p.kind === 'client' ? 'Client' : 'Vendor'}
                  </span>
                </td>
                <td className="px-3 py-2.5 font-mono text-[11px] text-gray-500">{p.gstin || '—'}</td>
                <td className="px-3 py-2.5 text-right text-gray-600">{p.vouchers}</td>
                <td className="px-3 py-2.5 text-right font-mono text-gray-800">{money(p.debit)}</td>
                <td className="px-3 py-2.5 text-right font-mono text-gray-800">{money(p.credit)}</td>
                <td
                  className={`px-3 py-2.5 text-right font-mono font-bold ${
                    p.balance > 0 ? 'text-[#8B2424]' : p.balance < 0 ? 'text-amber-700' : 'text-gray-400'
                  }`}
                >
                  {drCr(p.balance)}
                </td>
                <td className="px-3 py-2.5 text-gray-500">{ledgerDate(p.lastDate) || '—'}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

/* ---------------------------------------------------- one party's account */

/**
 * The Tally layout of an account: "To" on debit lines, "By" on credit lines, the
 * column sums, then the closing balance on the side that makes both sides equal.
 */
export function tallyFigures(st: LedgerStatement) {
  const opening = st.range.from ? st.opening : 0;
  const debitSum = st.totals.debit + Math.max(0, opening);
  const creditSum = st.totals.credit + Math.max(0, -opening);
  // Dr closing (they owe us) balances the credit side, Cr closing the debit side.
  const closingDebit = st.closing < 0 ? -st.closing : 0;
  const closingCredit = st.closing > 0 ? st.closing : 0;
  return { opening, debitSum, creditSum, closingDebit, closingCredit, grand: Math.max(debitSum + closingDebit, creditSum + closingCredit) };
}

/** "To" for a debit line, "By" for a credit line (Tally). */
export const toBy = (e: Pick<LedgerEntry, 'debit'>) => (e.debit ? 'To' : 'By');

/** The period printed on the statement: the range, or first voucher → today for all time. */
export function statementPeriod(st: LedgerStatement): string {
  const short = (iso: string) => (iso ? `${Number(iso.slice(8, 10))}-${MONTHS[Number(iso.slice(5, 7)) - 1]}-${iso.slice(2, 4)}` : '');
  const today = new Date();
  const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const from = st.range.from ?? st.entries[0]?.date ?? todayIso;
  const to = st.range.to ?? todayIso;
  return `${short(from)} to ${short(to)}`;
}

function amountCell(e: LedgerEntry, side: 'debit' | 'credit') {
  const v = e[side];
  if (!v) return '';
  // Proformas / POs: shown for reference, not in the totals.
  return e.counted ? money(v) : <span className="text-gray-400" title="Not a bill — not in the totals or balance">({money(v)})</span>;
}

export function LedgerStatementTable({ statement }: { statement: LedgerStatement }) {
  const { entries } = statement;
  const t = tallyFigures(statement);
  const hasOpening = Boolean(statement.range.from);
  const td = 'px-3 py-2 align-top';
  const toByCls = 'mr-1.5 inline-block w-5 text-gray-400';
  return (
    <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-2xs">
      <table className="min-w-full text-xs">
        <thead className="border-b-2 border-gray-300 text-[11px] text-gray-700">
          <tr>
            <th className="px-3 py-2.5 text-left font-bold">Date</th>
            <th className="px-3 py-2.5 text-left font-bold">Particulars</th>
            <th className="px-3 py-2.5 text-left font-bold">Vch Type</th>
            <th className="px-3 py-2.5 text-left font-bold">Vch No.</th>
            <th className="px-3 py-2.5 text-right font-bold">Debit</th>
            <th className="px-3 py-2.5 text-right font-bold">Credit</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {hasOpening && t.opening !== 0 && (
            <tr className="bg-gray-50/60">
              <td className={td}>{ledgerDate(statement.range.from!)}</td>
              <td className={`${td} font-semibold text-gray-700`}>
                <span className={toByCls}>{t.opening > 0 ? 'To' : 'By'}</span>Opening Balance
              </td>
              <td className={td} />
              <td className={td} />
              <td className={`${td} text-right font-mono`}>{t.opening > 0 ? money(t.opening) : ''}</td>
              <td className={`${td} text-right font-mono`}>{t.opening < 0 ? money(-t.opening) : ''}</td>
            </tr>
          )}
          {entries.length === 0 ? (
            <tr>
              <td colSpan={6} className="px-3 py-10 text-center text-gray-400">
                No vouchers in this period.
              </td>
            </tr>
          ) : (
            entries.map((e) => (
              <tr key={`${e.vchType}-${e.id}`} className={e.counted ? 'hover:bg-gray-50/60' : 'bg-gray-50/40'}>
                <td className={`${td} whitespace-nowrap text-gray-700`}>{ledgerDate(e.date)}</td>
                <td className={`${td} text-gray-800`}>
                  <span className={toByCls}>{toBy(e)}</span>
                  <span className="font-semibold">{e.particulars}</span>
                </td>
                <td className={td}>
                  <span className={`whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-bold ${VCH_STYLE[e.vchType] ?? ''}`}>
                    {e.vchType}
                  </span>
                </td>
                <td className={`${td} whitespace-nowrap font-mono text-[11px]`}>
                  {e.href ? (
                    <Link href={e.href} className="text-[#8B2424] hover:underline">
                      {e.vchNo}
                    </Link>
                  ) : (
                    e.vchNo
                  )}
                </td>
                <td className={`${td} text-right font-mono text-gray-900`}>{amountCell(e, 'debit')}</td>
                <td className={`${td} text-right font-mono text-gray-900`}>{amountCell(e, 'credit')}</td>
              </tr>
            ))
          )}
        </tbody>
        <tfoot className="border-t-2 border-gray-300 text-gray-900">
          <tr className="font-semibold">
            <td className={td} colSpan={4} />
            <td className={`${td} text-right font-mono`}>{money(t.debitSum)}</td>
            <td className={`${td} text-right font-mono`}>{money(t.creditSum)}</td>
          </tr>
          <tr className="font-semibold text-[#8B2424]">
            <td className={td} />
            <td className={td} colSpan={3}>
              <span className={toByCls}>{t.closingDebit ? 'To' : 'By'}</span>Closing Balance{' '}
              <span className="font-medium text-gray-500">
                ({statement.closing > 0 ? 'they owe us' : statement.closing < 0 ? 'we owe them' : 'settled'})
              </span>
            </td>
            <td className={`${td} text-right font-mono`}>{t.closingDebit ? money(t.closingDebit) : ''}</td>
            <td className={`${td} text-right font-mono`}>{t.closingCredit ? money(t.closingCredit) : statement.closing === 0 ? 'Nil' : ''}</td>
          </tr>
          <tr className="border-t border-gray-300 font-bold">
            <td className={td} colSpan={4} />
            <td className={`${td} text-right font-mono`}>{money(t.grand)}</td>
            <td className={`${td} text-right font-mono`}>{money(t.grand)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/* --------------------------------------------- printable statement (PDF) */

/**
 * The statement as printed (browser "Save as PDF"), laid out like a Tally ledger:
 * our company, the party's name and address, the period, then the account.
 * Hidden on screen; the page shows it only when printing.
 */
export function LedgerPrintDocument({ statement }: { statement: LedgerStatement }) {
  const { company, details, party, entries } = statement;
  const t = tallyFigures(statement);
  const amt = (e: LedgerEntry, side: 'debit' | 'credit') => (!e[side] ? '' : e.counted ? money(e[side]) : `(${money(e[side])})`);
  const cell = 'px-1.5 py-[3px] align-top';
  return (
    <div className="hidden print:block text-[11px] leading-snug text-black" style={{ fontFamily: 'Arial, Helvetica, sans-serif' }}>
      <div className="text-center">
        <p className="text-[14px] font-bold">{company.name}</p>
        {company.addressLines.map((l) => (
          <p key={l}>{l}</p>
        ))}
        {company.phone && <p>Contact : {company.phone}</p>}
        {company.email && <p className="inline-block border-b border-black pb-0.5">E-Mail : {company.email}</p>}
        {company.gstin && <p>GSTIN : {company.gstin}</p>}

        <p className="mt-4 text-[14px] font-bold">{party.name}</p>
        <p>Ledger Account</p>
        {details.address && <p className="whitespace-pre-line">{details.address}</p>}
        {details.phone && <p>{details.phone}</p>}
        {details.email && <p>{details.email}</p>}
        {party.gstin && <p>GSTIN : {party.gstin}</p>}
        <p className="mt-4">{statementPeriod(statement)}</p>
      </div>

      <table className="mt-3 w-full border-collapse">
        <thead>
          <tr className="border-y border-black">
            <th className={`${cell} text-left font-normal`}>Date</th>
            <th className={`${cell} text-left`} colSpan={2}>
              Particulars
            </th>
            <th className={`${cell} text-left font-normal`}>Vch Type</th>
            <th className={`${cell} text-right font-normal`}>Vch No.</th>
            <th className={`${cell} text-right`}>Debit</th>
            <th className={`${cell} text-right`}>Credit</th>
          </tr>
        </thead>
        <tbody>
          {statement.range.from && t.opening !== 0 && (
            <tr className="break-inside-avoid">
              <td className={`${cell} whitespace-nowrap text-right`}>{ledgerDate(statement.range.from)}</td>
              <td className={`${cell} w-6`}>{t.opening > 0 ? 'To' : 'By'}</td>
              <td className={`${cell} font-bold`}>Opening Balance</td>
              <td className={cell} />
              <td className={cell} />
              <td className={`${cell} text-right`}>{t.opening > 0 ? money(t.opening) : ''}</td>
              <td className={`${cell} text-right`}>{t.opening < 0 ? money(-t.opening) : ''}</td>
            </tr>
          )}
          {entries.map((e, i) => (
            <tr key={`${e.vchType}-${e.id}`} className="break-inside-avoid">
              {/* Same date as the line above: left blank, as in Tally */}
              <td className={`${cell} whitespace-nowrap text-right`}>{entries[i - 1]?.date === e.date ? '' : ledgerDate(e.date)}</td>
              <td className={`${cell} w-6`}>{toBy(e)}</td>
              <td className={`${cell} font-bold`}>{e.particulars}</td>
              <td className={`${cell} font-bold`}>{e.vchType}</td>
              <td className={`${cell} text-right`}>{e.vchNo}</td>
              <td className={`${cell} text-right`}>{amt(e, 'debit')}</td>
              <td className={`${cell} text-right`}>{amt(e, 'credit')}</td>
            </tr>
          ))}
        </tbody>
        <tfoot className="break-inside-avoid">
          <tr>
            <td colSpan={5} />
            <td className={`${cell} border-t border-black text-right`}>{money(t.debitSum)}</td>
            <td className={`${cell} border-t border-black text-right`}>{money(t.creditSum)}</td>
          </tr>
          <tr>
            <td className={cell} />
            <td className={cell}>{t.closingDebit ? 'To' : 'By'}</td>
            <td className={`${cell} font-bold`} colSpan={3}>
              Closing Balance
            </td>
            <td className={`${cell} text-right`}>{t.closingDebit ? money(t.closingDebit) : ''}</td>
            <td className={`${cell} text-right`}>{t.closingCredit ? money(t.closingCredit) : ''}</td>
          </tr>
          <tr>
            <td colSpan={5} />
            <td className={`${cell} border-y border-black text-right font-bold`}>{money(t.grand)}</td>
            <td className={`${cell} border-y border-black text-right font-bold`}>{money(t.grand)}</td>
          </tr>
        </tfoot>
      </table>
      {entries.some((e) => !e.counted) && (
        <p className="mt-3 text-[9px] text-gray-600">
          Amounts in (brackets) are Proforma Invoices / Purchase Orders — for reference, not included in the totals.
        </p>
      )}
    </div>
  );
}

/* ----------------------------------------------------------------- Excel */

export function ledgerPartiesSheet(parties: LedgerParty[], range: LedgerRange, totals: { debit: number; credit: number }): XlsxSheet {
  const h = (v: string): XlsxCell => ({ v, s: 'header' });
  const m = (v: number, bold = false): XlsxCell => ({ v, s: bold ? 'moneyBold' : 'money' });
  return {
    name: 'Ledger - Parties',
    widths: [5, 40, 9, 18, 9, 16, 16, 18, 13],
    rows: [
      [{ v: 'Ledger — all parties', s: 'title' }],
      [{ v: `Period: ${rangeLabel(range)}. Balance Dr = they owe us, Cr = we owe them. Proformas and POs not counted.`, s: 'muted' }],
      [],
      [h('#'), h('Party'), h('Type'), h('GSTIN'), h('Vouchers'), h('Debit'), h('Credit'), h('Balance'), h('Last Entry')],
      ...parties.map((p, i): XlsxCell[] => [
        i + 1,
        p.name,
        p.kind === 'client' ? 'Client' : 'Vendor',
        p.gstin,
        p.vouchers,
        m(p.debit),
        m(p.credit),
        drCr(p.balance).replace('₹', ''),
        ledgerDate(p.lastDate),
      ]),
      [{ v: 'Total', s: 'bold' }, null, null, null, null, m(totals.debit, true), m(totals.credit, true)],
    ],
  };
}

/** One party's account as an Excel sheet, with the same header block as the PDF. */
export function ledgerStatementSheet(st: LedgerStatement): XlsxSheet {
  const h = (v: string): XlsxCell => ({ v, s: 'header' });
  const m = (v: number, bold = false): XlsxCell => (v ? { v, s: bold ? 'moneyBold' : 'money' } : null);
  const t = tallyFigures(st);
  const { company, details, party } = st;
  const line = (v: string, s?: 'title' | 'bold' | 'muted'): XlsxCell[] => [s ? { v, s } : v];

  const rows: XlsxCell[][] = [
    line(company.name, 'title'),
    ...company.addressLines.map((l) => line(l)),
    ...(company.phone ? [line(`Contact : ${company.phone}`)] : []),
    ...(company.email ? [line(`E-Mail : ${company.email}`)] : []),
    ...(company.gstin ? [line(`GSTIN : ${company.gstin}`)] : []),
    [],
    line(party.name, 'title'),
    line('Ledger Account', 'bold'),
    ...(details.address ? details.address.split('\n').map((l) => line(l)) : []),
    ...(details.phone ? [line(details.phone)] : []),
    ...(details.email ? [line(details.email)] : []),
    ...(party.gstin ? [line(`GSTIN : ${party.gstin}`)] : []),
    line(statementPeriod(st), 'muted'),
    [],
    [h('Date'), h(''), h('Particulars'), h('Vch Type'), h('Vch No.'), h('Debit'), h('Credit')],
  ];
  if (st.range.from && t.opening !== 0) {
    rows.push([ledgerDate(st.range.from), t.opening > 0 ? 'To' : 'By', { v: 'Opening Balance', s: 'bold' }, null, null, m(Math.max(0, t.opening)), m(Math.max(0, -t.opening))]);
  }
  for (const e of st.entries) {
    const amt = (v: number) => (!v ? null : e.counted ? m(v) : `(${money(v)})`);
    rows.push([ledgerDate(e.date), toBy(e), { v: e.particulars, s: 'bold' }, e.vchType, e.vchNo, amt(e.debit), amt(e.credit)]);
  }
  rows.push([null, null, null, null, null, m(t.debitSum, true), m(t.creditSum, true)]);
  rows.push([null, t.closingDebit ? 'To' : 'By', { v: 'Closing Balance', s: 'bold' }, null, null, m(t.closingDebit), m(t.closingCredit)]);
  rows.push([null, null, null, null, null, m(t.grand, true), m(t.grand, true)]);
  if (st.entries.some((e) => !e.counted)) {
    rows.push([]);
    rows.push(line('Amounts in (brackets) are Proforma Invoices / Purchase Orders — for reference, not included in the totals.', 'muted'));
  }
  return { name: 'Ledger', widths: [13, 5, 40, 17, 20, 16, 16], rows };
}
