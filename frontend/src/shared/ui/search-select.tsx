'use client';

import { useId, useMemo, useRef, useState } from 'react';
import { ChevronDown, X } from 'lucide-react';

const inputClass =
  'w-full rounded-xl border bg-white px-3 py-2.5 pr-9 text-sm outline-none focus:border-[#8B2424]';

function useFiltered(options: readonly string[], query: string, exclude: readonly string[] = []) {
  return useMemo(() => {
    const q = query.trim().toLowerCase();
    const excluded = new Set(exclude.map((e) => e.toLowerCase()));
    const pool = options.filter((o) => !excluded.has(o.toLowerCase()));
    if (!q) return pool;
    // Names that start with the query first, then ones that contain it.
    const starts = pool.filter((o) => o.toLowerCase().startsWith(q));
    const contains = pool.filter((o) => !o.toLowerCase().startsWith(q) && o.toLowerCase().includes(q));
    return [...starts, ...contains];
  }, [options, query, exclude]);
}

interface ListProps {
  listId: string;
  items: { key: string; label: React.ReactNode; value: string; custom?: boolean }[];
  active: number;
  onPick: (value: string, custom?: boolean) => void;
  onHover: (index: number) => void;
  emptyText: string;
}

function OptionList({ listId, items, active, onPick, onHover, emptyText }: ListProps) {
  return (
    <ul
      id={listId}
      role="listbox"
      className="absolute z-20 mt-1 max-h-60 w-full overflow-y-auto rounded-xl border border-[#D0D5DD] bg-white py-1 text-sm shadow-lg"
    >
      {items.length === 0 ? (
        <li className="px-3 py-2 text-[#98A2B3]">{emptyText}</li>
      ) : (
        items.map((item, i) => (
          <li
            key={item.key}
            role="option"
            aria-selected={i === active}
            // mousedown, not click: fires before the input's blur closes the list
            onMouseDown={(e) => {
              e.preventDefault();
              onPick(item.value, item.custom);
            }}
            onMouseEnter={() => onHover(i)}
            className={`cursor-pointer px-3 py-2 ${i === active ? 'bg-[#F8E6E6] text-[#6E1D1D]' : 'text-[#344054]'}`}
          >
            {item.label}
          </li>
        ))
      )}
    </ul>
  );
}

/**
 * Pick exactly one value from a list; type to search. Typed text that is not in
 * the list is discarded on blur (unless it matches an option, ignoring case) —
 * or, with `allowCustom`, kept as the value ("Use “…”" in the list, or Enter).
 */
export function SearchSelect({
  id,
  value,
  options,
  placeholder,
  error,
  allowCustom = false,
  emptyText,
  className,
  onChange,
}: {
  id?: string;
  value: string;
  options: readonly string[];
  placeholder?: string;
  error?: string;
  allowCustom?: boolean;
  /** Shown in the list when nothing matches. */
  emptyText?: string;
  /** Overrides the input's look (border colour is still driven by `error`). */
  className?: string;
  onChange: (value: string) => void;
}) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const filtered = useFiltered(options, query);

  const typed = query.trim();
  const typedIsNew = allowCustom && typed.length > 0 && !options.some((o) => o.toLowerCase() === typed.toLowerCase());
  const items = [
    ...filtered.map((o) => ({ key: o, label: o as React.ReactNode, value: o, custom: false })),
    ...(typedIsNew
      ? [{ key: '__custom', value: typed, custom: true, label: <span>Use “<strong>{typed}</strong>”</span> }]
      : []),
  ];

  function pick(v: string) {
    onChange(v);
    setQuery('');
    setOpen(false);
  }

  return (
    <div className="relative">
      <input
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-invalid={Boolean(error)}
        autoComplete="off"
        value={open ? query : value}
        placeholder={open && value ? value : placeholder}
        onFocus={() => {
          setOpen(true);
          setQuery('');
          setActive(0);
        }}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onBlur={() => {
          const exact = options.find((o) => o.toLowerCase() === typed.toLowerCase());
          if (exact) onChange(exact);
          else if (typedIsNew) onChange(typed);
          setOpen(false);
          setQuery('');
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setOpen(true);
            setActive((a) => Math.min(a + 1, items.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === 'Enter') {
            e.preventDefault();
            if (open && items[active]) pick(items[active].value);
          } else if (e.key === 'Escape') {
            setOpen(false);
          }
        }}
        className={`${className ?? inputClass} pr-9 ${error ? '!border-red-500' : className ? '' : 'border-[#D0D5DD]'}`}
      />
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#98A2B3]" />
      {open && (
        <OptionList
          listId={listId}
          items={items}
          active={active}
          onPick={(v) => pick(v)}
          onHover={setActive}
          emptyText={emptyText ?? (allowCustom ? 'Type a name to use it' : 'No match — check the spelling')}
        />
      )}
    </div>
  );
}

/**
 * Pick several values from a list, or type your own and press Enter. Chosen
 * values show as removable chips.
 */
export function MultiSearchSelect({
  id,
  values,
  options,
  placeholder,
  error,
  disabledHint,
  onChange,
  onTypingChange,
}: {
  id?: string;
  values: string[];
  options: readonly string[];
  placeholder?: string;
  error?: string;
  /** Shown in the list when there are no options to offer (e.g. no state chosen). */
  disabledHint?: string;
  onChange: (values: string[]) => void;
  /** Lets the parent see half-typed text (to add it on save). */
  onTypingChange?: (text: string) => void;
}) {
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const filtered = useFiltered(options, query, values);

  const typed = query.trim();
  const typedIsNew =
    typed.length > 0 &&
    !options.some((o) => o.toLowerCase() === typed.toLowerCase()) &&
    !values.some((v) => v.toLowerCase() === typed.toLowerCase());

  const items = [
    ...filtered.map((o) => ({ key: o, label: o, value: o })),
    ...(typedIsNew
      ? [{ key: '__custom', value: typed, custom: true, label: <span>Add “<strong>{typed}</strong>”</span> }]
      : []),
  ];

  function setTyping(text: string) {
    setQuery(text);
    onTypingChange?.(text);
  }

  function add(v: string) {
    const clean = v.trim();
    if (!clean || values.some((x) => x.toLowerCase() === clean.toLowerCase())) {
      setTyping('');
      return;
    }
    onChange([...values, clean]);
    setTyping('');
    setActive(0);
    inputRef.current?.focus();
  }

  return (
    <div className="relative">
      <div
        onClick={() => inputRef.current?.focus()}
        className={`flex min-h-[42px] w-full flex-wrap items-center gap-1.5 rounded-xl border bg-white px-2 py-1.5 pr-9 text-sm focus-within:border-[#8B2424] ${
          error ? 'border-red-500' : 'border-[#D0D5DD]'
        }`}
      >
        {values.map((v) => (
          <span
            key={v}
            className="inline-flex items-center gap-1 rounded-lg bg-[#F8E6E6] px-2 py-0.5 text-xs font-medium text-[#6E1D1D]"
          >
            {v}
            <button
              type="button"
              aria-label={`Remove ${v}`}
              onClick={(e) => {
                e.stopPropagation();
                onChange(values.filter((x) => x !== v));
              }}
              className="text-[#6E1D1D]/70 hover:text-[#6E1D1D]"
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
        <input
          ref={inputRef}
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-invalid={Boolean(error)}
          autoComplete="off"
          value={query}
          placeholder={values.length ? '' : placeholder}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setTyping(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onBlur={() => setOpen(false)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setOpen(true);
              setActive((a) => Math.min(a + 1, items.length - 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault();
              if (items[active]) add(items[active].value);
              else if (typed) add(typed);
            } else if (e.key === 'Backspace' && !query && values.length) {
              onChange(values.slice(0, -1));
            } else if (e.key === 'Escape') {
              setOpen(false);
            }
          }}
          className="min-w-[120px] flex-1 border-0 bg-transparent px-1 py-1 outline-none placeholder:text-[#98A2B3]"
        />
      </div>
      <ChevronDown className="pointer-events-none absolute right-3 top-3 h-4 w-4 text-[#98A2B3]" />
      {open && (
        <OptionList
          listId={listId}
          items={items}
          active={active}
          onPick={(v) => add(v)}
          onHover={setActive}
          emptyText={disabledHint && options.length === 0 ? disabledHint : 'Type a city name and press Enter to add it'}
        />
      )}
    </div>
  );
}
