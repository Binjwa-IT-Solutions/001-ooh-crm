import { Invoice } from '../models/invoice.model.js';
import { PurchaseOrder } from '../../purchase-orders/purchase-order.model.js';
import { companyState, stateFromGstin, stateFromText, type GstState } from '../../../config/gstStates.js';

/**
 * Reports → Tax: the GST return tables Finance files, in the layouts of their Excel
 * sheets (GSTR-1, B2B, B2CS for sales; GSTR-2 for purchases).
 *
 * One row per invoice per tax rate — an invoice with 18% and 5% lines gives two rows.
 * Amounts are rupees with 2 decimals. Cess is always 0 (the CRM has no cess).
 *
 * Sales  = Sales Invoices (never proformas), every status except Cancelled.
 * Purchase = Purchase Invoices (POs converted to a purchase invoice), not Cancelled.
 */

export interface GstRange {
  /** YYYY-MM-DD, inclusive (India time). */
  from: string;
  to: string;
}

export interface GstRow {
  invoiceId: string;
  invoiceNumber: string;
  /** Purchase only: the vendor's own bill number. */
  originalInvoiceNumber?: string;
  /** YYYY-MM-DD (India time). */
  invoiceDate: string;
  gstin: string;
  name: string;
  stateCode: string;
  stateName: string;
  /** Whole invoice value (the same on every row of one invoice). */
  invoiceValue: number;
  /** True on an invoice's first row — later rows are extra tax rates of the same invoice. */
  firstOfInvoice: boolean;
  rate: number;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  cess: number;
  totalTax: number;
}

export interface GstTotals {
  invoiceValue: number;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  cess: number;
  totalTax: number;
}

export interface B2csRow {
  type: 'OE';
  stateCode: string;
  stateName: string;
  rate: number;
  taxable: number;
  cess: number;
}

export interface SalesGstReport {
  range: GstRange;
  gstr1: { rows: GstRow[]; totals: GstTotals };
  b2b: {
    rows: GstRow[];
    summary: { recipients: number; invoices: number; invoiceValue: number; taxable: number; cess: number };
  };
  b2cs: { rows: B2csRow[]; summary: { taxable: number; cess: number } };
}

export interface PurchaseGstReport {
  range: GstRange;
  gstr2: { rows: GstRow[]; totals: GstTotals };
}

// ---------- helpers ----------

const IST = '+05:30';
const DAY_MS = 24 * 60 * 60 * 1000;

/** India-time day bounds: [from 00:00, the day after `to` 00:00). */
export function rangeBounds(range: GstRange): { start: Date; end: Date } {
  const start = new Date(`${range.from}T00:00:00${IST}`);
  const end = new Date(new Date(`${range.to}T00:00:00${IST}`).getTime() + DAY_MS);
  return { start, end };
}

/** A date as YYYY-MM-DD in India time. */
function istDay(d?: Date | string | null): string {
  if (!d) return '';
  const t = new Date(d).getTime();
  if (isNaN(t)) return '';
  return new Date(t + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

const rupees = (paise: number) => Math.round(paise) / 100;

/** Paise of tax split CGST / SGST (odd paisa to SGST, as on purchase orders) or all IGST. */
function splitTaxPaise(taxP: number, type: string | undefined) {
  if (type === 'IGST') return { cgst: 0, sgst: 0, igst: taxP };
  const cgst = Math.floor(taxP / 2);
  return { cgst, sgst: taxP - cgst, igst: 0 };
}

interface RateBucket {
  taxableP: number;
  cgstP: number;
  sgstP: number;
  igstP: number;
}

/** Lines → one bucket per tax rate, in ascending rate order. */
function bucketByRate(lines: Array<{ rate: number; taxableP: number; taxP: number; type?: string }>) {
  const buckets = new Map<number, RateBucket>();
  for (const l of lines) {
    const b = buckets.get(l.rate) ?? { taxableP: 0, cgstP: 0, sgstP: 0, igstP: 0 };
    const s = splitTaxPaise(l.taxP, l.type);
    b.taxableP += l.taxableP;
    b.cgstP += s.cgst;
    b.sgstP += s.sgst;
    b.igstP += s.igst;
    buckets.set(l.rate, b);
  }
  return [...buckets.entries()].sort((a, b) => a[0] - b[0]);
}

interface InvoiceInput {
  id: string;
  invoiceNumber: string;
  originalInvoiceNumber?: string;
  date: Date | string | null | undefined;
  gstin: string;
  name: string;
  state: GstState;
  invoiceValueP: number;
  lines: Array<{ rate: number; taxableP: number; taxP: number; type?: string }>;
}

function rowsFor(inv: InvoiceInput): GstRow[] {
  const buckets = bucketByRate(inv.lines);
  // An invoice with no lines still gets one (zero) row so it is listed.
  const list: Array<[number, RateBucket]> = buckets.length ? buckets : [[0, { taxableP: 0, cgstP: 0, sgstP: 0, igstP: 0 }]];
  return list.map(([rate, b], i) => ({
    invoiceId: inv.id,
    invoiceNumber: inv.invoiceNumber,
    ...(inv.originalInvoiceNumber !== undefined ? { originalInvoiceNumber: inv.originalInvoiceNumber } : {}),
    invoiceDate: istDay(inv.date),
    gstin: inv.gstin,
    name: inv.name,
    stateCode: inv.state.code,
    stateName: inv.state.name,
    invoiceValue: rupees(inv.invoiceValueP),
    firstOfInvoice: i === 0,
    rate,
    taxable: rupees(b.taxableP),
    cgst: rupees(b.cgstP),
    sgst: rupees(b.sgstP),
    igst: rupees(b.igstP),
    cess: 0,
    totalTax: rupees(b.cgstP + b.sgstP + b.igstP),
  }));
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function totalsOf(rows: GstRow[]): GstTotals {
  const t = { invoiceValue: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0, cess: 0, totalTax: 0 };
  for (const r of rows) {
    if (r.firstOfInvoice) t.invoiceValue += r.invoiceValue;
    t.taxable += r.taxable;
    t.cgst += r.cgst;
    t.sgst += r.sgst;
    t.igst += r.igst;
    t.cess += r.cess;
    t.totalTax += r.totalTax;
  }
  return {
    invoiceValue: round2(t.invoiceValue),
    taxable: round2(t.taxable),
    cgst: round2(t.cgst),
    sgst: round2(t.sgst),
    igst: round2(t.igst),
    cess: round2(t.cess),
    totalTax: round2(t.totalTax),
  };
}

const byDateThenNumber = (a: InvoiceInput, b: InvoiceInput) =>
  istDay(a.date).localeCompare(istDay(b.date)) || a.invoiceNumber.localeCompare(b.invoiceNumber, undefined, { numeric: true });

// ---------- pure builders (tested without a database) ----------

/** Sales invoice documents (as stored, paise) → GSTR-1, B2B and B2CS. */
export function buildSalesGstReport(range: GstRange, invoices: Array<Record<string, any>>): SalesGstReport {
  const inputs: InvoiceInput[] = invoices.map((inv) => {
    const gstin = String(inv.gstin || '').trim().toUpperCase();
    return {
      id: String(inv._id),
      invoiceNumber: String(inv.invoiceNumber || ''),
      date: inv.invoiceDate,
      gstin,
      name: String(inv.partyName || ''),
      // Place of supply as entered on the invoice, else the client's GSTIN state, else ours.
      state: stateFromText(inv.placeOfSupply) ?? stateFromGstin(gstin) ?? companyState(),
      invoiceValueP: Number(inv.totalAmount) || 0,
      lines: (inv.items || []).map((it: Record<string, any>) => {
        const qty = Math.max(0.001, Number(it.quantity) || 1);
        const baseP = Math.round(qty * (Number(it.rate) || 0));
        return {
          rate: Number(it.taxPercent) || 0,
          taxableP: Math.max(0, baseP - (Number(it.discount) || 0)),
          taxP: Number(it.taxAmount) || 0,
          type: it.taxType,
        };
      }),
    };
  });
  inputs.sort(byDateThenNumber);

  const gstr1Rows = inputs.flatMap(rowsFor);
  const b2bRows = gstr1Rows.filter((r) => r.gstin);
  const b2cRows = gstr1Rows.filter((r) => !r.gstin);

  // B2CS: no-GSTIN sales grouped by place of supply + rate.
  const groups = new Map<string, B2csRow>();
  for (const r of b2cRows) {
    const key = `${r.stateCode}|${r.rate}`;
    const g = groups.get(key) ?? { type: 'OE' as const, stateCode: r.stateCode, stateName: r.stateName, rate: r.rate, taxable: 0, cess: 0 };
    g.taxable = round2(g.taxable + r.taxable);
    groups.set(key, g);
  }
  const b2csRows = [...groups.values()].sort((a, b) => a.stateCode.localeCompare(b.stateCode) || a.rate - b.rate);
  const b2bTotals = totalsOf(b2bRows);

  return {
    range,
    gstr1: { rows: gstr1Rows, totals: totalsOf(gstr1Rows) },
    b2b: {
      rows: b2bRows,
      summary: {
        recipients: new Set(b2bRows.map((r) => r.gstin)).size,
        invoices: new Set(b2bRows.map((r) => r.invoiceId)).size,
        invoiceValue: b2bTotals.invoiceValue,
        taxable: b2bTotals.taxable,
        cess: 0,
      },
    },
    b2cs: { rows: b2csRows, summary: { taxable: round2(b2csRows.reduce((s, r) => s + r.taxable, 0)), cess: 0 } },
  };
}

/** Purchase invoice documents (as stored, rupees) → GSTR-2. */
export function buildPurchaseGstReport(range: GstRange, purchases: Array<Record<string, any>>): PurchaseGstReport {
  const inputs: InvoiceInput[] = purchases.map((po) => {
    const gstin = String(po.vendorGstin || '').trim().toUpperCase();
    return {
      id: String(po._id),
      invoiceNumber: String(po.purchaseInvoiceNumber || po.poNumber || ''),
      originalInvoiceNumber: String(po.vendorInvoiceNumber || ''),
      date: po.purchaseInvoiceDate || po.poDate || po.convertedAt,
      gstin,
      name: String(po.vendorName || ''),
      // The supplier's state: from its GSTIN, else the PO's place of supply, else ours.
      state: stateFromGstin(gstin) ?? stateFromText(po.placeOfSupply) ?? companyState(),
      invoiceValueP: Math.round((Number(po.totalAmount) || 0) * 100),
      lines: (po.lineItems || []).map((it: Record<string, any>) => {
        const amount = Number(it.amount) || 0;
        const rate = Number(it.tax) || 0;
        return {
          rate,
          taxableP: Math.round(amount * 100),
          // Same rounding as purchaseOrderTotals: rupees to 2 decimals per line.
          taxP: Math.round(round2((amount * rate) / 100) * 100),
          type: it.taxType,
        };
      }),
    };
  });
  inputs.sort(byDateThenNumber);
  const rows = inputs.flatMap(rowsFor);
  return { range, gstr2: { rows, totals: totalsOf(rows) } };
}

// ---------- database ----------

export const gstReportsService = {
  async sales(range: GstRange): Promise<SalesGstReport> {
    const { start, end } = rangeBounds(range);
    const invoices = await Invoice.find({
      type: 'sales_invoice',
      isDeleted: false,
      status: { $ne: 'Cancelled' },
      invoiceDate: { $gte: start, $lt: end },
    })
      .select('invoiceNumber invoiceDate partyName gstin placeOfSupply totalAmount items')
      .lean();
    return buildSalesGstReport(range, invoices);
  },

  async purchase(range: GstRange): Promise<PurchaseGstReport> {
    const { start, end } = rangeBounds(range);
    const dateIn = { $gte: start, $lt: end };
    const purchases = await PurchaseOrder.find({
      deletedAt: null,
      documentType: 'purchase_invoice',
      status: { $ne: 'Cancelled' },
      $or: [
        { purchaseInvoiceDate: dateIn },
        // Older purchase invoices without a purchase-invoice date fall back to the PO date.
        { purchaseInvoiceDate: { $in: [null] }, poDate: dateIn },
      ],
    })
      .select('poNumber purchaseInvoiceNumber purchaseInvoiceDate vendorInvoiceNumber poDate convertedAt vendorName vendorGstin placeOfSupply totalAmount lineItems')
      .lean();
    return buildPurchaseGstReport(range, purchases);
  },
};
