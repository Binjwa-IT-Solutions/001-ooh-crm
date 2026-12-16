"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft } from "lucide-react";

import { useAuth } from "@/shared/auth/auth-context";
import { ROLE_LABELS } from "@/modules/users/types";
import { getAtrTeam, type AtrTeamResponse, type AtrTeamRow } from "../api";
import { rangeForPreset, type DatePreset } from "./SiteFilters";
import SitesPage, { SummaryCard } from "./SitesPage";
import PowAtrSection from "./PowAtrSection";

/* ------------------------------------------------------------------ */
/* OPERATION ATR — same flow as Sales ATR:                             */
/*   Admin / GM:          Team Performance (default) · All ATRs · My ATRs */
/*   Operations Manager:  My ATRs (default) · My Team                  */
/*   Operations Executive: My ATRs only                                */
/*   Finance / others with view access: All ATRs (read-only)           */
/* The server scopes every list (own / direct reports / all).          */
/* ------------------------------------------------------------------ */

type Tab = "team" | "all" | "mine";

/** The two kinds of ATR the Operations team fills. */
type AtrType = "availability" | "pow";

const DATE_PRESETS: { value: DatePreset; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "yesterday", label: "Yesterday" },
  { value: "last7", label: "Last 7 days" },
  { value: "last30", label: "Last 30 days" },
  { value: "thisMonth", label: "This month" },
  { value: "lastMonth", label: "Last month" },
  { value: "", label: "All dates" },
  { value: "custom", label: "Custom range" },
];

const inputClass =
  "h-10 w-full rounded-lg border border-[#E8E8EC] bg-white px-3 text-sm text-[#1F2937] focus:border-[#8B2424] focus:outline-none";

interface DateRange {
  preset: DatePreset;
  from: string;
  to: string;
}

const rangeOf = (preset: DatePreset): DateRange => ({ preset, ...rangeForPreset(preset) });

function rangeLabel(r: DateRange) {
  const found = DATE_PRESETS.find((p) => p.value === r.preset && p.value !== "custom");
  if (found) return found.label;
  if (r.from || r.to) return `${r.from || "…"} → ${r.to || "…"}`;
  return "All dates";
}

function fmtDateTime(value: string | null) {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? "—"
    : d.toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

/* --------------------------- Team Performance --------------------------- */

function TeamPerformance({ canPickTeam }: { canPickTeam: boolean }) {
  const [range, setRange] = useState<DateRange>(() => rangeOf("today"));
  const [teamOf, setTeamOf] = useState("");
  const [personQuery, setPersonQuery] = useState("");
  const [selected, setSelected] = useState<AtrTeamRow | null>(null);

  const [data, setData] = useState<AtrTeamResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError("");
    getAtrTeam({ from: range.from, to: range.to, teamOf })
      .then((res) => alive && setData(res))
      .catch((err) => alive && setError(err instanceof Error ? err.message : "Could not load team performance"))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [range.from, range.to, teamOf]);

  const rows = useMemo(() => {
    const q = personQuery.trim().toLowerCase();
    return (data?.rows ?? []).filter((r) => !q || r.name.toLowerCase().includes(q));
  }, [data, personQuery]);

  const totals = useMemo(
    () => ({
      atrs: rows.reduce((n, r) => n + r.atrs, 0),
      vendors: rows.reduce((n, r) => n + r.vendors, 0),
      todayAtrs: rows.reduce((n, r) => n + r.todayAtrs, 0),
      idle: rows.filter((r) => r.atrs === 0 && r.vendors === 0).length,
    }),
    [rows]
  );

  /* One person opened: their ATR history, starting on the same dates */
  if (selected) {
    return (
      <div className="space-y-5">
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
                {selected.managerName ? ` · Reports to ${selected.managerName}` : ""}
              </p>
            </div>
          </div>
          <div className="flex gap-6 text-sm">
            <div>
              <p className="text-xs text-[#667085]">Today</p>
              <p className="font-semibold text-[#8B2424]">
                {selected.todayAtrs} ATRs · {selected.todayVendors} vendors
              </p>
            </div>
            <div>
              <p className="text-xs text-[#667085]">Last ATR</p>
              <p className="font-semibold text-[#1F2937]">{fmtDateTime(selected.lastAtrAt)}</p>
            </div>
          </div>
        </div>
        <SitesPage
          key={selected.userId}
          creatorId={selected.userId}
          initialPreset={range.preset}
          initialFrom={range.from}
          initialTo={range.to}
        />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* FILTERS */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-[#E8E8EC] bg-white p-4 md:grid-cols-3 xl:grid-cols-5">
        <select
          className={inputClass}
          value={range.preset}
          onChange={(e) => setRange(rangeOf(e.target.value as DatePreset))}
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
          value={range.from}
          max={range.to || undefined}
          onChange={(e) => setRange({ ...range, preset: "custom", from: e.target.value })}
          aria-label="From date"
        />
        <input
          type="date"
          className={inputClass}
          value={range.to}
          min={range.from || undefined}
          onChange={(e) => setRange({ ...range, preset: "custom", to: e.target.value })}
          aria-label="To date"
        />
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
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <SummaryCard label="ATRs filled" value={data ? totals.atrs : "—"} hint={rangeLabel(range)} accent />
        <SummaryCard label="Vendors created" value={data ? totals.vendors : "—"} hint={rangeLabel(range)} />
        <SummaryCard label="ATRs today" value={data ? totals.todayAtrs : "—"} />
        <SummaryCard label="People" value={data ? rows.length : "—"} />
        <SummaryCard label="Nothing in period" value={data ? totals.idle : "—"} hint="0 ATRs and 0 vendors" />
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
        <div className={`overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm ${loading ? "opacity-60" : ""}`}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse text-sm">
              <thead>
                <tr className="border-b border-gray-200 bg-gray-50 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
                  <th className="px-4 py-3">Person</th>
                  <th className="px-4 py-3">Reporting manager</th>
                  <th className="px-4 py-3 text-right">ATRs ({rangeLabel(range)})</th>
                  <th className="px-4 py-3 text-right">Vendors</th>
                  <th className="px-4 py-3 text-right">Today</th>
                  <th className="px-4 py-3">Last ATR</th>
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
                    <td className="px-4 py-3 text-gray-600">{r.managerName || "—"}</td>
                    <td className="px-4 py-3 text-right">
                      <span
                        className={`inline-flex min-w-[2.25rem] justify-center rounded-full px-2.5 py-1 font-mono text-sm font-semibold ${
                          r.atrs ? "bg-[#F9DADA] text-[#8B2424]" : "bg-gray-100 text-gray-500"
                        }`}
                      >
                        {r.atrs}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-gray-700">{r.vendors}</td>
                    <td className="px-4 py-3 text-right font-mono text-gray-700">
                      {r.todayAtrs}
                      {r.todayVendors ? <span className="text-xs text-gray-400"> · {r.todayVendors}v</span> : null}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-gray-600">{fmtDateTime(r.lastAtrAt)}</td>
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

export default function OperationAtrPage() {
  const { user, hasPermission } = useAuth();
  const role = user?.role ?? "";
  const isTopLevel = role === "admin" || role === "manager";
  const isOpsSide = role === "ops" || role === "ops_manager";
  const canSeeTeam = hasPermission("sites.performance");

  const tabs: { id: Tab; label: string }[] = isTopLevel
    ? [
        { id: "team", label: "Team Performance" },
        { id: "all", label: "All ATRs" },
        { id: "mine", label: "My ATRs" },
      ]
    : isOpsSide
      ? [{ id: "mine" as Tab, label: "My ATRs" }, ...(canSeeTeam ? [{ id: "team" as Tab, label: "My Team" }] : [])]
      : [{ id: "all", label: "All ATRs" }];

  // Default follows the role (which may arrive after first render) until a tab is picked
  const [chosenTab, setActiveTab] = useState<Tab | null>(null);
  const [atrType, setAtrType] = useState<AtrType>("availability");
  const isPow = atrType === "pow";
  const activeTab: Tab = chosenTab && tabs.some((t) => t.id === chosenTab) ? chosenTab : tabs[0].id;

  // "+ Add Operation ATR" opens the form in My ATRs (or All ATRs when there is no My ATRs tab)
  const canManage = hasPermission("sites.manage");
  const [addRequest, setAddRequest] = useState(0);
  const openAddForm = () => {
    if (activeTab === "team" && !isPow) setActiveTab(tabs.some((t) => t.id === "mine") ? "mine" : "all");
    setAddRequest((n) => n + 1);
  };
  const clearAddRequest = useCallback(() => setAddRequest(0), []);

  return (
    <div className="space-y-6 pb-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-white">Operation ATR</h1>
          <p className="mt-1 text-sm text-[#667085]">
            {isPow
              ? "Proof of Work ATRs filled by the Operations team"
              : "Media availability ATRs filled by the Operations team"}
          </p>
        </div>
        {canManage ? (
          <button
            type="button"
            onClick={openAddForm}
            className="rounded-lg bg-[#8B2424] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#741D1D]"
          >
            {isPow ? "+ Add POW ATR" : "+ Add Operation ATR"}
          </button>
        ) : (
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold">
            <span className="w-2 h-2 rounded-full bg-amber-500" />
            Read-Only Access
          </span>
        )}
      </div>

      {/* ATR type: media availability (the usual one) or Proof of Work */}
      <div className="inline-flex rounded-lg border border-[#E8E8EC] bg-[#F9FAFB] p-1">
        {(
          [
            { id: "availability", label: "Operation ATR" },
            { id: "pow", label: "Proof of Work ATR" },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => {
              setAtrType(t.id);
              setAddRequest(0);
            }}
            className={`rounded-md px-4 py-1.5 text-sm font-semibold transition ${
              atrType === t.id ? "bg-white text-[#8B2424] shadow-sm" : "text-[#667085] hover:text-[#1F2937]"
            }`}
          >
            {t.label}
          </button>
        ))}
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
                  ? "border-primary text-primary"
                  : "border-transparent text-text-secondary hover:text-text-primary"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}

      {isPow ? (
        // My ATRs = own; My Team / All ATRs = everything the server lets this viewer see.
        <PowAtrSection
          key={`pow-${activeTab}`}
          creatorId={activeTab === "mine" && user ? user.id : undefined}
          initialPreset={activeTab === "mine" ? "today" : ""}
          addRequest={addRequest}
          onAddHandled={clearAddRequest}
        />
      ) : activeTab === "team" && canSeeTeam ? (
        <TeamPerformance canPickTeam={isTopLevel} />
      ) : activeTab === "mine" && user ? (
        <SitesPage key={`mine-${user.id}`} creatorId={user.id} initialPreset="today" addRequest={addRequest} onAddHandled={clearAddRequest} />
      ) : (
        <SitesPage key="all" addRequest={addRequest} onAddHandled={clearAddRequest} />
      )}
    </div>
  );
}
