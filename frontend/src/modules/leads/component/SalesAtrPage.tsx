'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Plus } from 'lucide-react';

import { rangeForPreset, type DatePreset } from '@/modules/sites/components/SiteFilters';
import { ROLE_LABELS } from '@/modules/users/types';
import { useAuth } from '@/shared/auth/auth-context';
import { Button } from '@/shared/ui';
import { FOLLOW_UP_TYPES } from '../types';
import {
  salesAtrApi,
  type SalesAtrResponse,
  type SalesAtrTeamResponse,
  type SalesAtrTeamRow,
} from '../sales-atr-api';
import QuickLogActionModal from './quick-log-action-modal';

/* ------------------------------------------------------------------ */
/* Sub-pages: Team Performance (Admin / GM default, Sales Manager)     */
/*            My ATRs (everyone; Sales Manager + Executive default)    */
/* ------------------------------------------------------------------ */

type Tab = 'team' | 'mine';

const PAGE_SIZE = 50;

const DATE_PRESETS: { value: DatePreset; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'last7', label: 'Last 7 days' },
  { value: 'last30', label: 'Last 30 days' },
  { value: 'thisMonth', label: 'This month' },
  { value: 'lastMonth', label: 'Last month' },
  { value: '', label: 'All dates' },
  { value: 'custom', label: 'Custom range' },
];

const TYPE_CLASS: Record<string, string> = {
  Call: 'bg-blue-100 text-blue-700',
  Meeting: 'bg-purple-100 text-purple-700',
  WhatsApp: 'bg-emerald-100 text-emerald-700',
  Email: 'bg-indigo-100 text-indigo-700',
  Visit: 'bg-amber-100 text-amber-700',
};

const inputClass =
  'h-10 w-full rounded-lg border border-[#E8E8EC] bg-white px-3 text-sm text-[#1F2937] focus:border-[#8B2424] focus:outline-none';

function fmtDateTime(value: string | null) {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? '—'
    : d.toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function fmtDate(value: string | null) {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function fmtDuration(sec: number | null) {
  if (!sec) return '';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m ? `${m}m ${s}s` : `${s}s`;
}

/* ------------------------------ shared ------------------------------ */

interface DateRange {
  preset: DatePreset;
  from: string;
  to: string;
}

function rangeOf(preset: DatePreset): DateRange {
  return { preset, ...rangeForPreset(preset) };
}

function DateFilter({ value, onChange }: { value: DateRange; onChange: (r: DateRange) => void }) {
  return (
    <>
      <select
        className={inputClass}
        value={value.preset}
        onChange={(e) => onChange(rangeOf(e.target.value as DatePreset))}
        aria-label="Date range"
      >
        {DATE_PRESETS.map((p) => (
          <option key={p.value} value={p.value}>
            {p.label}
          </option>
        ))}
      </select>
      <input
        type="date"
        className={inputClass}
        value={value.from}
        max={value.to || undefined}
        onChange={(e) => onChange({ ...value, preset: 'custom', from: e.target.value })}
        aria-label="From date"
      />
      <input
        type="date"
        className={inputClass}
        value={value.to}
        min={value.from || undefined}
        onChange={(e) => onChange({ ...value, preset: 'custom', to: e.target.value })}
        aria-label="To date"
      />
    </>
  );
}

function rangeLabel(r: DateRange) {
  const found = DATE_PRESETS.find((p) => p.value === r.preset && p.value !== 'custom');
  if (found) return found.label;
  if (r.from && r.to) return r.from === r.to ? fmtDate(r.from) : `${fmtDate(r.from)} – ${fmtDate(r.to)}`;
  if (r.from) return `From ${fmtDate(r.from)}`;
  if (r.to) return `Until ${fmtDate(r.to)}`;
  return 'All dates';
}

function SummaryCard({ label, value, hint, accent }: { label: string; value: number | string; hint?: string; accent?: boolean }) {
  return (
    <div className={`rounded-xl border p-4 ${accent ? 'border-[#8B2424]/30 bg-[#FDF2F2]' : 'border-[#E8E8EC] bg-white'}`}>
      <p className="text-xs font-medium uppercase tracking-wide text-[#667085]">{label}</p>
      <p className={`mt-1 text-2xl font-semibold ${accent ? 'text-[#8B2424]' : 'text-[#1F2937]'}`}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-[#667085]">{hint}</p>}
    </div>
  );
}

/* ---------------------- ATR history (own / one person) ---------------------- */

/**
 * One person's Sales ATRs with filters, summary cards and the list.
 * Used for "My ATRs" and for a person opened from Team Performance.
 */
function AtrHistory({
  userId,
  initialRange,
  reloadKey,
}: {
  userId: string;
  initialRange: DateRange;
  reloadKey: number;
}) {
  const [range, setRange] = useState<DateRange>(initialRange);
  const [followUpType, setFollowUpType] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const [data, setData] = useState<SalesAtrResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    salesAtrApi
      .list({ from: range.from, to: range.to, userId, followUpType, search, page, limit: PAGE_SIZE })
      .then((res) => alive && setData(res))
      .catch((err) => alive && setError(err instanceof Error ? err.message : 'Could not load Sales ATRs'))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [range.from, range.to, userId, followUpType, search, page, reloadKey]);

  const totalPages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;
  const byType = data?.byType ?? {};
  const others = Object.entries(byType)
    .filter(([t]) => t !== 'Call' && t !== 'Meeting')
    .reduce((n, [, c]) => n + c, 0);

  return (
    <div className="space-y-4">
      {/* FILTERS */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-[#E8E8EC] bg-white p-4 md:grid-cols-3 xl:grid-cols-5">
        <DateFilter
          value={range}
          onChange={(r) => {
            setRange(r);
            setPage(1);
          }}
        />
        <select
          className={inputClass}
          value={followUpType}
          onChange={(e) => {
            setFollowUpType(e.target.value);
            setPage(1);
          }}
          aria-label="Type"
        >
          <option value="">All types</option>
          {FOLLOW_UP_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        <input
          className={inputClass}
          placeholder="Search company, contact, mobile"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
        />
      </div>

      {/* SUMMARY — follows the filters */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <SummaryCard label="Total ATRs" value={data?.total ?? '—'} hint={rangeLabel(range)} accent />
        <SummaryCard label="Calls" value={data ? byType.Call ?? 0 : '—'} />
        <SummaryCard label="Meetings" value={data ? byType.Meeting ?? 0 : '—'} />
        <SummaryCard label="WhatsApp / Email / Other" value={data ? others : '—'} />
        <SummaryCard label="Leads covered" value={data?.leadsCovered ?? '—'} />
        <SummaryCard label="Next actions set" value={data?.nextActionsSet ?? '—'} />
      </div>

      {/* LIST */}
      {loading && !data ? (
        <div className="rounded-xl border border-[#E8E8EC] p-10 text-center text-sm text-[#667085]">Loading Sales ATRs...</div>
      ) : error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-center text-sm text-red-700">{error}</div>
      ) : !data || data.items.length === 0 ? (
        <div className="rounded-xl border border-gray-200 bg-white px-6 py-14 text-center shadow-sm">
          <h3 className="text-base font-semibold text-gray-800">No Sales ATR found</h3>
          <p className="mt-1 text-sm text-gray-500">Nothing logged for {rangeLabel(range).toLowerCase()} — pick another date or range.</p>
        </div>
      ) : (
        <div className={`overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm ${loading ? 'opacity-60' : ''}`}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1000px] border-collapse">
              <thead>
                <tr className="border-b border-gray-200 bg-gray-50 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
                  <th className="px-4 py-3">Logged</th>
                  <th className="px-4 py-3">Lead</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Reason</th>
                  <th className="px-4 py-3">Contacted</th>
                  <th className="px-4 py-3">Remarks</th>
                  <th className="px-4 py-3">Next action</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((a, idx) => (
                  <tr key={`${a.leadId}-${a.loggedAt}-${idx}`} className="border-b border-gray-100 align-top last:border-0 hover:bg-gray-50">
                    <td className="whitespace-nowrap px-4 py-3 text-sm text-gray-600">{fmtDateTime(a.loggedAt)}</td>
                    <td className="px-4 py-3 text-sm">
                      <Link href={`/leads/${a.leadId}`} className="font-semibold text-[#8B2424] hover:underline">
                        {a.companyName || '—'}
                      </Link>
                      <div className="text-xs text-gray-500">
                        {a.contactPerson}
                        {a.mobile ? ` · ${a.mobile}` : ''}
                      </div>
                      {a.leadStatus && <div className="mt-0.5 text-[11px] text-gray-400">{a.leadStatus}</div>}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${TYPE_CLASS[a.followUpType] ?? 'bg-gray-100 text-gray-700'}`}>
                        {a.followUpType}
                      </span>
                      {a.durationSec ? <div className="mt-1 text-[11px] text-gray-500">{fmtDuration(a.durationSec)}</div> : null}
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-700">{a.reason || '—'}</td>
                    <td className="px-4 py-3 text-sm text-gray-700">{a.contactedPerson || '—'}</td>
                    <td className="max-w-[340px] px-4 py-3 text-sm text-gray-700">
                      <p className="line-clamp-3 whitespace-pre-line" title={a.remarks}>
                        {a.remarks || '—'}
                      </p>
                      {a.delayResponsibility && <p className="mt-1 text-[11px] text-amber-700">Delay: {a.delayResponsibility}</p>}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-sm text-gray-700">{fmtDate(a.nextActionDate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-gray-100 px-4 py-3 text-sm text-gray-600">
              <span>
                Page {page} of {totalPages}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                  className="rounded-lg border border-[#E8E8EC] px-3 py-1.5 disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="rounded-lg border border-[#E8E8EC] px-3 py-1.5 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* --------------------------- Team Performance --------------------------- */

function TeamPerformance({ canPickTeam, reloadKey }: { canPickTeam: boolean; reloadKey: number }) {
  const [range, setRange] = useState<DateRange>(() => rangeOf('today'));
  const [teamOf, setTeamOf] = useState('');
  const [personQuery, setPersonQuery] = useState('');
  const [selected, setSelected] = useState<SalesAtrTeamRow | null>(null);

  const [data, setData] = useState<SalesAtrTeamResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    salesAtrApi
      .team({ from: range.from, to: range.to, teamOf })
      .then((res) => alive && setData(res))
      .catch((err) => alive && setError(err instanceof Error ? err.message : 'Could not load team performance'))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [range.from, range.to, teamOf, reloadKey]);

  const rows = useMemo(() => {
    const q = personQuery.trim().toLowerCase();
    return (data?.rows ?? []).filter((r) => !q || r.name.toLowerCase().includes(q));
  }, [data, personQuery]);

  const totals = useMemo(
    () => ({
      atrs: rows.reduce((n, r) => n + r.atrs, 0),
      today: rows.reduce((n, r) => n + r.today, 0),
      idle: rows.filter((r) => r.atrs === 0).length,
    }),
    [rows],
  );

  /* One person opened: their history, starting on the same dates */
  if (selected) {
    return (
      <div className="space-y-4">
        <div className="flex flex-col gap-3 rounded-xl border border-[#E8E8EC] bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSelected(null)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#E8E8EC] px-3 text-sm font-medium text-[#344054] hover:border-[#8B2424] hover:text-[#8B2424]"
            >
              <ArrowLeft className="h-4 w-4" />
              Team
            </button>
            <div>
              <p className="text-base font-semibold text-[#1F2937]">{selected.name}</p>
              <p className="text-xs text-[#667085]">
                {ROLE_LABELS[selected.role as keyof typeof ROLE_LABELS] ?? selected.role}
                {selected.managerName ? ` · Reports to ${selected.managerName}` : ''}
              </p>
            </div>
          </div>
          <div className="flex gap-6 text-sm">
            <div>
              <p className="text-xs text-[#667085]">Today</p>
              <p className="font-semibold text-[#8B2424]">{selected.today} ATRs</p>
            </div>
            <div>
              <p className="text-xs text-[#667085]">Last logged</p>
              <p className="font-semibold text-[#1F2937]">{fmtDateTime(selected.lastLoggedAt)}</p>
            </div>
          </div>
        </div>
        <AtrHistory userId={selected.userId} initialRange={range} reloadKey={reloadKey} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* FILTERS */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-[#E8E8EC] bg-white p-4 md:grid-cols-3 xl:grid-cols-5">
        <DateFilter value={range} onChange={setRange} />
        {canPickTeam ? (
          <select className={inputClass} value={teamOf} onChange={(e) => setTeamOf(e.target.value)} aria-label="Team">
            <option value="">All teams</option>
            {(data?.managers ?? []).map((m) => (
              <option key={m.userId} value={m.userId}>
                Team of {m.name}
              </option>
            ))}
          </select>
        ) : (
          <div className="hidden xl:block" />
        )}
        <input
          className={inputClass}
          placeholder="Find a person"
          value={personQuery}
          onChange={(e) => setPersonQuery(e.target.value)}
        />
      </div>

      {/* SUMMARY */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <SummaryCard label="ATRs logged" value={data ? totals.atrs : '—'} hint={rangeLabel(range)} accent />
        <SummaryCard label="Logged today" value={data ? totals.today : '—'} />
        <SummaryCard label="People" value={data ? rows.length : '—'} />
        <SummaryCard label="No ATR in period" value={data ? totals.idle : '—'} hint="People with 0 ATRs" />
      </div>

      {/* PEOPLE */}
      {loading && !data ? (
        <div className="rounded-xl border border-[#E8E8EC] p-10 text-center text-sm text-[#667085]">Loading team...</div>
      ) : error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-center text-sm text-red-700">{error}</div>
      ) : rows.length === 0 ? (
        <div className="rounded-xl border border-gray-200 bg-white px-6 py-14 text-center text-sm text-gray-500 shadow-sm">
          No one found. Team members appear here once their Reporting Manager is set on their employee profile.
        </div>
      ) : (
        <div className={`overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm ${loading ? 'opacity-60' : ''}`}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-sm">
              <thead>
                <tr className="border-b border-gray-200 bg-gray-50 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
                  <th className="px-4 py-3">Person</th>
                  <th className="px-4 py-3">Reporting manager</th>
                  <th className="px-4 py-3 text-right">ATRs ({rangeLabel(range)})</th>
                  <th className="px-4 py-3 text-right">Today</th>
                  <th className="px-4 py-3 text-right">Leads covered</th>
                  <th className="px-4 py-3">Last logged</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr
                    key={r.userId}
                    onClick={() => setSelected(r)}
                    className="cursor-pointer border-b border-gray-100 last:border-0 hover:bg-[#FDF2F2]"
                  >
                    <td className="px-4 py-3">
                      <p className="font-medium text-[#1F2937]">{r.name}</p>
                      <p className="text-xs text-gray-500">{ROLE_LABELS[r.role as keyof typeof ROLE_LABELS] ?? r.role}</p>
                    </td>
                    <td className="px-4 py-3 text-gray-600">{r.managerName || '—'}</td>
                    <td className="px-4 py-3 text-right">
                      <span
                        className={`inline-flex min-w-[2.25rem] justify-center rounded-full px-2.5 py-1 font-mono text-sm font-semibold ${
                          r.atrs ? 'bg-[#F9DADA] text-[#8B2424]' : 'bg-gray-100 text-gray-500'
                        }`}
                      >
                        {r.atrs}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-gray-700">{r.today}</td>
                    <td className="px-4 py-3 text-right font-mono text-gray-700">{r.leadsCovered}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-gray-600">{fmtDateTime(r.lastLoggedAt)}</td>
                    <td className="px-4 py-3 text-right text-xs font-semibold text-[#8B2424]">View history →</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

/* --------------------------------- page --------------------------------- */

/**
 * SALES ATR — "Log Follow-up / Action (ATR)" records saved on leads.
 *   Admin / General Manager: Team Performance (default) + My ATRs
 *   Sales Manager:           My ATRs (default) + Team Performance (own direct reports)
 *   Sales Executive:         My ATRs only
 * The server enforces all of this; the tabs only mirror it.
 */
export default function SalesAtrPage() {
  const { user } = useAuth();
  const role = user?.role ?? '';
  const isTopLevel = role === 'admin' || role === 'manager';
  const isDeptManager = role === 'sales_manager' || role === 'sales_team_lead' || role === 'ops_manager';

  const tabs: { id: Tab; label: string }[] = isTopLevel
    ? [
        { id: 'team', label: 'Team Performance' },
        { id: 'mine', label: 'My ATRs' },
      ]
    : isDeptManager
      ? [
          { id: 'mine', label: 'My ATRs' },
          { id: 'team', label: 'My Team' },
        ]
      : [{ id: 'mine', label: 'My ATRs' }];

  // Default follows the role (which may arrive after first render) until the user picks a tab
  const [chosenTab, setActiveTab] = useState<Tab | null>(null);
  const activeTab: Tab = chosenTab && tabs.some((t) => t.id === chosenTab) ? chosenTab : tabs[0].id;
  const [showLog, setShowLog] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  return (
    <div className="space-y-6 pb-8">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-white">Sales ATR</h1>
          <p className="mt-1 text-sm text-[#667085]">Follow-ups and actions logged on leads</p>
        </div>
        <Button
          variant="ghost"
          onClick={() => setShowLog(true)}
          className="!h-9 !px-3.5 inline-flex items-center gap-1.5 text-xs font-semibold bg-primary-100 text-primary border border-primary/25 hover:bg-[#F2CACA] shadow-2xs transition-colors"
        >
          <Plus className="w-3.5 h-3.5 shrink-0" />
          <span>Log Action</span>
        </Button>
      </div>

      {tabs.length > 1 && (
        <div className="flex gap-4 border-b border-border-subtle">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`h-11 px-4 text-sm font-medium border-b-2 transition-colors ${
                activeTab === t.id
                  ? 'border-primary text-primary'
                  : 'border-transparent text-text-secondary hover:text-text-primary'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}

      {activeTab === 'team' && (isTopLevel || isDeptManager) ? (
        <TeamPerformance canPickTeam={isTopLevel} reloadKey={reloadKey} />
      ) : user ? (
        <AtrHistory key={user.id} userId={user.id} initialRange={rangeOf('today')} reloadKey={reloadKey} />
      ) : null}

      <QuickLogActionModal open={showLog} onClose={() => setShowLog(false)} onSuccess={() => setReloadKey((k) => k + 1)} />
    </div>
  );
}
