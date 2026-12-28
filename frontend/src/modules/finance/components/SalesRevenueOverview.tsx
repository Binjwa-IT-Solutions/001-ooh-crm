'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { AlertCircle, ArrowRight, CheckCircle, Clock, FileText, Info, LayoutList, BarChart3 } from 'lucide-react';
import { formatPaise, formatPercent } from '../utils/formatters';
import type { InvoicePayState, SalesOverview } from '../api';
import type { XlsxCell, XlsxSheet } from '@/shared/xlsx';

/**
 * Sales Revenue Dashboard sections. Plain terms throughout:
 *  Total Billed     — what we invoiced clients (sales invoice totals)
 *  Money Received   — what clients have actually paid on those invoices
 *  Still to Collect — what clients still owe (Billed − Received); "overdue" = past the due date
 *  Collected        — Money Received as a % of Total Billed
 */

// Validated pair (dataviz validator: CVD ΔE 22.2, normal 23.0). Received sits below 3:1
// contrast on white, so the monthly chart also has a table view.
const BILLED = '#257de0';
const RECEIVED = '#00b894';

// Status colours (fixed roles) — always shown with an icon + label, never colour alone.
const STATE_STYLE: Record<InvoicePayState, { color: string; icon: React.ReactNode; help: string }> = {
  paid: { color: '#0aac23', icon: <CheckCircle className="h-3.5 w-3.5" />, help: 'Nothing left to collect' },
  partly_paid: { color: '#fbb315', icon: <Clock className="h-3.5 w-3.5" />, help: 'Some money received, balance not yet due' },
  not_paid: { color: '#9ca3af', icon: <FileText className="h-3.5 w-3.5" />, help: 'No money received yet, not yet due' },
  overdue: { color: '#dc3c3d', icon: <AlertCircle className="h-3.5 w-3.5" />, help: 'Balance unpaid after the due date' },
};

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0);

/* ------------------------------------------------------------- summary cards */

export function SalesSummaryCards({ overview }: { overview: SalesOverview | null }) {
  const o = overview;
  const cards = [
    {
      label: 'Total Billed',
      value: formatPaise(o?.billed ?? 0),
      hint: `Invoiced to clients · ${o?.invoiceCount ?? 0} sales invoice${o?.invoiceCount === 1 ? '' : 's'}`,
      how: 'Sum of all sales invoice totals (cancelled invoices and proformas are not counted).',
      accent: 'border-l-[#4361EE]',
      iconBox: 'bg-blue-50 text-[#4361EE]',
      icon: <FileText className="h-4 w-4" />,
      extra: null as React.ReactNode,
      href: undefined as string | undefined,
    },
    {
      label: 'Money Received',
      value: formatPaise(o?.received ?? 0),
      hint: 'Actually paid by clients',
      how: 'Sum of payments received on sales invoices. Same as "Total Revenue" on the Profit dashboard.',
      accent: 'border-l-[#06D6A0]',
      iconBox: 'bg-emerald-50 text-[#06D6A0]',
      icon: <CheckCircle className="h-4 w-4" />,
      extra: null,
      href: undefined,
    },
    {
      label: 'Still to Collect',
      value: formatPaise(o?.toCollect ?? 0),
      hint: 'Clients still owe this',
      how: 'Unpaid balance left on sales invoices (Total Billed − Money Received).',
      accent: 'border-l-[#F77F00]',
      iconBox: 'bg-amber-50 text-[#F77F00]',
      icon: <Clock className="h-4 w-4" />,
      href: '/finance/invoices?status=outstanding',
      extra:
        o && o.overdue > 0 ? (
          <p className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-red-600">
            <AlertCircle className="h-3.5 w-3.5" />
            {formatPaise(o.overdue)} overdue · {o.overdueCount} invoice{o.overdueCount === 1 ? '' : 's'}
          </p>
        ) : null,
    },
    {
      label: 'Collected',
      value: formatPercent(o?.collectedPercent ?? 0),
      hint: 'Of the billed amount, received so far',
      how: 'Money Received ÷ Total Billed × 100.',
      accent: 'border-l-indigo-600',
      iconBox: 'bg-indigo-50 text-indigo-600',
      icon: <span className="text-xs font-bold">%</span>,
      href: undefined,
      extra: (
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-gray-100">
          <div
            className="h-full rounded-full bg-indigo-600 transition-all duration-500"
            style={{ width: `${Math.min(100, Math.max(0, o?.collectedPercent ?? 0))}%` }}
          />
        </div>
      ),
    },
  ];

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {cards.map((c) => {
        const cls = `rounded-xl border border-gray-100 border-l-4 bg-white p-5 shadow-xs ${c.accent}`;
        const body = (
          <>
          <div className="mb-2 flex items-center justify-between text-gray-500">
            <span className="flex items-center gap-1 text-xs font-semibold uppercase tracking-wider">
              {c.label}
              <span title={c.how} className="cursor-help text-gray-300 hover:text-gray-500">
                <Info className="h-3.5 w-3.5" />
              </span>
            </span>
            <div className={`rounded-lg p-2 ${c.iconBox}`}>{c.icon}</div>
          </div>
          {o ? (
            <div className="text-2xl font-bold tracking-tight text-gray-900">{c.value}</div>
          ) : (
            <div className="h-8 w-32 animate-pulse rounded-md bg-gray-100" />
          )}
          <p className="mt-1.5 text-xs text-gray-500">{c.hint}</p>
          {c.extra}
          </>
        );
        return c.href ? (
          <Link
            key={c.label}
            href={c.href}
            title="Click to see these invoices"
            className={`${cls} block cursor-pointer transition-shadow hover:shadow-md`}
          >
            {body}
          </Link>
        ) : (
          <div key={c.label} className={cls}>
            {body}
          </div>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------ monthly chart */

export function MonthlySalesChart({ monthly }: { monthly: SalesOverview['monthly'] }) {
  const [hover, setHover] = useState<number | null>(null);
  const [asTable, setAsTable] = useState(false);
  const max = Math.max(1, ...monthly.flatMap((m) => [m.billed, m.received]));
  const empty = monthly.every((m) => m.billed === 0 && m.received === 0);

  const W = 720;
  const H = 220;
  const pad = { l: 8, r: 8, t: 12, b: 26 };
  const plotH = H - pad.t - pad.b;
  const slot = (W - pad.l - pad.r) / Math.max(1, monthly.length);
  const barW = Math.min(18, (slot - 10) / 2);
  const y = (v: number) => pad.t + plotH - (v / max) * plotH;

  return (
    <div className="rounded-xl border border-gray-100 bg-white p-5 shadow-xs">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-gray-900">Billed vs received, by month</h3>
          <p className="text-xs text-gray-500">
            Last 12 months · billed by invoice date, received by the date the payment came in
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span className="flex items-center gap-1.5 text-xs text-gray-600">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: BILLED }} /> Billed
          </span>
          <span className="flex items-center gap-1.5 text-xs text-gray-600">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: RECEIVED }} /> Received
          </span>
          <button
            type="button"
            onClick={() => setAsTable((v) => !v)}
            className="inline-flex items-center gap-1 rounded-md border border-gray-200 px-2 py-1 text-[11px] font-semibold text-gray-600 hover:bg-gray-50"
          >
            {asTable ? <BarChart3 className="h-3.5 w-3.5" /> : <LayoutList className="h-3.5 w-3.5" />}
            {asTable ? 'Chart' : 'Table'}
          </button>
        </div>
      </div>

      {asTable ? (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-gray-100 text-[10px] uppercase tracking-wide text-gray-400">
                <th className="py-2 text-left font-semibold">Month</th>
                <th className="py-2 text-right font-semibold">Billed</th>
                <th className="py-2 text-right font-semibold">Received</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {monthly.map((m) => (
                <tr key={m.month}>
                  <td className="py-1.5 text-gray-700">{m.label}</td>
                  <td className="py-1.5 text-right font-mono text-gray-900">{formatPaise(m.billed)}</td>
                  <td className="py-1.5 text-right font-mono text-gray-900">{formatPaise(m.received)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : empty ? (
        <p className="py-16 text-center text-xs italic text-gray-400">No sales invoices or payments in the last 12 months</p>
      ) : (
        <div className="relative">
          <svg viewBox={`0 0 ${W} ${H}`} className="h-56 w-full" role="img" aria-label="Billed and received amounts per month">
            {[0.5, 1].map((f) => (
              <line key={f} x1={pad.l} x2={W - pad.r} y1={y(max * f)} y2={y(max * f)} stroke="#f3f4f6" strokeDasharray="4 4" />
            ))}
            <line x1={pad.l} x2={W - pad.r} y1={pad.t + plotH} y2={pad.t + plotH} stroke="#e5e7eb" />
            {monthly.map((m, i) => {
              const cx = pad.l + slot * i + slot / 2;
              const bars = [
                { v: m.billed, c: BILLED, x: cx - barW - 1 },
                { v: m.received, c: RECEIVED, x: cx + 1 },
              ];
              return (
                <g key={m.month} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
                  {/* hit target bigger than the bars */}
                  <rect x={pad.l + slot * i} y={pad.t} width={slot} height={plotH} fill={hover === i ? '#f9fafb' : 'transparent'} />
                  {bars.map((b, j) => {
                    const h = Math.max(b.v > 0 ? 2 : 0, pad.t + plotH - y(b.v));
                    const top = pad.t + plotH - h;
                    const r = Math.min(4, barW / 2, h);
                    // Rounded data end, square at the baseline.
                    const d = `M${b.x},${pad.t + plotH} V${top + r} Q${b.x},${top} ${b.x + r},${top} H${b.x + barW - r} Q${b.x + barW},${top} ${b.x + barW},${top + r} V${pad.t + plotH} Z`;
                    return h > 0 ? <path key={j} d={d} fill={b.c} /> : null;
                  })}
                  <text x={cx} y={H - 8} textAnchor="middle" className="fill-gray-400" fontSize="11">
                    {m.label}
                  </text>
                </g>
              );
            })}
          </svg>
          {hover !== null && (
            <div
              className="pointer-events-none absolute top-0 z-10 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs shadow-md"
              style={{
                left: `${((pad.l + slot * hover + slot / 2) / W) * 100}%`,
                transform: `translateX(${hover > monthly.length / 2 ? '-105%' : '5%'})`,
              }}
            >
              <p className="mb-1 font-semibold text-gray-900">{monthly[hover].label}</p>
              <p className="flex items-center gap-1.5 text-gray-600">
                <span className="h-2 w-2 rounded-sm" style={{ background: BILLED }} /> Billed
                <span className="ml-auto pl-3 font-mono text-gray-900">{formatPaise(monthly[hover].billed)}</span>
              </p>
              <p className="flex items-center gap-1.5 text-gray-600">
                <span className="h-2 w-2 rounded-sm" style={{ background: RECEIVED }} /> Received
                <span className="ml-auto pl-3 font-mono text-gray-900">{formatPaise(monthly[hover].received)}</span>
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------- invoice status */

export function InvoiceStatusBreakdown({ overview }: { overview: SalesOverview }) {
  const total = overview.invoiceCount;
  const rows = overview.byState;
  return (
    <div className="rounded-xl border border-gray-100 bg-white p-5 shadow-xs">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-gray-900">Where invoices stand</h3>
          <p className="text-xs text-gray-500">Sales invoices by how much has been paid</p>
        </div>
        <Link href="/finance/invoices?tab=sales" className="inline-flex items-center gap-1 text-xs font-semibold text-[#8B2424] hover:text-[#6E1D1D]">
          Open invoices <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      {total === 0 ? (
        <p className="py-10 text-center text-xs italic text-gray-400">No sales invoices in this period</p>
      ) : (
        <>
          {/* One stacked bar by invoice count, 2px gaps between segments */}
          <div className="flex h-3 w-full gap-[2px] overflow-hidden rounded-full">
            {rows
              .filter((r) => r.count > 0)
              .map((r) => (
                <div
                  key={r.key}
                  title={`${r.label}: ${r.count} invoice${r.count === 1 ? '' : 's'}`}
                  style={{ width: `${pct(r.count, total)}%`, background: STATE_STYLE[r.key].color }}
                />
              ))}
          </div>

          <table className="mt-4 w-full text-xs">
            <thead>
              <tr className="border-b border-gray-100 text-[10px] uppercase tracking-wide text-gray-400">
                <th className="py-2 text-left font-semibold">Status</th>
                <th className="py-2 text-right font-semibold">Invoices</th>
                <th className="py-2 text-right font-semibold">Billed</th>
                <th className="py-2 text-right font-semibold">Still to collect</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {rows.map((r) => (
                <tr key={r.key} title={STATE_STYLE[r.key].help}>
                  <td className="py-2">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-gray-800">
                      <span style={{ color: STATE_STYLE[r.key].color }}>{STATE_STYLE[r.key].icon}</span>
                      {r.label}
                    </span>
                    <span className="block pl-5 text-[11px] text-gray-400">{STATE_STYLE[r.key].help}</span>
                  </td>
                  <td className="py-2 text-right text-gray-700">
                    {r.count} <span className="text-gray-400">({pct(r.count, total)}%)</span>
                  </td>
                  <td className="py-2 text-right font-mono text-gray-700">{formatPaise(r.billed)}</td>
                  <td className="py-2 text-right font-mono font-semibold text-gray-900">{formatPaise(r.toCollect)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}

/* ---------------------------------------------------------- payment methods */

export function PaymentMethodsBreakdown({ overview }: { overview: SalesOverview }) {
  const rows = overview.byMethod;
  const total = rows.reduce((a, r) => a + r.amount, 0);
  const max = Math.max(1, ...rows.map((r) => r.amount));
  return (
    <div className="rounded-xl border border-gray-100 bg-white p-5 shadow-xs">
      <h3 className="text-base font-semibold text-gray-900">How clients paid</h3>
      <p className="mb-4 text-xs text-gray-500">Payments received on sales invoices in this period, by method</p>
      {rows.length === 0 ? (
        <p className="py-10 text-center text-xs italic text-gray-400">No payments received in this period</p>
      ) : (
        <div className="space-y-3">
          {rows.map((r) => (
            <div key={r.method} title={`${r.label}: ${formatPaise(r.amount)} from ${r.count} payment${r.count === 1 ? '' : 's'}`}>
              <div className="mb-1 flex items-baseline justify-between text-xs">
                <span className="font-semibold text-gray-800">
                  {r.label} <span className="font-normal text-gray-400">· {r.count} payment{r.count === 1 ? '' : 's'}</span>
                </span>
                <span className="font-mono text-gray-900">
                  {formatPaise(r.amount)} <span className="text-gray-400">({pct(r.amount, total)}%)</span>
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-gray-100">
                <div className="h-full rounded-full" style={{ width: `${(r.amount / max) * 100}%`, background: BILLED }} />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------- salesperson & client tables */

type MoneyRow = { name: string; invoices: number; billed: number; received: number; toCollect: number };

function MoneyTable({ title, subtitle, nameLabel, rows, empty }: { title: string; subtitle: string; nameLabel: string; rows: MoneyRow[]; empty: string }) {
  return (
    <div className="rounded-xl border border-gray-100 bg-white p-5 shadow-xs">
      <h3 className="text-base font-semibold text-gray-900">{title}</h3>
      <p className="mb-3 text-xs text-gray-500">{subtitle}</p>
      {rows.length === 0 ? (
        <p className="py-10 text-center text-xs italic text-gray-400">{empty}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-gray-100 text-[10px] uppercase tracking-wide text-gray-400">
                <th className="py-2 pr-2 text-left font-semibold">{nameLabel}</th>
                <th className="px-2 py-2 text-right font-semibold">Invoices</th>
                <th className="px-2 py-2 text-right font-semibold">Billed</th>
                <th className="px-2 py-2 text-right font-semibold">Received</th>
                <th className="px-2 py-2 text-right font-semibold">To collect</th>
                <th className="py-2 pl-2 text-right font-semibold">Collected</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {rows.map((r, i) => (
                <tr key={`${r.name}-${i}`} className="hover:bg-gray-50/70">
                  <td className="max-w-[12rem] truncate py-2 pr-2 font-semibold text-gray-900" title={r.name}>{r.name}</td>
                  <td className="px-2 py-2 text-right text-gray-600">{r.invoices}</td>
                  <td className="whitespace-nowrap px-2 py-2 text-right font-mono text-gray-700">{formatPaise(r.billed)}</td>
                  <td className="whitespace-nowrap px-2 py-2 text-right font-mono text-gray-700">{formatPaise(r.received)}</td>
                  <td className="whitespace-nowrap px-2 py-2 text-right font-mono font-semibold text-gray-900">{formatPaise(r.toCollect)}</td>
                  <td className="py-2 pl-2 text-right text-gray-600">{formatPercent(pct(r.received, r.billed))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function SalespersonTable({ overview }: { overview: SalesOverview }) {
  return (
    <MoneyTable
      title="Sales by salesperson"
      subtitle="The lead owner of each invoice's campaign or client"
      nameLabel="Salesperson"
      rows={overview.bySalesperson}
      empty="No sales invoices in this period"
    />
  );
}

export function TopClientsTable({ overview }: { overview: SalesOverview }) {
  return (
    <MoneyTable
      title="Top clients"
      subtitle="Clients billed the most in this period"
      nameLabel="Client"
      rows={overview.topClients}
      empty="No sales invoices in this period"
    />
  );
}

/* ---------------------------------------------------------------- Excel sheets */

const money = (paise: number): XlsxCell => ({ v: paise / 100, s: 'money' });
const head = (labels: string[]): XlsxCell[] => labels.map((v) => ({ v, s: 'header' as const }));

/** Workbook sheets for the page's Export button. */
export function salesOverviewSheets(o: SalesOverview, periodLabel: string): XlsxSheet[] {
  const tableRows = (rows: MoneyRow[]) =>
    rows.map((r) => [r.name, r.invoices, money(r.billed), money(r.received), money(r.toCollect), { v: pct(r.received, r.billed) / 100, s: 'percentBold' as const }]);
  const tableHead = (first: string) => head([first, 'Invoices', 'Billed (Rs.)', 'Received (Rs.)', 'To collect (Rs.)', 'Collected']);

  return [
    {
      name: 'Summary',
      widths: [26, 18, 60],
      rows: [
        [{ v: 'Sales Revenue — summary', s: 'title' }],
        [{ v: `Period: ${periodLabel} (by invoice date)`, s: 'muted' }],
        [{ v: `Generated: ${new Date().toLocaleString('en-IN')}`, s: 'muted' }],
        [],
        head(['Measure', 'Value', 'What it means']),
        ['Total Billed', money(o.billed), `Sum of ${o.invoiceCount} sales invoice totals (cancelled and proformas left out)`],
        ['Money Received', money(o.received), 'Payments received on sales invoices'],
        ['Still to Collect', money(o.toCollect), 'Unpaid balance on sales invoices'],
        ['   of which overdue', money(o.overdue), `${o.overdueCount} invoice(s) past their due date`],
        ['Collected', { v: o.collectedPercent / 100, s: 'percentBold' }, 'Money Received ÷ Total Billed'],
      ],
    },
    {
      name: 'By month',
      widths: [12, 18, 18],
      rows: [head(['Month', 'Billed (Rs.)', 'Received (Rs.)']), ...o.monthly.map((m) => [m.label, money(m.billed), money(m.received)])],
    },
    {
      name: 'Invoice status',
      widths: [16, 10, 18, 20],
      rows: [head(['Status', 'Invoices', 'Billed (Rs.)', 'To collect (Rs.)']), ...o.byState.map((s) => [s.label, s.count, money(s.billed), money(s.toCollect)])],
    },
    { name: 'By salesperson', widths: [26, 10, 18, 18, 18, 12], rows: [tableHead('Salesperson'), ...tableRows(o.bySalesperson)] },
    { name: 'Top clients', widths: [30, 10, 18, 18, 18, 12], rows: [tableHead('Client'), ...tableRows(o.topClients)] },
    {
      name: 'Payment methods',
      widths: [16, 10, 18],
      rows: [head(['Method', 'Payments', 'Amount (Rs.)']), ...o.byMethod.map((m) => [m.label, m.count, money(m.amount)])],
    },
  ];
}
