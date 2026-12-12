'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { ArrowDown, ArrowRight, CreditCard, DollarSign, Download, Loader2, TrendingDown, TrendingUp } from 'lucide-react';
import { formatDate, formatPaise, formatPercent } from '../utils/formatters';
import { DatePicker, Modal } from '@/shared/ui';
import { downloadXlsx, type XlsxCell, type XlsxSheet } from '@/shared/xlsx';
import {
  financeApi,
  type ProfitOverview,
  type ProfitOverviewColumn,
  type ProfitOverviewRow,
  type ProfitOverviewSource,
} from '../api';
import { expenseCategoryLabel } from '../expenses';

/**
 * The four Profit & Financial Dashboard cards, plus <ProfitCalculations>: one section per
 * card with the formula (filled with the real numbers) and the records it was built from,
 * with links to the page each figure comes from. The sections always stay on the page;
 * clicking a card scrolls to its section.
 *
 *  1. Total Expense  = Total Spent (Expenses) + Paid Salaries (Payroll)
 *  2. Total Revenue  = Received In (Sales Invoices)
 *  3. Net Profit     = Received In − (Disbursed / Paid on Purchase Invoices + Total Spent)
 *  4. Average Margin = Net Profit ÷ Received In × 100
 */

type CardKey = 'expense' | 'revenue' | 'profit' | 'margin';
type SourceKey = 'receivedIn' | 'purchasePaid' | 'expensesSpent' | 'salariesPaid';

const SOURCES: Record<
  SourceKey,
  {
    title: string;
    from: string;
    href: string;
    linkText: string;
    countText: (n: number) => string;
    recordHref?: (id: string) => string;
    /** The table column the card's total adds up. */
    totalKey: string;
  }
> = {
  receivedIn: {
    title: 'Received In',
    from: 'Invoices → Sales Invoices',
    href: '/finance/invoices?tab=sales',
    linkText: 'Open Sales Invoices',
    countText: (n) => `${n} sales invoice${n === 1 ? '' : 's'} with money received`,
    recordHref: (id) => `/finance/invoices/${id}`,
    totalKey: 'received',
  },
  purchasePaid: {
    title: 'Disbursed / Paid',
    from: 'Invoices → Purchase Invoices',
    href: '/finance/invoices?tab=purchase_invoices',
    linkText: 'Open Purchase Invoices',
    countText: (n) => `${n} purchase invoice${n === 1 ? '' : 's'} with vendor payments`,
    recordHref: (id) => `/purchase-orders?id=${id}&step=3`,
    totalKey: 'paid',
  },
  expensesSpent: {
    title: 'Total Spent',
    from: 'Payments → Expenses',
    href: '/finance/expenses',
    linkText: 'Open Expenses',
    countText: (n) => `${n} company expense${n === 1 ? '' : 's'}`,
    totalKey: 'amount',
  },
  salariesPaid: {
    title: 'Paid Salaries',
    from: 'Payroll → slips marked Paid',
    href: '/finance/payroll',
    linkText: 'Open Payroll',
    countText: (n) => `${n} salary slip${n === 1 ? '' : 's'} paid`,
    totalKey: 'net',
  },
};

const CARD_ORDER: CardKey[] = ['expense', 'revenue', 'profit', 'margin'];
const sectionId = (k: CardKey) => `profit-calc-${k}`;
const HIGHLIGHT = ['ring-2', 'ring-[#8B2424]/30', 'shadow-md'];

/** Scroll to a card's calculation section and flash it briefly. */
function scrollToSection(k: CardKey) {
  const el = document.getElementById(sectionId(k));
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  el.classList.add(...HIGHLIGHT);
  window.setTimeout(() => el.classList.remove(...HIGHLIGHT), 1600);
}

export function ProfitSummaryCards({ overview }: { overview: ProfitOverview | null }) {
  const ready = Boolean(overview);
  const o = overview;

  const netProfit = o?.netProfit ?? 0;
  const margin = o?.averageMargin ?? 0;
  const isProfitable = netProfit >= 0;

  const cards: Array<{
    key: CardKey;
    label: string;
    value: string;
    hint: string;
    accent: string;
    iconBox: string;
    valueClass: string;
    icon: React.ReactNode;
    extra?: React.ReactNode;
  }> = [
    {
      key: 'expense',
      label: 'Total Expense',
      value: formatPaise(o?.totalExpense ?? 0),
      hint: 'Expenses + paid salaries',
      accent: 'border-l-[#F77F00]',
      iconBox: 'bg-amber-50 text-[#F77F00]',
      valueClass: 'text-gray-900',
      icon: <CreditCard className="w-4 h-4" />,
    },
    {
      key: 'revenue',
      label: 'Total Revenue',
      value: formatPaise(o?.totalRevenue ?? 0),
      hint: 'Received on sales invoices',
      accent: 'border-l-[#4361EE]',
      iconBox: 'bg-blue-50 text-[#4361EE]',
      valueClass: 'text-gray-900',
      icon: <DollarSign className="w-4 h-4" />,
    },
    {
      key: 'profit',
      label: 'Net Profit',
      value: formatPaise(netProfit),
      hint: 'Received − (vendor payouts + expenses)',
      accent: isProfitable ? 'border-l-[#06D6A0]' : 'border-l-[#E63946]',
      iconBox: isProfitable ? 'bg-emerald-50 text-[#06D6A0]' : 'bg-red-50 text-[#E63946]',
      valueClass: isProfitable ? 'text-emerald-700' : 'text-red-700',
      icon: isProfitable ? <TrendingUp className="w-4 h-4" /> : <TrendingDown className="w-4 h-4" />,
    },
    {
      key: 'margin',
      label: 'Average Margin',
      value: formatPercent(margin),
      hint: 'Net profit as % of revenue',
      accent: 'border-l-indigo-600',
      iconBox: 'bg-indigo-50 text-indigo-600',
      valueClass: margin < 0 ? 'text-red-700' : 'text-gray-900',
      icon: <span className="font-bold text-xs">%</span>,
      extra: (
        <div className="w-full bg-gray-100 h-1.5 rounded-full mt-2 overflow-hidden">
          <div
            className="bg-indigo-600 h-full rounded-full transition-all duration-500"
            style={{ width: `${Math.min(100, Math.max(0, margin))}%` }}
          />
        </div>
      ),
    },
  ];

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {cards.map((c) => {
          return (
            <button
              key={c.key}
              type="button"
              onClick={() => scrollToSection(c.key)}
              title="See how this is calculated"
              className={`group text-left bg-white rounded-xl shadow-xs border border-gray-100 border-l-4 p-5 transition-all hover:shadow-md ${c.accent}`}
            >
              <div className="flex items-center justify-between text-gray-500 mb-2">
                <span className="text-xs font-semibold uppercase tracking-wider">{c.label}</span>
                <div className={`p-2 rounded-lg ${c.iconBox}`}>{c.icon}</div>
              </div>
              {ready ? (
                <div className={`text-2xl font-bold tracking-tight ${c.valueClass}`}>{c.value}</div>
              ) : (
                <div className="h-8 w-32 rounded-md bg-gray-100 animate-pulse" />
              )}
              {c.extra}
              <div className="mt-2 flex items-center justify-between gap-2">
                <p className="text-xs text-gray-500">{c.hint}</p>
                <ArrowDown className="w-4 h-4 shrink-0 text-gray-300 transition-colors group-hover:text-[#8B2424]" />
              </div>
            </button>
          );
        })}
    </div>
  );
}

/** All four calculation sections, always shown; the cards scroll here. */
export function ProfitCalculations({
  overview,
  rangeLabel,
}: {
  overview: ProfitOverview | null;
  /** e.g. "All time", "Last 30 days". */
  rangeLabel: string;
}) {
  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-sm font-bold text-gray-900 uppercase tracking-wider">How these numbers are calculated</h2>
        <p className="text-[11px] text-gray-500">
          Period: <strong className="text-gray-700">{rangeLabel}</strong> · dated by invoice date, purchase-invoice date,
          expense paid-on date and salary paid date. Open a page below for the full list.
        </p>
      </div>
      {CARD_ORDER.map((k) => (
        <CalculationPanel key={k} card={k} overview={overview} />
      ))}
    </section>
  );
}

/* -------------------------------------------------------------------------- */

/** Colours per source: the formula chip and the source box share them, so they are easy to match. */
const SOURCE_STYLE: Record<SourceKey, { chip: string; chipLabel: string; top: string; dot: string; total: string }> = {
  receivedIn: {
    chip: 'bg-blue-50 border-blue-200 text-blue-900',
    chipLabel: 'text-blue-600',
    top: 'border-t-[#4361EE]',
    dot: 'bg-[#4361EE]',
    total: 'text-blue-700',
  },
  purchasePaid: {
    chip: 'bg-rose-50 border-rose-200 text-rose-900',
    chipLabel: 'text-rose-700',
    top: 'border-t-[#8B2424]',
    dot: 'bg-[#8B2424]',
    total: 'text-[#8B2424]',
  },
  expensesSpent: {
    chip: 'bg-amber-50 border-amber-200 text-amber-900',
    chipLabel: 'text-amber-700',
    top: 'border-t-[#F77F00]',
    dot: 'bg-[#F77F00]',
    total: 'text-amber-700',
  },
  salariesPaid: {
    chip: 'bg-violet-50 border-violet-200 text-violet-900',
    chipLabel: 'text-violet-600',
    top: 'border-t-violet-500',
    dot: 'bg-violet-500',
    total: 'text-violet-700',
  },
};

/** Colours per section, matching its summary card. */
const SECTION_STYLE: Record<CardKey, { panel: string; title: string; icon: string; result: string }> = {
  expense: {
    panel: 'border-l-[#F77F00] bg-amber-50/50',
    title: 'text-amber-900',
    icon: 'bg-amber-100 text-[#F77F00]',
    result: 'bg-[#F77F00] border-[#F77F00]',
  },
  revenue: {
    panel: 'border-l-[#4361EE] bg-blue-50/50',
    title: 'text-blue-900',
    icon: 'bg-blue-100 text-[#4361EE]',
    result: 'bg-[#4361EE] border-[#4361EE]',
  },
  profit: {
    panel: 'border-l-[#06D6A0] bg-emerald-50/50',
    title: 'text-emerald-900',
    icon: 'bg-emerald-100 text-emerald-600',
    result: 'bg-emerald-600 border-emerald-600',
  },
  margin: {
    panel: 'border-l-indigo-600 bg-indigo-50/50',
    title: 'text-indigo-900',
    icon: 'bg-indigo-100 text-indigo-600',
    result: 'bg-indigo-600 border-indigo-600',
  },
};

function Term({
  label,
  value,
  src,
  result,
  neg,
}: {
  label: string;
  value: string;
  /** A source figure: coloured like its source box. */
  src?: SourceKey;
  /** The answer: solid chip in the section colour. */
  result?: string;
  /** A negative answer: red. */
  neg?: boolean;
}) {
  const cls = neg
    ? 'bg-red-600 border-red-600 text-white'
    : result
      ? `${result} text-white`
      : src
        ? SOURCE_STYLE[src].chip
        : 'bg-emerald-50 border-emerald-200 text-emerald-900';
  const labelCls = neg || result ? 'text-white/80' : src ? SOURCE_STYLE[src].chipLabel : 'text-emerald-700';
  return (
    <span className={`inline-flex flex-col rounded-lg border px-3 py-1.5 shadow-2xs ${cls}`}>
      <span className={`text-[10px] font-semibold uppercase tracking-wide ${labelCls}`}>{label}</span>
      <span className="text-sm font-bold font-mono">{value}</span>
    </span>
  );
}

const Op = ({ children }: { children: React.ReactNode }) => (
  <span className="text-lg font-bold text-gray-400">{children}</span>
);

/** A record's display parts for the compact list: first column, second column + date, card total. */
function rowParts(cols: ProfitOverviewColumn[], row: ProfitOverviewRow, totalKey: string) {
  const textCols = cols.filter((c) => c.type === 'text' || c.type === 'category');
  const dateCol = cols.find((c) => c.type === 'date');
  const label = String(row[textCols[0]?.key] ?? '—');
  const second = textCols[1] ? row[textCols[1].key] : '';
  const sub = [second ? (textCols[1].type === 'category' ? expenseCategoryLabel(String(second)) : String(second)) : '',
    dateCol && row[dateCol.key] ? formatDate(String(row[dateCol.key])) : '']
    .filter(Boolean)
    .join(' · ');
  return { label, sub, amount: Number(row[totalKey] ?? 0) };
}

function SourceCard({ k, source }: { k: SourceKey; source: ProfitOverviewSource }) {
  const meta = SOURCES[k];
  const style = SOURCE_STYLE[k];
  return (
    <div className={`flex flex-col rounded-xl border border-gray-200 border-t-4 bg-white p-4 shadow-2xs ${style.top}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-xs font-bold text-gray-900">
            <span className={`h-2 w-2 rounded-full ${style.dot}`} />
            {meta.title}
          </p>
          <p className="text-[11px] text-gray-500">From {meta.from}</p>
        </div>
        <p className={`text-sm font-bold font-mono ${style.total}`}>{formatPaise(source.total)}</p>
      </div>
      <p className="mt-1 text-[11px] text-gray-500">{meta.countText(source.count)}</p>

      <div className="mt-3 flex-1 divide-y divide-gray-100 border-t border-gray-100">
        {source.rows.length === 0 ? (
          <p className="py-3 text-center text-[11px] italic text-gray-400">No records in this period</p>
        ) : (
          source.rows.map((row) => {
            const { label, sub, amount } = rowParts(source.columns, row, meta.totalKey);
            const line = (
              <div className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-gray-800">{label}</p>
                  {sub && <p className="truncate text-[11px] text-gray-500">{sub}</p>}
                </div>
                <span className="shrink-0 text-xs font-mono font-semibold text-gray-900">{formatPaise(amount)}</span>
              </div>
            );
            return meta.recordHref ? (
              <Link key={row.id} href={meta.recordHref(row.id)} className="-mx-1 block rounded-md px-1 hover:bg-gray-50">
                {line}
              </Link>
            ) : (
              <div key={row.id}>{line}</div>
            );
          })
        )}
        {source.count > source.rows.length && (
          <p className="pt-2 text-[11px] text-gray-400">
            Showing latest {source.rows.length} of {source.count}
          </p>
        )}
      </div>

      <Link
        href={meta.href}
        className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-[#8B2424] hover:text-[#6E1D1D]"
      >
        {meta.linkText}
        <ArrowRight className="w-3.5 h-3.5" />
      </Link>
    </div>
  );
}

/* --------------------------------------------------------------- Excel export */

/** The sources each section is built from (shown side by side, and exported together). */
const SECTION_SOURCES: Record<CardKey, SourceKey[]> = {
  expense: ['expensesSpent', 'salariesPaid'],
  revenue: ['receivedIn'],
  profit: ['receivedIn', 'purchasePaid', 'expensesSpent'],
  margin: ['receivedIn', 'purchasePaid', 'expensesSpent'],
};

const SECTION_TITLES: Record<CardKey, string> = {
  expense: 'Total Expense',
  revenue: 'Total Revenue',
  profit: 'Net Profit',
  margin: 'Average Margin',
};

const pad2 = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const dmy = (s: string) => {
  const [y, m, d] = s.split('-');
  return `${d}/${m}/${y}`;
};

type PresetKey = 'this_month' | 'last_month' | 'last_3_months' | 'this_fy' | 'last_fy' | 'all';

const PRESETS: Array<{ key: PresetKey; label: string }> = [
  { key: 'this_month', label: 'This month' },
  { key: 'last_month', label: 'Last month' },
  { key: 'last_3_months', label: 'Last 3 months' },
  { key: 'this_fy', label: 'This financial year' },
  { key: 'last_fy', label: 'Last financial year' },
  { key: 'all', label: 'All time' },
];

/** Date window for a preset (financial year = April to March). */
function presetWindow(key: PresetKey): { from: string; to: string } {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const fyStart = m >= 3 ? y : y - 1;
  switch (key) {
    case 'this_month':
      return { from: ymd(new Date(y, m, 1)), to: ymd(now) };
    case 'last_month':
      return { from: ymd(new Date(y, m - 1, 1)), to: ymd(new Date(y, m, 0)) };
    case 'last_3_months':
      return { from: ymd(new Date(y, m - 2, 1)), to: ymd(now) };
    case 'this_fy':
      return { from: ymd(new Date(fyStart, 3, 1)), to: ymd(now) };
    case 'last_fy':
      return { from: ymd(new Date(fyStart - 1, 3, 1)), to: ymd(new Date(fyStart, 2, 31)) };
    default:
      return { from: '', to: '' };
  }
}

const xlsxValue = (col: ProfitOverviewColumn, v: string | number | null | undefined): XlsxCell => {
  if (v === null || v === undefined || v === '') return '';
  if (col.type === 'money') return { v: Number(v) / 100, s: 'money' };
  if (col.type === 'date') return new Date(String(v)).toLocaleDateString('en-GB');
  if (col.type === 'category') return expenseCategoryLabel(String(v));
  return String(v);
};

/** One sheet per source: every record, then a total row under the column the card adds up. */
function sourceSheet(k: SourceKey, data: ProfitOverviewSource): XlsxSheet {
  const meta = SOURCES[k];
  const header: XlsxCell[] = data.columns.map((c) => ({ v: c.type === 'money' ? `${c.label} (Rs.)` : c.label, s: 'header' }));
  const body: XlsxCell[][] = data.rows.map((row) => data.columns.map((c) => xlsxValue(c, row[c.key])));
  const total: XlsxCell[] = data.columns.map((c, i) =>
    i === 0
      ? { v: `Total (${data.count} record${data.count === 1 ? '' : 's'})`, s: 'bold' }
      : c.key === meta.totalKey
        ? { v: data.total / 100, s: 'moneyBold' }
        : '',
  );
  const widths = data.columns.map((c, i) => {
    const lengths = [String((header[i] as { v: string }).v).length, ...body.map((r) => {
      const cell = r[i];
      const v = cell && typeof cell === 'object' ? cell.v : cell;
      return typeof v === 'number' ? 14 : String(v ?? '').length;
    })];
    return Math.min(50, Math.max(...lengths) + 2);
  });
  return { name: meta.title, rows: [header, ...body, [], total], widths };
}

async function exportSection(card: CardKey, window: { from: string; to: string }) {
  const keys = SECTION_SOURCES[card];
  const fetched = await Promise.all(
    keys.map((k) => financeApi.exportProfitSource(k, { fromDate: window.from || undefined, toDate: window.to || undefined })),
  );
  const data = Object.fromEntries(keys.map((k, i) => [k, fetched[i]])) as Partial<Record<SourceKey, ProfitOverviewSource>>;
  const t = (k: SourceKey) => data[k]?.total ?? 0;

  const period = window.from || window.to
    ? `${window.from ? dmy(window.from) : 'Start'} to ${window.to ? dmy(window.to) : 'Today'}`
    : 'All time';
  const title = SECTION_TITLES[card];

  const summary: XlsxCell[][] = [
    [{ v: `${title} — calculation`, s: 'title' }],
    [{ v: `Period: ${period}`, s: 'muted' }],
    [{ v: `Generated: ${new Date().toLocaleString('en-IN')}`, s: 'muted' }],
    [],
    [
      { v: 'Item', s: 'header' },
      { v: 'Source', s: 'header' },
      { v: 'Records', s: 'header' },
      { v: 'Amount (Rs.)', s: 'header' },
    ],
    ...keys.map((k) => [SOURCES[k].title, SOURCES[k].from, data[k]?.count ?? 0, { v: t(k) / 100, s: 'money' as const }]),
    [],
  ];

  const received = t('receivedIn');
  const netProfit = received - (t('purchasePaid') + t('expensesSpent'));
  if (card === 'expense') {
    summary.push([{ v: 'Total Expense', s: 'bold' }, 'Total Spent + Paid Salaries', '', { v: (t('expensesSpent') + t('salariesPaid')) / 100, s: 'moneyBold' }]);
  } else if (card === 'revenue') {
    summary.push([{ v: 'Total Revenue', s: 'bold' }, 'Received In on Sales Invoices', '', { v: received / 100, s: 'moneyBold' }]);
  } else {
    summary.push([{ v: 'Net Profit', s: 'bold' }, 'Received In − (Disbursed / Paid + Total Spent)', '', { v: netProfit / 100, s: 'moneyBold' }]);
    if (card === 'margin') {
      const margin = received > 0 ? netProfit / received : 0;
      summary.push([{ v: 'Average Margin', s: 'bold' }, 'Net Profit ÷ Received In × 100', '', { v: margin, s: 'percentBold' }]);
    } else {
      summary.push([], [{ v: 'Paid salaries are part of Total Expense but are not taken off Net Profit.', s: 'muted' }]);
    }
  }
  const capped = keys.filter((k) => (data[k]?.count ?? 0) > (data[k]?.rows.length ?? 0));
  if (capped.length) {
    summary.push([], [{ v: `Only the first ${data[capped[0]]?.rows.length} records of ${capped.map((k) => SOURCES[k].title).join(', ')} are listed; totals cover all records.`, s: 'muted' }]);
  }

  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const periodSlug = window.from || window.to ? `${window.from || 'start'}_to_${window.to || ymd(new Date())}` : 'all-time';
  downloadXlsx(`${slug}_${periodSlug}`, [
    { name: 'Summary', rows: summary, widths: [22, 48, 10, 18] },
    ...keys.map((k) => sourceSheet(k, data[k] as ProfitOverviewSource)),
  ]);
}

function ExportSectionModal({ card, open, onClose }: { card: CardKey; open: boolean; onClose: () => void }) {
  const [preset, setPreset] = useState<PresetKey | 'custom'>('this_month');
  const [from, setFrom] = useState(() => presetWindow('this_month').from);
  const [to, setTo] = useState(() => presetWindow('this_month').to);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function pickPreset(key: PresetKey) {
    const w = presetWindow(key);
    setPreset(key);
    setFrom(w.from);
    setTo(w.to);
    setError(null);
  }

  async function handleDownload() {
    if (from && to && from > to) {
      setError('The start date is after the end date.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await exportSection(card, { from, to });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setBusy(false);
    }
  }

  const sourceNames = SECTION_SOURCES[card].map((k) => SOURCES[k].title).join(', ');

  return (
    <Modal open={open} onClose={onClose} title={`Export ${SECTION_TITLES[card]}`} className="max-w-lg!">
      <div className="space-y-4">
        <p className="text-xs text-gray-500">
          Downloads an Excel file with a <strong>Summary</strong> sheet (the calculation) and one sheet for each source: {sourceNames}.
        </p>

        <div>
          <p className="mb-1.5 text-[10px] font-bold uppercase text-gray-400">Date range</p>
          <div className="flex flex-wrap gap-1.5">
            {PRESETS.map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => pickPreset(p.key)}
                className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                  preset === p.key
                    ? 'border-[#8B2424] bg-[#8B2424] text-white'
                    : 'border-gray-200 bg-white text-gray-600 hover:border-gray-300'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <DatePicker
            label="From"
            value={from}
            max={to || undefined}
            placeholder="Beginning"
            onChange={(v) => {
              setFrom(v);
              setPreset('custom');
            }}
          />
          <DatePicker
            label="To"
            value={to}
            min={from || undefined}
            placeholder="Today"
            onChange={(v) => {
              setTo(v);
              setPreset('custom');
            }}
          />
        </div>
        <p className="text-[11px] text-gray-500">
          Leave a date empty for no limit on that side. Records are dated by invoice date, purchase-invoice date, expense
          paid-on date and salary paid date.
        </p>

        {error && <p className="text-xs font-medium text-red-600">{error}</p>}

        <div className="flex justify-end gap-2 border-t border-gray-100 pt-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-gray-200 px-4 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleDownload}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#8B2424] px-4 py-2 text-xs font-bold text-white hover:bg-[#A8383B] disabled:opacity-60"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
            {busy ? 'Preparing…' : 'Download Excel'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function CalculationPanel({ card, overview }: { card: CardKey; overview: ProfitOverview | null }) {
  const titles = SECTION_TITLES;
  const [exportOpen, setExportOpen] = useState(false);
  const negative = card === 'profit' ? (overview?.netProfit ?? 0) < 0 : card === 'margin' ? (overview?.averageMargin ?? 0) < 0 : false;
  const theme = negative
    ? { ...SECTION_STYLE[card], panel: 'border-l-[#E63946] bg-red-50/50', title: 'text-red-900', icon: 'bg-red-100 text-[#E63946]' }
    : SECTION_STYLE[card];
  const icons: Record<CardKey, React.ReactNode> = {
    expense: <CreditCard className="w-3.5 h-3.5" />,
    revenue: <DollarSign className="w-3.5 h-3.5" />,
    profit: negative ? <TrendingDown className="w-3.5 h-3.5" /> : <TrendingUp className="w-3.5 h-3.5" />,
    margin: <span className="text-xs font-bold">%</span>,
  };

  let formula: React.ReactNode = null;
  const sources = SECTION_SOURCES[card];
  let note: React.ReactNode = null;

  if (overview) {
    const o = overview;
    const p = (n: number) => formatPaise(n);
    if (card === 'expense') {
      formula = (
        <>
          <Term label="Total Spent" value={p(o.expensesSpent.total)} src="expensesSpent" />
          <Op>+</Op>
          <Term label="Paid Salaries" value={p(o.salariesPaid.total)} src="salariesPaid" />
          <Op>=</Op>
          <Term label="Total Expense" value={p(o.totalExpense)} result={SECTION_STYLE.expense.result} />
        </>
      );
    } else if (card === 'revenue') {
      formula = (
        <>
          <Term label="Received In (Sales Invoices)" value={p(o.receivedIn.total)} src="receivedIn" />
          <Op>=</Op>
          <Term label="Total Revenue" value={p(o.totalRevenue)} result={SECTION_STYLE.revenue.result} />
        </>
      );
      note = 'Only money actually received counts — the unpaid balance on sales invoices is not revenue yet. Proforma invoices are not included.';
    } else if (card === 'profit') {
      formula = (
        <>
          <Term label="Received In" value={p(o.receivedIn.total)} src="receivedIn" />
          <Op>−</Op>
          <Op>(</Op>
          <Term label="Disbursed / Paid" value={p(o.purchasePaid.total)} src="purchasePaid" />
          <Op>+</Op>
          <Term label="Total Spent" value={p(o.expensesSpent.total)} src="expensesSpent" />
          <Op>)</Op>
          <Op>=</Op>
          <Term label="Net Profit" value={p(o.netProfit)} result={SECTION_STYLE.profit.result} neg={o.netProfit < 0} />
        </>
      );
      note = (
        <>
          Paid salaries ({p(o.salariesPaid.total)}) are part of Total Expense but are <strong>not</strong> taken off here, as
          per this formula.
        </>
      );
    } else {
      formula = (
        <>
          <Term label="Net Profit" value={p(o.netProfit)} />
          <Op>÷</Op>
          <Term label="Received In" value={p(o.receivedIn.total)} src="receivedIn" />
          <Op>× 100</Op>
          <Op>=</Op>
          <Term label="Average Margin" value={formatPercent(o.averageMargin)} result={SECTION_STYLE.margin.result} neg={o.averageMargin < 0} />
        </>
      );
      note =
        o.receivedIn.total > 0
          ? 'Net Profit is built from the sources below.'
          : 'Nothing was received in this period, so the margin is shown as 0%.';
    }
  }

  return (
    <div
      id={sectionId(card)}
      className={`scroll-mt-6 rounded-xl border border-gray-200 border-l-4 p-5 transition-shadow duration-500 ${theme.panel}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className={`flex items-center gap-2 text-sm font-bold ${theme.title}`}>
          <span className={`flex h-7 w-7 items-center justify-center rounded-lg ${theme.icon}`}>{icons[card]}</span>
          {titles[card]}
        </h3>
        <button
          type="button"
          onClick={() => setExportOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 shadow-2xs transition hover:border-gray-300 hover:bg-gray-50"
          title={`Export ${titles[card]} data to Excel`}
        >
          <Download className="h-3.5 w-3.5" />
          Export
        </button>
      </div>
      <ExportSectionModal card={card} open={exportOpen} onClose={() => setExportOpen(false)} />

      {!overview ? (
        <div className="mt-4 h-24 rounded-lg bg-white/70 animate-pulse" />
      ) : (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-2">{formula}</div>
          {note && <p className="mt-2 text-[11px] text-gray-500">{note}</p>}

          <div
            className={`mt-4 grid grid-cols-1 gap-3 ${
              sources.length >= 3 ? 'lg:grid-cols-3' : sources.length === 2 ? 'md:grid-cols-2' : ''
            }`}
          >
            {sources.map((k) => (
              <SourceCard key={k} k={k} source={overview[k]} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
