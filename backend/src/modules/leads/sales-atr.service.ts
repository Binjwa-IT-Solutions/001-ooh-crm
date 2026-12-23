import { Types, type PipelineStage } from 'mongoose';

import type { RequestContext } from '../../core/context.js';
import { DEPARTMENT_MANAGER_ROLES, SALES_LEAD_ROLES, SALES_ROLES, type Role } from '../../core/rbac/permissions.js';
import { AuthUser } from '../../core/auth/auth-model.js';
import { employeeService } from '../employees/employees.service.js';
import { Lead } from './leads.model.js';

/**
 * SALES ATR — the "Log Follow-up / Action (ATR)" records sales people save on leads
 * (stored as lead.callLogs). Listed across leads on the Sales ATR page.
 *
 * Who sees what:
 *   Admin / General Manager      → everyone's
 *   Sales Manager (dept manager) → own + direct reports' (Reporting Manager = them)
 *   everyone else                → own only
 */

const SEE_ALL_ROLES = ['admin', 'manager'];

export interface SalesAtrQuery {
  from?: string; // YYYY-MM-DD (inclusive, IST)
  to?: string; // YYYY-MM-DD (inclusive, IST)
  userId?: string;
  followUpType?: string;
  search?: string;
  page?: number;
  limit?: number;
}

export interface SalesAtrItem {
  leadId: string;
  companyName: string;
  contactPerson: string;
  mobile: string;
  leadStatus: string;
  followUpType: string;
  reason: string;
  contactedPerson: string;
  remarks: string;
  nextActionDate: Date | null;
  delayResponsibility: string;
  durationSec: number | null;
  loggedAt: Date;
  userId: string | null;
  userName: string;
}

async function visibleUserIds(ctx: RequestContext): Promise<string[] | null> {
  const { id, role } = ctx.user;
  if (SEE_ALL_ROLES.includes(role)) return null;
  if (DEPARTMENT_MANAGER_ROLES.includes(role as Role)) {
    const team = SALES_LEAD_ROLES.includes(role as Role)
      ? await employeeService.getSalesTeamUserIds(id, role)
      : await employeeService.getDirectReportUserIds(id);
    return [id, ...team];
  }
  return [id];
}

/** IST day boundaries: 'YYYY-MM-DD' → Date at 00:00 IST (process TZ is pinned to Asia/Kolkata). */
function startOfDay(ymd: string): Date | null {
  const d = new Date(`${ymd}T00:00:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function escapeRegex(text: string): string {
  return text.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');
}

export async function listSalesAtrs(query: SalesAtrQuery, ctx: RequestContext) {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(200, Math.max(1, Number(query.limit) || 50));

  let ids = await visibleUserIds(ctx);
  if (query.userId && Types.ObjectId.isValid(query.userId)) {
    // Picking a person can only narrow what the viewer may see
    if (ids && !ids.includes(query.userId)) ids = [];
    else ids = [query.userId];
  }

  const leadMatch: Record<string, unknown> = { deletedAt: null, 'callLogs.0': { $exists: true } };
  if (query.search?.trim()) {
    const rx = new RegExp(escapeRegex(query.search.trim()), 'i');
    leadMatch.$or = [{ companyName: rx }, { contactPerson: rx }, { mobile: rx }];
  }

  const logMatch: Record<string, unknown> = {};
  if (ids) {
    logMatch['callLogs.user'] = {
      $in: ids.filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id)),
    };
  }
  const created: Record<string, Date> = {};
  const from = query.from ? startOfDay(query.from) : null;
  const toStart = query.to ? startOfDay(query.to) : null;
  if (from) created.$gte = from;
  if (toStart) created.$lt = new Date(toStart.getTime() + 24 * 60 * 60 * 1000);
  if (Object.keys(created).length) logMatch['callLogs.createdAt'] = created;
  if (query.followUpType) logMatch['callLogs.followUpType'] = query.followUpType;

  const pipeline: PipelineStage[] = [
    { $match: leadMatch },
    { $unwind: '$callLogs' },
    { $match: logMatch },
    {
      $facet: {
        items: [
          { $sort: { 'callLogs.createdAt': -1 } },
          { $skip: (page - 1) * limit },
          { $limit: limit },
          {
            $project: {
              _id: 0,
              leadId: '$_id',
              companyName: 1,
              contactPerson: 1,
              mobile: 1,
              leadStatus: '$status',
              log: '$callLogs',
            },
          },
        ],
        total: [{ $count: 'n' }],
        byType: [{ $group: { _id: '$callLogs.followUpType', n: { $sum: 1 } } }],
        leads: [{ $group: { _id: '$_id' } }, { $count: 'n' }],
        withNext: [{ $match: { 'callLogs.nextActionDate': { $ne: null } } }, { $count: 'n' }],
      },
    },
  ];

  const [result] = await Lead.aggregate(pipeline);
  const rawItems = (result?.items ?? []) as Array<{
    leadId: Types.ObjectId;
    companyName?: string;
    contactPerson?: string;
    mobile?: string;
    leadStatus?: string;
    log: {
      user?: Types.ObjectId | null;
      followUpType?: string;
      reason?: string;
      contactedPerson?: string;
      remarks?: string;
      note?: string;
      nextActionDate?: Date | null;
      delayResponsibility?: string;
      durationSec?: number;
      createdAt: Date;
    };
  }>;

  // Names: employee profile first, login name as fallback
  const userIds = [
    ...new Set(
      rawItems.map((i) => i.log.user)
        .filter((u): u is Types.ObjectId => Boolean(u))
        .map(String),
    ),
  ];
  const info = await employeeService.getReportingInfoForUsers(userIds);
  const logins = await AuthUser.find({ _id: { $in: userIds.map((id) => new Types.ObjectId(id)) } })
    .select('name')
    .lean();
  const loginName = new Map(logins.map((u) => [String(u._id), (u as { name?: string }).name ?? '']));
  const nameOf = (id: string | null) =>
    id ? info.get(id)?.fullName || loginName.get(id) || 'Unknown user' : 'Unknown user';

  const items: SalesAtrItem[] = rawItems.map((i) => {
    const uid = i.log.user ? String(i.log.user) : null;
    return {
      leadId: String(i.leadId),
      companyName: i.companyName ?? '',
      contactPerson: i.contactPerson ?? '',
      mobile: i.mobile ?? '',
      leadStatus: i.leadStatus ?? '',
      followUpType: i.log.followUpType || 'Call',
      reason: i.log.reason ?? '',
      contactedPerson: i.log.contactedPerson ?? '',
      remarks: i.log.remarks || i.log.note || '',
      nextActionDate: i.log.nextActionDate ?? null,
      delayResponsibility: i.log.delayResponsibility ?? '',
      durationSec: i.log.durationSec ?? null,
      loggedAt: i.log.createdAt,
      userId: uid,
      userName: nameOf(uid),
    };
  });

  const byType: Record<string, number> = {};
  for (const t of (result?.byType ?? []) as Array<{ _id: string | null; n: number }>) {
    byType[t._id || 'Call'] = (byType[t._id || 'Call'] ?? 0) + t.n;
  }

  return {
    items,
    total: (result?.total?.[0]?.n as number | undefined) ?? 0,
    page,
    limit,
    byType,
    leadsCovered: (result?.leads?.[0]?.n as number | undefined) ?? 0,
    nextActionsSet: (result?.withNext?.[0]?.n as number | undefined) ?? 0,
    scope: ids === null ? 'all' : ids.length > 1 ? 'team' : 'own',
  };
}

/** Admin / General Manager / department managers get the Team Performance view. */
export function canSeeSalesAtrTeam(role: string): boolean {
  return SEE_ALL_ROLES.includes(role) || DEPARTMENT_MANAGER_ROLES.includes(role as Role);
}

export interface SalesAtrTeamRow {
  userId: string;
  name: string;
  role: string;
  managerUserId: string | null;
  managerName: string | null;
  /** In the chosen date range. */
  atrs: number;
  /** Today (IST), whatever the range. */
  today: number;
  leadsCovered: number;
  lastLoggedAt: Date | null;
}

/**
 * TEAM PERFORMANCE — one row per person with their Sales ATR count.
 *   Admin / GM: every Sales Executive / Sales Manager (+ anyone else who logged some),
 *               optionally narrowed to one manager's team (`teamOf` = that manager + direct reports).
 *   Sales Manager: themselves + their direct reports.
 * People with 0 ATRs are listed too, so a senior can see who has not logged anything.
 */
export async function getSalesAtrTeam(query: { from?: string; to?: string; teamOf?: string }, ctx: RequestContext) {
  const role = ctx.user.role;
  const seeAll = SEE_ALL_ROLES.includes(role);

  let ids: string[] | null = await visibleUserIds(ctx);
  if (query.teamOf && Types.ObjectId.isValid(query.teamOf)) {
    const leadRole = (await AuthUser.findById(query.teamOf).select('role').lean())?.role ?? '';
    const team = [query.teamOf, ...(await employeeService.getSalesTeamUserIds(query.teamOf, leadRole))];
    ids = ids ? team.filter((id) => ids!.includes(id)) : team;
  }

  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const from = query.from ? startOfDay(query.from) : null;
  const toStart = query.to ? startOfDay(query.to) : null;

  const logMatch: Record<string, unknown> = {};
  if (ids) {
    logMatch['callLogs.user'] = {
      $in: ids.filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id)),
    };
  }

  const inRange: unknown[] = [];
  if (from) inRange.push({ $gte: ['$callLogs.createdAt', from] });
  if (toStart) inRange.push({ $lt: ['$callLogs.createdAt', new Date(toStart.getTime() + 24 * 60 * 60 * 1000)] });
  const inRangeExpr = inRange.length ? { $and: inRange } : true;

  const grouped = (await Lead.aggregate([
    { $match: { deletedAt: null, 'callLogs.0': { $exists: true } } },
    { $unwind: '$callLogs' },
    { $match: logMatch },
    {
      $group: {
        _id: '$callLogs.user',
        atrs: { $sum: { $cond: [inRangeExpr, 1, 0] } },
        today: { $sum: { $cond: [{ $gte: ['$callLogs.createdAt', todayStart] }, 1, 0] } },
        leads: { $addToSet: { $cond: [inRangeExpr, '$_id', '$$REMOVE'] } },
        lastLoggedAt: { $max: '$callLogs.createdAt' },
      },
    },
  ])) as Array<{ _id: Types.ObjectId | null; atrs: number; today: number; leads: unknown[]; lastLoggedAt: Date }>;

  const stats = new Map(grouped.filter((g) => g._id).map((g) => [String(g._id), g]));

  // Who to list: the visible ids, or (Admin / GM, no team picked) every sales person + anyone who logged
  let people: string[];
  if (ids) {
    people = ids;
  } else {
    const sales = await AuthUser.find({ role: { $in: [...SALES_ROLES] }, status: 'Active', deletedAt: null })
      .select('_id')
      .lean();
    const loggedInRange = grouped.filter((g) => g._id && g.atrs > 0).map((g) => String(g._id));
    people = [...new Set([...sales.map((u) => String(u._id)), ...loggedInRange])];
  }

  const info = await employeeService.getReportingInfoForUsers(people);
  const users = await AuthUser.find({ _id: { $in: people.map((id) => new Types.ObjectId(id)) } })
    .select('name role deletedAt')
    .lean();
  const userById = new Map(users.map((u) => [String(u._id), u]));

  const rows: SalesAtrTeamRow[] = people
    .filter((id) => userById.has(id))
    .map((id) => {
      const s = stats.get(id);
      const u = userById.get(id)!;
      const i = info.get(id);
      return {
        userId: id,
        name: i?.fullName || u.name || 'Unknown user',
        role: u.role,
        managerUserId: i?.managerUserId ?? null,
        managerName: i?.managerName ?? null,
        atrs: s?.atrs ?? 0,
        today: s?.today ?? 0,
        leadsCovered: s?.leads?.length ?? 0,
        lastLoggedAt: s?.lastLoggedAt ?? null,
      };
    })
    .sort((a, b) => b.atrs - a.atrs || a.name.localeCompare(b.name));

  // Team filter choices (Admin / GM): every Sales Manager
  const managers = seeAll
    ? (
        await AuthUser.find({ role: { $in: [...SALES_LEAD_ROLES] }, status: 'Active', deletedAt: null }).select('name').lean()
      ).map((m) => ({ userId: String(m._id), name: m.name }))
    : [];
  if (managers.length) {
    const mInfo = await employeeService.getReportingInfoForUsers(managers.map((m) => m.userId));
    for (const m of managers) m.name = mInfo.get(m.userId)?.fullName || m.name;
    managers.sort((a, b) => a.name.localeCompare(b.name));
  }

  return { rows, managers, scope: seeAll ? 'all' : 'team' };
}
