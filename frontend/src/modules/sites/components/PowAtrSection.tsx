"use client";

import { useEffect, useMemo, useState } from "react";

import { Modal } from "@/shared/ui";
import { SearchSelect } from "@/shared/ui/search-select";
import { INDIAN_STATES, citiesOfState } from "@/shared/india-locations";
import { useAuth } from "@/shared/auth/auth-context";
import { getSalesPeople } from "../api";
import { createPowAtr, listPowAtrs, updatePowAtr, type PowAtr, type PowAtrInput } from "../pow-api";
import { rangeForPreset, type DatePreset } from "./SiteFilters";
import { SummaryCard } from "./SitesPage";

/* ------------------------------------------------------------------ */
/* PROOF OF WORK ATRs — the second ATR type on the Operation ATR page.  */
/* Which client the POW was for, the city it relates to and the sales   */
/* person behind it. Every field is optional.                           */
/* ------------------------------------------------------------------ */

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

function fmtDateTime(value: string) {
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? "—"
    : d.toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

const EDITOR_ROLES = ["admin", "manager"];

export default function PowAtrSection({
  creatorId,
  initialPreset = "today",
  addRequest = 0,
  onAddHandled,
}: {
  /** Only this person's POW ATRs (My ATRs); omitted = everything the viewer may see. */
  creatorId?: string;
  initialPreset?: DatePreset;
  /** Bumped by the page's "+ Add POW ATR" button. */
  addRequest?: number;
  onAddHandled?: () => void;
}) {
  const { user, hasPermission } = useAuth();
  const canManage = hasPermission("sites.manage");

  const [preset, setPreset] = useState<DatePreset>(initialPreset);
  const [range, setRange] = useState(() => rangeForPreset(initialPreset));
  const [search, setSearch] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const [rows, setRows] = useState<PowAtr[]>([]);
  const [error, setError] = useState("");
  const wantedKey = JSON.stringify([creatorId, range.from, range.to, search.trim(), reloadKey]);
  const [loadedKey, setLoadedKey] = useState("");
  const loading = loadedKey !== wantedKey;

  useEffect(() => {
    let alive = true;
    const handle = setTimeout(() => {
      listPowAtrs({ creatorId, from: range.from, to: range.to, search })
        .then((data) => {
          if (!alive) return;
          setRows(data);
          setError("");
        })
        .catch((err) => alive && setError(err instanceof Error ? err.message : "Could not load POW ATRs"))
        .finally(() => alive && setLoadedKey(wantedKey));
    }, 250);
    return () => {
      alive = false;
      clearTimeout(handle);
    };
    // wantedKey covers every input
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantedKey]);

  // Form: null = closed; "new" = add; a row = edit
  const [editing, setEditing] = useState<PowAtr | "new" | null>(null);

  useEffect(() => {
    if (!addRequest || !canManage) return;
    // Opening the form answers the page button's request.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setEditing("new");
    onAddHandled?.();
  }, [addRequest, canManage, onAddHandled]);

  const canEdit = (row: PowAtr) =>
    canManage && (EDITOR_ROLES.includes(user?.role ?? "") || (!!row.createdBy && row.createdBy === user?.id));

  const summary = useMemo(
    () => ({
      total: rows.length,
      clients: new Set(rows.map((r) => r.clientName.trim().toLowerCase()).filter(Boolean)).size,
      cities: new Set(rows.map((r) => r.city.trim().toLowerCase()).filter(Boolean)).size,
    }),
    [rows],
  );

  return (
    <div className="space-y-5">
      {/* FILTERS */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-[#E8E8EC] bg-white p-4 md:grid-cols-2 xl:grid-cols-4">
        <input
          className={inputClass}
          placeholder="Search POW no., client, city, sales person..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select
          className={inputClass}
          value={preset}
          onChange={(e) => {
            const next = e.target.value as DatePreset;
            setPreset(next);
            if (next !== "custom") setRange(rangeForPreset(next));
          }}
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
          onChange={(e) => {
            setPreset("custom");
            setRange((r) => ({ ...r, from: e.target.value }));
          }}
          aria-label="From date"
        />
        <input
          type="date"
          className={inputClass}
          value={range.to}
          min={range.from || undefined}
          onChange={(e) => {
            setPreset("custom");
            setRange((r) => ({ ...r, to: e.target.value }));
          }}
          aria-label="To date"
        />
      </div>

      {/* SUMMARY */}
      <div className="grid grid-cols-3 gap-3">
        <SummaryCard label="POW ATRs" value={loading && !rows.length ? "—" : summary.total} accent />
        <SummaryCard label="Clients" value={loading && !rows.length ? "—" : summary.clients} />
        <SummaryCard label="Cities" value={loading && !rows.length ? "—" : summary.cities} />
      </div>

      {/* LIST */}
      {error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-center text-sm text-red-700">{error}</div>
      ) : loading && !rows.length ? (
        <div className="rounded-xl border border-[#E8E8EC] p-10 text-center text-sm text-[#667085]">Loading POW ATRs...</div>
      ) : rows.length === 0 ? (
        <div className="rounded-xl border border-gray-200 bg-white px-6 py-14 text-center text-sm text-gray-500 shadow-sm">
          No Proof of Work ATRs in this period.
          {canManage && (
            <>
              {" "}
              <button
                type="button"
                onClick={() => setEditing("new")}
                className="font-semibold text-[#8B2424] hover:underline"
              >
                Add one
              </button>
            </>
          )}
        </div>
      ) : (
        <div className={`overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm ${loading ? "opacity-60" : ""}`}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] border-collapse text-sm">
              <thead>
                <tr className="border-b border-gray-200 bg-gray-50 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
                  <th className="px-4 py-3">POW No.</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Client</th>
                  <th className="px-4 py-3">City / State</th>
                  <th className="px-4 py-3">Sales Person</th>
                  <th className="px-4 py-3">Remarks</th>
                  <th className="px-4 py-3">Filled by</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r._id} className="border-b border-gray-100 align-top last:border-0 hover:bg-[#FDF2F2]">
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-semibold text-[#8B2424]">{r.powNo}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-gray-600">{fmtDateTime(r.createdAt)}</td>
                    <td className="px-4 py-3 font-medium text-[#1F2937]">{r.clientName || "—"}</td>
                    <td className="px-4 py-3 text-gray-700">
                      {r.city || r.state ? (
                        <>
                          <p>{r.city || "—"}</p>
                          {r.state && <p className="text-xs text-gray-500">{r.state}</p>}
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-4 py-3 text-gray-700">{r.salesPersonName || "—"}</td>
                    <td className="max-w-[260px] whitespace-pre-line px-4 py-3 text-xs text-gray-600">{r.remarks || "—"}</td>
                    <td className="px-4 py-3 text-xs text-gray-600">{r.createdByName || "—"}</td>
                    <td className="px-4 py-3 text-right">
                      {canEdit(r) && (
                        <button
                          type="button"
                          onClick={() => setEditing(r)}
                          className="text-xs font-semibold text-[#8B2424] hover:underline"
                        >
                          Edit
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {editing && (
        <PowAtrForm
          row={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            setReloadKey((k) => k + 1);
          }}
        />
      )}
    </div>
  );
}

/* ------------------------------- form ------------------------------- */

function PowAtrForm({
  row,
  onClose,
  onSaved,
}: {
  row: PowAtr | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState<Required<PowAtrInput>>({
    clientName: row?.clientName ?? "",
    state: row?.state ?? "",
    city: row?.city ?? "",
    salesPersonName: row?.salesPersonName ?? "",
    remarks: row?.remarks ?? "",
  });
  const [salesPeople, setSalesPeople] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    getSalesPeople()
      .then((people) => alive && setSalesPeople(people.map((p) => p.fullName)))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const set = (field: keyof PowAtrInput, value: string) => setForm((f) => ({ ...f, [field]: value }));
  const cityOptions = useMemo(() => citiesOfState(form.state), [form.state]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      const payload: PowAtrInput = {
        clientName: form.clientName.trim(),
        state: form.state.trim(),
        city: form.city.trim(),
        salesPersonName: form.salesPersonName.trim(),
        remarks: form.remarks.trim(),
      };
      if (row) await updatePowAtr(row._id, payload);
      else await createPowAtr(payload);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the POW ATR");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={row ? `Edit ${row.powNo}` : "Add Proof of Work ATR"} className="max-w-2xl">
      <form onSubmit={submit} className="space-y-4">
        <p className="text-xs text-[#667085]">All fields are optional — fill what you know.</p>

        {error && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="block sm:col-span-2">
            <span className="mb-1.5 block text-xs font-medium text-[#344054]">Client Name</span>
            <input
              className={inputClass}
              value={form.clientName}
              onChange={(e) => set("clientName", e.target.value)}
              placeholder="Which client this proof of work is for"
            />
          </label>

          <div>
            <span className="mb-1.5 block text-xs font-medium text-[#344054]">State</span>
            <SearchSelect
              value={form.state}
              options={INDIAN_STATES}
              placeholder="Search state"
              className={inputClass}
              onChange={(next) =>
                setForm((f) => ({
                  ...f,
                  state: next,
                  // A city of another state no longer fits.
                  city:
                    f.city && !citiesOfState(next).some((c) => c.toLowerCase() === f.city.toLowerCase())
                      ? ""
                      : f.city,
                }))
              }
            />
          </div>

          <div>
            <span className="mb-1.5 block text-xs font-medium text-[#344054]">City</span>
            <SearchSelect
              value={form.city}
              options={cityOptions}
              allowCustom
              placeholder={form.state ? `Search cities in ${form.state}` : "Type a city"}
              emptyText="Not listed — type the city name to use it"
              className={inputClass}
              onChange={(value) => set("city", value)}
            />
          </div>

          <div className="sm:col-span-2">
            <span className="mb-1.5 block text-xs font-medium text-[#344054]">Sales Person</span>
            <SearchSelect
              value={form.salesPersonName}
              options={salesPeople}
              allowCustom
              placeholder="Search sales person"
              emptyText="No match — type the name to use it"
              className={inputClass}
              onChange={(value) => set("salesPersonName", value)}
            />
            <p className="mt-1 text-xs text-[#98A2B3]">The sales person this proof of work relates to</p>
          </div>

          <label className="block sm:col-span-2">
            <span className="mb-1.5 block text-xs font-medium text-[#344054]">Remarks</span>
            <textarea
              rows={3}
              className="w-full rounded-lg border border-[#E8E8EC] bg-white px-3 py-2 text-sm text-[#1F2937] focus:border-[#8B2424] focus:outline-none"
              value={form.remarks}
              onChange={(e) => set("remarks", e.target.value)}
              placeholder="Anything else about this proof of work"
            />
          </label>
        </div>

        <div className="flex justify-end gap-3 border-t border-gray-100 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:border-[#8B2424] hover:text-[#8B2424]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-[#8B2424] px-5 py-2 text-sm font-semibold text-white hover:bg-[#741D1D] disabled:opacity-60"
          >
            {saving ? "Saving..." : row ? "Update POW ATR" : "Save POW ATR"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
