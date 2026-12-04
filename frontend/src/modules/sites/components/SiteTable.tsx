"use client";

import type { Site } from "../types";

interface Props {
  sites: Site[];
  onEdit: (site: Site) => void;
  canManage?: boolean;
  /** Per-row edit rule (e.g. older ATRs); defaults to canManage for every row. */
  canEditSite?: (site: Site) => boolean;
}

function statusClass(status: Site["status"]) {
  switch (status) {
    case "On Call":
      return "bg-blue-100 text-blue-700";

    case "On Mail":
      return "bg-indigo-100 text-indigo-700";

    case "WhatsApp":
      return "bg-emerald-100 text-emerald-700";

    case "Manual":
      return "bg-purple-100 text-purple-700";

    case "Approved":
      return "bg-green-100 text-green-700";

    case "Pending":
      return "bg-yellow-100 text-yellow-700";

    case "Rejected":
      return "bg-red-100 text-red-700";

    default:
      return "bg-gray-100 text-gray-700";
  }
}

function availabilityClass(
  availability: Site["availability"]
) {
  switch (availability) {
    case "Available":
      return "bg-green-100 text-green-700";
    case "Plan Received":
      return "bg-blue-100 text-blue-700";
    case "On Boarding":
      return "bg-purple-100 text-purple-700";
    case "Media Booking":
      return "bg-emerald-100 text-emerald-700";
    case "Negotiation":
      return "bg-amber-100 text-amber-700";
    case "Request Send":
    case "Request":
      return "bg-orange-100 text-orange-700";
    case "Send":
      return "bg-cyan-100 text-cyan-700";
    case "Booked":
      return "bg-red-100 text-red-700";
    default:
      return "bg-gray-100 text-gray-700";
  }
}

/** ATRs can be edited for 48 hours after creation (the server enforces this too). */
const EDIT_WINDOW_MS = 48 * 60 * 60 * 1000;

function formatDateTime(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "—";
  }

  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Milliseconds of the edit window left (0 when locked or the date is unknown). */
function editTimeLeft(site: Site) {
  if (!site.createdAt) {
    return 0;
  }

  const created = new Date(
    site.createdAt
  ).getTime();

  if (Number.isNaN(created)) {
    return 0;
  }

  return Math.max(
    0,
    created + EDIT_WINDOW_MS - Date.now()
  );
}

function formatTimeLeft(ms: number) {
  const hours = Math.floor(ms / 3_600_000);

  if (hours >= 1) {
    return `${hours}h left`;
  }

  return `${Math.max(1, Math.ceil(ms / 60_000))}m left`;
}

export default function SiteTable({
  sites,
  onEdit,
  canManage = true,
  canEditSite,
}: Props) {
  if (!sites.length) {
    return (
      <div className="rounded-xl border border-gray-200 bg-white px-6 py-14 text-center shadow-sm">
        <div className="text-3xl">📋</div>

        <h3 className="mt-3 text-base font-semibold text-gray-800">
          No ATR found
        </h3>

        <p className="mt-1 text-sm text-gray-500">
          Create an ATR or change the filters.
        </p>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
      <div className="overflow-x-auto">
        <table className="min-w-[1500px] w-full border-collapse">

          {/* HEADER */}
          <thead>
            <tr className="border-b border-gray-200 bg-gray-50 text-left">

              <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-gray-500">
                Client
              </th>

              <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-gray-500">
                ATR No.
              </th>

              <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-gray-500">
                Sales Person
              </th>

              <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-gray-500">
                Vendor
              </th>

              <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-gray-500">
                State
              </th>

              <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-gray-500">
                City
              </th>

              <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-gray-500">
                Location
              </th>

              <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-gray-500">
                Media Type
              </th>

              <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-gray-500">
                Qty
              </th>

              <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-gray-500">
                Duration
              </th>

              <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-gray-500">
                Availability
              </th>

              <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-gray-500">
                Follow Up
              </th>

              <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-gray-500">
                Created
              </th>

              <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-gray-500">
                Created By
              </th>

              <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-gray-500">
                Action
              </th>

            </tr>
          </thead>

          {/* BODY */}
          <tbody>
            {sites.map((site) => {
              const timeLeft = editTimeLeft(site);
              const rowCanManage = canEditSite ? canEditSite(site) : canManage;
              const editable = timeLeft > 0;
              const lockedSince = site.createdAt
                ? formatDateTime(
                    new Date(
                      new Date(site.createdAt).getTime() +
                        EDIT_WINDOW_MS
                    ).toISOString()
                  )
                : null;

              return (
                <tr
                  key={site._id}
                  className="border-b border-gray-100 last:border-0 hover:bg-gray-50"
                >

                  {/* CLIENT */}
                  <td className="px-4 py-4 text-sm font-medium text-gray-800">
                    {site.clientName || "—"}
                  </td>

                  {/* ATR NO */}
                  <td className="px-4 py-4">
                    <span className="font-semibold text-[#8B2424]">
                      {site.atrNo || "—"}
                    </span>
                  </td>

                  {/* SALES PERSON */}
                  <td className="px-4 py-4 text-sm text-gray-700">
                    {site.salesPersonName || "—"}
                  </td>

                  {/* VENDOR */}
                  <td className="px-4 py-4 text-sm text-gray-700">
                    <div className="font-medium text-gray-800">
                      {site.vendorName || "—"}
                    </div>
                    {Boolean(site.vendorContact || site.salesPersonContact) && (
                      <div className="text-xs text-gray-500">
                        {site.vendorContact || site.salesPersonContact}
                      </div>
                    )}
                  </td>

                  {/* STATE */}
                  <td className="px-4 py-4 text-sm text-gray-700">
                    {site.state || "—"}
                  </td>

                  {/* CITY */}
                  <td className="px-4 py-4 text-sm text-gray-700">
                    {site.city || "—"}
                  </td>

                  {/* LOCATION */}
                  <td className="px-4 py-4 text-sm text-gray-700">
                    {site.location || "—"}
                  </td>

                  {/* MEDIA TYPE */}
                  <td className="px-4 py-4">
                    <span className="rounded-full bg-[#F9DADA] px-2.5 py-1 text-xs font-medium text-[#8B2424]">
                      {site.mediaType}
                    </span>
                  </td>

                  {/* QUANTITY */}
                  <td className="px-4 py-4 text-center text-sm font-semibold text-gray-800">
                    {site.quantity}
                  </td>

                  {/* DURATION (optional) */}
                  <td className="whitespace-nowrap px-4 py-4 text-sm font-medium text-gray-700">
                    {site.duration
                      ? `${site.duration} ${site.duration === 1 ? "Day" : "Days"}`
                      : "—"}
                  </td>

                  {/* AVAILABILITY */}
                  <td className="px-4 py-4">
                    <span
                      className={`rounded-full px-2.5 py-1 text-xs font-medium ${availabilityClass(
                        site.availability
                      )}`}
                    >
                      {site.availability}
                    </span>
                  </td>

                  {/* STATUS */}
                  <td className="px-4 py-4">
                    <span
                      className={`rounded-full px-2.5 py-1 text-xs font-medium ${statusClass(
                        site.status
                      )}`}
                    >
                      {site.status}
                    </span>
                  </td>

                  {/* CREATED */}
                  <td className="whitespace-nowrap px-4 py-4 text-sm text-gray-600">
                    {site.createdAt
                      ? formatDateTime(site.createdAt)
                      : "—"}
                  </td>

                  {/* CREATED BY — not recorded on ATRs from before creator tracking */}
                  <td className="whitespace-nowrap px-4 py-4 text-sm">
                    {site.createdByName ? (
                      <span className="font-medium text-gray-800">{site.createdByName}</span>
                    ) : (
                      <span className="text-xs text-gray-400" title="Filled before the creator was recorded">
                        Not recorded
                      </span>
                    )}
                  </td>

                  {/* ACTION */}
                  <td className="px-4 py-4">
                    {rowCanManage && editable ? (
                      <div className="flex flex-col items-start gap-1">
                        <button
                          type="button"
                          onClick={() => onEdit(site)}
                          className="rounded-lg border border-[#8B2424] px-3 py-1.5 text-xs font-semibold text-[#8B2424] hover:bg-[#F9DADA]"
                        >
                          Edit
                        </button>
                        <span
                          className="whitespace-nowrap text-[11px] text-gray-500"
                          title={`Editable until ${lockedSince}`}
                        >
                          {formatTimeLeft(timeLeft)}
                        </span>
                      </div>
                    ) : rowCanManage ? (
                      <span
                        className="text-xs text-gray-400"
                        title={
                          lockedSince
                            ? `ATRs can be edited for 48 hours after creation. This one locked on ${lockedSince}.`
                            : "ATRs can be edited for 48 hours after creation."
                        }
                      >
                        Locked
                        {lockedSince && (
                          <span className="block whitespace-nowrap text-[11px]">
                            since {lockedSince}
                          </span>
                        )}
                      </span>
                    ) : (
                      <span className="text-xs text-gray-400">
                        Read-Only
                      </span>
                    )}
                  </td>

                </tr>
              );
            })}
          </tbody>

        </table>
      </div>
    </div>
  );
}