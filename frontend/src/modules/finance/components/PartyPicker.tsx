'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Building2, Loader2, Search, User, X } from 'lucide-react';

import { partiesApi, type FinanceParty, type PartyLeadOption } from '../api';

export type PickedParty =
  | { kind: 'party'; party: FinanceParty }
  | { kind: 'lead'; lead: PartyLeadOption };

interface Option {
  key: string;
  picked: PickedParty;
  title: string;
  subtitle: string;
}

function toOptions(parties: FinanceParty[], leads: PartyLeadOption[]): Option[] {
  return [
    ...parties.map((p) => ({
      key: `p-${p._id}`,
      picked: { kind: 'party' as const, party: p },
      title: p.name,
      subtitle: [p.state, p.primaryContact?.name, p.gstNumber].filter(Boolean).join(' · '),
    })),
    ...leads.map((l) => ({
      key: `l-${l.id}`,
      picked: { kind: 'lead' as const, lead: l },
      title: l.companyName,
      subtitle: [l.city || l.state, l.contactPerson, l.mobile, l.gstNumber].filter(Boolean).join(' · '),
    })),
  ];
}

/**
 * "Select Existing Client / Lead": type to search saved parties and CRM leads.
 * Searches on the server, so it stays quick however long the list gets.
 */
export function PartyPicker({
  selectedLabel,
  onPick,
  onClear,
  refreshKey,
}: {
  /** Name of the currently chosen party, shown when the box is closed. */
  selectedLabel: string | null;
  onPick: (picked: PickedParty) => void;
  onClear: () => void;
  /** Change to reload the list (e.g. after a party is created). */
  refreshKey?: number;
}) {
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [options, setOptions] = useState<Option[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [active, setActive] = useState(0);

  // Debounced server search while the list is open.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      setLoading(true);
      partiesApi
        .options(query.trim() || undefined)
        .then((res) => {
          if (cancelled) return;
          setOptions(toOptions(res.data?.parties ?? [], res.data?.leads ?? []));
          setFailed(false);
          setActive(0);
        })
        .catch(() => !cancelled && setFailed(true))
        .finally(() => !cancelled && setLoading(false));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query, refreshKey]);

  function pick(option: Option) {
    onPick(option.picked);
    setQuery('');
    setOpen(false);
    inputRef.current?.blur();
  }

  const partyCount = options.filter((o) => o.picked.kind === 'party').length;

  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
      <input
        ref={inputRef}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        autoComplete="off"
        value={open ? query : selectedLabel ?? ''}
        placeholder={
          open && selectedLabel ? selectedLabel : 'Type a client, company, contact, city or phone to search...'
        }
        onFocus={() => {
          setOpen(true);
          setQuery('');
        }}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, options.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === 'Enter') {
            // Never submit the invoice from this box.
            e.preventDefault();
            if (open && options[active]) pick(options[active]);
          } else if (e.key === 'Escape') {
            setOpen(false);
          }
        }}
        className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-8 pr-8 text-xs text-slate-900 outline-none focus:border-[#6E1D1D] focus:ring-1 focus:ring-[#6E1D1D]"
      />
      {selectedLabel && !open && (
        <button
          type="button"
          aria-label="Clear selected client"
          onClick={onClear}
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-700"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
      {loading && open && (
        <Loader2 className="absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-slate-400" />
      )}

      {open && (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-30 mt-1 max-h-72 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 text-xs shadow-lg"
        >
          {failed ? (
            <li className="px-3 py-2 text-red-600">Could not load clients. Check your connection and try again.</li>
          ) : options.length === 0 ? (
            <li className="px-3 py-2 text-slate-400">
              {loading ? 'Searching...' : query ? `No client or lead matches "${query}"` : 'No clients yet — use "Create party"'}
            </li>
          ) : (
            options.map((o, i) => (
              <li key={o.key}>
                {(i === 0 || i === partyCount) && (
                  <p className="px-3 pb-1 pt-2 text-[10px] font-bold uppercase tracking-wide text-slate-400">
                    {o.picked.kind === 'party' ? 'Parties' : 'CRM Leads'}
                  </p>
                )}
                <div
                  role="option"
                  aria-selected={i === active}
                  // mousedown, not click: fires before the input's blur closes the list
                  onMouseDown={(e) => {
                    e.preventDefault();
                    pick(o);
                  }}
                  onMouseEnter={() => setActive(i)}
                  className={`flex cursor-pointer items-start gap-2 px-3 py-2 ${
                    i === active ? 'bg-[#F8E6E6] text-[#6E1D1D]' : 'text-slate-700'
                  }`}
                >
                  {o.picked.kind === 'party' ? (
                    <Building2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#6E1D1D]" />
                  ) : (
                    <User className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                  )}
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{o.title}</span>
                    {o.subtitle && <span className="block truncate text-[11px] text-slate-500">{o.subtitle}</span>}
                  </span>
                </div>
              </li>
            ))
          )}
          {!failed && options.length >= 30 && (
            <li className="px-3 py-1.5 text-[10px] text-slate-400">Showing the latest matches — type more to narrow down.</li>
          )}
        </ul>
      )}
    </div>
  );
}
