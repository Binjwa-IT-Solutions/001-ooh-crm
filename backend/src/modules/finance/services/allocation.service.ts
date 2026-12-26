import { Types } from 'mongoose';
import { Invoice } from '../models/invoice.model.js';
import { PaymentIn } from '../models/paymentIn.model.js';
import { PaymentOut } from '../models/paymentOut.model.js';
import { PurchaseOrder } from '../../purchase-orders/purchase-order.model.js';
import { Vendor } from '../../vendors/vendor.model.js';
import { campaignFinanceService } from './campaignFinance.service.js';
import { clientKey, vendorKey } from './ledger.service.js';
import { NotFoundError } from '../../../core/errors/index.js';

/**
 * Party-level FIFO allocation.
 *
 * A payment is one bank transaction from / to a party (client or vendor). It is spread
 * over that party's bills oldest first: the oldest bill is filled before the next one.
 * Whatever is left once every bill is paid is the party's advance; it fills the next
 * bill as soon as one is raised.
 *
 * The allocation is always worked out again for the whole party (after a payment or a
 * bill is created, edited, cancelled or deleted), so bill balances always match the ledger.
 *
 * Clients: sales invoices (paise) ← PaymentIn. Invoice amountReceived / balanceAmount /
 * status are stored, so they are written here.
 * Vendors: purchase invoices (rupees, issued) ← PaymentOut (paise). A purchase invoice's
 * paid amount is computed from the payments' allocations, so only payments are written.
 */

// ---------- pure FIFO (tested without a database) ----------

export interface FifoBill {
  id: string;
  /** Bill date; oldest is filled first. */
  date: Date | string | number | null | undefined;
  /** Bill number, for bills on the same day (compared numerically). */
  number: string;
  /** Total in paise. */
  total: number;
  campaignId?: string | null;
}

export interface FifoPayment {
  id: string;
  date: Date | string | number | null | undefined;
  /** Tie-break for payments on the same day. */
  createdAt?: Date | string | number | null;
  /** Amount in paise. */
  amount: number;
}

export interface FifoAllocation {
  billId: string;
  campaignId: string | null;
  amount: number;
}

export interface FifoResult {
  /** Payment id → the bills it pays, oldest first. */
  allocations: Map<string, FifoAllocation[]>;
  /** Payment id → paise not used on any bill (advance). */
  advance: Map<string, number>;
  /** Bill id → paise received. */
  received: Map<string, number>;
  /** Total advance left for the party. */
  totalAdvance: number;
}

const time = (d: FifoBill['date']) => {
  const t = d == null ? NaN : new Date(d).getTime();
  return isNaN(t) ? 0 : t;
};

export function sortBills<T extends FifoBill>(bills: T[]): T[] {
  return [...bills].sort(
    (a, b) =>
      time(a.date) - time(b.date) ||
      a.number.localeCompare(b.number, undefined, { numeric: true }) ||
      a.id.localeCompare(b.id),
  );
}

export function sortPayments<T extends FifoPayment>(payments: T[]): T[] {
  return [...payments].sort(
    (a, b) => time(a.date) - time(b.date) || time(a.createdAt) - time(b.createdAt) || a.id.localeCompare(b.id),
  );
}

export function allocateFifo(bills: FifoBill[], payments: FifoPayment[]): FifoResult {
  const orderedBills = sortBills(bills);
  const left = orderedBills.map((b) => Math.max(0, Math.round(b.total)));
  const received = new Map(orderedBills.map((b) => [b.id, 0]));
  const allocations = new Map<string, FifoAllocation[]>();
  const advance = new Map<string, number>();
  let billIdx = 0;
  let totalAdvance = 0;

  for (const p of sortPayments(payments)) {
    let rest = Math.max(0, Math.round(p.amount));
    const parts: FifoAllocation[] = [];
    while (rest > 0 && billIdx < orderedBills.length) {
      if (left[billIdx] <= 0) {
        billIdx += 1;
        continue;
      }
      const take = Math.min(rest, left[billIdx]);
      const bill = orderedBills[billIdx];
      parts.push({ billId: bill.id, campaignId: bill.campaignId ? String(bill.campaignId) : null, amount: take });
      received.set(bill.id, (received.get(bill.id) ?? 0) + take);
      left[billIdx] -= take;
      rest -= take;
    }
    allocations.set(p.id, parts);
    advance.set(p.id, rest);
    totalAdvance += rest;
  }
  return { allocations, advance, received, totalAdvance };
}

/** Preview: how `amount` would be spread over bills that still have a balance. */
export function previewFifo(
  bills: Array<FifoBill & { balance: number }>,
  amount: number,
): { parts: FifoAllocation[]; advance: number } {
  let rest = Math.max(0, Math.round(amount));
  const parts: FifoAllocation[] = [];
  for (const b of sortBills(bills)) {
    if (rest <= 0) break;
    if (b.balance <= 0) continue;
    const take = Math.min(rest, b.balance);
    parts.push({ billId: b.id, campaignId: b.campaignId ?? null, amount: take });
    rest -= take;
  }
  return { parts, advance: rest };
}

// ---------- shared helpers ----------

const isId = (id: unknown): id is string =>
  typeof id === 'string' && Types.ObjectId.isValid(id) && String(new Types.ObjectId(id)) === id;

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const sameAllocations = (a: Array<{ billId: string; amount: number }>, b: Array<{ billId: string; amount: number }>) =>
  a.length === b.length && a.every((x, i) => x.billId === b[i].billId && x.amount === b[i].amount);

/**
 * Paise paid against each bill, from the payments' allocations (and, for payments not
 * yet allocated, their single invoiceId / poId as before).
 */
export async function sumPaidByBill(
  kind: 'invoice' | 'po',
  billIds: unknown[],
): Promise<Map<string, { paise: number; last: Date | null }>> {
  const out = new Map<string, { paise: number; last: Date | null }>();
  if (!billIds.length) return out;
  const ids = billIds.map((id) => (id instanceof Types.ObjectId ? id : new Types.ObjectId(String(id))));
  const field = kind === 'invoice' ? 'invoiceId' : 'poId';
  const dateField = kind === 'invoice' ? '$receivedAt' : '$paidAt';
  const Model: any = kind === 'invoice' ? PaymentIn : PaymentOut;

  const [allocated, legacy] = await Promise.all([
    Model.aggregate([
      { $match: { deletedAt: null, [`allocations.${field}`]: { $in: ids } } },
      { $unwind: '$allocations' },
      { $match: { [`allocations.${field}`]: { $in: ids } } },
      { $group: { _id: `$allocations.${field}`, paise: { $sum: '$allocations.amount' }, last: { $max: dateField } } },
    ]),
    Model.aggregate([
      {
        $match: {
          deletedAt: null,
          [field]: { $in: ids },
          $or: [{ allocations: { $exists: false } }, { allocations: { $size: 0 } }],
          partyKey: { $in: [null, ''] },
        },
      },
      { $group: { _id: `$${field}`, paise: { $sum: '$amount' }, last: { $max: dateField } } },
    ]),
  ]);
  for (const row of [...allocated, ...legacy] as Array<{ _id: Types.ObjectId; paise: number; last: Date }>) {
    const k = String(row._id);
    const prev = out.get(k);
    out.set(k, {
      paise: (prev?.paise ?? 0) + (row.paise || 0),
      last: prev?.last && row.last ? (prev.last > row.last ? prev.last : row.last) : (row.last ?? prev?.last ?? null),
    });
  }
  return out;
}

/** Bill filter for a client party key (the ledger's clientKey). */
export function invoiceFilterForKey(key: string): Record<string, unknown> | null {
  if (key.startsWith('c:name:')) {
    const name = key.slice('c:name:'.length);
    if (!name) return null;
    return { partyId: null, partyName: new RegExp(`^\\s*${esc(name)}\\s*$`, 'i') };
  }
  if (key.startsWith('c:')) {
    const id = key.slice(2);
    return isId(id) ? { partyId: new Types.ObjectId(id) } : null;
  }
  return null;
}

/** Client party key of an invoice. */
export const invoicePartyKey = (inv: { partyId?: unknown; partyName?: string | null }) =>
  clientKey(inv.partyId || null, String(inv.partyName || ''));

// ---------- clients ----------

export interface OutstandingBill {
  id: string;
  number: string;
  date: string | null;
  dueDate: string | null;
  total: number;
  received: number;
  balance: number;
  campaignId: string | null;
}

export interface PartyOutstanding {
  key: string;
  kind: 'client' | 'vendor';
  name: string;
  /** Bills with a balance, oldest first. Paise. */
  bills: OutstandingBill[];
  totalOutstanding: number;
  /** Paise received / paid and not used on any bill yet. */
  advance: number;
}

const isoOrNull = (d?: Date | null) => (d ? new Date(d).toISOString() : null);

/**
 * Work out the client's allocation again: every live payment of the party over its
 * non-cancelled sales invoices, oldest first. Writes payment allocations and invoice
 * received / balance / status, then refreshes the campaigns whose figures changed.
 */
/** What a reallocation changed (or, in a dry run, would change). Amounts in paise. */
export interface ReallocationReport {
  key: string;
  payments: number;
  bills: Array<{ number: string; from: number; to: number }>;
}

export async function reallocateClient(
  key: string,
  actorUserId?: string | null,
  opts: { dryRun?: boolean } = {},
): Promise<ReallocationReport> {
  const report: ReallocationReport = { key, payments: 0, bills: [] };
  const filter = invoiceFilterForKey(key);
  if (!filter) return report;

  const invoices = await Invoice.find({ ...filter, type: 'sales_invoice', isDeleted: false })
    .select('invoiceNumber invoiceDate totalAmount amountReceived balanceAmount status campaignId partyName')
    .lean();
  const live = invoices.filter((i) => i.status !== 'Cancelled');
  const liveIds = live.map((i) => i._id);
  const allIds = invoices.map((i) => i._id);

  // The party's payments: those keyed to it, plus older ones linked to one of its invoices.
  const payments = await PaymentIn.find({
    deletedAt: null,
    $or: [
      { partyKey: key },
      ...(allIds.length ? [{ partyKey: { $in: [null, ''] }, invoiceId: { $in: allIds } }] : []),
    ],
  })
    .select('amount tdsAmount receivedAt createdAt allocations invoiceId campaignId partyKey partyName')
    .lean();

  const result = allocateFifo(
    live.map((i) => ({
      id: String(i._id),
      date: i.invoiceDate,
      number: String(i.invoiceNumber || ''),
      total: Number(i.totalAmount) || 0,
      campaignId: i.campaignId ? String(i.campaignId) : null,
    })),
    // The bills are settled by what reached the bank plus the TDS the client held back.
    payments.map((p) => ({
      id: String(p._id),
      date: p.receivedAt,
      createdAt: p.createdAt,
      amount: (Number(p.amount) || 0) + (Number(p.tdsAmount) || 0),
    })),
  );

  const touchedCampaigns = new Set<string>();
  const partyName = live[0]?.partyName || invoices[0]?.partyName || '';

  // 1. Payments first: running again after a half-finished run fixes the invoices.
  for (const p of payments) {
    const parts = result.allocations.get(String(p._id)) ?? [];
    const before = ((p.allocations as any[]) || []).map((a) => ({ billId: String(a.invoiceId), amount: a.amount }));
    const changed = !sameAllocations(before, parts) || p.partyKey !== key;
    if (!changed) continue;
    report.payments += 1;
    if (opts.dryRun) continue;
    for (const a of (p.allocations as any[]) || []) if (a.campaignId) touchedCampaigns.add(String(a.campaignId));
    if (p.campaignId) touchedCampaigns.add(String(p.campaignId));
    for (const a of parts) if (a.campaignId) touchedCampaigns.add(a.campaignId);
    await PaymentIn.updateOne(
      { _id: p._id },
      {
        $set: {
          partyKey: key,
          partyName: p.partyName || partyName,
          allocations: parts.map((a) => ({
            invoiceId: new Types.ObjectId(a.billId),
            campaignId: a.campaignId ? new Types.ObjectId(a.campaignId) : null,
            amount: a.amount,
          })),
          // Kept for older screens: the first bill paid, and its campaign.
          invoiceId: parts[0] ? new Types.ObjectId(parts[0].billId) : null,
          campaignId: parts[0]?.campaignId ? new Types.ObjectId(parts[0].campaignId) : null,
        },
      },
    );
  }

  // 2. Invoices: received, balance and status.
  for (const inv of invoices) {
    const cancelled = inv.status === 'Cancelled';
    const received = cancelled ? 0 : result.received.get(String(inv._id)) ?? 0;
    const total = Number(inv.totalAmount) || 0;
    const balance = cancelled ? 0 : Math.max(0, total - received);
    // Untouched when the money didn't change (e.g. an invoice saved as Paid by hand).
    if (received === (inv.amountReceived || 0) && balance === (inv.balanceAmount || 0)) continue;
    if (received !== (inv.amountReceived || 0)) {
      report.bills.push({ number: String(inv.invoiceNumber || inv._id), from: inv.amountReceived || 0, to: received });
    }
    if (opts.dryRun) continue;
    let status = inv.status;
    if (!cancelled) {
      if (received > 0 && balance === 0) status = 'Paid';
      else if (received > 0) status = 'Partially Paid';
      else if (status === 'Paid' || status === 'Partially Paid') status = 'Sent';
    }
    if (inv.campaignId) touchedCampaigns.add(String(inv.campaignId));

    const update: Record<string, unknown> = { $set: { amountReceived: received, balanceAmount: balance, status } };
    if (actorUserId && isId(actorUserId) && received !== (inv.amountReceived || 0)) {
      update.$push = {
        editHistory: {
          modifiedBy: new Types.ObjectId(actorUserId),
          modifiedAt: new Date(),
          changesSummary: `Received: ₹${((inv.amountReceived || 0) / 100).toLocaleString('en-IN')} → ₹${(received / 100).toLocaleString('en-IN')} (party payments applied oldest bill first)`,
          note: 'Payment allocation',
        },
      };
    }
    await Invoice.updateOne({ _id: inv._id }, update);
  }

  for (const c of touchedCampaigns) await campaignFinanceService.updateCampaignFinance(c);
  return report;
}

/** Open sales invoices of a client (oldest first) and the advance it has with us. */
export async function clientOutstanding(key: string): Promise<PartyOutstanding> {
  const filter = invoiceFilterForKey(key);
  if (!filter) throw new NotFoundError('Party not found');
  const [invoices, payments] = await Promise.all([
    Invoice.find({ ...filter, type: 'sales_invoice', isDeleted: false, status: { $ne: 'Cancelled' } })
      .select('invoiceNumber invoiceDate dueDate totalAmount amountReceived balanceAmount campaignId partyName')
      .lean(),
    PaymentIn.find({ deletedAt: null, partyKey: key }).select('amount tdsAmount allocations').lean(),
  ]);
  const bills = sortBills(
    invoices.map((i) => ({
      id: String(i._id),
      number: String(i.invoiceNumber || ''),
      date: i.invoiceDate,
      dueDate: isoOrNull(i.dueDate),
      total: i.totalAmount || 0,
      received: i.amountReceived || 0,
      balance: Math.max(0, i.balanceAmount ?? (i.totalAmount || 0) - (i.amountReceived || 0)),
      campaignId: i.campaignId ? String(i.campaignId) : null,
    })),
  )
    .filter((b) => b.balance > 0)
    .map((b) => ({ ...b, date: isoOrNull(b.date as Date) }));
  const advance = payments.reduce(
    (s, p) =>
      s + Math.max(0, (p.amount || 0) + (p.tdsAmount || 0) - ((p.allocations as any[]) || []).reduce((t, a) => t + (a.amount || 0), 0)),
    0,
  );
  return {
    key,
    kind: 'client',
    name: invoices[0]?.partyName || '',
    bills,
    totalOutstanding: bills.reduce((s, b) => s + b.balance, 0),
    advance,
  };
}

/** Re-run allocation for the client of an invoice (after it was created / edited / cancelled). */
export async function reallocateForInvoice(
  inv: { type?: string; partyId?: unknown; partyName?: string | null },
  actorUserId?: string | null,
) {
  if (inv.type && inv.type !== 'sales_invoice') return;
  await reallocateClient(invoicePartyKey(inv), actorUserId);
}

/** Every client party key: from sales invoices and from party payments. */
export async function allClientKeys(): Promise<string[]> {
  const [invoices, keyed] = await Promise.all([
    Invoice.find({ type: 'sales_invoice', isDeleted: false }).select('partyId partyName').lean(),
    PaymentIn.find({ deletedAt: null, partyKey: { $nin: [null, ''] } }).distinct('partyKey'),
  ]);
  return [...new Set([...invoices.map((i) => invoicePartyKey(i)), ...(keyed as string[])])];
}

/** Every vendor with a purchase invoice or a vendor payment. */
export async function allVendorIds(): Promise<string[]> {
  const [a, b] = await Promise.all([
    PurchaseOrder.find({ deletedAt: null, documentType: 'purchase_invoice' }).distinct('vendorId'),
    PaymentOut.find({ deletedAt: null }).distinct('vendorId'),
  ]);
  return [...new Set([...a, ...b].map(String))];
}

// ---------- vendors ----------

export const poDate = (po: any) => po.purchaseInvoiceDate || po.convertedAt || po.poDate || po.createdAt;

/** Purchase invoices that are bills: issued, not cancelled, not deleted. */
export const vendorBillFilter = (vendorId: Types.ObjectId): Record<string, any> => ({
  vendorId,
  deletedAt: null,
  documentType: 'purchase_invoice',
  status: { $nin: ['Draft', 'Cancelled'] },
});

export async function reallocateVendor(
  vendorIdInput: unknown,
  opts: { dryRun?: boolean } = {},
): Promise<ReallocationReport> {
  const vid = String(vendorIdInput ?? '');
  const report: ReallocationReport = { key: vendorKey(vid), payments: 0, bills: [] };
  if (!isId(vid)) return report;
  const vendorId = new Types.ObjectId(vid);
  const key = vendorKey(vid);

  const [bills, allPoIds] = await Promise.all([
    PurchaseOrder.find(vendorBillFilter(vendorId))
      .select('poNumber purchaseInvoiceNumber purchaseInvoiceDate convertedAt poDate createdAt totalAmount campaignId')
      .lean(),
    PurchaseOrder.find({ vendorId }).distinct('_id'),
  ]);

  const payments = await PaymentOut.find({
    deletedAt: null,
    vendorId,
    $or: [
      { partyKey: key },
      ...(allPoIds.length ? [{ partyKey: { $in: [null, ''] }, poId: { $in: allPoIds } }] : []),
    ],
  })
    .select('amount tdsAmount paidAt createdAt allocations poId campaignId partyKey')
    .lean();

  const result = allocateFifo(
    bills.map((b: any) => ({
      id: String(b._id),
      date: poDate(b),
      number: String(b.purchaseInvoiceNumber || b.poNumber || ''),
      total: Math.round((Number(b.totalAmount) || 0) * 100),
      campaignId: b.campaignId ? String(b.campaignId) : null,
    })),
    // What settles bills is the amount paid plus the TDS we deducted.
    payments.map((p) => ({ id: String(p._id), date: p.paidAt, createdAt: p.createdAt, amount: (Number(p.amount) || 0) + (Number(p.tdsAmount) || 0) })),
  );

  // Report: purchase invoices whose paid amount changes.
  const paidBefore = await sumPaidByBill('po', bills.map((b) => b._id));
  for (const b of bills as any[]) {
    const from = paidBefore.get(String(b._id))?.paise ?? 0;
    const to = result.received.get(String(b._id)) ?? 0;
    if (from !== to) report.bills.push({ number: String(b.purchaseInvoiceNumber || b.poNumber || b._id), from, to });
  }

  const touchedCampaigns = new Set<string>();
  for (const p of payments) {
    const parts = result.allocations.get(String(p._id)) ?? [];
    const before = ((p.allocations as any[]) || []).map((a) => ({ billId: String(a.poId), amount: a.amount }));
    if (sameAllocations(before, parts) && p.partyKey === key) continue;
    report.payments += 1;
    if (opts.dryRun) continue;
    for (const a of (p.allocations as any[]) || []) if (a.campaignId) touchedCampaigns.add(String(a.campaignId));
    if (p.campaignId) touchedCampaigns.add(String(p.campaignId));
    for (const a of parts) if (a.campaignId) touchedCampaigns.add(a.campaignId);
    await PaymentOut.updateOne(
      { _id: p._id },
      {
        $set: {
          partyKey: key,
          allocations: parts.map((a) => ({
            poId: new Types.ObjectId(a.billId),
            campaignId: a.campaignId ? new Types.ObjectId(a.campaignId) : null,
            amount: a.amount,
          })),
          poId: parts[0] ? new Types.ObjectId(parts[0].billId) : null,
          campaignId: parts[0]?.campaignId ? new Types.ObjectId(parts[0].campaignId) : null,
        },
      },
    );
  }

  for (const c of touchedCampaigns) await campaignFinanceService.updateCampaignFinance(c);
  return report;
}

/** Campaigns a payment counts towards: its own and those of the bills it pays. */
const paymentCampaigns = (p: { campaignId?: unknown; allocations?: unknown }) =>
  new Set(
    [p.campaignId, ...((p.allocations as any[]) || []).map((a) => a.campaignId)].filter(Boolean).map((c) => String(c)),
  );

/**
 * After a client payment was edited or deleted: spread the client's payments again, then
 * refresh the campaigns it counted towards (reallocation only refreshes those whose split
 * changed). A payment from before party payments finds its client through its invoice.
 */
export async function resyncClientPayment(
  p: { partyKey?: string | null; invoiceId?: unknown; campaignId?: unknown; allocations?: unknown },
  actorUserId?: string | null,
) {
  let key = p.partyKey || '';
  if (!key && p.invoiceId) {
    const inv = await Invoice.findById(p.invoiceId).select('partyId partyName').lean();
    if (inv) key = invoicePartyKey(inv);
  }
  if (key) await reallocateClient(key, actorUserId);
  for (const c of paymentCampaigns(p)) await campaignFinanceService.updateCampaignFinance(c);
}

/** The same for a vendor payment. */
export async function resyncVendorPayment(p: {
  partyKey?: string | null;
  vendorId?: unknown;
  poId?: unknown;
  campaignId?: unknown;
  allocations?: unknown;
}) {
  if (p.partyKey || p.poId) await reallocateVendor(p.vendorId);
  for (const c of paymentCampaigns(p)) await campaignFinanceService.updateCampaignFinance(c);
}

/** Open purchase invoices of a vendor (oldest first, paise) and our advance with them. */
export async function vendorOutstanding(vendorIdInput: string): Promise<PartyOutstanding> {
  if (!isId(vendorIdInput)) throw new NotFoundError('Vendor not found');
  const vendorId = new Types.ObjectId(vendorIdInput);
  const [bills, payments] = await Promise.all([
    PurchaseOrder.find(vendorBillFilter(vendorId))
      .select('poNumber purchaseInvoiceNumber purchaseInvoiceDate convertedAt poDate createdAt totalAmount campaignId vendorName')
      .lean(),
    PaymentOut.find({ deletedAt: null, vendorId, partyKey: vendorKey(vendorIdInput) }).select('amount tdsAmount allocations').lean(),
  ]);
  const paid = await sumPaidByBill('po', bills.map((b) => b._id));
  const rows = sortBills(
    bills.map((b: any) => {
      const total = Math.round((Number(b.totalAmount) || 0) * 100);
      const received = paid.get(String(b._id))?.paise ?? 0;
      return {
        id: String(b._id),
        number: String(b.purchaseInvoiceNumber || b.poNumber || ''),
        date: poDate(b),
        dueDate: null,
        total,
        received,
        balance: Math.max(0, total - received),
        campaignId: b.campaignId ? String(b.campaignId) : null,
      };
    }),
  )
    .filter((b) => b.balance > 0)
    .map((b) => ({ ...b, date: isoOrNull(b.date as Date) }));
  const advance = payments.reduce(
    (s, p) => s + Math.max(0, (p.amount || 0) + ((p as any).tdsAmount || 0) - ((p.allocations as any[]) || []).reduce((t, a) => t + (a.amount || 0), 0)),
    0,
  );
  return {
    key: vendorKey(vendorIdInput),
    kind: 'vendor',
    name: (bills[0] as any)?.vendorName || '',
    bills: rows,
    totalOutstanding: rows.reduce((s, b) => s + b.balance, 0),
    advance,
  };
}

// ---------- party pickers ----------

export interface PartyOption {
  key: string;
  /** Vendor id (vendors only). */
  vendorId?: string;
  name: string;
  /** Paise still due on the party's bills. */
  outstanding: number;
  /** Paise received / paid and not used on any bill. */
  advance: number;
  openBills: number;
}

/** Unallocated paise per party key, from party payments. */
async function advancesByKey(Model: any): Promise<Map<string, number>> {
  const rows: Array<{ _id: string; advance: number }> = await Model.aggregate([
    { $match: { deletedAt: null, partyKey: { $nin: [null, ''] } } },
    {
      $project: {
        partyKey: 1,
        left: {
          $subtract: [{ $add: ['$amount', { $ifNull: ['$tdsAmount', 0] }] }, { $sum: { $ifNull: ['$allocations.amount', []] } }],
        },
      },
    },
    { $group: { _id: '$partyKey', advance: { $sum: { $max: ['$left', 0] } } } },
  ]);
  return new Map(rows.map((r) => [r._id, r.advance]));
}

/** Clients for the Record Client Payment picker: every party we raised a sales invoice for. */
export async function listClientParties(search?: string): Promise<PartyOption[]> {
  const invoices = await Invoice.find({ type: 'sales_invoice', isDeleted: false, status: { $ne: 'Cancelled' } })
    .select('partyId partyName balanceAmount totalAmount amountReceived')
    .lean();
  const byKey = new Map<string, PartyOption>();
  for (const inv of invoices) {
    const key = invoicePartyKey(inv);
    const name = String(inv.partyName || '').trim() || 'Unnamed party';
    const o = byKey.get(key) ?? { key, name, outstanding: 0, advance: 0, openBills: 0 };
    const bal = Math.max(0, inv.balanceAmount ?? (inv.totalAmount || 0) - (inv.amountReceived || 0));
    o.outstanding += bal;
    if (bal > 0) o.openBills += 1;
    byKey.set(key, o);
  }
  const adv = await advancesByKey(PaymentIn);
  for (const o of byKey.values()) o.advance = adv.get(o.key) ?? 0;
  const q = search?.trim().toLowerCase();
  return [...byKey.values()]
    .filter((o) => !q || o.name.toLowerCase().includes(q))
    .sort((a, b) => b.outstanding - a.outstanding || a.name.localeCompare(b.name));
}

/** Vendors for the Record Vendor Payment picker: active vendors, with what we owe them. */
export async function listVendorParties(search?: string): Promise<PartyOption[]> {
  const q = search?.trim();
  const vendors = await Vendor.find({
    deletedAt: null,
    status: 'Active',
    ...(q ? { name: new RegExp(esc(q), 'i') } : {}),
  })
    .select('name')
    .sort({ name: 1 })
    .lean();
  const bills = await PurchaseOrder.find({
    deletedAt: null,
    documentType: 'purchase_invoice',
    status: { $nin: ['Draft', 'Cancelled'] as any },
  })
    .select('vendorId totalAmount')
    .lean();
  const paid = await sumPaidByBill('po', bills.map((b) => b._id));
  const owed = new Map<string, { outstanding: number; openBills: number }>();
  for (const b of bills as any[]) {
    const bal = Math.max(0, Math.round((Number(b.totalAmount) || 0) * 100) - (paid.get(String(b._id))?.paise ?? 0));
    const k = String(b.vendorId);
    const o = owed.get(k) ?? { outstanding: 0, openBills: 0 };
    o.outstanding += bal;
    if (bal > 0) o.openBills += 1;
    owed.set(k, o);
  }
  const adv = await advancesByKey(PaymentOut);
  return vendors
    .map((v: any) => {
      const id = String(v._id);
      const o = owed.get(id);
      return {
        key: vendorKey(id),
        vendorId: id,
        name: v.name,
        outstanding: o?.outstanding ?? 0,
        openBills: o?.openBills ?? 0,
        advance: adv.get(vendorKey(id)) ?? 0,
      };
    })
    .sort((a, b) => b.outstanding - a.outstanding || a.name.localeCompare(b.name));
}
