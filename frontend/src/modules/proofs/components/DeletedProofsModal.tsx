"use client";

import { useCallback, useEffect, useState } from "react";

import { toErrorMessage } from "@/shared/api/errors";
import { Alert, Button, Modal, Spinner, cx } from "@/shared/ui";

import {
  listDeletedProofs,
  restoreCampaignPow,
  restoreProof,
  type DeletedProofsResponse,
} from "../api";

function fmt(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function DaysLeft({ days }: { days: number }) {
  return (
    <span
      className={cx(
        "inline-flex whitespace-nowrap items-center rounded px-1.5 py-0.5 text-[11px] font-semibold border",
        days <= 2 ? "bg-rose-50 text-rose-700 border-rose-200" : "bg-amber-50 text-amber-700 border-amber-200",
      )}
    >
      {days <= 0 ? "Today" : `in ${days} day${days === 1 ? "" : "s"}`}
    </span>
  );
}

/**
 * "Recently deleted" for the Proof of Work page: deleted proof photos and
 * Campaign POW records, restorable until the nightly purge removes them
 * (and the photo files) for good.
 */
export function DeletedProofsModal({
  open,
  onClose,
  onRestored,
}: {
  open: boolean;
  onClose: () => void;
  /** Called after any restore so the page can reload its lists. */
  onRestored: () => void;
}) {
  const [data, setData] = useState<DeletedProofsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setData(await listDeletedProofs());
    } catch (err) {
      setError(toErrorMessage(err));
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setNotice(null);
    setData(null);
    void load();
  }, [open, load]);

  async function restore(kind: "proof" | "pow", id: string, label: string) {
    setBusyId(id);
    setError(null);
    try {
      if (kind === "proof") await restoreProof(id);
      else await restoreCampaignPow(id);
      setNotice(`${label} restored.`);
      onRestored();
      await load();
    } catch (err) {
      setError(toErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  const empty = data && data.proofs.length === 0 && data.campaignPows.length === 0;

  return (
    <Modal open={open} onClose={onClose} title="Recently deleted" className="max-w-4xl! max-h-[90vh] overflow-y-auto">
      <div className="space-y-4">
        <p className="text-sm text-slate-600">
          Deleted proofs stay here for {data?.retentionDays ?? 14} days and can be restored. After that they are
          deleted permanently, including the photo files.
        </p>

        {notice && <Alert tone="success">{notice}</Alert>}
        {error && <Alert tone="error">{error}</Alert>}

        {!data && !error && (
          <div className="flex justify-center py-8">
            <Spinner label="Loading deleted proofs…" />
          </div>
        )}

        {empty && (
          <p className="rounded-lg border border-dashed border-slate-300 px-4 py-8 text-center text-sm text-slate-500">
            Nothing has been deleted in the last {data.retentionDays} days.
          </p>
        )}

        {data && data.proofs.length > 0 && (
          <section className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Proof photos ({data.proofs.length})
            </h3>
            <div className="max-h-[45vh] overflow-auto rounded-lg border border-slate-200">
              <table className="w-full text-left text-sm">
                <thead className="sticky top-0 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-3 py-2 font-medium">Proof</th>
                    <th className="px-3 py-2 font-medium">Deleted</th>
                    <th className="px-3 py-2 font-medium">Permanently deleted</th>
                    <th className="px-3 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.proofs.map((p) => (
                    <tr key={p.id}>
                      <td className="px-3 py-2">
                        <span className="block font-medium text-slate-900">{p.locationName || "Proof photo"}</span>
                        <span className="block text-xs text-slate-500">
                          {[p.campaignCode, p.campaignName, p.vendorName].filter(Boolean).join(" · ") || "No campaign"}
                          {` · ${p.status} · taken ${fmt(p.capturedAt)}`}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-xs text-slate-600">
                        {fmt(p.deletedAt)}
                        {p.deletedByName && <span className="block text-slate-400">by {p.deletedByName}</span>}
                      </td>
                      <td className="px-3 py-2">
                        <DaysLeft days={p.daysLeft} />
                      </td>
                      <td className="px-3 py-2 text-right">
                        <Button
                          variant="secondary"
                          className="h-8 px-3 text-xs"
                          isLoading={busyId === p.id}
                          onClick={() => void restore("proof", p.id, p.locationName || "Proof")}
                        >
                          Restore
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {data && data.campaignPows.length > 0 && (
          <section className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Campaign POW records ({data.campaignPows.length})
            </h3>
            <div className="max-h-[30vh] overflow-auto rounded-lg border border-slate-200">
              <table className="w-full text-left text-sm">
                <thead className="sticky top-0 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-3 py-2 font-medium">Campaign</th>
                    <th className="px-3 py-2 font-medium">Deleted</th>
                    <th className="px-3 py-2 font-medium">Permanently deleted</th>
                    <th className="px-3 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.campaignPows.map((r) => (
                    <tr key={r.id}>
                      <td className="px-3 py-2">
                        <span className="block font-medium text-slate-900">{r.campaignName}</span>
                        <span className="block text-xs text-slate-500">
                          {r.campaignCode ? `${r.campaignCode} · ` : ""}
                          {r.status} · saved {fmt(r.savedAt)}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-xs text-slate-600">
                        {fmt(r.deletedAt)}
                        {r.deletedByName && <span className="block text-slate-400">by {r.deletedByName}</span>}
                      </td>
                      <td className="px-3 py-2">
                        <DaysLeft days={r.daysLeft} />
                      </td>
                      <td className="px-3 py-2 text-right">
                        <Button
                          variant="secondary"
                          className="h-8 px-3 text-xs"
                          isLoading={busyId === r.id}
                          onClick={() => void restore("pow", r.id, `${r.campaignName} POW`)}
                        >
                          Restore
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        <div className="flex justify-end">
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </Modal>
  );
}
