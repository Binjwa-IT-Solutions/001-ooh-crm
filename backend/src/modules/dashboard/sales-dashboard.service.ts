import mongoose, { type Types } from 'mongoose';

import type { RequestContext } from '../../core/context.js';
import { AuthUser } from '../../core/auth/auth-model.js';
import { Campaign, CampaignStatus } from '../campaigns/campaign.model.js';
import { SALES_LEAD_ROLES, type Role } from '../../core/rbac/permissions.js';
import { employeeService } from '../employees/employees.service.js';
import { Invoice } from '../finance/models/invoice.model.js';
import { Lead } from '../leads/leads.model.js';
import { Quotation } from '../quotations/quotations.model.js';

/**
 * GET /api/dashboard/sales — the Sales workspace.
 *
 *   Sales Executive → their own leads (assigned to / claimed by / created by them)
 *   Sales Manager   → themselves + direct reports (Reporting Manager = them), plus a Team table
 *   Admin / GM      → everyone
 *
 * Quotations follow their leads (or who created them); campaigns follow their leads;
 * billing is the sales invoices raised on those campaigns. Money is in paise.
 */

const CLOSED = ['Won', 'Lost', 'Rejected', 'Duplicate', 'duplicate'];
const CAMPAIGN_GROUPS = {
  inProgress: [CampaignStatus.DRAFT, CampaignStatus.APPROVED, CampaignStatus.IN_PROGRESS, CampaignStatus.IN_PROGRESS_UI] as string[],
  live: [CampaignStatus.CAMPAIGN_LIVE] as string[],
  ended: [CampaignStatus.CAMPAIGN_END, CampaignStatus.COMPLETE, CampaignStatus.COMPLETED] as string[],
  rejected: [CampaignStatus.REJECTED, CampaignStatus.CANCELLED] as string[],
};

const oid = (id: string) => new mongoose.Types.ObjectId(id);
const iso = (d?: Date | null) => (d ? new Date(d).toISOString() : null);
function startOfDay(d = new Date()) {
  const c = new Date(d);
  c.setHours(0, 0, 0, 0);
  return c;
}
function addDays(d: Date, n: number) {
  const c = new Date(d);
  c.setDate(c.getDate() + n);
  return c;
}

/** Null = everyone. */
async function scopeUserIds(ctx: RequestContext): Promise<string[] | null> {
  if (['admin', 'manager'].includes(ctx.user.role)) return null;
  if (SALES_LEAD_ROLES.includes(ctx.user.role as Role)) {
    return [ctx.user.id, ...(await employeeService.getSalesTeamUserIds(ctx.user.id, ctx.user.role))];
  }
  return [ctx.user.id];
}

const ownedBy = (ids: Types.ObjectId[]) => ({
  $or: [{ assignedTo: { $in: ids } }, { claimedBy: { $in: ids } }, { createdBy: { $in: ids } }],
});

type LeanLead = {
  _id: Types.ObjectId;
  companyName?: string;
  contactPerson?: string;
  mobile?: string;
  email?: string;
  city?: string;
  companyAddress?: string;
  status?: string;
  nextActionDate?: Date | null;
  assignedTo?: Types.ObjectId | null;
  qualification?: { budget?: number };
};

export async function getSalesDashboard(ctx: RequestContext) {
  const now = new Date();
  const today = startOfDay();
  const tomorrow = addDays(today, 1);
  const weekEnd = addDays(today, 8);
  const weekStart = addDays(today, -6);
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);

  const ids = await scopeUserIds(ctx);
  const idObjects = ids?.filter((id) => mongoose.Types.ObjectId.isValid(id)).map(oid) ?? null;
  const scope: 'own' | 'team' | 'all' = ids === null ? 'all' : SALES_LEAD_ROLES.includes(ctx.user.role as Role) ? 'team' : 'own';

  const leadBase: Record<string, unknown> = { deletedAt: null, ...(idObjects ? ownedBy(idObjects) : {}) };
  const open: Record<string, unknown> = { ...leadBase, status: { $nin: CLOSED } };

  const followUpFields = 'companyName contactPerson mobile email city companyAddress status nextActionDate assignedTo qualification.budget';

  const [
    stageAgg,
    newThisMonth,
    wonThisMonth,
    wonValueAgg,
    overdueCount,
    dueTodayCount,
    upcomingCount,
    unclaimedPool,
    overdueList,
    todayList,
    upcomingList,
    cityAgg,
    sourceAgg,
    recentLeads,
  ] = await Promise.all([
    Lead.aggregate<{ _id: string; n: number }>([{ $match: leadBase }, { $group: { _id: '$status', n: { $sum: 1 } } }]),
    Lead.countDocuments({ ...leadBase, createdAt: { $gte: monthStart } }),
    Lead.countDocuments({ ...leadBase, status: 'Won', updatedAt: { $gte: monthStart } }),
    Lead.aggregate<{ _id: null; v: number }>([
      { $match: { ...leadBase, status: 'Won' } },
      { $group: { _id: null, v: { $sum: { $ifNull: ['$qualification.budget', 0] } } } },
    ]),
    Lead.countDocuments({ ...open, nextActionDate: { $ne: null, $lt: today } }),
    Lead.countDocuments({ ...open, nextActionDate: { $gte: today, $lt: tomorrow } }),
    Lead.countDocuments({ ...open, nextActionDate: { $gte: tomorrow, $lt: weekEnd } }),
    Lead.countDocuments({ status: 'New', assignedTo: null, claimedBy: null, deletedAt: null }),
    Lead.find({ ...open, nextActionDate: { $ne: null, $lt: today } }).sort({ nextActionDate: 1 }).limit(15).select(followUpFields).lean<LeanLead[]>(),
    Lead.find({ ...open, nextActionDate: { $gte: today, $lt: tomorrow } }).sort({ nextActionDate: 1 }).limit(15).select(followUpFields).lean<LeanLead[]>(),
    Lead.find({ ...open, nextActionDate: { $gte: tomorrow, $lt: weekEnd } }).sort({ nextActionDate: 1 }).limit(15).select(followUpFields).lean<LeanLead[]>(),
    Lead.aggregate<{ _id: string; n: number }>([
      { $match: { ...leadBase, city: { $nin: [null, '', 'null'] } } },
      { $group: { _id: '$city', n: { $sum: 1 } } },
      { $sort: { n: -1 } },
      { $limit: 6 },
    ]),
    Lead.aggregate<{ _id: string; n: number }>([
      { $match: leadBase },
      { $group: { _id: '$source', n: { $sum: 1 } } },
      { $sort: { n: -1 } },
      { $limit: 6 },
    ]),
    Lead.find(leadBase)
      .sort({ updatedAt: -1 })
      .limit(8)
      .select('companyName contactPerson mobile city status source receivedAt createdAt assignedTo')
      .lean<Array<LeanLead & { source?: string; receivedAt?: Date; createdAt?: Date }>>(),
  ]);

  const stageCounts: Record<string, number> = {};
  for (const s of stageAgg) if (s._id) stageCounts[s._id] = s.n;
  const totalLeads = stageAgg.reduce((a, s) => a + s.n, 0);
  const won = stageCounts['Won'] ?? 0;
  const lost = stageCounts['Lost'] ?? 0;
  // Open leads someone is working (the unclaimed pool is counted separately)
  const active = await Lead.countDocuments({
    ...open,
    $and: [{ $or: [{ assignedTo: { $ne: null } }, { claimedBy: { $ne: null } }, { status: { $ne: 'New' } }] }],
  });

  // ---- Sales ATRs: follow-ups logged on leads (lead.callLogs), by who logged them -----
  // As on the Sales ATR page: every log the person wrote, whoever holds the lead now.
  const logLeadMatch: Record<string, unknown> = idObjects
    ? { deletedAt: null, 'callLogs.user': { $in: idObjects } }
    : { deletedAt: null, 'callLogs.0': { $exists: true } };
  const logMatch: Record<string, unknown> = { 'callLogs.createdAt': { $gte: monthStart } };
  if (idObjects) logMatch['callLogs.user'] = { $in: idObjects };
  const [callAgg, recentLogs] = await Promise.all([
    Lead.aggregate<{ _id: null; month: number; week: number; today: number }>([
      { $match: logLeadMatch },
      { $unwind: '$callLogs' },
      { $match: logMatch },
      {
        $group: {
          _id: null,
          month: { $sum: 1 },
          week: { $sum: { $cond: [{ $gte: ['$callLogs.createdAt', weekStart] }, 1, 0] } },
          today: { $sum: { $cond: [{ $gte: ['$callLogs.createdAt', today] }, 1, 0] } },
        },
      },
    ]),
    Lead.aggregate<{
      _id: Types.ObjectId;
      companyName: string;
      status: string;
      log: { followUpType?: string; remarks?: string; reason?: string; note?: string; createdAt: Date; user?: Types.ObjectId };
    }>([
      { $match: logLeadMatch },
      { $unwind: '$callLogs' },
      ...(idObjects ? [{ $match: { 'callLogs.user': { $in: idObjects } } }] : []),
      { $sort: { 'callLogs.createdAt': -1 } },
      { $limit: 8 },
      { $project: { companyName: 1, status: 1, log: '$callLogs' } },
    ]),
  ]);

  // ---- Quotations -----------------------------------------------------------
  const scopedLeadIds = idObjects
    ? (await Lead.find(leadBase).select('_id').lean()).map((l) => l._id as Types.ObjectId)
    : null;
  const quoteBase: Record<string, unknown> = { deletedAt: null };
  if (idObjects) quoteBase.$or = [{ createdBy: { $in: idObjects } }, { leadId: { $in: scopedLeadIds } }];
  const [quoteAgg, recentQuotes] = await Promise.all([
    Quotation.aggregate<{ _id: string; n: number; v: number }>([
      { $match: quoteBase },
      { $group: { _id: '$status', n: { $sum: 1 }, v: { $sum: '$total' } } },
    ]),
    Quotation.find(quoteBase)
      .sort({ updatedAt: -1 })
      .limit(5)
      .select('quoteNumber clientName status total leadId updatedAt')
      .populate('leadId', 'companyName')
      .lean(),
  ]);
  const q = (status: string) => quoteAgg.find((x) => x._id === status) ?? { n: 0, v: 0 };

  // ---- Campaigns & billing ----------------------------------------------------
  const campaignBase: Record<string, unknown> = { deletedAt: null };
  if (scopedLeadIds) campaignBase.leadId = { $in: scopedLeadIds };
  const [campaignAgg, recentCampaigns, campaignIds] = await Promise.all([
    Campaign.aggregate<{ _id: string; n: number; v: number }>([
      { $match: campaignBase },
      { $group: { _id: '$status', n: { $sum: 1 }, v: { $sum: { $ifNull: ['$contractedValue', 0] } } } },
    ]),
    Campaign.find(campaignBase)
      .sort({ updatedAt: -1 })
      .limit(5)
      .select('campaignCode name clientName city status startDate endDate contractedValue')
      .lean(),
    Campaign.find(campaignBase).select('_id').lean(),
  ]);
  const campaignCount = (statuses: string[]) => campaignAgg.filter((c) => statuses.includes(c._id)).reduce((a, c) => a + c.n, 0);
  const campaignValue = (statuses: string[]) => campaignAgg.filter((c) => statuses.includes(c._id)).reduce((a, c) => a + c.v, 0);

  const billingAgg = campaignIds.length
    ? await Invoice.aggregate<{ _id: null; n: number; total: number; received: number; balance: number }>([
        { $match: { deletedAt: null, type: 'sales_invoice', campaignId: { $in: campaignIds.map((c) => c._id) } } },
        {
          $group: {
            _id: null,
            n: { $sum: 1 },
            total: { $sum: '$totalAmount' },
            received: { $sum: '$amountReceived' },
            balance: { $sum: '$balanceAmount' },
          },
        },
      ])
    : [];

  // ---- Names of lead owners (for the manager / admin view) -----------------------
  const ownerIds = new Set<string>();
  for (const l of [...overdueList, ...todayList, ...upcomingList, ...recentLeads]) if (l.assignedTo) ownerIds.add(String(l.assignedTo));
  for (const r of recentLogs) if (r.log.user) ownerIds.add(String(r.log.user));
  if (ids) ids.forEach((id) => ownerIds.add(id));
  const owners = ownerIds.size
    ? await AuthUser.find({ _id: { $in: [...ownerIds].filter((id) => mongoose.Types.ObjectId.isValid(id)).map(oid) } })
        .select('name role')
        .lean()
    : [];
  const nameOf = new Map(owners.map((u) => [String(u._id), (u as { name?: string }).name ?? '']));

  // ---- Team table (Sales Manager) -------------------------------------------------
  let team: Array<{
    userId: string;
    name: string;
    role: string;
    activeLeads: number;
    wonThisMonth: number;
    overdue: number;
    callsThisMonth: number;
    quotations: number;
  }> = [];
  if (scope === 'team' && idObjects) {
    const [activeBy, wonBy, overdueBy, callsBy, quotesBy] = await Promise.all([
      Lead.aggregate<{ _id: Types.ObjectId; n: number }>([
        { $match: { deletedAt: null, status: { $nin: CLOSED }, assignedTo: { $in: idObjects } } },
        { $group: { _id: '$assignedTo', n: { $sum: 1 } } },
      ]),
      Lead.aggregate<{ _id: Types.ObjectId; n: number }>([
        { $match: { deletedAt: null, status: 'Won', updatedAt: { $gte: monthStart }, assignedTo: { $in: idObjects } } },
        { $group: { _id: '$assignedTo', n: { $sum: 1 } } },
      ]),
      Lead.aggregate<{ _id: Types.ObjectId; n: number }>([
        { $match: { deletedAt: null, status: { $nin: CLOSED }, nextActionDate: { $ne: null, $lt: today }, assignedTo: { $in: idObjects } } },
        { $group: { _id: '$assignedTo', n: { $sum: 1 } } },
      ]),
      Lead.aggregate<{ _id: Types.ObjectId; n: number }>([
        { $match: { deletedAt: null, 'callLogs.user': { $in: idObjects } } },
        { $unwind: '$callLogs' },
        { $match: { 'callLogs.user': { $in: idObjects }, 'callLogs.createdAt': { $gte: monthStart } } },
        { $group: { _id: '$callLogs.user', n: { $sum: 1 } } },
      ]),
      Quotation.aggregate<{ _id: Types.ObjectId; n: number }>([
        { $match: { deletedAt: null, createdBy: { $in: idObjects } } },
        { $group: { _id: '$createdBy', n: { $sum: 1 } } },
      ]),
    ]);
    const m = (rows: Array<{ _id: Types.ObjectId; n: number }>) => new Map(rows.map((r) => [String(r._id), r.n]));
    const [a, w, o, c, qq] = [m(activeBy), m(wonBy), m(overdueBy), m(callsBy), m(quotesBy)];
    const roleOf = new Map(owners.map((u) => [String(u._id), (u as { role?: string }).role ?? '']));
    team = ids!
      .filter((id) => nameOf.has(id))
      .map((id) => ({
        userId: id,
        name: nameOf.get(id) || '—',
        role: roleOf.get(id) || '',
        activeLeads: a.get(id) ?? 0,
        wonThisMonth: w.get(id) ?? 0,
        overdue: o.get(id) ?? 0,
        callsThisMonth: c.get(id) ?? 0,
        quotations: qq.get(id) ?? 0,
      }))
      .sort((x, y) => y.activeLeads - x.activeLeads || y.callsThisMonth - x.callsThisMonth);
  }

  const mapFollowUp = (l: LeanLead) => ({
    id: String(l._id),
    companyName: l.companyName ?? '',
    contactPerson: l.contactPerson ?? '',
    mobile: l.mobile ?? '',
    email: l.email ?? '',
    city: l.city ?? '',
    companyAddress: l.companyAddress ?? '',
    status: l.status ?? '',
    nextActionDate: iso(l.nextActionDate),
    budget: l.qualification?.budget ?? null,
    owner: l.assignedTo ? nameOf.get(String(l.assignedTo)) ?? null : null,
  });

  const billing = billingAgg[0];
  return {
    scope,
    leads: {
      total: totalLeads,
      active,
      newThisMonth,
      won,
      wonThisMonth,
      lost,
      /** Won ÷ (won + lost), in %; null until something has closed. */
      winRate: won + lost ? Math.round((won / (won + lost)) * 100) : null,
      /** Paise: sum of the won leads' budgets. */
      wonValue: wonValueAgg[0]?.v ?? 0,
      stageCounts,
      unclaimedPool,
      topCities: cityAgg.map((c) => ({ city: String(c._id).replace(/^.*?\]/, '').trim(), count: c.n })).filter((c) => c.city),
      bySource: sourceAgg.map((s) => ({ source: s._id || 'Other', count: s.n })),
      recent: recentLeads.map((l) => ({
        id: String(l._id),
        companyName: l.companyName ?? '',
        contactPerson: l.contactPerson ?? '',
        mobile: l.mobile ?? '',
        city: l.city ?? '',
        status: l.status ?? '',
        source: l.source ?? '',
        receivedAt: iso(l.receivedAt ?? l.createdAt ?? null),
        owner: l.assignedTo ? nameOf.get(String(l.assignedTo)) ?? null : null,
      })),
    },
    followUps: {
      overdueCount,
      todayCount: dueTodayCount,
      upcomingCount,
      overdue: overdueList.map(mapFollowUp),
      today: todayList.map(mapFollowUp),
      upcoming: upcomingList.map(mapFollowUp),
    },
    calls: {
      today: callAgg[0]?.today ?? 0,
      thisWeek: callAgg[0]?.week ?? 0,
      thisMonth: callAgg[0]?.month ?? 0,
      recent: recentLogs.map((r) => ({
        leadId: String(r._id),
        companyName: r.companyName,
        status: r.status,
        type: r.log.followUpType || 'Call',
        note: r.log.remarks || r.log.note || r.log.reason || '',
        at: iso(r.log.createdAt),
        by: r.log.user ? nameOf.get(String(r.log.user)) ?? null : null,
      })),
    },
    quotations: {
      total: quoteAgg.reduce((a, x) => a + x.n, 0),
      totalValue: quoteAgg.reduce((a, x) => a + x.v, 0),
      draft: q('Draft').n,
      sent: q('Sent').n,
      sentValue: q('Sent').v,
      accepted: q('Accepted').n,
      acceptedValue: q('Accepted').v,
      rejected: q('Rejected').n + q('Expired').n,
      recent: recentQuotes.map((x) => {
        const lead = x.leadId as unknown as { companyName?: string } | null;
        return {
          id: String(x._id),
          number: x.quoteNumber,
          client: x.clientName || lead?.companyName || '',
          status: x.status,
          total: x.total,
          updatedAt: iso((x as { updatedAt?: Date }).updatedAt),
        };
      }),
    },
    campaigns: {
      total: campaignAgg.reduce((a, c) => a + c.n, 0),
      live: campaignCount(CAMPAIGN_GROUPS.live),
      inProgress: campaignCount(CAMPAIGN_GROUPS.inProgress),
      ended: campaignCount(CAMPAIGN_GROUPS.ended),
      rejected: campaignCount(CAMPAIGN_GROUPS.rejected),
      /** Paise: contracted value of campaigns that aren't rejected. */
      value: campaignValue([...CAMPAIGN_GROUPS.inProgress, ...CAMPAIGN_GROUPS.live, ...CAMPAIGN_GROUPS.ended]),
      recent: recentCampaigns.map((c) => ({
        id: String(c._id),
        code: c.campaignCode,
        name: c.name,
        clientName: (c as { clientName?: string }).clientName ?? '',
        city: c.city ?? '',
        status: c.status,
        startDate: iso(c.startDate),
        endDate: iso(c.endDate),
        value: c.contractedValue ?? 0,
      })),
    },
    billing: {
      invoices: billing?.n ?? 0,
      invoiced: billing?.total ?? 0,
      received: billing?.received ?? 0,
      outstanding: billing?.balance ?? 0,
    },
    team,
    generatedAt: now.toISOString(),
  };
}
