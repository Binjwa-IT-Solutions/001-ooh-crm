"use client";

import {
  useEffect,
  useMemo,
  useState,
} from "react";

import { useSites } from "@/modules/sites/hooks/useSites";

import type {
  Site,
  MediaType,
  ATRStatus,
  AvailabilityStatus,
} from "@/modules/sites/types";

import SiteFilters, {
  rangeForPreset,
  toYMD,
  type DatePreset,
} from "./SiteFilters";
import SiteForm from "./SiteForm";
import SiteTable from "./SiteTable";
import { getAtrTeam } from "../api";
import { useAuth } from "@/shared/auth/auth-context";

const ITEMS_PER_PAGE = 25;

const PRESET_LABELS: Partial<Record<DatePreset, string>> = {
  today: "Today",
  yesterday: "Yesterday",
  last7: "Last 7 days",
  last30: "Last 30 days",
  thisMonth: "This month",
  lastMonth: "Last month",
};

export function SummaryCard({
  label,
  value,
  hint,
  accent,
}: {
  label: string;
  value: number | string;
  hint?: string;
  accent?: boolean;
}) {
  return (
    <div className={`rounded-xl border p-4 ${accent ? "border-[#8B2424]/30 bg-[#FDF2F2]" : "border-[#E8E8EC] bg-white"}`}>
      <p className="text-xs font-medium uppercase tracking-wide text-[#667085]">{label}</p>
      <p className={`mt-1 text-2xl font-semibold ${accent ? "text-[#8B2424]" : "text-[#1F2937]"}`}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-[#667085]">{hint}</p>}
    </div>
  );
}

/** Roles that could edit ATRs before the split — the only ones who still can edit those. */
const LEGACY_EDITOR_ROLES = ["admin", "manager", "ops", "ops_manager"];

/**
 * The Operation ATR list (filters, summary cards, table, add / edit form).
 *   creatorId set → only that person's ATRs ("My ATRs" or one person opened from Team Performance)
 *   creatorId unset → every ATR the server lets this user see ("All ATRs")
 */
export default function SitesPage({
  creatorId,
  initialPreset = "",
  initialFrom,
  initialTo,
  addRequest = 0,
  onAddHandled,
}: {
  creatorId?: string;
  initialPreset?: DatePreset;
  /** For a custom range (overrides the preset's dates). */
  initialFrom?: string;
  initialTo?: string;
  /** Bumped by the page header's "+ Add Operation ATR" button to open the form here. */
  addRequest?: number;
  onAddHandled?: () => void;
} = {}) {
  const { hasPermission, user } = useAuth();
  const role = user?.role ?? "";
  const canManage = hasPermission("sites.manage");

  /* One list, newest first. Older ATRs (no creator recorded) sit in it like any
     other; new ones always carry their creator. The server limits rows to
     own / direct reports / all. */

  const {
    sites: allSites,
    loading,
    error,
    addSite,
    editSite,
  } = useSites();

  const sites = useMemo(
    () => (creatorId ? allSites.filter((s) => s.createdBy === creatorId) : allSites),
    [allSites, creatorId]
  );

  /* =========================
     FILTER STATES
     ========================= */

  const [search, setSearch] = useState("");
  const [state, setState] = useState("");
  const [city, setCity] = useState("");
  const [vendorName, setVendorName] =
    useState("");

  const [mediaType, setMediaType] =
    useState<MediaType | "">("");

  const [availability, setAvailability] =
    useState<AvailabilityStatus | "">("");

  const [status, setStatus] =
    useState<ATRStatus | "">("");

  /* Created-date filter: a preset fills From / To; editing them switches to "Custom range". */
  const [datePreset, setDatePreset] =
    useState<DatePreset>(initialPreset);
  const [dateFrom, setDateFrom] = useState(() => initialFrom ?? rangeForPreset(initialPreset).from);
  const [dateTo, setDateTo] = useState(() => initialTo ?? rangeForPreset(initialPreset).to);

  const handleDatePreset = (preset: DatePreset) => {
    setDatePreset(preset);
    if (preset !== "custom") {
      const range = rangeForPreset(preset);
      setDateFrom(range.from);
      setDateTo(range.to);
    }
  };

  /* =========================
     FORM
     ========================= */

  const [showForm, setShowForm] =
    useState(false);

  const [selectedSite, setSelectedSite] =
    useState<Site | null>(null);

  const [currentPage, setCurrentPage] =
    useState(1);

  useEffect(() => {
    if (addRequest > 0 && canManage) {
      setSelectedSite(null);
      setShowForm(true);
      onAddHandled?.();
    }
  }, [addRequest, canManage, onAddHandled]);

  const tabSites = sites;

  // Older ATRs (no team recorded) stay editable only by those who could edit them before;
  // the few Sales-filed ones from before Sales moved to leads are read-only here.
  const canEditSite = (site: Site) =>
    canManage &&
    (site.atrTeam === "operations" || (!site.atrTeam && LEGACY_EDITOR_ROLES.includes(role)));

  /* =========================
     STATE OPTIONS
     ========================= */

  const stateOptions = useMemo(() => {
    const values = sites
      .map((site) =>
        site.state?.trim()
      )
      .filter(
        (value): value is string =>
          Boolean(value)
      );

    return Array.from(
      new Set(values)
    ).sort((a, b) =>
      a.localeCompare(b)
    );
  }, [sites]);

  /* =========================
     CITY OPTIONS
     ========================= */

  const cityOptions = useMemo(() => {
    const values = sites
      .filter(
        (site) =>
          !state ||
          site.state?.trim() === state
      )
      .map((site) =>
        site.city?.trim()
      )
      .filter(
        (value): value is string =>
          Boolean(value)
      );

    return Array.from(
      new Set(values)
    ).sort((a, b) =>
      a.localeCompare(b)
    );
  }, [sites, state]);

  /* =========================
     VENDOR OPTIONS
     ========================= */

  const vendorOptions = useMemo(() => {
    const values = sites
      .map((site) =>
        site.vendorName?.trim()
      )
      .filter(
        (value): value is string =>
          Boolean(value)
      );

    return Array.from(
      new Set(values)
    ).sort((a, b) =>
      a.localeCompare(b)
    );
  }, [sites]);

  /* =========================
     FILTERED SITES
     ========================= */

  const filteredSites = useMemo(() => {
    const query = search
      .trim()
      .toLowerCase();

    return tabSites.filter((site) => {
      const matchesSearch =
        !query ||
        [
          site.clientName,
          site.salesPersonName,
          site.salesPersonContact,
          site.vendorContact,
          site.state,
          site.city,
          site.location,
          site.vendorName,
          site.mediaType,
          site.atrNo,
          site.status,
          site.availability,
        ].some((value) =>
          String(value ?? "")
            .toLowerCase()
            .includes(query)
        );

      const matchesState =
        !state ||
        site.state?.trim() === state;

      const matchesCity =
        !city ||
        site.city?.trim() === city;

      const matchesVendor =
        !vendorName ||
        site.vendorName
          ?.toLowerCase()
          .includes(
            vendorName.toLowerCase()
          );

      const matchesMediaType =
        !mediaType ||
        site.mediaType === mediaType;

      const matchesStatus =
        !status ||
        site.status === status;

      const matchesAvailability =
        !availability ||
        site.availability === availability;

      // Created date, inclusive From / To (local calendar days)
      const createdDay = site.createdAt
        ? toYMD(new Date(site.createdAt))
        : "";
      const matchesDate =
        (!dateFrom || (createdDay !== "" && createdDay >= dateFrom)) &&
        (!dateTo || (createdDay !== "" && createdDay <= dateTo));

      return (
        matchesDate &&
        matchesSearch &&
        matchesState &&
        matchesCity &&
        matchesVendor &&
        matchesMediaType &&
        matchesStatus &&
        matchesAvailability
      );
    });
  }, [
    tabSites,
    search,
    state,
    city,
    vendorName,
    mediaType,
    status,
    availability,
    dateFrom,
    dateTo,
  ]);

  /* =========================
     PAGINATION
     ========================= */

  const totalPages = Math.max(
    1,
    Math.ceil(
      filteredSites.length /
        ITEMS_PER_PAGE
    )
  );

  const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
  const endIndex = Math.min(startIndex + ITEMS_PER_PAGE, filteredSites.length);

  const visibleSites = useMemo(() => {
    return filteredSites.slice(
      startIndex,
      startIndex + ITEMS_PER_PAGE
    );
  }, [
    filteredSites,
    startIndex,
  ]);

  /* =========================
     RESET PAGE
     ========================= */

  useEffect(() => {
    setCurrentPage(1);
  }, [
    search,
    state,
    city,
    vendorName,
    mediaType,
    status,
    availability,
    dateFrom,
    dateTo,
  ]);

  /* =========================
     VALID CITY
     ========================= */

  useEffect(() => {
    if (
      city &&
      !cityOptions.includes(city)
    ) {
      setCity("");
    }
  }, [city, cityOptions]);

  /* =========================
     KEEP PAGE VALID
     ========================= */

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [
    currentPage,
    totalPages,
  ]);

  /* =========================
     FORM SUBMIT
     ========================= */

  const handleSubmit = async (
    data: Parameters<
      typeof addSite
    >[0]
  ) => {
    if (selectedSite) {
      await editSite(
        selectedSite._id,
        data
      );
    } else {
      // New ATRs land in the tab they were added from (the server enforces
      // Sales / Operations for those roles; Admin / GM choose by tab)
      await addSite({
        ...data,
        atrTeam: "operations",
      });
    }

    setShowForm(false);
    setSelectedSite(null);
  };



  /* =========================
     CLEAR FILTERS
     ========================= */

  const clearFilters = () => {
    setSearch("");
    setState("");
    setCity("");
    setVendorName("");
    setMediaType("");
    setStatus("");
    setAvailability("");
    setDatePreset("");
    setDateFrom("");
    setDateTo("");
  };

  const hasFilters =
    Boolean(dateFrom) ||
    Boolean(dateTo) ||
    Boolean(search) ||
    Boolean(state) ||
    Boolean(city) ||
    Boolean(vendorName) ||
    Boolean(mediaType) ||
    Boolean(status) ||
    Boolean(availability);

  const summary = useMemo(
    () => ({
      qty: filteredSites.reduce((n, s) => n + (Number(s.quantity) || 0), 0),
      found: filteredSites.filter((s) => s.vendorSearchRequired).length,
      available: filteredSites.filter((s) => s.availability === "Available").length,
      booked: filteredSites.filter((s) => s.availability === "Booked").length,
    }),
    [filteredSites]
  );

  const periodLabel =
    datePreset && datePreset !== "custom"
      ? PRESET_LABELS[datePreset] ?? ""
      : dateFrom || dateTo
        ? `${dateFrom || "…"} → ${dateTo || "…"}`
        : "All dates";

  // Vendors this person created in the period (server-side count)
  const [vendorsCreated, setVendorsCreated] = useState<number | null>(null);
  useEffect(() => {
    if (!creatorId) return;
    let alive = true;
    getAtrTeam({ from: dateFrom, to: dateTo })
      .then((res) => {
        if (alive) setVendorsCreated(res.rows.find((r) => r.userId === creatorId)?.vendors ?? 0);
      })
      .catch(() => alive && setVendorsCreated(null));
    return () => {
      alive = false;
    };
  }, [creatorId, dateFrom, dateTo]);

  return (
    <div className="space-y-5">

      {/* FILTERS */}

      <section className="rounded-xl border border-[#E8E8EC] bg-white">

        <div className="border-b border-[#E8E8EC] px-5 py-4">
          <h2 className="text-sm font-semibold text-[#1F2937]">
            ATR Filters
          </h2>

          <p className="mt-1 text-xs text-[#667085]">
            Filter by created date, state, city, vendor,
            type, availability and status
          </p>
        </div>

        <div className="p-4">
          <SiteFilters
            datePreset={datePreset}
            dateFrom={dateFrom}
            dateTo={dateTo}
            onDatePresetChange={handleDatePreset}
            onDateFromChange={(v) => {
              setDateFrom(v);
              setDatePreset(v || dateTo ? "custom" : "");
            }}
            onDateToChange={(v) => {
              setDateTo(v);
              setDatePreset(v || dateFrom ? "custom" : "");
            }}
            search={search}
            state={state}
            city={city}
            vendorName={vendorName}
            mediaType={mediaType}
            availability={availability}
            status={status}
            stateOptions={stateOptions}
            cityOptions={cityOptions}
            vendorOptions={vendorOptions}
            onSearchChange={setSearch}
            onStateChange={setState}
            onCityChange={setCity}
            onVendorChange={setVendorName}
            onMediaTypeChange={
              setMediaType
            }
            onAvailabilityChange={
              setAvailability
            }
            onStatusChange={setStatus}
          />

          {hasFilters && (
            <div className="mt-3 flex justify-end">
              <button
                type="button"
                onClick={clearFilters}
                className="text-sm font-medium text-[#8B2424] hover:underline"
              >
                Clear Filters
              </button>
            </div>
          )}
        </div>
      </section>

      {/* SUMMARY — follows the filters */}

      <div className={`grid grid-cols-2 gap-3 md:grid-cols-3 ${creatorId ? "xl:grid-cols-6" : "xl:grid-cols-5"}`}>
        <SummaryCard label="ATRs" value={filteredSites.length} hint={periodLabel} accent />
        <SummaryCard label="Sites (qty)" value={summary.qty} />
        <SummaryCard label="Vendors found" value={summary.found} hint="Had to find the vendor" />
        <SummaryCard label="Available" value={summary.available} />
        <SummaryCard label="Booked" value={summary.booked} />
        {creatorId && (
          <SummaryCard label="Vendors created" value={vendorsCreated ?? "—"} hint={periodLabel} />
        )}
      </div>

      {/* TABLE */}

      <section className="rounded-xl border border-[#E8E8EC] bg-white">

        <div className="border-b border-[#E8E8EC] px-5 py-4">
          <h2 className="text-sm font-semibold text-[#1F2937]">
            Operation ATRs
          </h2>

          <p className="mt-1 text-xs text-[#667085]">
            {filteredSites.length} ATR
            {filteredSites.length === 1
              ? ""
              : "s"} found
          </p>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-[#667085]">
            Loading ATR plans...
          </div>
        ) : error ? (
          <div className="p-8 text-center text-sm text-red-600">
            {error}
          </div>
        ) : (
          <>
            <SiteTable
              sites={visibleSites}
              canManage={canManage}
              canEditSite={canEditSite}
              onEdit={(site) => {
                setSelectedSite(site);
                setShowForm(true);
              }}
            />

            {/* PAGINATION */}

            {filteredSites.length > 0 && (
              <div className="flex flex-col items-center justify-between gap-4 border-t border-[#E8E8EC] bg-white px-5 py-4 sm:flex-row">
                <p className="text-sm text-[#667085]">
                  Showing{" "}
                  <span className="font-semibold text-[#1F2937]">
                    {filteredSites.length === 0 ? 0 : startIndex + 1}
                  </span>{" "}
                  to{" "}
                  <span className="font-semibold text-[#1F2937]">
                    {endIndex}
                  </span>{" "}
                  of{" "}
                  <span className="font-semibold text-[#1F2937]">
                    {filteredSites.length}
                  </span>{" "}
                  ATR sites
                </p>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={currentPage <= 1}
                    onClick={() =>
                      setCurrentPage((page) => Math.max(1, page - 1))
                    }
                    className="flex items-center gap-1 rounded-lg border border-[#E8E8EC] bg-white px-3 py-1.5 text-sm font-medium text-[#1F2937] transition hover:border-[#8B2424] hover:bg-[#F9DADA] hover:text-[#8B2424] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-[#E8E8EC] disabled:hover:bg-white disabled:hover:text-[#1F2937]"
                  >
                    <span>‹</span>
                    <span>Previous</span>
                  </button>

                  <div className="flex items-center gap-1">
                    {Array.from({ length: Math.max(1, totalPages) }, (_, idx) => idx + 1)
                      .filter((page) => {
                        if (page === 1 || page === totalPages) return true;
                        if (Math.abs(page - currentPage) <= 1) return true;
                        return false;
                      })
                      .reduce<(number | string)[]>((acc, page, idx, arr) => {
                        if (idx > 0 && page - (arr[idx - 1] as number) > 1) {
                          acc.push("...");
                        }
                        acc.push(page);
                        return acc;
                      }, [])
                      .map((item, idx) => {
                        if (item === "...") {
                          return (
                            <span key={`dots-${idx}`} className="px-1 text-xs text-gray-400">
                              …
                            </span>
                          );
                        }
                        const pageNum = item as number;
                        const isActive = pageNum === currentPage;
                        return (
                          <button
                            key={pageNum}
                            type="button"
                            onClick={() => setCurrentPage(pageNum)}
                            className={`h-8 min-w-[32px] rounded-lg px-2 text-xs font-semibold transition ${
                              isActive
                                ? "bg-[#8B2424] text-white shadow-sm"
                                : "border border-[#E8E8EC] bg-white text-[#1F2937] hover:border-[#8B2424] hover:bg-[#F9DADA] hover:text-[#8B2424]"
                            }`}
                          >
                            {pageNum}
                          </button>
                        );
                      })}
                  </div>

                  <button
                    type="button"
                    disabled={currentPage >= totalPages}
                    onClick={() =>
                      setCurrentPage((page) => Math.min(totalPages, page + 1))
                    }
                    className="flex items-center gap-1 rounded-lg border border-[#E8E8EC] bg-white px-3 py-1.5 text-sm font-medium text-[#1F2937] transition hover:border-[#8B2424] hover:bg-[#F9DADA] hover:text-[#8B2424] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-[#E8E8EC] disabled:hover:bg-white disabled:hover:text-[#1F2937]"
                  >
                    <span>Next</span>
                    <span>›</span>
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </section>

      {/* FORM */}

      {showForm && (
        <SiteForm
          site={selectedSite}
          onClose={() => {
            setShowForm(false);
            setSelectedSite(null);
          }}
          onSuccess={() => {
            setShowForm(false);
            setSelectedSite(null);
          }}
          onSubmit={handleSubmit}
        />
      )}
    </div>
  );
}
