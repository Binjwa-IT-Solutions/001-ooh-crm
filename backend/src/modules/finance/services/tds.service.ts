import { Types } from 'mongoose';
import { Invoice } from '../models/invoice.model.js';
import { PaymentIn } from '../models/paymentIn.model.js';
import { Client } from '../models/client.model.js';
import { allocateFifo, invoiceFilterForKey, type FifoBill, type FifoPayment, type FifoAllocation } from './allocation.service.js';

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

/** Money that has no bill yet (advance) is assumed to carry 18% GST. */
const ADVANCE_TAXABLE_SHARE = 100 / 118;

const share = (b: TdsBill) => (b.total > 0 ? Math.min(1, Math.max(0, b.taxable / b.total)) : 1);

/** Taxable value inside the slices of a payment (paise). */
export function tdsBaseOf(parts: FifoAllocation[], advance: number, bills: TdsBill[]): number {
  const byId = new Map(bills.map((b) => [b.id, b]));
  const onBills = parts.reduce((s, p) => {
    const bill = byId.get(p.billId);
    return s + p.amount * (bill ? share(bill) : 1);
  }, 0);
  return Math.round(onBills + advance * ADVANCE_TAXABLE_SHARE);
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
