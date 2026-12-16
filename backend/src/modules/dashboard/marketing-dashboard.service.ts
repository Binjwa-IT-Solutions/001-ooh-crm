import { Types } from 'mongoose';

import type { RequestContext } from '../../core/context.js';
import { AuthUser } from '../../core/auth/auth-model.js';
import { MARKETING_ROLES, roleHasPermission } from '../../core/rbac/permissions.js';
import { marketingVisibleUserIds } from '../marketing/marketing.access.js';
import { MarketingDailyLog, MarketingTask } from '../marketing/marketing.model.js';
import { MarketingService } from '../marketing/marketing.service.js';

/**
 * GET /api/dashboard/marketing — the Marketing team's desk.
 *
 *   Marketing Executive → their own tasks and daily logs
 *   Marketing Manager   → themselves + direct reports, a team table, and the
 *                         month's budget / spend / leads (marketing.manage)
 *   Admin / GM          → the whole Marketing team
 */

const OPEN_STATUSES = ['Backlog', 'To Do', 'In Progress', 'In Review', 'Revision Needed', 'Approved', 'On Hold'];
const DAY = 86_400_000;

function startOfDay(d = new Date()) {
  const c = new Date(d);
  c.setHours(0, 0, 0, 0);
  return c;
}
/** Monday of this week. */
function startOfWeek(d = new Date()) {
  const s = startOfDay(d);
  const dow = (s.getDay() + 6) % 7;
  s.setDate(s.getDate() - dow);
  return s;
}

type LeanTask = {
  _id: Types.ObjectId;
  title: string;
  type: string;
  status: string;
  priority: string;
  dueDate?: Date | null;
  assignedTo: Types.ObjectId;
  assignedBy?: Types.ObjectId | null;
  updatedAt: Date;
  completedAt?: Date | null;
  media?: unknown[];
  postUrl?: string;
  completionNote?: string;
};

export async function getMarketingDashboard(ctx: RequestContext) {
  const now = new Date();
  const today = startOfDay(now);
  const tomorrow = new Date(today.getTime() + DAY);
  const weekStart = startOfWeek(now);
  const weekAhead = new Date(today.getTime() + 7 * DAY);
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

  const visible = await marketingVisibleUserIds(ctx);
  const isManager = roleHasPermission(ctx.user.role, 'marketing.manage');
  const scope: 'own' | 'team' | 'all' = visible === null ? 'all' : visible.length > 1 || isManager ? 'team' : 'own';

  // People this dashboard covers. "All" = everyone on the Marketing team.
  const members =
    visible === null
      ? await AuthUser.find({ role: { $in: MARKETING_ROLES }, status: 'Active', deletedAt: null }).select('name role').lean()
      : await AuthUser.find({ _id: { $in: visible.map((id) => new Types.ObjectId(id)) }, deletedAt: null })
          .select('name role')
          .lean();
  const nameById = new Map(members.map((m) => [String(m._id), m.name as string]));
  const memberIds = visible === null ? null : visible.map((id) => new Types.ObjectId(id));
  const byPerson = memberIds ? { $in: memberIds } : undefined;

  // ---- Tasks ---------------------------------------------------------------
  const tasks = (await MarketingTask.find({ deletedAt: null, ...(byPerson ? { assignedTo: byPerson } : {}) })
    .select('title type status priority dueDate assignedTo assignedBy updatedAt completedAt media postUrl completionNote')
    .lean()) as unknown as LeanTask[];

  const isOpen = (t: LeanTask) => OPEN_STATUSES.includes(t.status);
  const isOverdue = (t: LeanTask) => isOpen(t) && !!t.dueDate && t.dueDate < today;
  const isStale = (t: LeanTask) => t.status === 'In Progress' && now.getTime() - new Date(t.updatedAt).getTime() > 3 * DAY;
  // completedAt is new; older Done tasks fall back to their last update.
  const doneAt = (t: LeanTask) => (t.status === 'Done' ? (t.completedAt ?? t.updatedAt) : null);

  const open = tasks.filter(isOpen);
  const counts = {
    open: open.length,
    todo: tasks.filter((t) => t.status === 'To Do' || t.status === 'Backlog').length,
    inProgress: tasks.filter((t) => t.status === 'In Progress' || t.status === 'Revision Needed').length,
    inReview: tasks.filter((t) => t.status === 'In Review').length,
    onHold: tasks.filter((t) => t.status === 'On Hold').length,
    overdue: tasks.filter(isOverdue).length,
    dueToday: open.filter((t) => t.dueDate && t.dueDate >= today && t.dueDate < tomorrow).length,
    dueThisWeek: open.filter((t) => t.dueDate && t.dueDate >= today && t.dueDate < weekAhead).length,
    stale: tasks.filter(isStale).length,
    doneThisWeek: tasks.filter((t) => (doneAt(t) ?? 0) >= weekStart).length,
    doneThisMonth: tasks.filter((t) => (doneAt(t) ?? 0) >= monthStart).length,
    urgent: open.filter((t) => t.priority === 'Urgent' || t.priority === 'High').length,
  };

  const shape = (t: LeanTask) => ({
    id: String(t._id),
    title: t.title,
    type: t.type,
    status: t.status,
    priority: t.priority,
    dueDate: t.dueDate ? t.dueDate.toISOString() : null,
    assignee: nameById.get(String(t.assignedTo)) ?? null,
    overdue: isOverdue(t),
    stale: isStale(t),
  });

  // Needs attention: overdue first, then due soonest; undated urgent work last.
  const attention = open
    .filter((t) => isOverdue(t) || (t.dueDate && t.dueDate < weekAhead) || t.priority === 'Urgent')
    .sort((a, b) => (a.dueDate?.getTime() ?? Infinity) - (b.dueDate?.getTime() ?? Infinity))
    .slice(0, 8)
    .map(shape);

  const awaitingReview = tasks
    .filter((t) => t.status === 'In Review')
    .sort((a, b) => new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime())
    .slice(0, 6)
    .map((t) => ({ ...shape(t), submittedAt: new Date(t.updatedAt).toISOString() }));

  const recentlyDone = tasks
    .filter((t) => t.status === 'Done')
    .sort((a, b) => new Date(doneAt(b)!).getTime() - new Date(doneAt(a)!).getTime())
    .slice(0, 6)
    .map((t) => ({
      ...shape(t),
      completedAt: new Date(doneAt(t)!).toISOString(),
      mediaCount: t.media?.length ?? 0,
      hasLink: Boolean(t.postUrl),
      note: t.completionNote || null,
    }));

  const byType: Record<string, number> = {};
  for (const t of open) byType[t.type] = (byType[t.type] ?? 0) + 1;

  // ---- Daily logs ------------------------------------------------------------
  const weekLogs = await MarketingDailyLog.find({
    deletedAt: null,
    date: { $gte: weekStart, $lt: tomorrow },
    ...(byPerson ? { userId: byPerson } : {}),
  })
    .select('userId date category taskTitle hoursSpent statusAfterToday')
    .sort({ date: -1, createdAt: -1 })
    .lean();
  const monthHoursAgg = await MarketingDailyLog.aggregate<{ _id: null; hours: number }>([
    { $match: { deletedAt: null, date: { $gte: monthStart, $lt: tomorrow }, ...(byPerson ? { userId: byPerson } : {}) } },
    { $group: { _id: null, hours: { $sum: '$hoursSpent' } } },
  ]);

  const todayLogs = weekLogs.filter((l) => l.date >= today);
  const round1 = (n: number) => Math.round(n * 10) / 10;
  const myTodayHours = round1(todayLogs.filter((l) => String(l.userId) === ctx.user.id).reduce((s, l) => s + l.hoursSpent, 0));
  const loggedToday = new Set(todayLogs.map((l) => String(l.userId)));
  const isWorkday = now.getDay() !== 0;

  const logs = {
    myTodayHours,
    myLoggedToday: loggedToday.has(ctx.user.id),
    todayHours: round1(todayLogs.reduce((s, l) => s + l.hoursSpent, 0)),
    weekHours: round1(weekLogs.reduce((s, l) => s + l.hoursSpent, 0)),
    monthHours: round1(monthHoursAgg[0]?.hours ?? 0),
    weekEntries: weekLogs.length,
    blocked: weekLogs.filter((l) => l.statusAfterToday === 'Blocked').length,
    byCategory: Object.entries(
      weekLogs.reduce<Record<string, number>>((acc, l) => {
        acc[l.category] = (acc[l.category] ?? 0) + l.hoursSpent;
        return acc;
      }, {}),
    )
      .map(([category, hours]) => ({ category, hours: round1(hours) }))
      .sort((a, b) => b.hours - a.hours),
    recent: weekLogs.slice(0, 6).map((l) => ({
      id: String(l._id),
      person: nameById.get(String(l.userId)) ?? null,
      date: l.date.toISOString(),
      category: l.category,
      title: l.taskTitle,
      hours: l.hoursSpent,
      status: l.statusAfterToday,
    })),
    // Team members (not the viewer) with no log today — only meaningful on a workday.
    notLoggedToday:
      scope === 'own' || !isWorkday
        ? []
        : members
            .filter((m) => String(m._id) !== ctx.user.id && !loggedToday.has(String(m._id)))
            .map((m) => m.name as string),
  };

  // ---- Team table (managers) ------------------------------------------------
  const team =
    scope === 'own'
      ? []
      : members
          .map((m) => {
            const id = String(m._id);
            const mine = tasks.filter((t) => String(t.assignedTo) === id);
            const myLogs = weekLogs.filter((l) => String(l.userId) === id);
            return {
              id,
              name: m.name as string,
              role: m.role as string,
              open: mine.filter(isOpen).length,
              inReview: mine.filter((t) => t.status === 'In Review').length,
              overdue: mine.filter(isOverdue).length,
              doneThisMonth: mine.filter((t) => (doneAt(t) ?? 0) >= monthStart).length,
              weekHours: round1(myLogs.reduce((s, l) => s + l.hoursSpent, 0)),
              loggedToday: loggedToday.has(id),
            };
          })
          .sort((a, b) => b.open + b.overdue * 2 - (a.open + a.overdue * 2));

  // ---- Budget, spend & leads (marketing.manage only — money views) ----------
  let performance = null;
  if (isManager) {
    const o = await MarketingService.getDashboardOverview();
    performance = {
      month: o.month as string,
      budget: o.budget as { isSet: boolean; planned: number | null; spent: number; remaining: number | null; utilizationPct: number | null; isAlert: boolean },
      leads: o.metrics.totalLeads as number,
      won: o.metrics.wonDealsCount as number,
      revenue: o.metrics.totalRevenue as number,
      cpl: o.metrics.cpl as number,
      roas: o.metrics.roas as number,
      topPlatforms: (o.platformMatrix as { platform: string; spend: number; leadsCount: number; wonCount: number }[])
        .filter((p) => p.spend > 0 || p.leadsCount > 0)
        .sort((a, b) => b.leadsCount - a.leadsCount || b.spend - a.spend)
        .slice(0, 5),
    };
  }

  return {
    scope,
    canManage: isManager,
    tasks: {
      counts,
      attention,
      awaitingReview,
      recentlyDone,
      byType: Object.entries(byType)
        .map(([type, count]) => ({ type, count }))
        .sort((a, b) => b.count - a.count),
    },
    logs,
    team,
    performance,
    generatedAt: now.toISOString(),
  };
}
