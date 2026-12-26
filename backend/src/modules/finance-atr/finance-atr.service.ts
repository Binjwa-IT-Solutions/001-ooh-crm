import { Types } from 'mongoose';

import { AuthUser } from '../../core/auth/auth-model.js';
import type { RequestContext } from '../../core/context.js';
import { ForbiddenError, NotFoundError, ValidationError } from '../../core/errors/index.js';
import { isAdminLike } from '../../core/rbac/permissions.js';
import { Employee } from '../employees/employees.model.js';
import { Expense } from '../finance/models/expense.model.js';
import { Invoice } from '../finance/models/invoice.model.js';
import { PaymentIn } from '../finance/models/paymentIn.model.js';
import { PaymentOut } from '../finance/models/paymentOut.model.js';
import { PurchaseOrder } from '../purchase-orders/purchase-order.model.js';
import { FinanceAtrEntry, type IFinanceAtrEntry } from './finance-atr.model.js';
import type { CreateFinanceAtrInput, ListFinanceAtrQuery, UpdateFinanceAtrInput } from './finance-atr.validator.js';

/**
 * FINANCE ATR.
 *   Finance      → writes and sees their own
 *   Admin / GM   → see everyone's (filter by person), read only
 * Bills and payments are counted from the system, per person who made them, by India day.
 */

export const ACTIVITY_KINDS = [
  'salesInvoices',
  'proformaInvoices',
  'purchaseInvoices',
  'purchaseOrders',
  'paymentsReceived',
  'paymentsSent',
  'expenses',
] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

/** count and paise per kind. */
export type ActivityCounts = Record<ActivityKind, { count: number; amount: number }>;

export interface FinanceAtrEntryDto {
  id: string;
  date: string;
  category: string;
  title: string;
  details: string;
  createdAt: string;
}

/** One bill / payment / expense behind a count: exactly what was made. */
export interface ActivityItem {
  kind: ActivityKind;
  /** The invoice / PO / PI itself (not set for payments and expenses). */
  docId: string;
  /** Bills a payment paid, to link to. */
  bills: Array<{ id: string; number: string }>;
  /** Document number, or the payment reference. */
  ref: string;
  /** Client / vendor / who it was paid to. */
  party: string;
  /** What it settles, e.g. the bills a payment paid. */
  note: string;
  /** Paise. */
  amount: number;
  at: string;
}

export interface FinanceAtrDay {
  date: string;
  userId: string;
  userName: string;
  activity: ActivityCounts;
  items: ActivityItem[];
  entries: FinanceAtrEntryDto[];
}

export interface ActivityRow {
  userId: string;
  /** YYYY-MM-DD, India time. */
  date: string;
  kind: ActivityKind;
  /** Paise. */
  amount: number;
  ref?: string;
  party?: string;
  note?: string;
  at?: string;
  docId?: string;
  bills?: Array<{ id: string; number: string }>;
}

export const emptyActivity = (): ActivityCounts =>
  Object.fromEntries(ACTIVITY_KINDS.map((k) => [k, { count: 0, amount: 0 }])) as ActivityCounts;

/** 'YYYY-MM-DD' of a moment in India time (the process time zone is pinned to IST). */
export function istDay(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const startOf = (ymd: string) => new Date(`${ymd}T00:00:00`);
const endOf = (ymd: string) => new Date(`${ymd}T23:59:59.999`);

export const entryDto = (e: IFinanceAtrEntry): FinanceAtrEntryDto => ({
  id: String(e._id),
  date: e.date,
  category: e.category,
  title: e.title,
  details: e.details || '',
  createdAt: e.createdAt.toISOString(),
});

/** Joins counted activity and written entries into one row per person per day, newest day first. */
export function buildDays(
  entries: IFinanceAtrEntry[],
  activity: ActivityRow[],
  nameOf: (userId: string) => string,
): FinanceAtrDay[] {
  const days = new Map<string, FinanceAtrDay>();
  const dayOf = (userId: string, date: string) => {
    const key = `${date}|${userId}`;
    let d = days.get(key);
    if (!d) {
      d = { date, userId, userName: nameOf(userId), activity: emptyActivity(), items: [], entries: [] };
      days.set(key, d);
    }
    return d;
  };
  for (const e of entries) dayOf(String(e.userId), e.date).entries.push(entryDto(e));
  for (const a of activity) {
    const slot = dayOf(a.userId, a.date).activity[a.kind];
    slot.count += 1;
    slot.amount += a.amount;
    dayOf(a.userId, a.date).items.push({
      kind: a.kind,
      docId: a.docId || '',
      bills: a.bills || [],
      ref: a.ref || '',
      party: a.party || '',
      note: a.note || '',
      amount: a.amount,
      at: a.at || '',
    });
  }
  for (const d of days.values()) {
    d.entries.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    d.items.sort((a, b) => a.at.localeCompare(b.at));
  }
  return [...days.values()].sort((a, b) => b.date.localeCompare(a.date) || a.userName.localeCompare(b.userName));
}

export function sumActivity(days: FinanceAtrDay[]): ActivityCounts {
  const total = emptyActivity();
  for (const d of days) {
    for (const k of ACTIVITY_KINDS) {
      total[k].count += d.activity[k].count;
      total[k].amount += d.activity[k].amount;
    }
  }
  return total;
}

/**
 * Invoices and payments point at an Employee (or, for older rows, straight at the login):
 * resolve each id to the login's user id.
 */
async function loginIdsOf(ids: unknown[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter(Boolean).map(String))].filter((id) => Types.ObjectId.isValid(id));
  const employees = unique.length
    ? await Employee.find({ _id: { $in: unique.map((id) => new Types.ObjectId(id)) } }).select('userId').lean()
    : [];
  const map = new Map<string, string>();
  for (const e of employees as Array<{ _id: unknown; userId?: unknown }>) {
    if (e.userId) map.set(String(e._id), String(e.userId));
  }
  return map;
}

/** Bills, payments and expenses made in the range, one row each, by the person who made them. */
async function activityIn(from: string, to: string, userIds: string[] | null): Promise<ActivityRow[]> {
  const range = { $gte: startOf(from), $lte: endOf(to) };
  const [invoices, pos, paysIn, paysOut, expenses] = await Promise.all([
    Invoice.find({ isDeleted: false, status: { $ne: 'Cancelled' }, createdAt: range })
      .select('type invoiceNumber partyName createdBy createdAt totalAmount')
      .lean(),
    // A PO converted to a PI keeps its document and turns into a purchase_invoice, so a PO
    // is also any PI that carries convertedAt; both are looked up by either moment.
    PurchaseOrder.find({
      deletedAt: null,
      status: { $ne: 'Cancelled' },
      $or: [{ createdAt: range }, { convertedAt: range }],
    })
      .select('documentType poNumber purchaseInvoiceNumber vendorName createdBy createdAt convertedBy convertedAt totalAmount')
      .lean(),
    PaymentIn.find({ deletedAt: null, recordedAt: range })
      .select('recordedBy recordedAt amount partyName transactionId allocations invoiceId')
      .populate('allocations.invoiceId', 'invoiceNumber')
      .populate('invoiceId', 'invoiceNumber partyName')
      .lean(),
    PaymentOut.find({ deletedAt: null, recordedAt: range })
      .select('recordedBy recordedAt amount vendorId transactionId allocations poId')
      .populate('allocations.poId', 'poNumber purchaseInvoiceNumber')
      .populate('vendorId', 'name')
      .lean(),
    Expense.find({ deletedAt: null, createdAt: range }).select('title paidTo createdBy createdAt amount').lean(),
  ]);

  const logins = await loginIdsOf([
    ...invoices.map((i: any) => i.createdBy),
    ...paysIn.map((p: any) => p.recordedBy),
    ...paysOut.map((p: any) => p.recordedBy),
  ]);
  const login = (id: unknown) => (id ? logins.get(String(id)) ?? String(id) : '');
  const want = userIds ? new Set(userIds) : null;

  const rows: ActivityRow[] = [];
  const add = (
    userId: string,
    at: Date | undefined,
    kind: ActivityKind,
    amount: number,
    info: { ref?: string; party?: string; note?: string; docId?: string; bills?: Array<{ id: string; number: string }> } = {},
  ) => {
    if (!userId || !at) return;
    const d = new Date(at);
    if (d < range.$gte || d > range.$lte) return;
    if (want && !want.has(userId)) return;
    rows.push({ userId, date: istDay(d), kind, amount: Math.round(amount), at: d.toISOString(), ...info });
  };

  for (const i of invoices as any[]) {
    add(login(i.createdBy), i.createdAt, i.type === 'proforma' ? 'proformaInvoices' : 'salesInvoices', i.totalAmount || 0, {
      ref: i.invoiceNumber || '',
      party: i.partyName || '',
      docId: String(i._id),
    });
  }
  for (const p of pos as any[]) {
    const paise = Math.round((Number(p.totalAmount) || 0) * 100);
    if (p.documentType === 'purchase_invoice') {
      // Made by whoever converted it (or created it directly), when that happened.
      add(String(p.convertedBy ?? p.createdBy ?? ''), p.convertedAt ?? p.createdAt, 'purchaseInvoices', paise, {
        ref: p.purchaseInvoiceNumber || p.poNumber || '',
        party: p.vendorName || '',
        note: p.convertedAt && p.poNumber ? `from ${p.poNumber}` : '',
        docId: String(p._id),
      });
      // ...and it started life as a PO if it was converted.
      if (p.convertedAt) {
        add(String(p.createdBy ?? ''), p.createdAt, 'purchaseOrders', paise, {
          ref: p.poNumber || '',
          party: p.vendorName || '',
          docId: String(p._id),
        });
      }
    } else {
      add(String(p.createdBy ?? ''), p.createdAt, 'purchaseOrders', paise, {
        ref: p.poNumber || '',
        party: p.vendorName || '',
        docId: String(p._id),
      });
    }
  }
  /** The distinct bills a payment paid, with their ids to link to. */
  const billsOf = (docs: any[], numberOf: (d: any) => string | undefined) => {
    const seen = new Map<string, { id: string; number: string }>();
    for (const d of docs) {
      const number = numberOf(d);
      if (d?._id && number) seen.set(String(d._id), { id: String(d._id), number });
    }
    return [...seen.values()];
  };
  for (const p of paysIn as any[]) {
    const bills = billsOf(
      (p.allocations || []).map((a: any) => a.invoiceId),
      (x) => x?.invoiceNumber,
    );
    if (!bills.length && p.invoiceId?.invoiceNumber) bills.push({ id: String(p.invoiceId._id), number: p.invoiceId.invoiceNumber });
    add(login(p.recordedBy), p.recordedAt, 'paymentsReceived', p.amount || 0, {
      ref: p.transactionId || '',
      party: p.partyName || p.invoiceId?.partyName || '',
      note: bills.length ? '' : 'advance',
      bills,
    });
  }
  for (const p of paysOut as any[]) {
    const bills = billsOf(
      (p.allocations || []).map((a: any) => a.poId),
      (x) => x?.purchaseInvoiceNumber || x?.poNumber,
    );
    add(login(p.recordedBy), p.recordedAt, 'paymentsSent', p.amount || 0, {
      ref: p.transactionId || '',
      party: p.vendorId?.name || '',
      note: bills.length ? '' : 'advance',
      bills,
    });
  }
  for (const e of expenses as any[]) {
    add(String(e.createdBy ?? ''), e.createdAt, 'expenses', e.amount || 0, { ref: e.title || '', party: e.paidTo || '' });
  }
  return rows;
}

export const financeAtrService = {
  /** Own for Finance; everyone's (or one person's) for Admin / GM. */
  async list(query: ListFinanceAtrQuery, ctx: RequestContext) {
    const today = istDay(new Date());
    const to = query.to || today;
    const from = query.from || to.slice(0, 8) + '01';
    if (from > to) throw new ValidationError('Pick a From date on or before the To date');

    const all = isAdminLike(ctx.user.role);
    let userIds: string[] | null = all ? null : [ctx.user.id];
    if (all && query.userId && Types.ObjectId.isValid(query.userId)) userIds = [query.userId];

    const filter: Record<string, unknown> = { deletedAt: null, date: { $gte: from, $lte: to } };
    if (userIds) filter.userId = { $in: userIds.map((id) => new Types.ObjectId(id)) };
    const [entries, activity] = await Promise.all([
      FinanceAtrEntry.find(filter).sort({ date: -1, createdAt: 1 }),
      activityIn(from, to, userIds),
    ]);

    const ids = [...new Set([...entries.map((e) => String(e.userId)), ...activity.map((a) => a.userId)])].filter((id) =>
      Types.ObjectId.isValid(id),
    );
    const users = ids.length
      ? await AuthUser.find({ _id: { $in: ids.map((id) => new Types.ObjectId(id)) } }).select('name').lean()
      : [];
    const names = new Map(users.map((u: any) => [String(u._id), u.name as string]));

    const days = buildDays(entries, activity, (id) => names.get(id) || 'Unknown');
    return {
      range: { from, to },
      days,
      totals: { activity: sumActivity(days), entries: entries.length, daysWorked: new Set(days.map((d) => d.date)).size },
    };
  },

  /** Admin / GM: Finance people to pick in the filter. */
  async people(ctx: RequestContext) {
    if (!isAdminLike(ctx.user.role)) return [];
    const ids = await FinanceAtrEntry.distinct('userId', { deletedAt: null });
    const people = await AuthUser.find({
      $or: [{ role: 'finance' }, { _id: { $in: ids } }],
      status: 'Active',
      deletedAt: null,
    })
      .select('name')
      .sort({ name: 1 })
      .lean();
    return people.map((u: any) => ({ id: String(u._id), name: u.name as string }));
  },

  async create(input: CreateFinanceAtrInput, ctx: RequestContext): Promise<FinanceAtrEntryDto> {
    if (input.date > istDay(new Date())) throw new ValidationError("You can't add work for a future date");
    const userId = new Types.ObjectId(ctx.user.id);
    const doc = await FinanceAtrEntry.create({ ...input, userId, createdBy: userId, updatedBy: userId });
    return entryDto(doc);
  },

  async update(id: string, input: UpdateFinanceAtrInput, ctx: RequestContext): Promise<FinanceAtrEntryDto> {
    const doc = await findOwn(id, ctx);
    if (input.date && input.date > istDay(new Date())) throw new ValidationError("You can't add work for a future date");
    doc.set({ ...input, updatedBy: new Types.ObjectId(ctx.user.id) });
    await doc.save();
    return entryDto(doc);
  },

  async remove(id: string, ctx: RequestContext): Promise<void> {
    const doc = await findOwn(id, ctx);
    doc.deletedAt = new Date();
    doc.updatedBy = new Types.ObjectId(ctx.user.id);
    await doc.save();
  },
};

/** Entries can only be changed by the person who wrote them. */
async function findOwn(id: string, ctx: RequestContext) {
  if (!Types.ObjectId.isValid(id)) throw new NotFoundError('Entry not found');
  const doc = await FinanceAtrEntry.findOne({ _id: new Types.ObjectId(id), deletedAt: null });
  if (!doc) throw new NotFoundError('Entry not found');
  if (String(doc.userId) !== ctx.user.id) throw new ForbiddenError('You can only change your own entries');
  return doc;
}
