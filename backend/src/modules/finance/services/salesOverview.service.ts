import { Types } from 'mongoose';
import { Invoice } from '../models/invoice.model.js';
import { PaymentIn } from '../models/paymentIn.model.js';
import Campaign from '../../campaigns/campaign.model.js';
import { Lead } from '../../leads/leads.model.js';
import { AuthUser } from '../../../core/auth/auth-model.js';
import { rangeStart, type ProfitOverviewRange } from './profitOverview.service.js';

/**
 * Sales Revenue Dashboard — everything comes from Sales Invoices (proformas excluded)
 * and the client payments recorded against them, so it agrees with the Invoices page
 * and the Profit dashboard.
 *
 *  Total Billed    = Σ invoice totals            (cancelled invoices left out)
 *  Money Received  = Σ amount received on them   (same as Profit dashboard "Total Revenue")
 *  Still to Collect = Σ unpaid balance            (cancelled left out); "overdue" = past due date
 *  Collected %     = Money Received ÷ Total Billed
 *
 * The period filters by invoice date. The monthly chart always shows the last 12 months:
 * billed by invoice date, received by the date each payment came in. Amounts in paise.
 */

export type InvoicePayState = 'paid' | 'partly_paid' | 'not_paid' | 'overdue';

export interface SalesOverviewDto {
  range: ProfitOverviewRange;
  from: string | null;
  to: string;
  invoiceCount: number;
  billed: number;
  received: number;
  toCollect: number;
  overdue: number;
  overdueCount: number;
  collectedPercent: number;
  byState: Array<{ key: InvoicePayState; label: string; count: number; billed: number; toCollect: number }>;
  bySalesperson: Array<{ id: string; name: string; invoices: number; billed: number; received: number; toCollect: number }>;
  topClients: Array<{ name: string; invoices: number; billed: number; received: number; toCollect: number }>;
  monthly: Array<{ month: string; label: string; billed: number; received: number }>;
  byMethod: Array<{ method: string; label: string; count: number; amount: number }>;
}

const STATE_LABELS: Record<InvoicePayState, string> = {
  paid: 'Fully paid',
  partly_paid: 'Partly paid',
  not_paid: 'Not paid yet',
  overdue: 'Overdue',
};

const METHOD_LABELS: Record<string, string> = {
  bank_transfer: 'Bank Transfer',
  cheque: 'Cheque',
  cash: 'Cash',
  upi: 'UPI',
  credit_card: 'Card',
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const IST_OFFSET_MS = 330 * 60 * 1000;
/** "2026-12" for a date, in Indian time. */
const monthKey = (d: Date) => {
  const ist = new Date(new Date(d).getTime() + IST_OFFSET_MS);
  return `${ist.getUTCFullYear()}-${String(ist.getUTCMonth() + 1).padStart(2, '0')}`;
};

const UNASSIGNED = 'unassigned';

/** Salesperson per invoice: the campaign's lead owner, else the lead linked to the invoice's party. */
async function salespersonByInvoice(
  invoices: Array<{ _id: Types.ObjectId; campaignId?: Types.ObjectId | null; partyId?: Types.ObjectId | null }>,
): Promise<{ owner: Map<string, string>; names: Map<string, string> }> {
  const campaignIds = [...new Set(invoices.map((i) => i.campaignId && String(i.campaignId)).filter(Boolean))] as string[];
  const partyIds = [...new Set(invoices.map((i) => i.partyId && String(i.partyId)).filter(Boolean))] as string[];

  const [campaigns, partyLeads] = await Promise.all([
    campaignIds.length
      ? Campaign.find({ _id: { $in: campaignIds } }).select('leadId').lean()
      : Promise.resolve([] as Array<{ _id: unknown; leadId?: unknown }>),
    partyIds.length
      ? Lead.find({ partyId: { $in: partyIds }, deletedAt: null }).select('partyId assignedTo claimedBy').lean()
      : Promise.resolve([] as Array<{ partyId?: unknown; assignedTo?: unknown; claimedBy?: unknown }>),
  ]);

  const campaignLeadIds = [...new Set(campaigns.map((c) => c.leadId && String(c.leadId)).filter(Boolean))] as string[];
  const campaignLeads = campaignLeadIds.length
    ? await Lead.find({ _id: { $in: campaignLeadIds } }).select('assignedTo claimedBy').lean()
    : [];

  const ownerOfLead = (l: { assignedTo?: unknown; claimedBy?: unknown }) =>
    l.assignedTo ? String(l.assignedTo) : l.claimedBy ? String(l.claimedBy) : '';
  const leadOwner = new Map(campaignLeads.map((l) => [String(l._id), ownerOfLead(l)]));
  const campaignOwner = new Map(
    campaigns.map((c) => [String(c._id), c.leadId ? leadOwner.get(String(c.leadId)) || '' : '']),
  );
  const partyOwner = new Map<string, string>();
  for (const l of partyLeads) {
    const o = ownerOfLead(l);
    if (o && l.partyId && !partyOwner.has(String(l.partyId))) partyOwner.set(String(l.partyId), o);
  }

  const owner = new Map<string, string>();
  for (const inv of invoices) {
    const viaCampaign = inv.campaignId ? campaignOwner.get(String(inv.campaignId)) : '';
    const viaParty = inv.partyId ? partyOwner.get(String(inv.partyId)) : '';
    owner.set(String(inv._id), viaCampaign || viaParty || UNASSIGNED);
  }

  const userIds = [...new Set([...owner.values()].filter((v) => v !== UNASSIGNED))];
  const users = userIds.length ? await AuthUser.find({ _id: { $in: userIds } }).select('name').lean() : [];
  const names = new Map(users.map((u) => [String(u._id), u.name || 'User']));
  names.set(UNASSIGNED, 'No salesperson linked');
  return { owner, names };
}

export const salesOverviewService = {
  async get(range: ProfitOverviewRange): Promise<SalesOverviewDto> {
    const now = new Date();
    const from = rangeStart(range, now);
    const filter: Record<string, unknown> = {
      isDeleted: false,
      type: 'sales_invoice',
      invoiceDate: from ? { $gte: from, $lte: now } : { $lte: now },
    };

    // Last 12 months for the trend, from the 1st of the month 11 months ago (IST).
    const istNow = new Date(now.getTime() + IST_OFFSET_MS);
    const trendStart = new Date(Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth() - 11, 1) - IST_OFFSET_MS);

    const [invoices, trendInvoices, salesInvoiceIds] = await Promise.all([
      Invoice.find(filter)
        .select('partyName partyId campaignId totalAmount amountReceived balanceAmount dueDate status')
        .lean(),
      Invoice.find({ isDeleted: false, type: 'sales_invoice', status: { $nin: ['Cancelled', 'Draft'] }, invoiceDate: { $gte: trendStart, $lte: now } })
        .select('invoiceDate totalAmount')
        .lean(),
      Invoice.find({ isDeleted: false, type: 'sales_invoice' }).distinct('_id'),
    ]);

    // Payments against sales invoices: monthly "received" and how clients paid.
    // Party payments (spread over a client's invoices, maybe partly an advance) count too.
    const salesPayment = { $or: [{ invoiceId: { $in: salesInvoiceIds } }, { partyKey: { $nin: [null, ''] } }] };
    const periodPaymentMatch: Record<string, unknown> = {
      deletedAt: null,
      ...salesPayment,
      receivedAt: from ? { $gte: from, $lte: now } : { $lte: now },
    };
    const [trendPayments, methods] = await Promise.all([
      PaymentIn.find({ deletedAt: null, ...salesPayment, receivedAt: { $gte: trendStart, $lte: now } })
        .select('receivedAt amount')
        .lean(),
      PaymentIn.aggregate<{ _id: string; count: number; amount: number }>([
        { $match: periodPaymentMatch },
        { $group: { _id: '$method', count: { $sum: 1 }, amount: { $sum: '$amount' } } },
      ]),
    ]);

    // ---- totals & payment state
    let billed = 0;
    let received = 0;
    let toCollect = 0;
    let overdue = 0;
    let overdueCount = 0;
    const byState = new Map<InvoicePayState, { count: number; billed: number; toCollect: number }>(
      (Object.keys(STATE_LABELS) as InvoicePayState[]).map((k) => [k, { count: 0, billed: 0, toCollect: 0 }]),
    );
    const live = invoices.filter((i) => i.status !== 'Cancelled' && i.status !== 'Draft');

    for (const inv of live) received += inv.amountReceived || 0;
    for (const inv of live) {
      const total = inv.totalAmount || 0;
      const got = inv.amountReceived || 0;
      const bal = Math.max(0, inv.balanceAmount ?? total - got);
      billed += total;
      toCollect += bal;
      const isOverdue = bal > 0 && inv.dueDate && new Date(inv.dueDate) < now;
      if (isOverdue) {
        overdue += bal;
        overdueCount += 1;
      }
      const state: InvoicePayState = bal <= 0 ? 'paid' : isOverdue ? 'overdue' : got > 0 ? 'partly_paid' : 'not_paid';
      const s = byState.get(state)!;
      s.count += 1;
      s.billed += total;
      s.toCollect += bal;
    }

    // ---- by salesperson
    const { owner, names } = await salespersonByInvoice(live);
    const people = new Map<string, { invoices: number; billed: number; received: number; toCollect: number }>();
    for (const inv of live) {
      const id = owner.get(String(inv._id)) || UNASSIGNED;
      const p = people.get(id) ?? { invoices: 0, billed: 0, received: 0, toCollect: 0 };
      p.invoices += 1;
      p.billed += inv.totalAmount || 0;
      p.received += inv.amountReceived || 0;
      p.toCollect += Math.max(0, inv.balanceAmount ?? 0);
      people.set(id, p);
    }

    // ---- top clients
    const clients = new Map<string, { name: string; invoices: number; billed: number; received: number; toCollect: number }>();
    for (const inv of live) {
      const name = inv.partyName?.trim() || 'Unknown client';
      const key = inv.partyId ? String(inv.partyId) : name.toLowerCase();
      const c = clients.get(key) ?? { name, invoices: 0, billed: 0, received: 0, toCollect: 0 };
      c.invoices += 1;
      c.billed += inv.totalAmount || 0;
      c.received += inv.amountReceived || 0;
      c.toCollect += Math.max(0, inv.balanceAmount ?? 0);
      clients.set(key, c);
    }

    // ---- monthly trend (12 buckets)
    const monthly: SalesOverviewDto['monthly'] = [];
    for (let i = 11; i >= 0; i -= 1) {
      const d = new Date(Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth() - i, 1));
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      monthly.push({ month: key, label: `${MONTHS[d.getUTCMonth()]} ${String(d.getUTCFullYear()).slice(2)}`, billed: 0, received: 0 });
    }
    const bucket = new Map(monthly.map((m) => [m.month, m]));
    for (const inv of trendInvoices) {
      const m = bucket.get(monthKey(inv.invoiceDate));
      if (m) m.billed += inv.totalAmount || 0;
    }
    for (const p of trendPayments) {
      const m = bucket.get(monthKey(p.receivedAt));
      if (m) m.received += p.amount || 0;
    }

    return {
      range,
      from: from ? from.toISOString() : null,
      to: now.toISOString(),
      invoiceCount: live.length,
      billed,
      received,
      toCollect,
      overdue,
      overdueCount,
      collectedPercent: billed > 0 ? Math.round((received / billed) * 1000) / 10 : 0,
      byState: [...byState.entries()].map(([key, v]) => ({ key, label: STATE_LABELS[key], ...v })),
      bySalesperson: [...people.entries()]
        .map(([id, v]) => ({ id, name: names.get(id) || 'User', ...v }))
        .sort((a, b) => b.billed - a.billed),
      topClients: [...clients.values()].sort((a, b) => b.billed - a.billed).slice(0, 8),
      monthly,
      byMethod: methods
        .map((m) => ({ method: m._id, label: METHOD_LABELS[m._id] || m._id, count: m.count, amount: m.amount }))
        .sort((a, b) => b.amount - a.amount),
    };
  },
};
