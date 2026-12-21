'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';

const PAGE_SIZES = [20, 50, 100];

/** Footer of a paged table: "Showing 21–40 of 58", rows per page, Previous / Next. */
export function Pagination({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
  disabled = false,
}: {
  page: number;
  pageSize: number;
  /** Entries in the whole list, not only this page. */
  total: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
  /** While a page is loading. */
  disabled?: boolean;
}) {
  if (total === 0) return null;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const from = Math.min((page - 1) * pageSize + 1, total);
  const to = Math.min(page * pageSize, total);
  const button =
    'inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2.5 py-1 font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-40 disabled:hover:bg-white';

  return (
    <nav
      aria-label="Pagination"
      className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-4 py-3 text-xs sm:px-5"
    >
      <span className="text-slate-500 tabular-nums">
        Showing <span className="font-semibold text-slate-800">{from}–{to}</span> of{' '}
        <span className="font-semibold text-slate-800">{total}</span>
      </span>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-slate-500">
          Rows per page
          {/* "!" because globals.css styles every <select> and beats Tailwind utilities. */}
          <select
            value={pageSize}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
            className="!w-auto !rounded !border !border-slate-200 !bg-white !py-1 !pl-2 !pr-7 !text-xs !leading-4 !text-slate-700"
          >
            {PAGE_SIZES.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <span className="text-slate-500 tabular-nums">
          Page {page} of {totalPages}
        </span>
        <div className="flex gap-1">
          <button type="button" disabled={disabled || page <= 1} onClick={() => onPageChange(page - 1)} className={button}>
            <ChevronLeft className="h-3.5 w-3.5" />
            Previous
          </button>
          <button type="button" disabled={disabled || page >= totalPages} onClick={() => onPageChange(page + 1)} className={button}>
            Next
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </nav>
  );
}
