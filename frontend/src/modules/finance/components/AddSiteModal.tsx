'use client';

import { useEffect, useState } from 'react';
import { Calendar, Plus, Trash2 } from 'lucide-react';

import { Modal } from '@/shared/ui';
import { durationLabel } from '@/modules/quotations/types';
import {
  INVOICE_TAX_OPTIONS,
  parseTaxKey,
  splitTax,
  taxBreakdown,
  taxKey,
  type InvoiceTaxType,
} from '../tax';

/**
 * "Add Site" popup for the invoice's Items & Bill of Services — the same site card
 * as section 2 of the Sales "Create Quotation" page (site, size, duration, rate for
 * the whole duration, discount %, GST, optional dates). The site name is typed by
 * hand. Each site becomes one invoice line.
 */

/** One site card as typed in the popup; kept on the invoice row so it can be re-edited. */
export interface SiteLine {
  /** The site name. */
  description: string;
  /** Optional free-text description of the site; printed under the line's details. */
  siteDescription?: string;
  /** Optional HSN/SAC code. */
  hsn: string;
  sizeHeight: string;
  sizeLength: string;
  /** Full price for the whole duration and the whole Quantity, in rupees — not per day, not per site. */
  rate: string;
  /** How many identical sites (same details) are bought; the invoice line's Qty. Blank/old = 1.
   *  It does NOT multiply the rate: the rate is already the full price. */
  quantity?: string;
  days: string;
  hasCustomDates: boolean;
  startDate: string;
  endDate: string;
  discountPercent: number;
  taxPercent: number;
  /** GST = CGST + SGST (half each); IGST = one inter-state tax. */
  taxType: InvoiceTaxType;
}

/** What the invoice gets back: one line per site, amounts in rupees. */
export interface SiteInvoiceLine {
  name: string;
  description: string;
  hsn: string;
  quantity: number;
  unit: string;
  rateRupees: number;
  discountRupees: number;
  taxPercent: number;
  taxType: InvoiceTaxType;
  /** The site card it came from, for the Edit popup. */
  site: SiteLine;
}

const emptyLine = (taxPercent = 18, taxType: InvoiceTaxType = 'GST'): SiteLine => ({
  description: '',
  siteDescription: '',
  hsn: '',
  sizeHeight: '',
  sizeLength: '',
  rate: '',
  quantity: '1',
  days: '',
  hasCustomDates: false,
  startDate: '',
  endDate: '',
  discountPercent: 0,
  taxPercent,
  taxType,
});

const DAY_MS = 24 * 60 * 60 * 1000;

function daysOf(line: SiteLine): number | null {
  if (line.hasCustomDates && line.startDate && line.endDate) {
    const s = new Date(line.startDate);
    const e = new Date(line.endDate);
    if (!isNaN(s.getTime()) && !isNaN(e.getTime()) && e >= s) {
      return Math.max(1, Math.ceil((e.getTime() - s.getTime()) / DAY_MS) + 1);
    }
  }
  const typed = Math.floor(Number(line.days));
  return typed >= 1 ? typed : null;
}

/** Whole number of identical sites; anything blank or below 1 counts as 1. */
function qtyOf(line: SiteLine): number {
  const q = Math.floor(Number(line.quantity));
  return q >= 1 ? q : 1;
}

function compute(line: SiteLine) {
  const days = daysOf(line);
  const qty = qtyOf(line);
  // The typed rate is the full price; Quantity only splits it per site for the invoice's Rate column.
  const base = Math.max(0, Number(line.rate) || 0);
  // Not rounded to paise: Qty × unitRate must give back exactly the typed price.
  const unitRate = base / qty;
  const disc = base * ((line.discountPercent || 0) / 100);
  const taxable = base - disc;
  const tax = taxable * ((line.taxPercent ?? 18) / 100);
  return { days, qty, unitRate, base, disc, taxable, tax };
}

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

const rupees = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

/** A site card's figures in rupees: price, discount, taxable value, tax and total. */
export function siteLineTotals(line: SiteLine) {
  const { qty, base, disc, taxable, tax } = compute(line);
  return { qty, base, disc, taxable, tax, total: taxable + tax };
}

/** One site card → one invoice line (also used when an invoice loads a campaign's sites). */
export function toInvoiceLine(line: SiteLine): SiteInvoiceLine {
  const { days, qty, unitRate, disc } = compute(line);
  const h = line.sizeHeight.trim();
  const l = line.sizeLength.trim();
  const details = [
    h || l ? `Size: ${h || '?'} x ${l || '?'} ft` : '',
    days ? `Duration: ${durationLabel(days)}` : '',
    line.hasCustomDates && line.startDate && line.endDate
      ? `${fmtDate(line.startDate)} – ${fmtDate(line.endDate)}`
      : '',
  ].filter(Boolean);
  // The typed site description goes on its own line under the size / duration details.
  const note = (line.siteDescription ?? '').trim();
  return {
    name: line.description.trim(),
    description: [details.join(' · '), note].filter(Boolean).join('\n'),
    hsn: line.hsn.trim(),
    // The typed rate is the full price; the invoice line is Qty × (full price ÷ Qty).
    quantity: qty,
    unit: 'Nos',
    rateRupees: unitRate,
    // The invoice's line discount is for the whole line (all Qty), not per unit.
    discountRupees: Math.round(disc * 100) / 100,
    taxPercent: line.taxPercent ?? 18,
    taxType: line.taxType ?? 'GST',
    site: { ...line },
  };
}

const inputCls =
  'h-9 w-full rounded-lg border border-gray-200 bg-white px-2.5 text-xs font-bold text-gray-900 outline-none placeholder:font-normal placeholder:text-gray-400 focus:border-[#8B2424]';

export function AddSiteModal({
  open,
  onClose,
  onAdd,
  initialLines,
}: {
  open: boolean;
  onClose: () => void;
  /** Add mode: the new sites. Edit mode: the full, updated list (may be empty = all removed). */
  onAdd: (lines: SiteInvoiceLine[]) => void;
  /** Given = edit mode: the popup opens with these sites to change, delete or add to. */
  initialLines?: SiteLine[];
}) {
  const editing = Boolean(initialLines);
  const [lines, setLines] = useState<SiteLine[]>([emptyLine()]);
  const [error, setError] = useState<string | null>(null);

  // Each time the popup opens: the invoice's sites (edit) or one empty card (add).
  useEffect(() => {
    if (!open) return;
    setLines(initialLines?.length ? initialLines.map((l) => ({ ...l })) : [emptyLine()]);
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function change<K extends keyof SiteLine>(index: number, field: K, value: SiteLine[K]) {
    setLines((prev) => prev.map((l, i) => (i === index ? { ...l, [field]: value } : l)));
  }

  const computed = lines.map(compute);
  const gross = computed.reduce((a, c) => a + c.base, 0);
  const totalDisc = computed.reduce((a, c) => a + c.disc, 0);
  const taxable = computed.reduce((a, c) => a + c.taxable, 0);
  const tax = computed.reduce((a, c) => a + c.tax, 0);
  // CGST / SGST / IGST, grouped by rate.
  const taxRows = taxBreakdown(
    lines.map((l, i) => ({ rate: l.taxPercent, type: l.taxType ?? 'GST', tax: computed[i].tax })),
  );

  function submit() {
    const missingSite = lines.findIndex((l) => !l.description.trim());
    if (missingSite >= 0) {
      setError(`Site #${missingSite + 1}: type the hoarding / media site name.`);
      return;
    }
    const missingRate = lines.findIndex((l) => !(Number(l.rate) > 0));
    if (missingRate >= 0) {
      setError(`Site #${missingRate + 1}: enter the rate (total for the duration).`);
      return;
    }
    const badQty = lines.findIndex((l) => {
      const q = Number(l.quantity ?? '1');
      return !(Number.isInteger(q) && q >= 1);
    });
    if (badQty >= 0) {
      setError(`Site #${badQty + 1}: quantity must be a whole number, 1 or more.`);
      return;
    }
    const badDates = lines.findIndex(
      (l) => l.hasCustomDates && l.startDate && l.endDate && new Date(l.endDate) < new Date(l.startDate),
    );
    if (badDates >= 0) {
      setError(`Site #${badDates + 1}: the end date is before the start date.`);
      return;
    }
    onAdd(lines.map(toInvoiceLine));
    onClose();
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? 'Edit Sites' : 'Add Site'}
      // Never taller than the screen: header, totals and buttons stay put; only the site list scrolls.
      className="max-w-5xl! flex max-h-[calc(100dvh-2rem)] flex-col"
    >
      <div className="flex min-h-0 flex-1 flex-col gap-4">
        <div className="flex shrink-0 items-center justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-gray-900">
              <Calendar className="h-4 w-4 text-[#8B2424]" />
              Media Sites &amp; Campaign Duration
            </h3>
            <p className="mt-0.5 text-xs text-gray-500">
              {editing
                ? 'Change, delete or add sites here — the invoice lines update when you save.'
                : 'The rate is the full price for the whole duration. Each site card is one invoice line; its Quantity becomes the line’s Qty.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setLines((prev) => [...prev, emptyLine(prev[prev.length - 1]?.taxPercent ?? 18, prev[prev.length - 1]?.taxType ?? 'GST')])}
            className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-rose-50 px-3 py-1.5 text-xs font-bold text-[#8B2424] transition hover:bg-rose-100"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Site
          </button>
        </div>


        <div className="min-h-32 flex-1 space-y-4 overflow-y-auto overscroll-contain pr-1">
          {lines.length === 0 && (
            <p className="rounded-xl border border-dashed border-gray-300 px-4 py-6 text-center text-xs text-gray-500">
              All sites removed. Save to take them off the invoice, or use <strong>Add Site</strong> to add one.
            </p>
          )}
          {lines.map((item, index) => {
            const c = computed[index];
            return (
              <div key={index} className="space-y-2.5 rounded-xl border border-gray-200/90 bg-white p-3 shadow-2xs">
                {/* Header: badge, chosen site, dates toggle, remove */}
                <div className="flex items-center justify-between gap-2 border-b border-gray-100 pb-2">
                  <div className="flex items-center gap-2 truncate">
                    <span className="shrink-0 rounded-md bg-rose-50 px-2 py-0.5 text-[11px] font-bold text-[#8B2424]">
                      Site #{index + 1}
                    </span>
                    {item.description.trim() && (
                      <span className="max-w-md truncate text-[11px] font-medium text-gray-500">{item.description}</span>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <label className="inline-flex cursor-pointer select-none items-center gap-1.5 text-[11px] text-gray-500 hover:text-gray-700">
                      <input
                        type="checkbox"
                        checked={item.hasCustomDates}
                        onChange={(e) => change(index, 'hasCustomDates', e.target.checked)}
                        className="rounded border-gray-300 text-[#8B2424] focus:ring-[#8B2424]"
                      />
                      Specify Dates
                    </label>
                    {(editing || lines.length > 1) && (
                      <button
                        type="button"
                        onClick={() => setLines((prev) => prev.filter((_, i) => i !== index))}
                        className="p-1 text-gray-400 transition hover:text-rose-600"
                        title="Delete Site"
                        aria-label={`Delete site #${index + 1}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Row 1: site + HSN + size */}
                <div className="grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-2 lg:grid-cols-12">
                  <div className="sm:col-span-2 lg:col-span-6">
                    <label className="mb-1 block text-[10px] font-bold uppercase text-gray-400">
                      Choose Hoarding / Media Site *
                    </label>
                    <input
                      type="text"
                      value={item.description}
                      maxLength={300}
                      placeholder="Type the site name, e.g. ATR-005 - Vijay Nagar (Billboard, Indore)"
                      onChange={(e) => change(index, 'description', e.target.value)}
                      className={inputCls}
                    />
                  </div>
                  <div className="lg:col-span-2">
                    <label className="mb-1 block text-[10px] font-bold uppercase text-gray-400">
                      HSN/SAC <span className="font-medium normal-case">(optional)</span>
                    </label>
                    <input
                      type="text"
                      value={item.hsn}
                      maxLength={12}
                      placeholder="Optional"
                      onChange={(e) => change(index, 'hsn', e.target.value.replace(/\s/g, ''))}
                      className={inputCls}
                    />
                  </div>
                  <div className="lg:col-span-4">
                    <label className="mb-1 block text-[10px] font-bold uppercase text-gray-400">
                      Size (Height × Length, ft) <span className="font-medium normal-case">(optional)</span>
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={item.sizeHeight}
                        onChange={(e) => change(index, 'sizeHeight', e.target.value)}
                        placeholder="Height"
                        maxLength={20}
                        aria-label="Height (ft)"
                        className={`${inputCls} min-w-0`}
                      />
                      <span className="shrink-0 text-gray-400">×</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={item.sizeLength}
                        onChange={(e) => change(index, 'sizeLength', e.target.value)}
                        placeholder="Length"
                        maxLength={20}
                        aria-label="Length (ft)"
                        className={`${inputCls} min-w-0`}
                      />
                      <span className="shrink-0 text-[10px] font-semibold text-gray-400">ft</span>
                    </div>
                  </div>
                </div>

                {/* Row 2: duration, rate, quantity, discount, tax */}
                <div className="grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-2 lg:grid-cols-5">
                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <label className="block text-[10px] font-bold uppercase text-gray-400">
                        Duration (days) <span className="font-medium normal-case">(optional)</span>
                      </label>
                      <div className="flex gap-0.5">
                        {[15, 30, 60].map((d) => (
                          <button
                            key={d}
                            type="button"
                            onClick={() => change(index, 'days', item.days === String(d) ? '' : String(d))}
                            className={`rounded px-1 text-[9px] font-bold transition ${
                              item.days === String(d)
                                ? 'bg-[#8B2424] text-white'
                                : 'bg-gray-100 text-gray-500 hover:bg-gray-200'
                            }`}
                          >
                            {d}d
                          </button>
                        ))}
                      </div>
                    </div>
                    <input
                      type="number"
                      min={1}
                      step={1}
                      value={item.days}
                      placeholder="e.g. 30"
                      onChange={(e) => change(index, 'days', e.target.value)}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label
                      className="mb-1 block text-[10px] font-bold uppercase text-gray-400"
                      title="Full price for the whole duration and all the sites — not multiplied by days or by Quantity"
                    >
                      Rate (₹) * <span className="font-medium normal-case">total for duration</span>
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={item.rate}
                      placeholder="e.g. 50000"
                      onChange={(e) => change(index, 'rate', e.target.value)}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label
                      className="mb-1 block text-[10px] font-bold uppercase text-gray-400"
                      title="How many sites with these same details — shown as Qty on the invoice; the Rate is not multiplied by it"
                    >
                      Quantity *
                    </label>
                    <input
                      type="number"
                      min={1}
                      step={1}
                      value={item.quantity ?? '1'}
                      placeholder="1"
                      onChange={(e) => change(index, 'quantity', e.target.value)}
                      onBlur={(e) => {
                        const q = Math.floor(Number(e.target.value));
                        change(index, 'quantity', String(q >= 1 ? q : 1));
                      }}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] font-bold uppercase text-gray-400">Discount (%)</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={item.discountPercent || 0}
                      onChange={(e) =>
                        change(index, 'discountPercent', Math.min(100, Math.max(0, Number(e.target.value))))
                      }
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] font-bold uppercase text-gray-400">Tax (GST / IGST)</label>
                    <select
                      value={taxKey(item.taxPercent ?? 18, item.taxType ?? 'GST')}
                      onChange={(e) => {
                        const { rate, type } = parseTaxKey(e.target.value);
                        setLines((prev) =>
                          prev.map((l, i) => (i === index ? { ...l, taxPercent: rate, taxType: type } : l)),
                        );
                      }}
                      className="h-9 w-full rounded-lg border border-gray-200 bg-white py-0 pl-2.5 pr-8 text-xs font-bold leading-9 text-gray-900 outline-none focus:border-[#8B2424]"
                    >
                      <optgroup label="GST (CGST + SGST)">
                        {INVOICE_TAX_OPTIONS.filter((o) => o.type === 'GST').map((o) => (
                          <option key={o.key} value={o.key}>
                            {o.label}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="IGST (inter-state)">
                        {INVOICE_TAX_OPTIONS.filter((o) => o.type === 'IGST').map((o) => (
                          <option key={o.key} value={o.key}>
                            {o.label}
                          </option>
                        ))}
                      </optgroup>
                      {/* Keep an older rate (e.g. 28%) visible if a site still has it */}
                      {!INVOICE_TAX_OPTIONS.some((o) => o.key === taxKey(item.taxPercent, item.taxType ?? 'GST')) && (
                        <option value={taxKey(item.taxPercent, item.taxType ?? 'GST')}>
                          {item.taxPercent}% {item.taxType ?? 'GST'}
                        </option>
                      )}
                    </select>
                  </div>
                </div>

                {/* Optional site description */}
                <div className="text-xs">
                  <label className="mb-1 block text-[10px] font-bold uppercase text-gray-400">
                    Site Description <span className="font-medium normal-case">(optional)</span>
                  </label>
                  <textarea
                    rows={2}
                    maxLength={400}
                    value={item.siteDescription ?? ''}
                    placeholder="Describe the site, e.g. facing main road, near Vijay Nagar square, front-lit, high traffic visibility"
                    onChange={(e) => change(index, 'siteDescription', e.target.value)}
                    className="w-full resize-y rounded-lg border border-gray-200 bg-white px-2.5 py-2 text-xs text-gray-900 outline-none placeholder:text-gray-400 focus:border-[#8B2424]"
                  />
                </div>

                {/* Optional dates */}
                {item.hasCustomDates && (
                  <div className="grid grid-cols-1 gap-3 rounded-lg border border-gray-200/80 bg-gray-50/70 p-2.5 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[10px] font-bold uppercase text-gray-400">Start Date</label>
                      <input
                        type="date"
                        value={item.startDate}
                        onChange={(e) => change(index, 'startDate', e.target.value)}
                        className="h-8 w-full rounded-md border border-gray-200 px-2 text-xs text-gray-900 outline-none focus:border-[#8B2424]"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[10px] font-bold uppercase text-gray-400">End Date</label>
                      <input
                        type="date"
                        value={item.endDate}
                        onChange={(e) => change(index, 'endDate', e.target.value)}
                        className="h-8 w-full rounded-md border border-gray-200 px-2 text-xs text-gray-900 outline-none focus:border-[#8B2424]"
                      />
                    </div>
                  </div>
                )}

                {/* Line summary */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 pt-1.5 text-xs">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-gray-500">
                    <span>
                      Duration: <strong className="text-gray-800">{durationLabel(c.days)}</strong>
                    </span>
                    <span>&bull;</span>
                    <span>
                      Base: <strong className="text-gray-800">{rupees(c.base)}</strong>
                      {c.qty > 1 && (
                        <span className="text-gray-400">
                          {' '}
                          ({c.qty} sites · {rupees(c.unitRate)} each)
                        </span>
                      )}
                    </span>
                    {c.disc > 0 && (
                      <>
                        <span>&bull;</span>
                        <span>
                          Discount: <strong className="text-emerald-700">-{rupees(c.disc)}</strong>
                        </span>
                      </>
                    )}
                    {splitTax(c.tax, item.taxPercent, item.taxType ?? 'GST').map((part) => (
                      <span key={part.label} className="contents">
                        <span>&bull;</span>
                        <span>
                          {part.label}: <strong className="text-gray-800">{rupees(part.amount)}</strong>
                        </span>
                      </span>
                    ))}
                  </div>
                  <span className="font-bold text-[#8B2424]">Line Total: {rupees(c.taxable)}</span>
                </div>
              </div>
            );
          })}
        </div>

        {/* Totals + actions */}
        <div className="flex shrink-0 flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-h-[1rem] text-xs font-medium text-red-600">{error}</div>
          <div className="w-full space-y-1.5 rounded-xl border border-gray-200 bg-gray-50 p-4 text-xs sm:w-80">
            <div className="flex justify-between text-gray-600">
              <span>Gross Total:</span>
              <strong className="text-gray-900">{rupees(gross)}</strong>
            </div>
            {totalDisc > 0 && (
              <div className="flex justify-between text-gray-600">
                <span>Discount:</span>
                <strong className="text-emerald-700">-{rupees(totalDisc)}</strong>
              </div>
            )}
            <div className="flex justify-between text-gray-600">
              <span>Taxable Subtotal:</span>
              <strong className="text-gray-900">{rupees(taxable)}</strong>
            </div>
            {taxRows.map((row) => (
              <div key={row.label} className="flex justify-between text-gray-600">
                <span>{row.label}:</span>
                <strong className="text-gray-900">{rupees(row.amount)}</strong>
              </div>
            ))}
            <div className="flex justify-between text-gray-600">
              <span>Total Tax:</span>
              <strong className="text-gray-900">{rupees(tax)}</strong>
            </div>
            <div className="flex justify-between border-t border-gray-200 pt-2 text-sm font-bold text-[#8B2424]">
              <span>Total:</span>
              <span>{rupees(taxable + tax)}</span>
            </div>
          </div>
        </div>

        <div className="flex shrink-0 justify-end gap-2 border-t border-gray-100 pt-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-gray-200 px-4 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={submit}
            className="rounded-lg bg-[#8B2424] px-4 py-2 text-xs font-bold text-white hover:bg-[#A8383B]"
          >
            {editing
              ? lines.length === 0
                ? 'Save — remove all sites'
                : `Save ${lines.length} site${lines.length === 1 ? '' : 's'}`
              : `Add ${lines.length > 1 ? `${lines.length} sites` : 'site'} to invoice`}
          </button>
        </div>
      </div>
    </Modal>
  );
}
