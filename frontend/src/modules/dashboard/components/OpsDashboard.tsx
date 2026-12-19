'use client';

import {
  AlertTriangle,
  Building2,
  Camera,
  ClipboardCheck,
  FileText,
  MapPin,
  Megaphone,
  ShoppingCart,
  Users,
} from 'lucide-react';

import { useAuth } from '@/shared/auth/auth-context';
import { dashboardApi } from '../api';
import { useDashboardData } from '../hooks/use-dashboard';
import type { OpsCampaign, OpsDashboardData } from '../role-types';
import { Empty, LoadError, Panel, Row, SectionTitle, Skeleton, Stat, fmtDay, plural, relDay } from './dashboard-kit';
import { OpsSummaryCards } from './OpsSummaryCards';

/**
 * Operations desk — Operations Executives see their own ATR / Proof of Work numbers;
 * Operations Managers see their team's, plus a Team panel. Campaigns, purchase orders
 * and vendors are company-wide (the pages they link to are too).
 */

const rupees = (n: number) =>
  `₹${n.toLocaleString('en-IN', { maximumFractionDigits: n % 1 === 0 ? 0 : 2 })}`;

/** ₹2.2L / ₹1.4Cr for the big numbers. */
function shortRupees(n: number): string {
  if (n >= 1_00_00_000) return `₹${(n / 1_00_00_000).toFixed(n >= 10_00_00_000 ? 0 : 1)}Cr`;
  if (n >= 1_00_000) return `₹${(n / 1_00_000).toFixed(n >= 10_00_000 ? 0 : 1)}L`;
  if (n >= 1_000) return `₹${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1)}K`;
  return rupees(n);
}

function headline(d: OpsDashboardData, own: boolean): string {
  const parts: string[] = [
    `${plural(d.campaigns.live, 'campaign')} ${d.campaigns.live === 1 ? 'is' : 'are'} live`,
    `${d.campaigns.inProgress} in progress`,
  ];
  const who = own ? 'You have' : 'Your team has';
  parts.push(`${who.toLowerCase()} filled ${plural(d.atrs.thisMonth, 'ATR')} this month${d.atrs.today ? ` (${d.atrs.today} today)` : ''}`);
  let text = parts.join(', ').replace(/, ([^,]*)$/, ' and $1') + '.';
  const extra: string[] = [];
  if (d.tasks.overdue) extra.push(`${plural(d.tasks.overdue, 'task')} overdue`);
  if (d.proofs.pendingReview) extra.push(`${plural(d.proofs.pendingReview, 'proof')} waiting for review`);
  const starting = d.campaigns.startingThisWeek.length;
  const ending = d.campaigns.endingThisWeek.length;
  if (starting) extra.push(`${starting} starting this week`);
  if (ending) extra.push(`${ending} ending this week`);
  if (extra.length) text += ` Heads-up: ${extra.join(', ')}.`;
  return text;
}

const CAMPAIGN_TONE: Record<string, string> = {
  live: 'bg-emerald-500',
  inProgress: 'bg-amber-400',
  ended: 'bg-slate-400',
  rejected: 'bg-rose-400',
};

function CampaignStatusPanel({ c }: { c: OpsDashboardData['campaigns'] }) {
  const groups = [
    { key: 'live', label: 'Campaign Live', n: c.live },
    { key: 'inProgress', label: 'In Progress', n: c.inProgress },
    { key: 'ended', label: 'Campaign End', n: c.ended },
    { key: 'rejected', label: 'Rejected', n: c.rejected },
  ];
  return (
    <Panel title="Campaigns by status" subtitle={`${plural(c.total, 'campaign')} in all`} action={{ href: '/campaigns', label: 'Campaigns' }}>
      {c.total === 0 ? (
        <Empty>No campaigns yet.</Empty>
      ) : (
        <>
          <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
            {groups.map((g) =>
              g.n ? (
                <div key={g.key} className={CAMPAIGN_TONE[g.key]} style={{ width: `${(g.n / c.total) * 100}%` }} title={`${g.label}: ${g.n}`} />
              ) : null,
            )}
          </div>
          <ul className="mt-4 space-y-2.5">
            {groups.map((g) => (
              <li key={g.key} className="flex items-center justify-between text-sm">
                <span className="flex items-center gap-2 text-slate-700">
                  <span className={`h-2.5 w-2.5 rounded-full ${CAMPAIGN_TONE[g.key]}`} />
                  {g.label}
                </span>
                <span className="font-bold text-slate-900">{g.n}</span>
              </li>
            ))}
          </ul>
          {c.liveValue > 0 && (
            <p className="mt-4 rounded-xl bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
              Live campaigns are worth <span className="font-bold">{rupees(c.liveValue)}</span> in contracted value.
            </p>
          )}
        </>
      )}
    </Panel>
  );
}

function CampaignList({ items, dateKey, empty }: { items: OpsCampaign[]; dateKey: 'startDate' | 'endDate'; empty: string }) {
  if (items.length === 0) return <Empty>{empty}</Empty>;
  return (
    <ul>
      {items.map((c) => (
        <Row
          key={c.id}
          left={c.name}
          sub={[c.code, c.clientName, c.city].filter(Boolean).join(' · ')}
          right={c[dateKey] ? relDay(c[dateKey]!) : '—'}
        />
      ))}
    </ul>
  );
}

const STATUS_PILL: Record<string, string> = {
  'Campaign Live': 'bg-emerald-50 text-emerald-700 border-emerald-200',
  'In Progress': 'bg-amber-50 text-amber-700 border-amber-200',
  InProgress: 'bg-amber-50 text-amber-700 border-amber-200',
  Draft: 'bg-slate-50 text-slate-600 border-slate-200',
  Approved: 'bg-blue-50 text-blue-700 border-blue-200',
  'Campaign End': 'bg-slate-100 text-slate-600 border-slate-200',
  Completed: 'bg-slate-100 text-slate-600 border-slate-200',
  Complete: 'bg-slate-100 text-slate-600 border-slate-200',
  Rejected: 'bg-rose-50 text-rose-700 border-rose-200',
  Cancelled: 'bg-rose-50 text-rose-700 border-rose-200',
};

function Pill({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap ${className ?? 'bg-slate-50 text-slate-600 border-slate-200'}`}>
      {children}
    </span>
  );
}

export function OpsDashboard() {
  const { user } = useAuth();
  const { data, error, reload } = useDashboardData(dashboardApi.getOps);

  if (error) return <LoadError message={error} onRetry={reload} />;
  if (!data) return <Skeleton rows={4} />;

  const own = data.scope === 'own';
  const isManagerView = !own;
  const mine = own ? 'My' : user?.role === 'ops_manager' ? "Team's" : 'All';
  const todayStart = new Date(new Date().toDateString());
  const po = data.purchaseOrders;
  const hasFieldWork = data.tasks.open > 0 || data.proofs.pendingReview > 0 || data.tasks.byType.length > 0;
  const maxTeam = Math.max(1, ...data.team.map((t) => t.atrsThisMonth));

  return (
    <div className="space-y-6">
      <p className="text-sm text-slate-700 leading-relaxed bg-[#FFF8F8] border border-[#F0D0D0] rounded-2xl px-4 py-3">
        {headline(data, own)}
      </p>

      {/* ---- Operations Manager only: sales / purchase / profit for a period ---- */}
      {user?.role === 'ops_manager' && <OpsSummaryCards />}

      {/* ---- At a glance ---- */}
      <div className="space-y-2">
        <SectionTitle>At a glance</SectionTitle>
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
          <Stat
            icon={Megaphone}
            tone="brand"
            label="Live campaigns"
            value={data.campaigns.live}
            hint={`${data.campaigns.inProgress} in progress · ${data.campaigns.ended} ended`}
            href="/campaigns?status=Campaign%20Live"
          />
          <Stat
            icon={MapPin}
            tone="emerald"
            label={`${mine} ATRs this month`}
            value={data.atrs.thisMonth}
            hint={`${data.atrs.today} today · ${data.atrs.total} in all`}
            href="/sites"
          />
          <Stat
            icon={ClipboardCheck}
            tone="violet"
            label={`${mine} Proof of Work this month`}
            value={data.pow.thisMonth}
            hint={`${data.pow.total} in all`}
            href="/sites"
          />
          <Stat
            icon={ShoppingCart}
            tone="amber"
            label="Purchase Orders"
            value={po.openPOs}
            hint={po.openPOs ? `${shortRupees(po.poValue)} value · ${shortRupees(po.poBalance)} unpaid` : 'None open'}
            href="/finance/invoices?tab=purchase_orders"
          />
        </div>
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
          <Stat
            icon={FileText}
            tone="blue"
            label="Purchase Invoices"
            value={po.purchaseInvoices}
            hint={po.purchaseInvoices ? `${shortRupees(po.piValue)} value · ${shortRupees(po.piBalance)} to pay` : 'None yet'}
            href="/finance/invoices?tab=purchase_invoices"
          />
          <Stat
            icon={Building2}
            tone="slate"
            label="Vendors"
            value={data.vendors.total}
            hint={data.vendors.addedThisMonth ? `${data.vendors.addedThisMonth} added this month` : 'None added this month'}
            href="/vendors"
          />
          <Stat
            icon={Camera}
            tone={data.proofs.pendingReview ? 'amber' : 'slate'}
            label="Proofs to review"
            value={data.proofs.pendingReview}
            hint={data.proofs.rejectedThisWeek ? `${data.proofs.rejectedThisWeek} rejected this week` : 'Photo proofs from the field'}
            href="/proofs"
          />
          <Stat
            icon={AlertTriangle}
            tone={data.tasks.overdue ? 'rose' : 'slate'}
            label="Overdue tasks"
            value={data.tasks.overdue}
            hint={`${data.tasks.open} open · ${data.tasks.dueToday} due today`}
            href="/campaigns"
          />
        </div>
      </div>

      {/* ---- Team (managers) / my recent ATRs (executives) + campaign status ---- */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {isManagerView ? (
          <Panel
            className="lg:col-span-2"
            title={user?.role === 'ops_manager' ? 'My team this month' : 'Operations team this month'}
            subtitle="ATRs filled and vendors added since the 1st"
            action={{ href: '/sites', label: 'Team performance' }}
          >
            {data.team.length === 0 ? (
              <Empty>No team members yet.</Empty>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400">
                      <th className="pb-2 font-semibold">Person</th>
                      <th className="pb-2 font-semibold w-[38%]">ATRs this month</th>
                      <th className="pb-2 font-semibold text-right">Today</th>
                      <th className="pb-2 font-semibold text-right">Vendors</th>
                      <th className="pb-2 font-semibold text-right">Last ATR</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.team.map((t) => (
                      <tr key={t.userId}>
                        <td className="py-2.5 pr-3">
                          <p className="font-semibold text-slate-900 truncate">{t.name}</p>
                          <p className="text-[11px] text-slate-500">{t.role === 'ops_manager' ? 'Operations Manager' : t.role === 'ops' ? 'Operations Executive' : t.role}</p>
                        </td>
                        <td className="py-2.5 pr-3">
                          <div className="flex items-center gap-2">
                            <div className="h-2 flex-1 rounded-full bg-slate-100">
                              <div className="h-2 rounded-full bg-primary" style={{ width: `${(t.atrsThisMonth / maxTeam) * 100}%` }} />
                            </div>
                            <span className="w-6 text-right font-bold text-slate-900">{t.atrsThisMonth}</span>
                          </div>
                        </td>
                        <td className="py-2.5 text-right text-slate-700">{t.atrsToday}</td>
                        <td className="py-2.5 text-right text-slate-700">{t.vendorsThisMonth}</td>
                        <td className="py-2.5 text-right text-xs text-slate-500">{t.lastAtrAt ? relDay(t.lastAtrAt) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        ) : (
          <Panel className="lg:col-span-2" title="My recent ATRs" subtitle="The last ATRs you filled" action={{ href: '/sites', label: 'Operation ATR' }}>
            <AtrList data={data} showCreator={false} />
          </Panel>
        )}

        <CampaignStatusPanel c={data.campaigns} />
      </div>

      {/* ---- ATRs: recent (managers) + availability + Proof of Work ---- */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {isManagerView ? (
          <Panel className="lg:col-span-2" title="Recent ATRs" subtitle="Latest Operation ATRs from your team" action={{ href: '/sites', label: 'Operation ATR' }}>
            <AtrList data={data} showCreator />
          </Panel>
        ) : (
          <Panel className="lg:col-span-2" title="My recent Proof of Work" action={{ href: '/sites', label: 'Proof of Work ATR' }}>
            <PowList data={data} showCreator={false} />
          </Panel>
        )}

        <Panel title={`${mine} ATRs by availability`} subtitle={`${plural(data.atrs.total, 'ATR')} in all`}>
          {data.atrs.byAvailability.length === 0 ? (
            <Empty>No ATRs yet.</Empty>
          ) : (
            <ul className="space-y-2.5">
              {data.atrs.byAvailability.map((a) => (
                <li key={a.status}>
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-slate-700">{a.status}</span>
                    <span className="font-bold text-slate-900">{a.count}</span>
                  </div>
                  <div className="mt-1 h-1.5 rounded-full bg-slate-100">
                    <div className="h-1.5 rounded-full bg-emerald-500" style={{ width: `${(a.count / Math.max(1, data.atrs.total)) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      {isManagerView && (
        <Panel title="Recent Proof of Work" subtitle="Latest Proof of Work ATRs from your team" action={{ href: '/sites', label: 'Proof of Work ATR' }}>
          <PowList data={data} showCreator />
        </Panel>
      )}

      {/* ---- Campaign timeline ---- */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Panel title="Starting this week" subtitle="Get printing & installation ready" action={{ href: '/campaigns', label: 'Campaigns' }}>
          <CampaignList items={data.campaigns.startingThisWeek} dateKey="startDate" empty="No campaigns start in the next 7 days." />
        </Panel>
        <Panel title="Ending this week" subtitle="Plan removal and final proofs" action={{ href: '/campaigns', label: 'Campaigns' }}>
          <CampaignList items={data.campaigns.endingThisWeek} dateKey="endDate" empty="No campaigns end in the next 7 days." />
        </Panel>
      </div>

      {/* ---- Recent campaigns + purchase documents ---- */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Panel title="Recently updated campaigns" action={{ href: '/campaigns', label: 'All campaigns' }}>
          {data.campaigns.recent.length === 0 ? (
            <Empty>No campaigns yet.</Empty>
          ) : (
            <ul>
              {data.campaigns.recent.map((c) => (
                <Row
                  key={c.id}
                  left={c.name}
                  sub={[c.code, c.clientName, c.city, c.value ? rupees(c.value) : null].filter(Boolean).join(' · ')}
                  right={<Pill className={STATUS_PILL[c.status]}>{c.status === 'InProgress' ? 'In Progress' : c.status}</Pill>}
                />
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Recent purchase orders & invoices" action={{ href: '/finance/invoices?tab=purchase_orders', label: 'Invoices' }}>
          {po.recent.length === 0 ? (
            <Empty>No purchase orders yet.</Empty>
          ) : (
            <ul>
              {po.recent.map((d) => (
                <Row
                  key={d.id}
                  left={
                    <span className="flex items-center gap-2">
                      {d.number}
                      <Pill className={d.type === 'purchase_invoice' ? 'bg-blue-50 text-blue-700 border-blue-200' : undefined}>
                        {d.type === 'purchase_invoice' ? 'PI' : 'PO'}
                      </Pill>
                    </span>
                  }
                  sub={[d.vendorName, d.date ? fmtDay(d.date, false) : null].filter(Boolean).join(' · ')}
                  right={
                    <span className="text-right">
                      <span className="block font-bold text-slate-900">{rupees(d.total)}</span>
                      <span className={`block text-[11px] ${d.balance > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                        {d.balance > 0 ? `${rupees(d.balance)} unpaid` : 'Paid'}
                      </span>
                    </span>
                  }
                />
              ))}
            </ul>
          )}
        </Panel>
      </div>

      {/* ---- Field work (tasks), only when there is some ---- */}
      {hasFieldWork && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <Panel
            className="lg:col-span-2"
            title="Tasks needing attention"
            subtitle="Overdue and due in the next 3 days"
            action={{ href: '/campaigns', label: 'All campaigns' }}
          >
            {data.tasks.urgent.length === 0 ? (
              <Empty>No overdue or upcoming tasks. 👍</Empty>
            ) : (
              <ul>
                {data.tasks.urgent.map((t) => {
                  const overdue = new Date(t.deadline) < todayStart;
                  return (
                    <Row
                      key={t.id}
                      left={t.title}
                      sub={[t.campaign, t.type, t.assignee ? `→ ${t.assignee}` : 'Unassigned', t.proofRequired ? 'proof needed' : null]
                        .filter(Boolean)
                        .join(' · ')}
                      right={overdue ? `Overdue · ${fmtDay(t.deadline, false)}` : `Due ${relDay(t.deadline)}`}
                      tone={overdue ? 'rose' : 'amber'}
                    />
                  );
                })}
              </ul>
            )}
          </Panel>

          <Panel title="Open tasks by type">
            {data.tasks.byType.length === 0 ? (
              <Empty>No open tasks.</Empty>
            ) : (
              <ul>
                {data.tasks.byType.map((t) => (
                  <Row key={t.type} left={t.type} right={t.count} />
                ))}
              </ul>
            )}
            <div className="mt-3 flex items-center gap-2 text-[11px] text-slate-500">
              <ClipboardCheck className="h-3.5 w-3.5" /> Printing → Installation → Verification → Removal
            </div>
          </Panel>
        </div>
      )}
    </div>
  );
}

function AtrList({ data, showCreator }: { data: OpsDashboardData; showCreator: boolean }) {
  if (data.atrs.recent.length === 0) {
    return <Empty>{showCreator ? 'No ATRs filled yet.' : 'You haven’t filled any ATRs yet. Add one from Operation ATR.'}</Empty>;
  }
  return (
    <ul>
      {data.atrs.recent.map((a) => (
        <Row
          key={a.id}
          left={
            <span className="flex items-center gap-2">
              {a.atrNo}
              {a.mediaType && <Pill>{a.mediaType}</Pill>}
            </span>
          }
          sub={[a.clientName, [a.location, a.city].filter(Boolean).join(', '), a.vendorName ? `Vendor: ${a.vendorName}` : null, showCreator ? a.createdByName : null]
            .filter(Boolean)
            .join(' · ')}
          right={
            <span className="text-right">
              {a.availability && <Pill className="bg-emerald-50 text-emerald-700 border-emerald-200">{a.availability}</Pill>}
              <span className="block text-[11px] text-slate-500 mt-0.5">{a.createdAt ? relDay(a.createdAt) : ''}</span>
            </span>
          }
        />
      ))}
    </ul>
  );
}

function PowList({ data, showCreator }: { data: OpsDashboardData; showCreator: boolean }) {
  if (data.pow.recent.length === 0) {
    return (
      <Empty>
        <span className="inline-flex items-center gap-1.5">
          <Users className="h-3.5 w-3.5" />
          No Proof of Work ATRs yet. Switch to “Proof of Work ATR” on the Operation ATR page to add one.
        </span>
      </Empty>
    );
  }
  return (
    <ul>
      {data.pow.recent.map((p) => (
        <Row
          key={p.id}
          left={p.powNo}
          sub={[p.clientName, p.city, p.salesPersonName ? `Sales: ${p.salesPersonName}` : null, showCreator ? p.createdByName : null]
            .filter(Boolean)
            .join(' · ')}
          right={p.createdAt ? relDay(p.createdAt) : ''}
        />
      ))}
    </ul>
  );
}
