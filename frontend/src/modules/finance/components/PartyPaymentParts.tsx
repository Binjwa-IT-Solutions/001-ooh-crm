'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import type { OutstandingBill, PartyOption, PartyOutstanding } from '../types';
import { formatDate, formatPaiseAmount } from '../utils/formatters';

/**
 * Shared by Record Client Payment and Record Vendor Payment: a payment is made by a
 * party (client / vendor) and spread over its bills oldest first. Whatever is left
 * after every bill is paid stays as the party's advance. Amounts are paise.
 */

/** The ledger key of a client, as the server builds it (saved party id, else its name). */
export const clientPartyKey = (partyId?: string | null, partyName?: string | null) =>
  partyId ? `c:${partyId}` : `c:name:${String(partyName || '').trim().toLowerCase()}`;

export interface PreviewPart {
  bill: OutstandingBill;
  amount: number;
  /** Paise still due on the bill after this payment. */
  left: number;
}

/** How `amount` paise would be spread over the open bills (already oldest first). */
export function previewAllocation(bills: OutstandingBill[], amount: number): { parts: PreviewPart[]; advance: number } {
  let rest = Math.max(0, Math.round(amount));
  const parts: PreviewPart[] = [];
  for (const bill of bills) {
    if (rest <= 0) break;
    if (bill.balance <= 0) continue;
    const take = Math.min(rest, bill.balance);
    parts.push({ bill, amount: take, left: bill.balance - take });
    rest -= take;
  }
  return { parts, advance: rest };
}

const field =
  'w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-[#6E1D1D] focus:border-[#6E1D1D] text-slate-900 transition-colors';

/** Searchable list of parties, each with what is due. */
export function PartyPicker({
  label,
  placeholder,
  selected,
  locked,
  load,
  onSelect,
}: {
  label: string;
  placeholder: string;
  selected: { key: string; name: string } | null;
  /** Opened from a bill: the party is fixed. */
  locked?: boolean;
  load: (search?: string) => Promise<PartyOption[]>;
  onSelect: (p: PartyOption) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [options, setOptions] = useState<PartyOption[]>([]);
  const [loading, setLoading] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const timer = setTimeout(
      () => {
        setLoading(true);
        load(query.trim() || undefined)
          .then((list) => !cancelled && setOptions(list))
          .catch(() => !cancelled && setOptions([]))
          .finally(() => !cancelled && setLoading(false));
      },
      query ? 300 : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query, load]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
        {label} <span className="text-red-500">*</span>
      </label>
      <button
        type="button"
        disabled={locked}
        onClick={() => setOpen((o) => !o)}
        className={`${field} flex items-center justify-between gap-2 text-left disabled:bg-slate-50 disabled:cursor-default`}
      >
        {selected ? (
          <span className="truncate font-semibold">{selected.name || '—'}</span>
        ) : (
          <span className="text-slate-400">{placeholder}</span>
        )}
        {!locked && <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />}
      </button>

      {open && (
        <div className="absolute z-20 mt-1 w-full rounded-xl border border-slate-200 bg-white shadow-xl">
          <div className="relative border-b border-slate-100 p-2">
            <Search className="absolute left-4 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by name…"
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-2 text-xs focus:border-[#6E1D1D] focus:bg-white focus:outline-none"
            />
          </div>
          <ul className="max-h-72 overflow-y-auto py-1">
            {loading ? (
              <li className="px-3 py-4 text-center text-xs text-slate-400">Loading…</li>
            ) : options.length === 0 ? (
              <li className="px-3 py-4 text-center text-xs text-slate-400">{query ? 'No match.' : 'Nothing to show.'}</li>
            ) : (
              options.map((p) => (
                <li key={p.key}>
                  <button
                    type="button"
                    onClick={() => {
                      onSelect(p);
                      setOpen(false);
                    }}
                    className={`w-full px-3 py-2 text-left hover:bg-[#F8E6E6] ${p.key === selected?.key ? 'bg-[#F8E6E6]/60' : ''}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-semibold text-slate-900">{p.name}</span>
                      <span className={`shrink-0 text-xs font-bold ${p.outstanding > 0 ? 'text-[#6E1D1D]' : 'text-slate-400'}`}>
                        {p.outstanding > 0 ? `${formatPaiseAmount(p.outstanding)} due` : 'Nothing due'}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center justify-between gap-2 text-[10px] text-slate-500">
                      <span>
                        {p.openBills} open bill{p.openBills === 1 ? '' : 's'}
                      </span>
                      {p.advance > 0 && <span className="text-emerald-700">Advance {formatPaiseAmount(p.advance)}</span>}
                    </div>
                  </button>
                </li>
              ))
            )}
          </ul>
        </div>
      )}
    </div>
  );
}

/** The party's open bills, oldest first, with totals and any advance. */
export function OutstandingCard({ data, loading }: { data: PartyOutstanding | null; loading: boolean }) {
  if (loading) {
    return <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs text-slate-400">Loading open bills…</div>;
  }
  if (!data) return null;
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs">
      <div className="flex items-center justify-between">
        <span className="font-semibold text-slate-600">Total outstanding</span>
        <span className="font-bold text-[#6E1D1D]">{formatPaiseAmount(data.totalOutstanding)}</span>
      </div>
      {data.advance > 0 && (
        <div className="mt-1 flex items-center justify-between">
          <span className="text-slate-500">Advance already held</span>
          <span className="font-semibold text-emerald-700">{formatPaiseAmount(data.advance)}</span>
        </div>
      )}
      {data.bills.length > 0 ? (
        <ul className="mt-2 max-h-32 space-y-1 overflow-y-auto border-t border-slate-200 pt-2">
          {data.bills.map((b) => (
            <li key={b.id} className="flex items-center justify-between gap-2">
              <span className="truncate text-slate-600">
                <span className="font-mono font-semibold text-slate-800">{b.number}</span> · {formatDate(b.date)}
              </span>
              <span className="shrink-0 font-semibold text-slate-800">{formatPaiseAmount(b.balance)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 border-t border-slate-200 pt-2 text-slate-500">
          No open bills: this payment will be kept as an advance and fill the next bill.
        </p>
      )}
    </div>
  );
}

/** Shown while editing: which bills the payment pays now, and what saving does. */
export function EditAllocationNote({
  parts,
  advance,
}: {
  parts: Array<{ id: string; number: string; amount: number }>;
  advance?: number;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs">
      {(parts.length > 0 || !!advance) && (
        <>
          <p className="font-semibold text-slate-600">Paying now</p>
          <ul className="mt-1 mb-2 max-h-32 space-y-1 overflow-y-auto">
            {parts.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2">
                <span className="truncate font-mono font-semibold text-slate-800">{p.number || 'Bill'}</span>
                <span className="shrink-0 font-semibold text-slate-800">{formatPaiseAmount(p.amount)}</span>
              </li>
            ))}
            {!!advance && (
              <li className="flex items-center justify-between gap-2">
                <span className="text-slate-600">Kept as advance</span>
                <span className="font-semibold text-emerald-700">{formatPaiseAmount(advance)}</span>
              </li>
            )}
          </ul>
        </>
      )}
      <p className="text-slate-500">If you change the amount or date, bills are filled again, oldest first.</p>
    </div>
  );
}

/** How the amount entered will be applied, oldest bill first. */
export function AllocationPreview({ bills, amount }: { bills: OutstandingBill[]; amount: number }) {
  if (!(amount > 0)) return null;
  const { parts, advance } = previewAllocation(bills, amount);
  return (
    <div className="mt-2 rounded-lg border border-slate-200 bg-white p-2.5 text-[11px]">
      <p className="mb-1 font-semibold text-slate-600">Applied oldest bill first</p>
      <ul className="space-y-0.5">
        {parts.map((p) => (
          <li key={p.bill.id} className="flex items-center justify-between gap-2">
            <span className="truncate text-slate-700">
              <span className="font-mono font-semibold">{p.bill.number}</span>{' '}
              <span className="font-semibold">{formatPaiseAmount(p.amount)}</span>
            </span>
            <span className={`shrink-0 ${p.left === 0 ? 'font-semibold text-emerald-700' : 'text-slate-500'}`}>
              {p.left === 0 ? 'Clears' : `${formatPaiseAmount(p.left)} still due`}
            </span>
          </li>
        ))}
        {advance > 0 && (
          <li className="flex items-center justify-between gap-2 border-t border-slate-100 pt-1">
            <span className="font-semibold text-slate-700">Kept as advance</span>
            <span className="font-semibold text-emerald-700">{formatPaiseAmount(advance)}</span>
          </li>
        )}
      </ul>
    </div>
  );
}
