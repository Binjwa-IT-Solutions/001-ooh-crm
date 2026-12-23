'use client';

import type { ReactNode } from 'react';
import type { B2csRow, GstRow, GstTotals, PurchaseGstReport, SalesGstReport } from '../../api';
import type { XlsxCell, XlsxSheet } from '@/shared/xlsx';

/**
 * Reports → Tax tables (GSTR-1, B2B, B2CS, GSTR-2): the same columns, in the same
 * order, as the Excel sheets Finance files. One column list drives both the on-screen
 * table and the Excel export, so the two never drift apart.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-05-02" → "02/05/2026" (GSTR-1 / GSTR-2 sheets). */
export const dmy = (iso: string) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');
/** "2026-05-02" → "02-May-2026" (B2B sheet). */
export const dMonY = (iso: string) => (iso ? `${iso.slice(8, 10)}-${MONTHS[Number(iso.slice(5, 7)) - 1]}-${iso.slice(0, 4)}` : '');
/** "23", "Madhya Pradesh" → "23-Madhya Pradesh". */
const pos = (code: string, name: string) => `${code}-${name}`;

const money = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

type Value = string | number | null;

export interface GstColumn<T> {
  label: string;
  /** Label of the grouping header above (e.g. "Place of Supply", "Amount of Tax"). */
  group?: string;
  value: (row: T) => Value;
  /** Rupee amount: right-aligned, 2 decimals, Excel money format. */
  money?: boolean;
  /** Right-aligned plain number (rates, codes). */
  num?: boolean;
  /** Column width in the Excel sheet (characters). */
  width?: number;
  /** On-screen only: custom cell (e.g. a checkbox). Excel still uses `value`. */
  render?: (row: T) => ReactNode;
}

/** Extra-rate rows of one invoice leave the invoice's own details blank (as in the samples). */
const first = (r: GstRow, v: Value): Value => (r.firstOfInvoice ? v : null);

export const GSTR1_COLUMNS: GstColumn<GstRow>[] = [
  { label: 'GSTIN', value: (r) => first(r, r.gstin), width: 18 },
  { label: 'Customer Name', value: (r) => first(r, r.name), width: 40 },
  { label: 'State Code', group: 'Place of Supply', value: (r) => first(r, r.stateCode), num: true, width: 10 },
  { label: 'State Name', group: 'Place of Supply', value: (r) => first(r, r.stateName), width: 18 },
  { label: 'Invoice Number', group: 'Invoice Details', value: (r) => first(r, r.invoiceNumber), width: 16 },
  { label: 'Invoice Date', group: 'Invoice Details', value: (r) => first(r, dmy(r.invoiceDate)), width: 12 },
  { label: 'Invoice Value', group: 'Invoice Details', value: (r) => first(r, r.invoiceValue), money: true, width: 14 },
  { label: 'Total Tax %', value: (r) => r.rate, num: true, width: 10 },
  { label: 'Taxable Value', value: (r) => r.taxable, money: true, width: 14 },
  { label: 'Central Tax Amt', group: 'Amount of Tax', value: (r) => r.cgst, money: true, width: 14 },
  { label: 'State/UT Tax Amt', group: 'Amount of Tax', value: (r) => r.sgst, money: true, width: 14 },
  { label: 'Integrated Tax Amt', group: 'Amount of Tax', value: (r) => r.igst, money: true, width: 15 },
  { label: 'Cess Amt.', group: 'Amount of Tax', value: (r) => r.cess, money: true, width: 10 },
  { label: 'Total Tax Amt', value: (r) => r.totalTax, money: true, width: 14 },
];

export const B2B_COLUMNS: GstColumn<GstRow>[] = [
  { label: 'GSTIN/UIN of Recipient', value: (r) => r.gstin, width: 20 },
  { label: 'Receiver Name', value: (r) => r.name, width: 40 },
  { label: 'Invoice Number', value: (r) => r.invoiceNumber, width: 16 },
  { label: 'Invoice date', value: (r) => dMonY(r.invoiceDate), width: 13 },
  { label: 'Invoice Value', value: (r) => r.invoiceValue, money: true, width: 14 },
  { label: 'Place Of Supply', value: (r) => pos(r.stateCode, r.stateName), width: 20 },
  { label: 'Reverse Charge', value: () => 'N', width: 9 },
  { label: 'Applicable % of Tax Rate', value: () => null, width: 12 },
  { label: 'Invoice Type', value: () => 'Regular B2B', width: 13 },
  { label: 'E-Commerce GSTIN', value: () => null, width: 16 },
  { label: 'Rate', value: (r) => r.rate, num: true, width: 7 },
  { label: 'Taxable Value', value: (r) => r.taxable, money: true, width: 14 },
  { label: 'Cess Amount', value: (r) => r.cess, money: true, width: 11 },
];

export const B2CS_COLUMNS: GstColumn<B2csRow>[] = [
  { label: 'Type', value: (r) => r.type, width: 8 },
  { label: 'Place Of Supply', value: (r) => pos(r.stateCode, r.stateName), width: 22 },
  { label: 'Applicable % of Tax Rate', value: () => null, width: 12 },
  { label: 'Rate', value: (r) => r.rate, num: true, width: 7 },
  { label: 'Taxable Value', value: (r) => r.taxable, money: true, width: 14 },
  { label: 'Cess Amount', value: (r) => r.cess, money: true, width: 11 },
  { label: 'E-Commerce GSTIN', value: () => null, width: 16 },
];

export const GSTR2_COLUMNS: GstColumn<GstRow>[] = [
  { label: 'GSTIN', value: (r) => first(r, r.gstin), width: 18 },
  { label: 'Supplier Name', value: (r) => first(r, r.name), width: 40 },
  { label: 'State Code', group: 'Place of Supply', value: (r) => first(r, r.stateCode), num: true, width: 10 },
  { label: 'State Name', group: 'Place of Supply', value: (r) => first(r, r.stateName), width: 16 },
  { label: 'Invoice Number', group: 'Invoice Details', value: (r) => first(r, r.invoiceNumber), width: 16 },
  { label: 'Original Invoice Number', group: 'Invoice Details', value: (r) => first(r, r.originalInvoiceNumber || null), width: 16 },
  { label: 'Invoice Date', group: 'Invoice Details', value: (r) => first(r, dmy(r.invoiceDate)), width: 12 },
  { label: 'Invoice Value', group: 'Invoice Details', value: (r) => first(r, r.invoiceValue), money: true, width: 14 },
  { label: 'Total Tax %', value: (r) => r.rate, num: true, width: 10 },
  { label: 'Taxable Value', value: (r) => r.taxable, money: true, width: 14 },
  { label: 'CGST Amt.', group: 'Amount of Tax', value: (r) => r.cgst, money: true, width: 12 },
  { label: 'SGST Amt.', group: 'Amount of Tax', value: (r) => r.sgst, money: true, width: 12 },
  { label: 'IGST Amt.', group: 'Amount of Tax', value: (r) => r.igst, money: true, width: 12 },
  { label: 'Cess Amt.', group: 'Amount of Tax', value: (r) => r.cess, money: true, width: 10 },
  { label: 'Total Tax Amt', value: (r) => r.totalTax, money: true, width: 14 },
];

/** Totals row for GSTR-1 / GSTR-2, lined up under their columns. */
function totalsRow(cols: GstColumn<GstRow>[], t: GstTotals): Value[] {
  const byLabel: Record<string, number> = {
    'Invoice Value': t.invoiceValue,
    'Taxable Value': t.taxable,
    'Central Tax Amt': t.cgst,
    'State/UT Tax Amt': t.sgst,
    'Integrated Tax Amt': t.igst,
    'CGST Amt.': t.cgst,
    'SGST Amt.': t.sgst,
    'IGST Amt.': t.igst,
    'Cess Amt.': t.cess,
    'Total Tax Amt': t.totalTax,
  };
  return cols.map((c, i) => (i === 0 ? 'Total' : c.label in byLabel ? byLabel[c.label] : null));
}

/** Group header cells: the group label once over its columns, blank elsewhere. */
function groupRow<T>(cols: GstColumn<T>[]): Value[] {
  return cols.map((c, i) => (c.group && cols[i - 1]?.group !== c.group ? c.group : null));
}

/* ------------------------------------------------------------- on screen */

export function SummaryStrip({ items }: { items: Array<{ label: string; value: string }> }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      {items.map((it) => (
        <div key={it.label} className="rounded-xl border border-gray-200 bg-white px-4 py-3 shadow-2xs">
          <p className="text-[10px] font-bold uppercase tracking-wide text-gray-400">{it.label}</p>
          <p className="mt-1 text-base font-bold text-gray-900">{it.value}</p>
        </div>
      ))}
    </div>
  );
}

export function GstTable<T>({
  columns,
  rows,
  totals,
  empty,
  rowKey,
}: {
  columns: GstColumn<T>[];
  rows: T[];
  /** Optional bottom row, one cell per column. */
  totals?: Value[];
  empty: string;
  rowKey: (row: T, index: number) => string;
}) {
  const hasGroups = columns.some((c) => c.group);
  // Group header cells: one cell spanning each run of columns with the same group.
  const spans: Array<{ label: string | null; span: number }> = [];
  for (const c of columns) {
    const last = spans[spans.length - 1];
    if (last && c.group && last.label === c.group) last.span += 1;
    else spans.push({ label: c.group ?? null, span: 1 });
  }
  const cell = (c: GstColumn<T>, v: Value) =>
    v === null || v === '' ? '' : c.money && typeof v === 'number' ? money(v) : String(v);
  const align = (c: GstColumn<T>) => (c.money || c.num ? 'text-right' : 'text-left');

  return (
    <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-2xs">
      <table className="min-w-full border-collapse text-xs">
        <thead className="bg-gray-50 text-[11px] text-gray-600">
          {hasGroups && (
            <tr>
              {spans.map((g, i) =>
                g.label ? (
                  <th
                    key={i}
                    colSpan={g.span}
                    className="border-b border-x border-gray-200 px-3 pt-2 pb-1 text-center text-[10px] font-bold uppercase tracking-wide text-gray-400"
                  >
                    {g.label}
                  </th>
                ) : (
                  <th key={i} />
                ),
              )}
            </tr>
          )}
          <tr>
            {columns.map((c) => (
              <th key={c.label} className={`whitespace-nowrap border-b border-gray-200 px-3 py-2 font-bold ${align(c)}`}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length} className="px-3 py-10 text-center text-gray-400">
                {empty}
              </td>
            </tr>
          ) : (
            rows.map((r, i) => (
              <tr key={rowKey(r, i)} className="hover:bg-gray-50/60">
                {columns.map((c) => (
                  <td key={c.label} className={`whitespace-nowrap px-3 py-2 text-gray-800 ${align(c)} ${c.money ? 'font-mono' : ''}`}>
                    {c.render ? c.render(r) : cell(c, c.value(r))}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
        {totals && rows.length > 0 && (
          <tfoot className="border-t-2 border-gray-300 bg-gray-50 font-bold text-gray-900">
            <tr>
              {columns.map((c, i) => (
                <td key={c.label} className={`whitespace-nowrap px-3 py-2 ${align(c)} ${c.money ? 'font-mono' : ''}`}>
                  {totals[i] === null ? '' : typeof totals[i] === 'number' ? money(totals[i] as number) : totals[i]}
                </td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

export const gstr1Totals = (t: GstTotals) => totalsRow(GSTR1_COLUMNS, t);
export const gstr2Totals = (t: GstTotals) => totalsRow(GSTR2_COLUMNS, t);

/* ----------------------------------------------------------------- Excel */

export function toCells<T>(cols: GstColumn<T>[], values: Value[], bold = false): XlsxCell[] {
  return values.map((v, i) =>
    cols[i].money && typeof v === 'number' ? { v, s: bold ? 'moneyBold' : 'money' } : bold && v !== null ? { v, s: 'bold' } : v,
  );
}

export function tableRows<T>(cols: GstColumn<T>[], rows: T[]): XlsxCell[][] {
  const out: XlsxCell[][] = [];
  if (cols.some((c) => c.group)) out.push(groupRow(cols).map((v) => (v ? { v, s: 'header' as const } : null)));
  out.push(cols.map((c) => ({ v: c.label, s: 'header' as const })));
  for (const r of rows) out.push(toCells(cols, cols.map((c) => c.value(r))));
  return out;
}

const periodLine = (from: string, to: string) => ({ v: `Period: ${dmy(from)} to ${dmy(to)} (by invoice date)`, s: 'muted' as const });

export function gstr1Sheet(rep: SalesGstReport): XlsxSheet {
  return {
    name: 'GSTR-1',
    widths: GSTR1_COLUMNS.map((c) => c.width ?? 12),
    rows: [
      [{ v: 'Sales', s: 'title' }],
      [periodLine(rep.range.from, rep.range.to)],
      ...tableRows(GSTR1_COLUMNS, rep.gstr1.rows),
      toCells(GSTR1_COLUMNS, gstr1Totals(rep.gstr1.totals), true),
    ],
  };
}

export function b2bSheet(rep: SalesGstReport): XlsxSheet {
  const s = rep.b2b.summary;
  const blanks = (n: number) => Array<XlsxCell>(n).fill(null);
  // Summary block laid out as in the B2B sample: labels over their columns.
  return {
    name: 'b2b',
    widths: B2B_COLUMNS.map((c) => c.width ?? 12),
    rows: [
      [{ v: 'Summary For B2B', s: 'title' }],
      [periodLine(rep.range.from, rep.range.to)],
      [{ v: 'No. of Recipients', s: 'header' }, null, { v: 'No. of Invoices', s: 'header' }, null, { v: 'Total Invoice Value', s: 'header' }, ...blanks(6), { v: 'Total Taxable', s: 'header' }, { v: 'Total Cess', s: 'header' }],
      [s.recipients, null, s.invoices, null, { v: s.invoiceValue, s: 'money' }, ...blanks(6), { v: s.taxable, s: 'money' }, { v: s.cess, s: 'money' }],
      ...tableRows(B2B_COLUMNS, rep.b2b.rows),
    ],
  };
}

export function b2csSheet(rep: SalesGstReport): XlsxSheet {
  const s = rep.b2cs.summary;
  return {
    name: 'b2cs',
    widths: B2CS_COLUMNS.map((c) => c.width ?? 12),
    rows: [
      [{ v: 'Summary For B2CS', s: 'title' }],
      [periodLine(rep.range.from, rep.range.to)],
      [null, null, null, null, { v: 'Total Taxable Value', s: 'header' }, { v: 'Total Cess', s: 'header' }],
      [null, null, null, null, { v: s.taxable, s: 'money' }, { v: s.cess, s: 'money' }],
      ...tableRows(B2CS_COLUMNS, rep.b2cs.rows),
    ],
  };
}

export function gstr2Sheet(rep: PurchaseGstReport): XlsxSheet {
  return {
    name: 'GSTR-2',
    widths: GSTR2_COLUMNS.map((c) => c.width ?? 12),
    rows: [
      [{ v: 'Purchase', s: 'title' }],
      [periodLine(rep.range.from, rep.range.to)],
      ...tableRows(GSTR2_COLUMNS, rep.gstr2.rows),
      toCells(GSTR2_COLUMNS, gstr2Totals(rep.gstr2.totals), true),
    ],
  };
}

export { money as formatRupees };
