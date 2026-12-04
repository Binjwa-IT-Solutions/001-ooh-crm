"use client";

import type {
  AvailabilityStatus,
  MediaPlanStatus,
  MediaType,
} from "../types";

/** Quick date ranges for the "Created" date; "custom" = the From / To boxes. */
export type DatePreset =
  | ""
  | "today"
  | "yesterday"
  | "last7"
  | "last30"
  | "thisMonth"
  | "lastMonth"
  | "custom";

const DATE_PRESETS: { value: DatePreset; label: string }[] = [
  { value: "", label: "All dates" },
  { value: "today", label: "Today" },
  { value: "yesterday", label: "Yesterday" },
  { value: "last7", label: "Last 7 days" },
  { value: "last30", label: "Last 30 days" },
  { value: "thisMonth", label: "This month" },
  { value: "lastMonth", label: "Last month" },
  { value: "custom", label: "Custom range" },
];

/** Local YYYY-MM-DD. */
export function toYMD(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** From / To (YYYY-MM-DD, inclusive) for a preset; empty for "All dates" / "custom". */
export function rangeForPreset(preset: DatePreset): { from: string; to: string } {
  const today = new Date();
  const daysAgo = (n: number) => {
    const d = new Date(today);
    d.setDate(d.getDate() - n);
    return d;
  };
  switch (preset) {
    case "today":
      return { from: toYMD(today), to: toYMD(today) };
    case "yesterday":
      return { from: toYMD(daysAgo(1)), to: toYMD(daysAgo(1)) };
    case "last7":
      return { from: toYMD(daysAgo(6)), to: toYMD(today) };
    case "last30":
      return { from: toYMD(daysAgo(29)), to: toYMD(today) };
    case "thisMonth":
      return { from: toYMD(new Date(today.getFullYear(), today.getMonth(), 1)), to: toYMD(today) };
    case "lastMonth":
      return {
        from: toYMD(new Date(today.getFullYear(), today.getMonth() - 1, 1)),
        to: toYMD(new Date(today.getFullYear(), today.getMonth(), 0)),
      };
    default:
      return { from: "", to: "" };
  }
}

interface Props {
  datePreset: DatePreset;
  dateFrom: string;
  dateTo: string;
  onDatePresetChange: (value: DatePreset) => void;
  onDateFromChange: (value: string) => void;
  onDateToChange: (value: string) => void;

  search: string;
  state: string;
  city: string;
  vendorName: string;

  mediaType: MediaType | "";
  availability: AvailabilityStatus | "";
  status: MediaPlanStatus | "";

  stateOptions?: string[];
  cityOptions?: string[];
  vendorOptions?: string[];

  onSearchChange: (value: string) => void;
  onStateChange: (value: string) => void;
  onCityChange: (value: string) => void;
  onVendorChange: (value: string) => void;

  onMediaTypeChange: (value: MediaType | "") => void;
  onAvailabilityChange: (
    value: AvailabilityStatus | ""
  ) => void;
  onStatusChange: (
    value: MediaPlanStatus | ""
  ) => void;
}

const MEDIA_TYPES: MediaType[] = [
  "Billboard",
  "Hoarding",
  "Transit",
  "Metro",
  "Airport",
  "Mall",
  "Digital",
  "Other",
];

const AVAILABILITY: AvailabilityStatus[] = [
  "Plan Received",
  "On Boarding",
  "Media Booking",
  "Negotiation",
  "Available",
  "Request Send",
];

const STATUSES: MediaPlanStatus[] = [
  "On Call",
  "On Mail",
  "WhatsApp",
  "Manual",
];

const inputClass =
  "w-full rounded-lg border border-[#E8E8EC] bg-white px-3 py-2.5 text-sm text-[#1F2937] outline-none transition placeholder:text-[#98A2B3] focus:border-[#A8383B]";

export default function SiteFilters({
  datePreset,
  dateFrom,
  dateTo,
  onDatePresetChange,
  onDateFromChange,
  onDateToChange,
  search,
  state,
  city,
  vendorName,
  mediaType,
  availability,
  status,
  stateOptions = [],
  cityOptions = [],
  vendorOptions = [],
  onSearchChange,
  onStateChange,
  onCityChange,
  onVendorChange,
  onMediaTypeChange,
  onAvailabilityChange,
  onStatusChange,
}: Props) {
  return (
    <div className="space-y-3">
    {/* DATE (when the ATR was created) */}
    <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
      <label className="block sm:w-48">
        <span className="mb-1 block text-xs font-medium text-[#344054]">Created date</span>
        <select
          value={datePreset}
          onChange={(e) => onDatePresetChange(e.target.value as DatePreset)}
          className={`${inputClass} cursor-pointer`}
        >
          {DATE_PRESETS.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>
      </label>
      <label className="block sm:w-44">
        <span className="mb-1 block text-xs font-medium text-[#344054]">From</span>
        <input
          type="date"
          value={dateFrom}
          max={dateTo || undefined}
          onChange={(e) => onDateFromChange(e.target.value)}
          className={inputClass}
        />
      </label>
      <label className="block sm:w-44">
        <span className="mb-1 block text-xs font-medium text-[#344054]">To</span>
        <input
          type="date"
          value={dateTo}
          min={dateFrom || undefined}
          onChange={(e) => onDateToChange(e.target.value)}
          className={inputClass}
        />
      </label>
    </div>

    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-7">
      {/* SEARCH */}
      <input
        type="text"
        value={search}
        onChange={(e) => onSearchChange(e.target.value)}
        placeholder="Media Plan, client, location..."
        className={inputClass}
      />

      {/* STATE */}
      <select
        value={state}
        onChange={(e) => {
          const value = e.target.value;

          onStateChange(value);
          onCityChange("");
        }}
        className={`${inputClass} cursor-pointer`}
      >
        <option value="">All States</option>

        {stateOptions.map((item) => (
          <option key={item} value={item}>
            {item}
          </option>
        ))}
      </select>

      {/* CITY */}
      <select
        value={city}
        onChange={(e) =>
          onCityChange(e.target.value)
        }
        disabled={!state}
        className={`${inputClass} cursor-pointer disabled:cursor-not-allowed disabled:bg-[#F9FAFB]`}
      >
        <option value="">
          {state
            ? "All Cities"
            : "Select State First"}
        </option>

        {cityOptions.map((item) => (
          <option key={item} value={item}>
            {item}
          </option>
        ))}
      </select>

      {/* VENDOR */}
      <input
        type="text"
        list="vendor-options"
        value={vendorName}
        onChange={(e) =>
          onVendorChange(e.target.value)
        }
        placeholder="Vendor"
        className={inputClass}
      />

      <datalist id="vendor-options">
        {vendorOptions.map((vendor) => (
          <option
            key={vendor}
            value={vendor}
          />
        ))}
      </datalist>

      {/* MEDIA TYPE */}
      <select
        value={mediaType}
        onChange={(e) =>
          onMediaTypeChange(
            e.target.value as MediaType | ""
          )
        }
        className={`${inputClass} cursor-pointer`}
      >
        <option value="">Media Type</option>

        {MEDIA_TYPES.map((type) => (
          <option key={type} value={type}>
            {type}
          </option>
        ))}
      </select>

      {/* AVAILABILITY */}
      <select
        value={availability}
        onChange={(e) =>
          onAvailabilityChange(
            e.target.value as
              | AvailabilityStatus
              | ""
          )
        }
        className={`${inputClass} cursor-pointer`}
      >
        <option value="">Availability</option>

        {AVAILABILITY.map((item) => (
          <option key={item} value={item}>
            {item}
          </option>
        ))}
      </select>

      {/* STATUS / FOLLOW UP */}
      <select
        value={status}
        onChange={(e) =>
          onStatusChange(
            e.target.value as
              | MediaPlanStatus
              | ""
          )
        }
        className={`${inputClass} cursor-pointer`}
      >
        <option value="">Follow Up</option>

        {STATUSES.map((item) => (
          <option key={item} value={item}>
            {item}
          </option>
        ))}
      </select>
    </div>
    </div>
  );
}