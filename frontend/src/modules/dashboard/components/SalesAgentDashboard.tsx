'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  FileText,
  MapPin,
  Megaphone,
  MessageSquare,
  Phone,
  Plus,
  Sparkles,
  TrendingUp,
  Users,
} from 'lucide-react';

import { leadsApi } from '@/modules/leads/api';
import LogCallModal, { type LogFollowUpPayload } from '@/modules/leads/component/log-call-modal';
import { formatPaise } from '@/modules/finance/utils/formatters';
import { dashboardApi } from '../api';
import { useDashboardData } from '../hooks/use-dashboard';
import type { SalesDashboardData, SalesFollowUp } from '../role-types';
import { Empty, LoadError, Panel, SectionTitle, Skeleton, Stat, plural, relDay } from './dashboard-kit';

/**
 * Sales workspace — Sales Executives see their own leads, quotations and campaigns;
 * Sales Managers see themselves + their direct reports, with a Team table.
 * All numbers come from /api/dashboard/sales (money in paise).
 */

const STATUS_STYLES: Record<string, string> = {
  New: 'border-sky-200 bg-sky-50 text-sky-700',
  Contacted: 'border-amber-200 bg-amber-50 text-amber-700',
  Interested: 'border-cyan-200 bg-cyan-50 text-cyan-700',
  Qualified: 'border-purple-200 bg-purple-50 text-purple-700',
  'Proposal Sent': 'border-indigo-200 bg-indigo-50 text-indigo-700',
  Negotiation: 'border-orange-200 bg-orange-50 text-orange-700',
  Won: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  Lost: 'border-rose-200 bg-rose-50 text-rose-700',
  Duplicate: 'border-red-200 bg-red-50 text-red-700',
  Rejected: 'border-slate-300 bg-slate-100 text-slate-700',
  // quotations
  Draft: 'border-slate-200 bg-slate-50 text-slate-600',
  Sent: 'border-indigo-200 bg-indigo-50 text-indigo-700',
  Accepted: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  Expired: 'border-slate-300 bg-slate-100 text-slate-600',
  // campaigns
  'Campaign Live': 'border-emerald-200 bg-emerald-50 text-emerald-700',
  'In Progress': 'border-amber-200 bg-amber-50 text-amber-700',
  InProgress: 'border-amber-200 bg-amber-50 text-amber-700',
  Approved: 'border-blue-200 bg-blue-50 text-blue-700',
  'Campaign End': 'border-slate-200 bg-slate-100 text-slate-600',
  Completed: 'border-slate-200 bg-slate-100 text-slate-600',
  Complete: 'border-slate-200 bg-slate-100 text-slate-600',
  Cancelled: 'border-rose-200 bg-rose-50 text-rose-700',
};

function StatusPill({ status }: { status: string }) {
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
        STATUS_STYLES[status] ?? 'border-slate-200 bg-slate-50 text-slate-700'
      }`}
    >
      {status === 'InProgress' ? 'In Progress' : status}
    </span>
  );
}

function formatDateTime(value?: string | null) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true });
}

function cleanPhoneNumber(mobile?: string) {
  if (!mobile) return '';
  const digits = mobile.replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

const money = (paise: number) => (paise ? formatPaise(paise, true) : '₹0');

function headline(d: SalesDashboardData, own: boolean): string {
  const who = own ? 'You have' : 'Your team has';
  const parts = [`${who} ${plural(d.leads.active, 'active lead')}`];
  if (d.followUps.todayCount) parts.push(`${plural(d.followUps.todayCount, 'follow-up')} due today`);
  if (d.followUps.overdueCount) parts.push(`${d.followUps.overdueCount} overdue`);
  let text = parts.join(', ').replace(/, ([^,]*)$/, ' and $1') + '.';
  const month: string[] = [];
  if (d.leads.wonThisMonth) month.push(`${plural(d.leads.wonThisMonth, 'deal')} won`);
  if (d.calls.thisMonth) month.push(`${plural(d.calls.thisMonth, 'follow-up')} logged`);
  if (month.length) text += ` This month: ${month.join(', ')}.`;
  if (d.quotations.sent) text += ` ${plural(d.quotations.sent, 'quotation')} waiting on the client.`;
  if (!d.followUps.todayCount && !d.followUps.overdueCount) text += ' No follow-ups pending. 👍';
  return text;
}

type FollowFilter = 'today' | 'overdue' | 'upcoming';

export function SalesAgentDashboard() {
  const { data, error, reload } = useDashboardData(dashboardApi.getSales);
  const [filter, setFilter] = useState<FollowFilter | null>(null);
  const [logLead, setLogLead] = useState<SalesFollowUp | null>(null);

  if (error) return <LoadError message={error} onRetry={reload} />;
  if (!data) return <Skeleton rows={4} />;

  const own = data.scope === 'own';
  const my = own ? 'My' : data.scope === 'team' ? "Team's" : 'All';
  const showOwner = !own;
  const fu = data.followUps;
  // Default tab: whatever needs attention first
  const activeFilter: FollowFilter = filter ?? (fu.todayCount ? 'today' : fu.overdueCount ? 'overdue' : 'upcoming');
  const tasks = activeFilter === 'today' ? fu.today : activeFilter === 'overdue' ? fu.overdue : fu.upcoming;
  const taskTotal = activeFilter === 'today' ? fu.todayCount : activeFilter === 'overdue' ? fu.overdueCount : fu.upcomingCount;

  const sc = data.leads.stageCounts;
  const funnel = [
    { name: 'New', key: 'New', count: sc['New'] ?? 0, color: 'bg-sky-500' },
    { name: 'Contacted', key: 'Contacted', count: sc['Contacted'] ?? 0, color: 'bg-amber-500' },
    { name: 'Qualified', key: 'Qualified', count: (sc['Qualified'] ?? 0) + (sc['Interested'] ?? 0), color: 'bg-purple-500' },
    { name: 'Proposal Sent', key: 'Proposal Sent', count: sc['Proposal Sent'] ?? 0, color: 'bg-indigo-500' },
    { name: 'Negotiation', key: 'Negotiation', count: sc['Negotiation'] ?? 0, color: 'bg-orange-500' },
    { name: 'Won', key: 'Won', count: sc['Won'] ?? 0, color: 'bg-emerald-500' },
    { name: 'Lost', key: 'Lost', count: sc['Lost'] ?? 0, color: 'bg-rose-400' },
  ];
  const maxCity = Math.max(1, ...data.leads.topCities.map((c) => c.count));
  const maxSource = Math.max(1, ...data.leads.bySource.map((s) => s.count));
  const q = data.quotations;
  const c = data.campaigns;
  const b = data.billing;

  const handleLogSubmit = async (payload: LogFollowUpPayload) => {
    if (!logLead) return;
    try {
      await leadsApi.logCall(logLead.id, payload);
      setLogLead(null);
      reload();
    } catch (err) {
      console.error('Failed to log follow-up', err);
    }
  };

  return (
    <div className="space-y-6">
      <p className="text-sm text-slate-700 leading-relaxed bg-[#FFF8F8] border border-[#F0D0D0] rounded-2xl px-4 py-3">
        {headline(data, own)}
      </p>

      {/* ---- At a glance ---- */}
      <div className="space-y-2">
        <SectionTitle>At a glance</SectionTitle>
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
          <Stat
            icon={Users}
            tone="blue"
            label={`${my} active leads`}
            value={data.leads.active}
            hint={`${data.leads.newThisMonth} new this month · ${data.leads.total} in all`}
            href="/leads"
          />
          <Stat
            icon={AlertCircle}
            tone={fu.overdueCount ? 'rose' : 'slate'}
            label={own ? 'My overdue follow-ups' : 'Team overdue follow-ups'}
            value={fu.overdueCount}
            hint={`${fu.todayCount} due today · ${fu.upcomingCount} this week`}
            href="/leads?overdue=true"
          />
          <Stat
            icon={CheckCircle2}
            tone="emerald"
            label="Won this month"
            value={data.leads.wonThisMonth}
            hint={`${data.leads.won} won in all${data.leads.winRate !== null ? ` · ${data.leads.winRate}% win rate` : ''}`}
            href="/leads?tab=my-leads&status=Won"
          />
          <Stat
            icon={Phone}
            tone="violet"
            label="Sales ATRs this month"
            value={data.calls.thisMonth}
            hint={`${data.calls.today} today · ${data.calls.thisWeek} in the last 7 days`}
            href="/sales-atr"
          />
        </div>
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
          <Stat
            icon={FileText}
            tone="brand"
            label="Quotations"
            value={q.total}
            hint={q.total ? `${q.sent} awaiting · ${q.accepted} accepted · ${money(q.totalValue)}` : 'None yet'}
            href="/quotations"
          />
          <Stat
            icon={Megaphone}
            tone="emerald"
            label={`${my} campaigns`}
            value={c.total}
            hint={c.total ? `${c.live} live · ${c.inProgress} in progress · ${money(c.value)}` : 'None yet'}
            href="/my-campaigns"
          />
          <Stat
            icon={TrendingUp}
            tone="amber"
            label="Billed on my campaigns"
            value={money(b.invoiced)}
            hint={b.invoices ? `${money(b.received)} received · ${money(b.outstanding)} due` : 'No sales invoices yet'}
          />
          <Stat
            icon={Clock}
            tone="slate"
            label="Unclaimed pool"
            value={data.leads.unclaimedPool}
            hint="New leads waiting to be claimed"
            href="/leads?tab=unclaimed"
          />
        </div>
      </div>

      {/* ---- Action bar ---- */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-slate-50/50 p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#8B2424] text-white shadow-xs">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">Sales Action Workspace</h3>
            <p className="text-xs text-slate-500">Claim leads, log follow-ups and send proposals.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/leads?tab=unclaimed"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#8B2424] px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#731e1e]"
          >
            <Clock className="h-3.5 w-3.5" />
            Claim Leads ({data.leads.unclaimedPool})
          </Link>
          <Link
            href="/quotations"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50"
          >
            <FileText className="h-3.5 w-3.5" />
            New Quotation
          </Link>
          <Link
            href="/leads"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Lead
          </Link>
        </div>
      </div>

      {/* ---- Team (Sales Manager) ---- */}
      {data.scope === 'team' && (
        <Panel title="My team this month" subtitle="Active leads, deals won and follow-ups logged since the 1st" action={{ href: '/sales-atr', label: 'Sales ATR' }}>
          {data.team.length === 0 ? (
            <Empty>No one reports to you yet.</Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400">
                    <th className="pb-2 font-semibold">Person</th>
                    <th className="pb-2 font-semibold text-right">Active leads</th>
                    <th className="pb-2 font-semibold text-right">Overdue</th>
                    <th className="pb-2 font-semibold text-right">Won (month)</th>
                    <th className="pb-2 font-semibold text-right">Sales ATRs (month)</th>
                    <th className="pb-2 font-semibold text-right">Quotations</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.team.map((t) => (
                    <tr key={t.userId}>
                      <td className="py-2.5 pr-3">
                        <p className="font-semibold text-slate-900">{t.name}</p>
                        <p className="text-[11px] text-slate-500">{t.role === 'sales_manager' ? 'Sales Manager' : t.role === 'sales_team_lead' ? 'Team Lead' : t.role === 'senior_sales_executive' ? 'Senior Sales Executive' : 'Sales Executive'}</p>
                      </td>
                      <td className="py-2.5 text-right font-bold text-slate-900">{t.activeLeads}</td>
                      <td className={`py-2.5 text-right ${t.overdue ? 'font-bold text-rose-600' : 'text-slate-500'}`}>{t.overdue}</td>
                      <td className="py-2.5 text-right text-emerald-700 font-semibold">{t.wonThisMonth}</td>
                      <td className="py-2.5 text-right text-slate-700">{t.callsThisMonth}</td>
                      <td className="py-2.5 text-right text-slate-700">{t.quotations}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      )}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-3">
        {/* ---- Left: funnel, follow-ups, recent leads ---- */}
        <div className="space-y-6 lg:col-span-2">
          <Panel title={`${my} pipeline`} subtitle={`${plural(data.leads.total, 'lead')} by stage`} action={{ href: '/leads', label: 'Manage pipeline' }}>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
              {funnel.map((s) => (
                <Link
                  key={s.key}
                  href={`/leads?tab=my-leads&status=${encodeURIComponent(s.key)}`}
                  className="group flex flex-col justify-between rounded-lg border border-slate-200/70 bg-slate-50/60 p-2.5 transition hover:border-[#8B2424] hover:bg-white hover:shadow-xs"
                >
                  <span className={`h-2 w-2 rounded-full ${s.color}`} />
                  <span className="mt-1.5 text-lg font-extrabold text-slate-900 group-hover:text-[#8B2424]">{s.count}</span>
                  <span className="text-[11px] font-medium text-slate-500 truncate">{s.name}</span>
                </Link>
              ))}
            </div>
            {data.leads.wonValue > 0 && (
              <p className="mt-3 text-xs text-slate-500">
                Won deals budget: <span className="font-bold text-emerald-700">{formatPaise(data.leads.wonValue)}</span>
              </p>
            )}
          </Panel>

          {/* Follow-ups */}
          <section className="rounded-2xl border border-gray-200/80 bg-white shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
              <div className="flex items-center gap-2">
                <Calendar className="h-4 w-4 text-[#8B2424]" />
                <h3 className="text-sm font-bold text-slate-900">Follow-ups &amp; calls</h3>
              </div>
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                {(
                  [
                    ['today', `Due Today (${fu.todayCount})`],
                    ['overdue', `Overdue (${fu.overdueCount})`],
                    ['upcoming', `Next 7 days (${fu.upcomingCount})`],
                  ] as Array<[FollowFilter, string]>
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setFilter(key)}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                      activeFilter === key
                        ? key === 'overdue'
                          ? 'bg-rose-50 text-rose-700 shadow-2xs'
                          : 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3 p-4">
              {tasks.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-200 py-8 text-center">
                  <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-500" />
                  <p className="mt-2 text-sm font-semibold text-slate-800">Nothing in this list</p>
                  <p className="text-xs text-slate-500">
                    {activeFilter === 'overdue' ? 'No missed follow-ups. 👍' : 'Set a next action date when you log a call to see it here.'}
                  </p>
                </div>
              ) : (
                tasks.map((lead) => {
                  const phone = cleanPhoneNumber(lead.mobile);
                  const overdue = activeFilter === 'overdue';
                  return (
                    <div
                      key={lead.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/40 p-4 transition hover:bg-slate-50"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <h4 className="truncate text-sm font-bold text-slate-900">{lead.companyName}</h4>
                          <StatusPill status={lead.status} />
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                          <span className="font-medium text-slate-700">👤 {lead.contactPerson || '—'}</span>
                          <span>📍 {lead.city || 'National'}</span>
                          <span className={`font-semibold ${overdue ? 'text-rose-600' : 'text-amber-600'}`}>
                            ⏰ {lead.nextActionDate ? `${relDay(lead.nextActionDate)} · ${formatDateTime(lead.nextActionDate)}` : '—'}
                          </span>
                          {showOwner && lead.owner && <span>→ {lead.owner}</span>}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {phone && (
                          <>
                            <a
                              href={`tel:${phone}`}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs hover:bg-slate-50"
                              title="Call"
                            >
                              <Phone className="h-3.5 w-3.5 text-emerald-600" />
                              Call
                            </a>
                            <a
                              href={`https://wa.me/91${phone}?text=${encodeURIComponent(
                                `Hello ${lead.contactPerson}, this is Media Octus regarding your outdoor advertising requirement.`,
                              )}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs hover:bg-slate-50"
                              title="Chat on WhatsApp"
                            >
                              <MessageSquare className="h-3.5 w-3.5 text-emerald-600" />
                              WhatsApp
                            </a>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => setLogLead(lead)}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-[#8B2424] px-3 py-1.5 text-xs font-semibold text-white shadow-2xs hover:bg-[#731e1e]"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Log Action
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
              {taskTotal > tasks.length && (
                <Link href="/leads?overdue=true" className="block text-center text-xs font-semibold text-[#8B2424] hover:underline">
                  {taskTotal - tasks.length} more on the Leads page <ArrowRight className="inline h-3 w-3" />
                </Link>
              )}
            </div>
          </section>

          {/* Recent leads */}
          <section className="rounded-2xl border border-gray-200/80 bg-white shadow-xs">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Recently updated leads</h3>
                <p className="text-xs text-slate-500">{own ? 'Leads you hold' : 'Leads held by your team'}</p>
              </div>
              <Link href="/leads" className="inline-flex items-center text-xs font-semibold text-[#8B2424] hover:underline">
                All Leads <ArrowRight className="ml-1 h-3.5 w-3.5" />
              </Link>
            </div>
            {data.leads.recent.length === 0 ? (
              <div className="p-5">
                <Empty>No leads yet. Claim some from the Unclaimed pool to get started.</Empty>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-100 bg-slate-50/60 font-semibold text-slate-600">
                    <tr>
                      <th className="px-5 py-3">Company &amp; Contact</th>
                      <th className="px-4 py-3">Phone &amp; City</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">{showOwner ? 'Held by' : 'Source'}</th>
                      <th className="px-4 py-3">Received</th>
                      <th className="px-5 py-3 text-right" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {data.leads.recent.map((lead) => (
                      <tr key={lead.id} className="transition hover:bg-slate-50/70">
                        <td className="px-5 py-3">
                          <div className="font-bold text-slate-900">{lead.companyName}</div>
                          <div className="text-[11px] text-slate-500">{lead.contactPerson}</div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-800">{lead.mobile}</div>
                          <div className="text-[11px] text-slate-400">{lead.city || '—'}</div>
                        </td>
                        <td className="px-4 py-3">
                          <StatusPill status={lead.status} />
                        </td>
                        <td className="px-4 py-3 text-slate-600">{showOwner ? lead.owner || 'Unassigned' : lead.source || 'Direct'}</td>
                        <td className="px-4 py-3 text-slate-500">{formatDateTime(lead.receivedAt)}</td>
                        <td className="px-5 py-3 text-right">
                          <Link
                            href={`/leads/${lead.id}`}
                            className="inline-flex items-center rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-[#8B2424] shadow-2xs hover:bg-slate-50"
                          >
                            Open <ChevronRight className="ml-1 h-3 w-3" />
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>

        {/* ---- Right: activity, quotations, campaigns, cities & sources ---- */}
        <div className="space-y-6">
          <Panel title="Recent Sales ATRs" subtitle={own ? 'Your latest logged follow-ups' : "Your team's latest logged follow-ups"} action={{ href: '/sales-atr', label: 'Sales ATR' }}>
            {data.calls.recent.length === 0 ? (
              <Empty>No follow-ups logged yet. Use “Log Action” on a lead.</Empty>
            ) : (
              <ul className="space-y-2.5">
                {data.calls.recent.map((r, i) => (
                  <li key={`${r.leadId}-${i}`} className="flex items-start gap-2.5 rounded-lg border border-slate-100 bg-slate-50/50 p-2.5 text-xs">
                    <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-200 text-slate-700">
                      <Phone className="h-3 w-3" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-semibold text-slate-900">{r.companyName}</span>
                        <span className="shrink-0 text-[10px] text-slate-400">{r.at ? relDay(r.at) : ''}</span>
                      </div>
                      <p className="line-clamp-2 text-[11px] text-slate-500">
                        <span className="font-semibold text-slate-600">{r.type}</span>
                        {r.note ? ` · ${r.note}` : ''}
                      </p>
                      {showOwner && r.by && <span className="text-[10px] text-slate-400">by {r.by}</span>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="Quotations" subtitle={q.total ? `${money(q.totalValue)} quoted in all` : undefined} action={{ href: '/quotations', label: 'Open' }}>
            {q.total === 0 ? (
              <Empty>No quotations yet.</Empty>
            ) : (
              <>
                <div className="grid grid-cols-4 gap-2 text-center">
                  {[
                    ['Draft', q.draft, 'text-slate-700'],
                    ['Sent', q.sent, 'text-indigo-700'],
                    ['Accepted', q.accepted, 'text-emerald-700'],
                    ['Lost', q.rejected, 'text-rose-600'],
                  ].map(([label, n, tone]) => (
                    <div key={label as string} className="rounded-lg bg-slate-50 py-2">
                      <p className={`text-lg font-bold ${tone}`}>{n as number}</p>
                      <p className="text-[10px] font-semibold text-slate-500">{label as string}</p>
                    </div>
                  ))}
                </div>
                {(q.sentValue > 0 || q.acceptedValue > 0) && (
                  <p className="mt-3 text-[11px] text-slate-500">
                    {money(q.sentValue)} awaiting reply · <span className="font-semibold text-emerald-700">{money(q.acceptedValue)} accepted</span>
                  </p>
                )}
                <ul className="mt-3 divide-y divide-slate-100">
                  {q.recent.map((x) => (
                    <li key={x.id} className="flex items-center justify-between gap-2 py-2 text-xs">
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-slate-900">{x.client || x.number}</p>
                        <p className="text-[10px] text-slate-400">{x.number}</p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="font-bold text-slate-900">{money(x.total)}</p>
                        <StatusPill status={x.status} />
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Panel>

          <Panel title={`${my} campaigns`} action={{ href: '/my-campaigns', label: 'Open' }}>
            {c.total === 0 ? (
              <Empty>No campaigns on your leads yet.</Empty>
            ) : (
              <>
                <div className="grid grid-cols-4 gap-2 text-center">
                  {[
                    ['Live', c.live, 'text-emerald-700'],
                    ['In progress', c.inProgress, 'text-amber-700'],
                    ['Ended', c.ended, 'text-slate-600'],
                    ['Rejected', c.rejected, 'text-rose-600'],
                  ].map(([label, n, tone]) => (
                    <div key={label as string} className="rounded-lg bg-slate-50 py-2">
                      <p className={`text-lg font-bold ${tone}`}>{n as number}</p>
                      <p className="text-[10px] font-semibold text-slate-500">{label as string}</p>
                    </div>
                  ))}
                </div>
                <ul className="mt-3 divide-y divide-slate-100">
                  {c.recent.map((x) => (
                    <li key={x.id} className="flex items-center justify-between gap-2 py-2 text-xs">
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-slate-900">{x.name}</p>
                        <p className="truncate text-[10px] text-slate-400">{[x.code, x.clientName, x.city].filter(Boolean).join(' · ')}</p>
                      </div>
                      <div className="shrink-0 text-right">
                        {x.value > 0 && <p className="font-bold text-slate-900">{money(x.value)}</p>}
                        <StatusPill status={x.status} />
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Panel>

          <Panel title="Where the leads are" subtitle={own ? 'Your leads by city and source' : "Your team's leads by city and source"}>
            {data.leads.topCities.length === 0 && data.leads.bySource.length === 0 ? (
              <Empty>No leads yet.</Empty>
            ) : (
              <div className="space-y-4">
                {data.leads.topCities.length > 0 && (
                  <ul className="space-y-2">
                    {data.leads.topCities.map((ci) => (
                      <li key={ci.city} className="flex items-center justify-between gap-2 text-xs">
                        <span className="flex items-center gap-1.5 font-medium text-slate-700">
                          <MapPin className="h-3 w-3 text-[#8B2424]" />
                          {ci.city}
                        </span>
                        <span className="flex items-center gap-2">
                          <span className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-100">
                            <span className="block h-full bg-[#8B2424]" style={{ width: `${(ci.count / maxCity) * 100}%` }} />
                          </span>
                          <span className="w-8 text-right font-bold text-slate-900">{ci.count}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                {data.leads.bySource.length > 0 && (
                  <div className="border-t border-slate-100 pt-3">
                    <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">By source</p>
                    <ul className="space-y-2">
                      {data.leads.bySource.map((s) => (
                        <li key={s.source} className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-medium text-slate-700">{s.source}</span>
                          <span className="flex items-center gap-2">
                            <span className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-100">
                              <span className="block h-full bg-sky-500" style={{ width: `${(s.count / maxSource) * 100}%` }} />
                            </span>
                            <span className="w-8 text-right font-bold text-slate-900">{s.count}</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </Panel>
        </div>
      </div>

      {logLead && (
        <LogCallModal
          open
          onClose={() => setLogLead(null)}
          onSubmit={handleLogSubmit}
          contacts={[{ name: logLead.contactPerson, phone: logLead.mobile }]}
          leadDefaults={{
            budget: logLead.budget ?? undefined,
            companyAddress: logLead.companyAddress,
            email: logLead.email,
          }}
        />
      )}
    </div>
  );
}
