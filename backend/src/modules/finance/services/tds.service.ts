import { Types } from 'mongoose';
import { Invoice } from '../models/invoice.model.js';
import { PaymentIn } from '../models/paymentIn.model.js';
import { Client } from '../models/client.model.js';
import { PaymentOut } from '../models/paymentOut.model.js';
import { PurchaseOrder } from '../../purchase-orders/purchase-order.model.js';
import { Vendor } from '../../vendors/vendor.model.js';
import {
  allocateFifo,
  invoiceFilterForKey,
  poDate,
  vendorBillFilter,
  type FifoBill,
  type FifoPayment,
  type FifoAllocation,
} from './allocation.service.js';

/**
 * TDS deducted by a client (Record Payment → "TDS deducted by party").
 *
 * The client pays us (bank amount) and sends the tax office the TDS: the bills are
 * settled by bank + TDS, and the TDS is a receivable we match with Form 26AS / AIS.
 * TDS is worked on the taxable value, GST left out: ₹1,00,000 + ₹18,000 GST at 2% →
 * ₹2,000. A payment can spread over several bills, so the base is the taxable share of
 * each bill's slice (slice × taxable ÷ bill total); paise throughout.
 */

/** TDS % to suggest for a client type (the business-entity types on a party). */
export const TDS_RATE_BY_CLIENT_TYPE: Record<string, number> = {
  Individual: 1,
  'Sole Proprietorship': 1,
  'Partnership Firm': 2,
  Partnership: 2,
  LLP: 2,
  'Private Limited Company': 2,
  Company: 2,
};

export const suggestedTdsRate = (clientType?: string | null): number | null =>
  (clientType && TDS_RATE_BY_CLIENT_TYPE[clientType]) || null;

/** A bill that can take payment, with the part of its total that is taxable value. */
export interface TdsBill extends FifoBill {
  /** Taxable value in paise (the total without GST). */
  taxable: number;
}

/** Older bills saved without a taxable value are assumed to carry 18% GST on top. */
const ADVANCE_TAXABLE_SHARE = 100 / 118;

export const TDS_NEEDS_BILL_MSG =
  'TDS can only be deducted on a bill. This payment has no bill to apply it to (it would all be advance), so record it without TDS.';

const share = (b: TdsBill) => (b.total > 0 ? Math.min(1, Math.max(0, b.taxable / b.total)) : 1);

/** Taxable value inside the slices of a payment (paise). */
export function tdsBaseOf(parts: FifoAllocation[], advance: number, bills: TdsBill[]): number {
  const byId = new Map(bills.map((b) => [b.id, b]));
  const onBills = parts.reduce((s, p) => {
    const bill = byId.get(p.billId);
    return s + p.amount * (bill ? share(bill) : 1);
  }, 0);
  // Money with no bill yet (advance) carries no TDS: TDS is only on bills.
  void advance;
  return Math.round(onBills);
}

export interface SolveTdsInput {
  bills: TdsBill[];
  /** The party's other payments (amount = bank + TDS), without the one being worked out. */
  others: FifoPayment[];
  date: Date | string;
  createdAt?: Date | string;
  /** What reached the bank (paise). */
  bank: number;
  /** TDS % (0–100). */
  ratePct: number;
  /** TDS typed by hand (paise); used as it is instead of working it out. */
  manualTds?: number | null;
}

export interface SolveTdsResult {
  tdsAmount: number;
  /** Taxable value the TDS is on (paise). */
  base: number;
  /** What the bills are settled by: bank + TDS. */
  settled: number;
  /** The payment's slices over the bills, oldest first. */
  parts: FifoAllocation[];
  /** Left over after every bill (party advance). */
  advance: number;
}

/**
 * The client types the bank amount; the settled amount (bank + TDS) depends on the TDS,
 * and the TDS on how much of the settled amount lands on which bills. Solved by repeating
 * "TDS = % × base(bank + TDS)" until it stops moving (it converges fast: the % is small).
 */
export function solveTds(input: SolveTdsInput): SolveTdsResult {
  const evaluate = (settled: number) => {
    const res = allocateFifo(input.bills, [
      ...input.others,
      { id: '__tds_payment', date: input.date, createdAt: input.createdAt ?? new Date(), amount: settled },
    ]);
    const parts = res.allocations.get('__tds_payment') ?? [];
    const advance = res.advance.get('__tds_payment') ?? 0;
    return { parts, advance, base: tdsBaseOf(parts, advance, input.bills) };
  };

  const bank = Math.max(0, Math.round(input.bank));
  if (input.manualTds != null && input.manualTds >= 0) {
    const tds = Math.round(input.manualTds);
    const e = evaluate(bank + tds);
    return { tdsAmount: tds, base: e.base, settled: bank + tds, parts: e.parts, advance: e.advance };
  }

  const rate = Math.min(100, Math.max(0, input.ratePct)) / 100;
  let tds = 0;
  let e = evaluate(bank);
  for (let i = 0; i < 60; i++) {
    const next = Math.round(rate * e.base);
    if (next === tds && i > 0) break;
    tds = next;
    e = evaluate(bank + tds);
  }
  return { tdsAmount: tds, base: e.base, settled: bank + tds, parts: e.parts, advance: e.advance };
}

/** The party's open-able bills and its other payments, ready for `solveTds`. */
export async function loadTdsContext(partyKey: string, excludePaymentId?: string) {
  const filter = invoiceFilterForKey(partyKey);
  const invoices = filter
    ? await Invoice.find({ ...filter, type: 'sales_invoice', isDeleted: false })
        .select('invoiceNumber invoiceDate totalAmount taxableAmount status campaignId')
        .lean()
    : [];
  const live = invoices.filter((i) => i.status !== 'Cancelled');
  const bills: TdsBill[] = live.map((i) => ({
    id: String(i._id),
    date: i.invoiceDate,
    number: String(i.invoiceNumber || ''),
    total: Number(i.totalAmount) || 0,
    // Older invoices without a taxable value: assume 18% GST on top.
    taxable: Number.isFinite(Number(i.taxableAmount)) && Number(i.taxableAmount) > 0
      ? Number(i.taxableAmount)
      : Math.round((Number(i.totalAmount) || 0) * ADVANCE_TAXABLE_SHARE),
    campaignId: i.campaignId ? String(i.campaignId) : null,
  }));

  const allIds = invoices.map((i) => i._id);
  const payments = await PaymentIn.find({
    deletedAt: null,
    ...(excludePaymentId && Types.ObjectId.isValid(excludePaymentId) ? { _id: { $ne: new Types.ObjectId(excludePaymentId) } } : {}),
    $or: [{ partyKey }, ...(allIds.length ? [{ partyKey: { $in: [null, ''] }, invoiceId: { $in: allIds } }] : [])],
  })
    .select('amount tdsAmount receivedAt createdAt')
    .lean();
  const others: FifoPayment[] = payments.map((p) => ({
    id: String(p._id),
    date: p.receivedAt,
    createdAt: p.createdAt,
    amount: (Number(p.amount) || 0) + (Number(p.tdsAmount) || 0),
  }));
  return { bills, others };
}

export interface TdsPreviewInput {
  partyKey: string;
  /** Bank amount (paise). */
  amount: number;
  receivedAt: Date | string;
  tdsRate: number;
  tdsAmount?: number | null;
  /** The payment being edited (left out of the party's other payments). */
  paymentId?: string;
}

/** What TDS / base / settled amount a payment would have, for the form and for saving. */
export async function previewTds(input: TdsPreviewInput) {
  const { bills, others } = await loadTdsContext(input.partyKey, input.paymentId);
  return solveTds({
    bills,
    others,
    date: input.receivedAt,
    bank: input.amount,
    ratePct: input.tdsRate,
    manualTds: input.tdsAmount ?? null,
  });
}

/** Client type, PAN and the TDS % it suggests, for a party key (`c:<id>`). */
export async function partyTaxInfo(partyKey: string) {
  const id = partyKey.startsWith('c:') && !partyKey.startsWith('c:name:') ? partyKey.slice(2) : '';
  const client = id && Types.ObjectId.isValid(id)
    ? await Client.findById(id).select('name clientType panNumber gstNumber').lean()
    : null;
  return {
    clientType: client?.clientType ?? null,
    panNumber: client?.panNumber ?? '',
    gstin: client?.gstNumber ?? '',
    suggestedTdsRate: suggestedTdsRate(client?.clientType),
  };
}

/* ------------------------------------------------------------------ Reports → TDS */

export interface TdsReportRow {
  paymentId: string;
  /** YYYY-MM-DD (India time). */
  date: string;
  partyKey: string;
  partyName: string;
  pan: string;
  gstin: string;
  /** Invoice numbers this payment settled. */
  invoices: string[];
  /** Taxable value the TDS was worked on (paise). */
  base: number;
  rate: number;
  tdsAmount: number;
  /** What reached the bank (paise). */
  bank: number;
  method: string;
  transactionId: string;
  /** Seen in Form 26AS / AIS. */
  matched: boolean;
  matchedAt: string | null;
}

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const istDay = (d: Date) => new Date(d.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);

/** TDS deducted by clients, by payment date (India time). Paise. */
export async function tdsReport(range: { from: string; to: string }) {
  const payments = await PaymentIn.find({
    deletedAt: null,
    tdsAmount: { $gt: 0 },
    receivedAt: {
      $gte: new Date(`${range.from}T00:00:00+05:30`),
      $lte: new Date(`${range.to}T23:59:59.999+05:30`),
    },
  })
    .sort({ receivedAt: 1, createdAt: 1 })
    .populate('allocations.invoiceId', 'invoiceNumber')
    .populate('invoiceId', 'invoiceNumber partyName')
    .lean();

  const keys = [...new Set(payments.map((p) => p.partyKey).filter((k): k is string => !!k))];
  const info = new Map(await Promise.all(keys.map(async (k) => [k, await partyTaxInfo(k)] as const)));

  const rows: TdsReportRow[] = payments.map((p: any) => {
    const t = p.partyKey ? info.get(p.partyKey) : undefined;
    const numbers = [
      ...new Set(
        ((p.allocations as any[]) || []).map((a) => a.invoiceId?.invoiceNumber).filter((n: unknown): n is string => !!n),
      ),
    ];
    if (!numbers.length && p.invoiceId?.invoiceNumber) numbers.push(p.invoiceId.invoiceNumber);
    return {
      paymentId: String(p._id),
      date: istDay(p.receivedAt),
      partyKey: p.partyKey || '',
      partyName: p.partyName || p.invoiceId?.partyName || '',
      pan: t?.panNumber ?? '',
      gstin: t?.gstin ?? '',
      invoices: numbers,
      base: p.tdsBase || 0,
      rate: p.tdsRate || 0,
      tdsAmount: p.tdsAmount || 0,
      bank: p.amount || 0,
      method: p.method,
      transactionId: p.transactionId || '',
      matched: Boolean(p.tdsMatched),
      matchedAt: p.tdsMatchedAt ? new Date(p.tdsMatchedAt).toISOString() : null,
    };
  });

  const sum = (f: (r: TdsReportRow) => number) => rows.reduce((s, r) => s + f(r), 0);
  return {
    range,
    rows,
    totals: {
      base: sum((r) => r.base),
      tdsAmount: sum((r) => r.tdsAmount),
      bank: sum((r) => r.bank),
      matched: sum((r) => (r.matched ? r.tdsAmount : 0)),
      pending: sum((r) => (r.matched ? 0 : r.tdsAmount)),
    },
  };
}


/* ------------------------------------------------------------------ Vendors: TDS deducted by us */

/**
 * Payments → Vendor Payment → "TDS deducted by us" (TDS Payable).
 *
 * Same maths as the client side, the other way round: we type what we pay the vendor
 * (bank), the TDS we cut is added to it to settle the purchase invoices, and the TDS is a
 * payable we deposit with the government. Base = each bill's taxable value (GST left out).
 */

export interface TdsSection {
  /** Saved on the payment, e.g. "194C". */
  section: string;
  label: string;
  rate: number;
}

/** Sections a billboard / advertising business usually cuts TDS under. */
export const TDS_SECTIONS: TdsSection[] = [
  { section: '194C', label: '194C – Contractor / advertising (Individual / HUF)', rate: 1 },
  { section: '194C', label: '194C – Contractor / advertising (Company / Firm / LLP)', rate: 2 },
  { section: '194J', label: '194J – Professional / technical fees', rate: 10 },
  { section: '194H', label: '194H – Commission / brokerage', rate: 5 },
  { section: '194I', label: '194I – Rent (land / building / site)', rate: 10 },
  { section: '194I', label: '194I – Rent (plant / machinery)', rate: 2 },
];

/** Section + % to suggest for a vendor type. */
export function suggestedVendorTds(vendorType?: string | null): { section: string; rate: number } {
  const personal = vendorType === 'Individual' || vendorType === 'Sole Proprietorship';
  return { section: '194C', rate: personal ? 1 : 2 };
}

const bool = (v: unknown) => v === true;

/** The vendor's purchase invoices and its other payments, ready for `solveTds`. */
export async function loadVendorTdsContext(vendorId: string, excludePaymentId?: string) {
  const vid = new Types.ObjectId(vendorId);
  const pos = await PurchaseOrder.find(vendorBillFilter(vid))
    .select('poNumber purchaseInvoiceNumber purchaseInvoiceDate convertedAt poDate createdAt totalAmount subtotal campaignId')
    .lean();
  const bills: TdsBill[] = (pos as any[]).map((b) => {
    const total = Math.round((Number(b.totalAmount) || 0) * 100);
    const subtotal = Math.round((Number(b.subtotal) || 0) * 100);
    return {
      id: String(b._id),
      date: poDate(b),
      number: String(b.purchaseInvoiceNumber || b.poNumber || ''),
      total,
      // Older bills without a subtotal: assume 18% GST on top.
      taxable: subtotal > 0 ? subtotal : Math.round(total * ADVANCE_TAXABLE_SHARE),
      campaignId: b.campaignId ? String(b.campaignId) : null,
    };
  });

  const allPoIds = await PurchaseOrder.find({ vendorId: vid }).distinct('_id');
  const key = `v:${vendorId}`;
  const payments = await PaymentOut.find({
    deletedAt: null,
    vendorId: vid,
    ...(excludePaymentId && Types.ObjectId.isValid(excludePaymentId) ? { _id: { $ne: new Types.ObjectId(excludePaymentId) } } : {}),
    $or: [{ partyKey: key }, ...(allPoIds.length ? [{ partyKey: { $in: [null, ''] }, poId: { $in: allPoIds } }] : [])],
  })
    .select('amount tdsAmount paidAt createdAt')
    .lean();
  const others: FifoPayment[] = payments.map((p) => ({
    id: String(p._id),
    date: p.paidAt,
    createdAt: p.createdAt,
    amount: (Number(p.amount) || 0) + (Number(p.tdsAmount) || 0),
  }));
  return { bills, others };
}

export interface VendorTdsPreviewInput {
  vendorId: string;
  /** What we pay the vendor (paise). */
  amount: number;
  paidAt: Date | string;
  tdsRate: number;
  tdsAmount?: number | null;
  paymentId?: string;
}

export async function previewVendorTds(input: VendorTdsPreviewInput) {
  const { bills, others } = await loadVendorTdsContext(input.vendorId, input.paymentId);
  return solveTds({
    bills,
    others,
    date: input.paidAt,
    bank: input.amount,
    ratePct: input.tdsRate,
    manualTds: input.tdsAmount ?? null,
  });
}

/** Vendor type, PAN and the section / % it suggests. */
export async function vendorTaxInfo(vendorId: string) {
  const v = Types.ObjectId.isValid(vendorId)
    ? await Vendor.findById(vendorId).select('name vendorType panNumber gstNumber').lean()
    : null;
  const sug = suggestedVendorTds(v?.vendorType);
  return {
    vendorType: v?.vendorType ?? null,
    panNumber: v?.panNumber ?? '',
    gstin: v?.gstNumber ?? '',
    suggestedTdsSection: sug.section,
    suggestedTdsRate: sug.rate,
  };
}

/* ------------------------------------------------------------------ Reports → TDS Payable */

export interface TdsPayableRow {
  paymentId: string;
  /** YYYY-MM-DD (India time). */
  date: string;
  vendorId: string;
  vendorName: string;
  pan: string;
  gstin: string;
  section: string;
  /** Purchase invoice numbers this payment settled. */
  invoices: string[];
  /** Taxable value the TDS was worked on (paise). */
  base: number;
  rate: number;
  tdsAmount: number;
  /** What we paid the vendor (paise). */
  paid: number;
  method: string;
  transactionId: string;
  /** Deposited with the government (challan). */
  deposited: boolean;
  depositedAt: string | null;
  challanNo: string;
}

/** TDS we deducted on vendor payments, by payment date (India time). Paise. */
export async function tdsPayableReport(range: { from: string; to: string }) {
  const payments = await PaymentOut.find({
    deletedAt: null,
    tdsAmount: { $gt: 0 },
    paidAt: {
      $gte: new Date(`${range.from}T00:00:00+05:30`),
      $lte: new Date(`${range.to}T23:59:59.999+05:30`),
    },
  })
    .sort({ paidAt: 1, createdAt: 1 })
    .populate('allocations.poId', 'purchaseInvoiceNumber poNumber')
    .populate('poId', 'purchaseInvoiceNumber poNumber')
    .lean();

  const vendorIds = [...new Set(payments.map((p) => String(p.vendorId)))].filter((id) => Types.ObjectId.isValid(id));
  const vendors = await Vendor.find({ _id: { $in: vendorIds } }).select('name panNumber gstNumber').lean();
  const byId = new Map(vendors.map((v) => [String(v._id), v]));

  const rows: TdsPayableRow[] = payments.map((p: any) => {
    const v = byId.get(String(p.vendorId));
    const numbers = [
      ...new Set(
        ((p.allocations as any[]) || [])
          .map((a) => a.poId?.purchaseInvoiceNumber || a.poId?.poNumber)
          .filter((n: unknown): n is string => !!n),
      ),
    ];
    if (!numbers.length && (p.poId?.purchaseInvoiceNumber || p.poId?.poNumber)) numbers.push(p.poId.purchaseInvoiceNumber || p.poId.poNumber);
    return {
      paymentId: String(p._id),
      date: istDay(p.paidAt),
      vendorId: String(p.vendorId),
      vendorName: v?.name ?? 'Vendor',
      pan: v?.panNumber ?? '',
      gstin: v?.gstNumber ?? '',
      section: p.tdsSection || '',
      invoices: numbers,
      base: p.tdsBase || 0,
      rate: p.tdsRate || 0,
      tdsAmount: p.tdsAmount || 0,
      paid: p.amount || 0,
      method: p.method,
      transactionId: p.transactionId || '',
      deposited: bool(p.tdsDeposited),
      depositedAt: p.tdsDepositedAt ? new Date(p.tdsDepositedAt).toISOString() : null,
      challanNo: p.tdsChallanNo || '',
    };
  });

  const sum = (f: (r: TdsPayableRow) => number) => rows.reduce((s, r) => s + f(r), 0);
  return {
    range,
    rows,
    totals: {
      base: sum((r) => r.base),
      tdsAmount: sum((r) => r.tdsAmount),
      paid: sum((r) => r.paid),
      deposited: sum((r) => (r.deposited ? r.tdsAmount : 0)),
      pending: sum((r) => (r.deposited ? 0 : r.tdsAmount)),
    },
  };
}
