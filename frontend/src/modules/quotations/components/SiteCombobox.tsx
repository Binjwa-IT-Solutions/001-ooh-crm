"use client";

import React, { useId, useMemo, useState } from "react";
import { ChevronDown, Check, X, MapPin } from "lucide-react";

export interface SiteOption {
  _id: string;
  atrNo?: string;
  code?: string;
  siteCode?: string;
  name?: string;
  location?: string;
  city?: string;
  state?: string;
  mediaType?: string;
  type?: string;
  baseCostPerDay?: number;
  ratePerDay?: number;
  sizeWidth?: number;
  sizeHeight?: number;
  width?: number;
  height?: number;
  address?: string;
  vendorName?: string;
}

export function formatSiteLabel(site?: SiteOption): string {
  if (!site) return "";
  const code = site.atrNo || site.siteCode || site.code || "";
  const loc = site.location || site.name || "";
  const city = site.city || "";
  if (code && loc) return `${code} - ${loc}${city ? ` (${city})` : ""}`;
  if (code) return `${code}${city ? ` (${city})` : ""}`;
  if (loc) return `${loc}${city ? ` (${city})` : ""}`;
  return `Media Site ${city ? `(${city})` : ""}`;
}

function searchText(s: SiteOption): string {
  return [
    s.atrNo, s.siteCode, s.code, s.location, s.name, s.city, s.state,
    s.mediaType, s.type, s.vendorName, s.address,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

interface SiteComboboxProps {
  sites: SiteOption[];
  /** Text in the input — the site name that goes on the quotation. */
  value: string;
  /** Id of the picked site, or "" when the name was typed by hand. */
  selectedSiteId: string;
  /** The user typed: the text is the value and no site is linked any more. */
  onType: (text: string) => void;
  /** The user picked a site from the list. */
  onPick: (site: SiteOption) => void;
  placeholder?: string;
  disabled?: boolean;
}

/**
 * Type-or-pick site input. Focusing it lists the media sites; typing filters them
 * by every keyword. Picking one links that site; otherwise the typed text is kept
 * as the site name.
 */
export default function SiteCombobox({
  sites,
  value,
  selectedSiteId,
  onType,
  onPick,
  placeholder = "Type a site name or pick from the list",
  disabled = false,
}: SiteComboboxProps) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  // Filter only once the user types; right after focusing, show every site.
  const [filtering, setFiltering] = useState(false);
  const [active, setActive] = useState(-1);

  const shown = useMemo(() => {
    const words = value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!filtering || words.length === 0) return sites;
    return sites.filter((s) => {
      const text = searchText(s);
      return words.every((w) => text.includes(w));
    });
  }, [sites, value, filtering]);

  function pick(site: SiteOption) {
    onPick(site);
    setOpen(false);
    setFiltering(false);
    setActive(-1);
  }

  const linked = Boolean(selectedSiteId);

  return (
    <div className="relative w-full">
      <input
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        autoComplete="off"
        disabled={disabled}
        value={value}
        maxLength={300}
        placeholder={placeholder}
        title={value}
        onFocus={() => {
          setOpen(true);
          setFiltering(false);
          setActive(-1);
        }}
        onClick={() => setOpen(true)}
        onBlur={() => {
          setOpen(false);
          setFiltering(false);
        }}
        onChange={(e) => {
          onType(e.target.value);
          setOpen(true);
          setFiltering(true);
          setActive(-1);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
            setActive((a) => Math.min(a + 1, shown.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === "Enter") {
            // Enter picks the highlighted site; otherwise the typed text stays.
            e.preventDefault();
            if (open && active >= 0 && shown[active]) pick(shown[active]);
            else setOpen(false);
          } else if (e.key === "Escape") {
            setOpen(false);
          }
        }}
        className={`h-9 w-full rounded-lg border bg-white pl-2.5 pr-12 text-xs font-semibold text-gray-900 outline-none placeholder:font-normal placeholder:text-gray-400 focus:border-[#8B2424] disabled:opacity-50 dark:bg-slate-900 dark:text-white ${
          linked
            ? "border-rose-200 bg-rose-50/20 dark:border-rose-950"
            : "border-gray-200 dark:border-slate-800"
        }`}
      />
      <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-0.5 text-gray-400">
        {linked && (
          <span title="Linked to a site in the inventory">
            <MapPin className="h-3.5 w-3.5 text-[#8B2424]" />
          </span>
        )}
        {value && !disabled && (
          <button
            type="button"
            tabIndex={-1}
            aria-label="Clear site"
            // mousedown, not click: runs before the input's blur.
            onMouseDown={(e) => {
              e.preventDefault();
              onType("");
              setFiltering(false);
              setOpen(true);
            }}
            className="rounded p-0.5 hover:text-rose-600"
          >
            <X className="h-3 w-3" />
          </button>
        )}
        <ChevronDown className="pointer-events-none h-3.5 w-3.5" />
      </div>

      {open && (
        <ul
          id={listId}
          role="listbox"
          className="absolute left-0 right-0 top-full z-50 mt-1 max-h-60 overflow-y-auto rounded-xl border border-gray-200 bg-white py-1 shadow-xl dark:border-slate-800 dark:bg-slate-900"
        >
          {shown.length === 0 ? (
            <li className="px-3 py-3 text-center text-xs text-gray-500">
              {value.trim()
                ? <>No site matches &mdash; &ldquo;{value.trim()}&rdquo; will be saved as typed</>
                : "No media sites in the inventory — type the site name"}
            </li>
          ) : (
            shown.map((site, i) => {
              const isSelected = site._id === selectedSiteId;
              const code = site.atrNo || site.siteCode || site.code;
              const type = site.mediaType || site.type || "Hoarding";
              return (
                <li
                  key={site._id}
                  role="option"
                  aria-selected={isSelected}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    pick(site);
                  }}
                  onMouseEnter={() => setActive(i)}
                  className={`flex cursor-pointer items-start justify-between gap-2 border-b border-gray-50 px-3 py-2 text-xs last:border-0 dark:border-slate-800/40 ${
                    i === active
                      ? "bg-gray-100 dark:bg-slate-800"
                      : isSelected
                        ? "bg-rose-50/70 dark:bg-rose-950/40"
                        : ""
                  }`}
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-1.5">
                      {code && (
                        <span className="shrink-0 rounded bg-gray-100 px-1.5 font-mono text-[10px] font-bold text-gray-700 dark:bg-slate-800 dark:text-gray-300">
                          {code}
                        </span>
                      )}
                      <span className="truncate font-bold text-gray-900 dark:text-white">
                        {site.location || site.name || "Media Site"}
                      </span>
                      <span className="shrink-0 rounded bg-rose-50 px-1.5 text-[9px] font-medium text-[#8B2424] dark:bg-rose-950/50 dark:text-rose-300">
                        {type}
                      </span>
                    </div>
                    <div className="flex items-center gap-0.5 truncate text-[10px] text-gray-400">
                      <MapPin className="h-2.5 w-2.5" />
                      {[site.city, site.state].filter(Boolean).join(", ") || "—"}
                    </div>
                  </div>
                  {isSelected && <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#8B2424]" />}
                </li>
              );
            })
          )}
        </ul>
      )}
    </div>
  );
}
