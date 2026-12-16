'use client';

import Link from 'next/link';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  CreditCard,
  Layers,
  Megaphone,
  Target,
  Timer,
  TrendingUp,
  Users,
} from 'lucide-react';

import { dashboardApi } from '../api';
import { useDashboardData } from '../hooks/use-dashboard';
import type { MarketingDashboardData, MarketingDashTask } from '../role-types';
import { Empty, LoadError, Panel, Row, SectionTitle, Skeleton, Stat, fmtDay, plural, relDay } from './dashboard-kit';

/**
 * Marketing desk — Executives see their own tasks and daily logs; a Marketing Manager
 * sees themselves + direct reports, a team table, and the month's budget, spend and
 * leads. Data: /api/dashboard/marketing (money in rupees).
 */

const TASKS = '/marketing?tab=tasks';
const LOGS = '/marketing?tab=logs';

const rupees = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

const PRIORITY_DOT: Record<string, string> = {
  Urgent: 'bg-rose-500',
  High: 'bg-amber-500',
  Medium: 'bg-blue-400',
  Low: 'bg-slate-300',
};

function headline(d: MarketingDashboardData): string {
  const c = d.tasks.counts;
  const who = d.scope === 'own' ? 'You have' : 'Your team has';
  const parts = [`${who} ${plural(c.open, 'open task')}`];
  if (c.overdue) parts.push(`${c.overdue} overdue`);
  if (c.dueToday) parts.push(`${c.dueToday} due today`);
  let text = parts.join(', ') + '.';
  if (c.inReview) {
    text += d.canManage
      ? ` ${plural(c.inReview, 'task is', 'tasks are')} waiting for your review.`
      : ` ${plural(c.inReview, 'task is', 'tasks are')} with your manager for review.`;
  }
  if (c.doneThisWeek) text += ` ${plural(c.doneThisWeek, 'task')} finished this week.`;
  if (!d.logs.myLoggedToday && new Date(d.generatedAt).getDay() !== 0) text += " You haven't logged today's work yet.";
  return text;
}

export function MarketingDashboard() {
  const { data, error, reload } = useDashboardData(dashboardApi.getMarketing);

  if (error) return <LoadError message={error} onRetry={reload} />;
  if (!data) return <Skeleton rows={3} />;

  const c = data.tasks.counts;
  const isTeam = data.scope !== 'own';
  const maxType = Math.max(1, ...data.tasks.byType.map((t) => t.count));
  const maxCat = Math.max(1, ...data.logs.byCategory.map((t) => t.hours));

  return (
    <div className="space-y-5">
      <p className="text-sm text-slate-700 leading-relaxed bg-[#FFF8F8] border border-[#F0D0D0] rounded-2xl px-4 py-3">{headline(data)}</p>

      {/* Headline numbers */}
      <div className="space-y-2">
        <SectionTitle>{isTeam ? 'Team work' : 'My work'}</SectionTitle>
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
          <Stat
            icon={Layers}
            tone="brand"
            label="Open tasks"
            value={c.open}
            hint={`${c.todo} to do · ${c.inProgress} in progress${c.onHold ? ` · ${c.onHold} on hold` : ''}`}
            href={TASKS}
          />
          <Stat
            icon={AlertTriangle}
            tone={c.overdue ? 'rose' : 'slate'}
            label="Overdue"
            value={c.overdue}
            hint={`${c.dueToday} due today · ${c.dueThisWeek} due this week`}
            href={TASKS}
          />
          <Stat
            icon={ClipboardCheck}
            tone="amber"
            label={data.canManage ? 'Waiting for your review' : 'In review'}
            value={c.inReview}
            hint={c.stale ? `${plural(c.stale, 'task')} stale (3+ days untouched)` : 'Nothing stale'}
            href={TASKS}
          />
          <Stat
            icon={CheckCircle2}
            tone="emerald"
            label="Done this month"
            value={c.doneThisMonth}
            hint={`${c.doneThisWeek} this week`}
            href={TASKS}
          />
          <Stat
            icon={Clock}
            tone={data.logs.myLoggedToday ? 'blue' : 'amber'}
            label="My hours today"
            value={data.logs.myTodayHours}
            hint={data.logs.myLoggedToday ? 'Logged' : 'Not logged yet — takes under 2 minutes'}
            href={LOGS}
          />
          <Stat
            icon={Timer}
            tone="violet"
            label={isTeam ? 'Team hours this week' : 'Hours this week'}
            value={data.logs.weekHours}
            hint={`${data.logs.monthHours} this month · ${plural(data.logs.weekEntries, 'entry', 'entries')}`}
            href={LOGS}
          />
          {data.performance ? (
            <>
              <Stat
                icon={CreditCard}
                tone={data.performance.budget.isAlert ? 'rose' : 'blue'}
                label="Spend this month"
                value={rupees(data.performance.budget.spent)}
                hint={
                  data.performance.budget.isSet
                    ? `${data.performance.budget.utilizationPct ?? 0}% of ${rupees(data.performance.budget.planned ?? 0)} budget`
                    : 'No budget set for this month'
                }
                href="/marketing?tab=budget"
              />
              <Stat
                icon={Target}
                tone="emerald"
                label="Marketing leads this month"
                value={data.performance.leads}
                hint={`${data.performance.won} won${data.performance.revenue ? ` · ${rupees(data.performance.revenue)}` : ''}${
                  data.performance.cpl ? ` · ${rupees(data.performance.cpl)} per lead` : ''
                }`}
                href="/marketing?tab=budget"
              />
            </>
          ) : (
            <>
              <Stat icon={AlertTriangle} tone={c.urgent ? 'amber' : 'slate'} label="High / urgent" value={c.urgent} hint="Open high-priority tasks" href={TASKS} />
              <Stat
                icon={AlertTriangle}
                tone={data.logs.blocked ? 'rose' : 'slate'}
                label="Blocked this week"
                value={data.logs.blocked}
                hint="Log entries marked Blocked"
                href={LOGS}
              />
            </>
          )}
        </div>
      </div>

      {/* Team table */}
      {isTeam && data.team.length > 0 && (
        <Panel
          title="My team"
          subtitle={
            data.logs.notLoggedToday.length
              ? `Not logged today: ${data.logs.notLoggedToday.join(', ')}`
              : 'Everyone has logged today'
          }
          action={{ href: LOGS, label: 'Daily logs' }}
        >
          <div className="overflow-x-auto -mx-1">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-[10px] uppercase tracking-wider text-slate-400">
                  <th className="px-2 py-1.5 font-bold">Person</th>
                  <th className="px-2 py-1.5 font-bold text-right">Open</th>
                  <th className="px-2 py-1.5 font-bold text-right">In review</th>
                  <th className="px-2 py-1.5 font-bold text-right">Overdue</th>
                  <th className="px-2 py-1.5 font-bold text-right">Done (month)</th>
                  <th className="px-2 py-1.5 font-bold text-right">Hours (week)</th>
                  <th className="px-2 py-1.5 font-bold text-right">Today</th>
                </tr>
              </thead>
              <tbody>
                {data.team.map((m) => (
                  <tr key={m.id} className="border-t border-slate-100">
                    <td className="px-2 py-2">
                      <span className="font-semibold text-slate-800">{m.name}</span>
                      <span className="block text-[10px] text-slate-400">
                        {m.role === 'marketing_manager' ? 'Marketing Manager' : m.role === 'marketing_executive' ? 'Marketing Executive' : m.role}
                      </span>
                    </td>
                    <td className="px-2 py-2 text-right font-semibold text-slate-800">{m.open}</td>
                    <td className="px-2 py-2 text-right text-amber-700">{m.inReview || '—'}</td>
                    <td className={`px-2 py-2 text-right ${m.overdue ? 'font-bold text-rose-600' : 'text-slate-400'}`}>{m.overdue || '—'}</td>
                    <td className="px-2 py-2 text-right text-emerald-700">{m.doneThisMonth}</td>
                    <td className="px-2 py-2 text-right text-slate-700">{m.weekHours}</td>
                    <td className="px-2 py-2 text-right">
                      {m.loggedToday ? (
                        <span className="text-emerald-700 font-semibold">Logged</span>
                      ) : (
                        <span className="text-amber-700 font-semibold">Not yet</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Needs attention */}
        <Panel
          className="lg:col-span-2"
          title="Needs attention"
          subtitle="Overdue, due within 7 days, or urgent — soonest first"
          action={{ href: TASKS, label: 'All tasks' }}
        >
          {data.tasks.attention.length === 0 ? (
            <Empty>Nothing overdue or due this week. 🎉</Empty>
          ) : (
            <ul>
              {data.tasks.attention.map((t) => (
                <TaskRow key={t.id} t={t} showAssignee={isTeam} />
              ))}
            </ul>
          )}
        </Panel>

        {/* Review queue / status */}
        <Panel
          title={data.canManage ? 'Waiting for your review' : 'With your manager'}
          subtitle={c.inReview ? 'Oldest submission first' : undefined}
          action={{ href: TASKS, label: 'Review' }}
        >
          {data.tasks.awaitingReview.length === 0 ? (
            <Empty>No tasks in review.</Empty>
          ) : (
            <ul>
              {data.tasks.awaitingReview.map((t) => (
                <Row
                  key={t.id}
                  left={<Link href={TASKS} className="hover:underline hover:text-[#6E1D1D]">{t.title}</Link>}
                  sub={`${isTeam && t.assignee ? `${t.assignee} · ` : ''}${t.type}`}
                  right={`Sent ${relDay(t.submittedAt).toLowerCase()}`}
                />
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Recently done */}
        <Panel title="Recently completed" action={{ href: TASKS, label: 'Tasks' }}>
          {data.tasks.recentlyDone.length === 0 ? (
            <Empty>No completed tasks yet.</Empty>
          ) : (
            <ul>
              {data.tasks.recentlyDone.map((t) => (
                <Row
                  key={t.id}
                  left={t.title}
                  sub={[
                    isTeam ? t.assignee : null,
                    t.mediaCount ? `📎 ${plural(t.mediaCount, 'file')}` : null,
                    t.hasLink ? '🔗 link' : null,
                    t.note ? '📝 note' : null,
                  ]
                    .filter(Boolean)
                    .join(' · ') || t.type}
                  right={relDay(t.completedAt)}
                />
              ))}
            </ul>
          )}
        </Panel>

        {/* Daily logs */}
        <Panel
          title="Daily work logs"
          subtitle={`${data.logs.weekHours} h this week${isTeam ? ' (team)' : ''}`}
          action={{ href: LOGS, label: data.logs.myLoggedToday ? 'Logs' : 'Log today' }}
        >
          {data.logs.recent.length === 0 ? (
            <Empty>No work logged this week yet.</Empty>
          ) : (
            <ul>
              {data.logs.recent.map((l) => (
                <Row
                  key={l.id}
                  left={l.title}
                  sub={`${isTeam && l.person ? `${l.person} · ` : ''}${l.category} · ${fmtDay(l.date)}`}
                  right={`${l.hours} h`}
                  tone={l.status === 'Blocked' ? 'rose' : undefined}
                />
              ))}
            </ul>
          )}
        </Panel>

        {/* Workload by type + hours by category */}
        <Panel title="Where the work is" subtitle="Open tasks by type · hours this week by category">
          {data.tasks.byType.length === 0 && data.logs.byCategory.length === 0 ? (
            <Empty>No open tasks or logged hours.</Empty>
          ) : (
            <div className="space-y-4">
              {data.tasks.byType.length > 0 && (
                <Bars items={data.tasks.byType.map((t) => ({ label: t.type, value: t.count, display: String(t.count) }))} max={maxType} />
              )}
              {data.logs.byCategory.length > 0 && (
                <Bars
                  items={data.logs.byCategory.map((t) => ({ label: t.category, value: t.hours, display: `${t.hours} h` }))}
                  max={maxCat}
                  barClass="bg-violet-400"
                />
              )}
            </div>
          )}
        </Panel>
      </div>

      {/* Budget & channels — managers */}
      {data.performance && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <Panel title="Budget this month" action={{ href: '/marketing?tab=budget', label: 'Budget' }}>
            {!data.performance.budget.isSet ? (
              <Empty>
                No budget set for {data.performance.month}. Spent so far: {rupees(data.performance.budget.spent)}.
              </Empty>
            ) : (
              <div className="space-y-3">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-500">Spent</span>
                  <span className="font-bold text-slate-900">{rupees(data.performance.budget.spent)}</span>
                </div>
                <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${data.performance.budget.isAlert ? 'bg-rose-500' : 'bg-emerald-500'}`}
                    style={{ width: `${Math.min(100, data.performance.budget.utilizationPct ?? 0)}%` }}
                  />
                </div>
                <div className="flex justify-between text-[11px] text-slate-500">
                  <span>{data.performance.budget.utilizationPct ?? 0}% of {rupees(data.performance.budget.planned ?? 0)}</span>
                  <span>{rupees(data.performance.budget.remaining ?? 0)} left</span>
                </div>
              </div>
            )}
          </Panel>

          <Panel
            className="lg:col-span-2"
            title="Channels this month"
            subtitle={data.performance.roas ? `ROAS ${data.performance.roas}×` : 'Leads and spend by platform'}
            action={{ href: '/marketing?tab=overview', label: 'Overview' }}
          >
            {data.performance.topPlatforms.length === 0 ? (
              <Empty>No spend or marketing leads recorded this month.</Empty>
            ) : (
              <ul>
                {data.performance.topPlatforms.map((p) => (
                  <Row
                    key={p.platform}
                    left={
                      <span className="inline-flex items-center gap-1.5">
                        <Megaphone className="h-3.5 w-3.5 text-slate-400" />
                        {p.platform}
                      </span>
                    }
                    sub={`${plural(p.leadsCount, 'lead')} · ${p.wonCount} won`}
                    right={rupees(p.spend)}
                  />
                ))}
              </ul>
            )}
          </Panel>
        </div>
      )}

      {!data.performance && isTeam && (
        <p className="text-[11px] text-slate-400 flex items-center gap-1">
          <Users className="h-3 w-3" /> Showing your team&apos;s work.
        </p>
      )}
      {data.performance && (
        <p className="text-[11px] text-slate-400 flex items-center gap-1">
          <TrendingUp className="h-3 w-3" /> Budget, spend and leads cover the whole Marketing department.
        </p>
      )}
    </div>
  );
}

function TaskRow({ t, showAssignee }: { t: MarketingDashTask; showAssignee: boolean }) {
  return (
    <Row
      left={
        <Link href={TASKS} className="inline-flex items-center gap-2 hover:underline hover:text-[#6E1D1D]">
          <span className={`h-2 w-2 rounded-full shrink-0 ${PRIORITY_DOT[t.priority] ?? PRIORITY_DOT.Low}`} title={`${t.priority} priority`} />
          {t.title}
        </Link>
      }
      sub={`${showAssignee && t.assignee ? `${t.assignee} · ` : ''}${t.type} · ${t.status}${t.stale ? ' · stale' : ''}`}
      right={t.dueDate ? (t.overdue ? `Overdue · ${fmtDay(t.dueDate, false)}` : relDay(t.dueDate)) : 'No due date'}
      tone={t.overdue ? 'rose' : t.priority === 'Urgent' ? 'amber' : undefined}
    />
  );
}

function Bars({
  items,
  max,
  barClass = 'bg-[#6E1D1D]/70',
}: {
  items: { label: string; value: number; display: string }[];
  max: number;
  barClass?: string;
}) {
  return (
    <ul className="space-y-2">
      {items.slice(0, 6).map((i) => (
        <li key={i.label}>
          <div className="flex justify-between text-xs">
            <span className="font-semibold text-slate-700 truncate">{i.label}</span>
            <span className="font-bold text-slate-800">{i.display}</span>
          </div>
          <div className="h-1.5 rounded-full bg-slate-100 mt-1 overflow-hidden">
            <div className={`h-full rounded-full ${barClass}`} style={{ width: `${(i.value / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
