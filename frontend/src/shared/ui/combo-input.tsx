'use client';

import { useId, useMemo, useState } from 'react';
import { ChevronDown, X } from 'lucide-react';

/**
 * A text input with suggestions. Focusing it opens the option list; typing filters
 * the list by keyword. Picking an option fills the input, but the input always
 * stays editable and whatever text is in it is the value — so a value that is not
 * in the list is kept as typed.
 */
export function ComboInputField({
  label,
  value,
  options,
  onChange,
  placeholder,
  maxLength,
  hint,
}: {
  label: string;
  value: string;
  options: readonly string[];
  onChange: (value: string) => void;
  placeholder?: string;
  maxLength?: number;
  hint?: string;
}) {
  const inputId = useId();
  const listId = useId();
  const [open, setOpen] = useState(false);
  // Filter only once the user types; right after focusing, show every option.
  const [filtering, setFiltering] = useState(false);
  const [active, setActive] = useState(-1);

  const shown = useMemo(() => {
    const words = value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!filtering || words.length === 0) return options;
    return options.filter((o) => {
      const text = o.toLowerCase();
      return words.every((w) => text.includes(w));
    });
  }, [options, value, filtering]);

  function pick(option: string) {
    onChange(option);
    setOpen(false);
    setFiltering(false);
    setActive(-1);
  }

  return (
    <div className="space-y-1.5">
      <label htmlFor={inputId} className="block text-sm font-medium text-slate-700 dark:text-slate-300">
        {label}
      </label>
      <div className="relative">
        <input
          id={inputId}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          autoComplete="off"
          value={value}
          maxLength={maxLength}
          placeholder={placeholder ?? 'Type or pick from the list'}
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
            onChange(e.target.value);
            setOpen(true);
            setFiltering(true);
            setActive(-1);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setOpen(true);
              setActive((a) => Math.min(a + 1, shown.length - 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === 'Enter') {
              // Enter picks the highlighted option; otherwise the typed text stays.
              if (open && active >= 0 && shown[active]) {
                e.preventDefault();
                pick(shown[active]);
              } else if (open) {
                e.preventDefault();
                setOpen(false);
              }
            } else if (e.key === 'Escape') {
              setOpen(false);
            }
          }}
          className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3 pr-14 text-sm text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-primary dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:border-slate-300"
        />
        <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-0.5 text-slate-400">
          {value && (
            <button
              type="button"
              tabIndex={-1}
              aria-label={`Clear ${label}`}
              // mousedown, not click: runs before the input's blur.
              onMouseDown={(e) => {
                e.preventDefault();
                onChange('');
                setFiltering(false);
                setOpen(true);
              }}
              className="rounded p-1 hover:text-slate-600 dark:hover:text-slate-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <ChevronDown className="pointer-events-none h-4 w-4" />
        </div>

        {open && (
          <ul
            id={listId}
            role="listbox"
            className="absolute z-30 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 text-sm shadow-lg dark:border-slate-700 dark:bg-slate-900"
          >
            {shown.length === 0 ? (
              <li className="px-3 py-2 text-xs text-slate-500">
                No match — &ldquo;{value.trim()}&rdquo; will be saved as typed
              </li>
            ) : (
              shown.map((o, i) => (
                <li
                  key={o}
                  role="option"
                  aria-selected={o === value}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    pick(o);
                  }}
                  onMouseEnter={() => setActive(i)}
                  className={`cursor-pointer px-3 py-2 ${
                    i === active
                      ? 'bg-slate-100 dark:bg-slate-800'
                      : o === value
                        ? 'font-semibold text-primary'
                        : 'text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {o}
                </li>
              ))
            )}
          </ul>
        )}
      </div>
      {hint && <p className="text-xs text-slate-500 dark:text-slate-400">{hint}</p>}
    </div>
  );
}
