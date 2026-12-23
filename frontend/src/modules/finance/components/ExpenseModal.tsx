'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { FileText, Plus, Trash2, X } from 'lucide-react';
import { openProtectedFile } from '@/shared/api/open-file';

import {
  ASSET_CATEGORIES,
  BILL_ACCEPT,
  MAX_BILL_FILES,
  EXPENSE_CATEGORIES,
  EXPENSE_ITEM_SUGGESTIONS,
  EXPENSE_METHODS,
  EXPENSE_UNITS,
  computeExpenseTotals,
  expensesApi,
  expenseCategoryLabel,
  expenseCategoryValue,
  isPresetCategory,
  type Expense,
  type ExpenseBillFile,
  type ExpenseMethod,
} from '../expenses';
import { formatPaise, toDateInput } from '../utils/formatters';
import { SearchSelect } from '@/shared/ui/search-select';
import { INVOICE_TAX_OPTIONS, parseTaxKey, taxBreakdown, taxKey, taxSplitText, type InvoiceTaxType } from '../tax';

const today = () => new Date().toISOString().slice(0, 10);
/** "12,500.50" / "12500.5" → paise. Blank or invalid → 0. */
const toPaise = (rupees: string) => {
  const n = parseFloat(rupees.replace(/,/g, ''));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0;
};

type Row = { key: number; name: string; quantity: string; unit: string; rate: string; gstRate: number; gstType: InvoiceTaxType };

let rowSeq = 0;
const newRow = (): Row => ({ key: ++rowSeq, name: '', quantity: '1', unit: 'pcs', rate: '', gstRate: 0, gstType: 'GST' });
/** Select value for a row's tax: an invoice tax key like 'GST-0' / 'GST-18' / 'IGST-5'. */
const rowTaxKey = (r: Pick<Row, 'gstRate' | 'gstType'>) => taxKey(r.gstRate, r.gstType);
const isBlank = (r: Row) => !r.name.trim() && !r.rate.trim();

const rupeesText = (paise: number) => (paise > 0 ? String(paise / 100) : '');

/** Rows for editing. An expense saved before itemised bills becomes one line for the whole amount. */
const rowsOf = (e: Expense): Row[] =>
  e.items.length
    ? e.items.map((i) => ({
        key: ++rowSeq,
        name: i.name,
        quantity: String(i.quantity),
        unit: i.unit,
        rate: rupeesText(i.rate),
        gstRate: i.gstRate,
        gstType: i.gstType,
      }))
    : [{ ...newRow(), name: e.title, rate: rupeesText(e.amount) }];

/** The summary used when none is typed: "Laptop × 10 + 2 more" (same as the server's). */
const titleFor = (items: Array<{ name: string; quantity: number }>) => {
  const filled = items.filter((i) => i.name);
  if (!filled.length) return '';
  const f = filled[0];
  const head = f.quantity === 1 ? f.name : `${f.name} × ${+f.quantity.toFixed(3)}`;
  return (filled.length > 1 ? `${head} + ${filled.length - 1} more` : head).slice(0, 150);
};

/**
 * Record Expense: an itemised bill for any company expense (10 laptops, a month
 * of water cans, rent, a cab ride…). Item names can be picked from suggestions
 * or typed by hand. The server recomputes every total from the lines.
 */
export function ExpenseModal({
  isOpen,
  onClose,
  onSuccess,
  expense,
}: {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  /** Edit this expense instead of recording a new one. */
  expense?: Expense | null;
}) {
  // Bill details
  // A preset key, or a category typed in by hand.
  const [category, setCategory] = useState<string>('office_supplies');
  const [title, setTitle] = useState('');
  const [paidTo, setPaidTo] = useState('');
  const [vendorGstin, setVendorGstin] = useState('');
  const [billNumber, setBillNumber] = useState('');
  const [billDate, setBillDate] = useState('');
  // Items
  const [rows, setRows] = useState<Row[]>(() => [newRow()]);
  const [ratesIncludeGst, setRatesIncludeGst] = useState(false);
  const [otherCharges, setOtherCharges] = useState('');
  const [discount, setDiscount] = useState('');
  // Payment
  const [paidAt, setPaidAt] = useState(today());
  const [method, setMethod] = useState<ExpenseMethod>('bank_transfer');
  const [transactionId, setTransactionId] = useState('');
  const [isAsset, setIsAsset] = useState(false);
  const [notes, setNotes] = useState('');
  // Optional bill: files already saved with this expense, and new ones picked now.
  const [savedBills, setSavedBills] = useState<ExpenseBillFile[]>([]);
  const [newBills, setNewBills] = useState<File[]>([]);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setCategory('office_supplies');
    setTitle('');
    setPaidTo('');
    setVendorGstin('');
    setBillNumber('');
    setBillDate('');
    setRows([newRow()]);
    setRatesIncludeGst(false);
    setOtherCharges('');
    setDiscount('');
    setPaidAt(today());
    setMethod('bank_transfer');
    setTransactionId('');
    setIsAsset(false);
    setNotes('');
    setSavedBills(expense?.billFiles ?? []);
    setNewBills([]);
    setError(null);
    if (!expense) return;
    setCategory(expense.category);
    // A summary built from the items is left blank, so it follows the edited items.
    setTitle(expense.title === titleFor(expense.items) ? '' : expense.title);
    setPaidTo(expense.paidTo);
    setVendorGstin(expense.vendorGstin);
    setBillNumber(expense.billNumber);
    setBillDate(toDateInput(expense.billDate));
    setRows(rowsOf(expense));
    setRatesIncludeGst(expense.ratesIncludeGst);
    setOtherCharges(rupeesText(expense.otherCharges));
    setDiscount(rupeesText(expense.discount));
    setPaidAt(toDateInput(expense.paidAt));
    setMethod(expense.method);
    setTransactionId(expense.transactionId);
    setIsAsset(expense.isAsset);
    setNotes(expense.notes);
  }, [isOpen, expense]);

  const suggestions = (isPresetCategory(category) && EXPENSE_ITEM_SUGGESTIONS[category]) || [];

  const itemInputs = useMemo(
    () =>
      rows.map((r) => ({
        name: r.name.trim(),
        quantity: parseFloat(r.quantity) || 0,
        unit: r.unit.trim() || 'pcs',
        rate: toPaise(r.rate),
        gstRate: r.gstRate,
        gstType: r.gstType,
      })),
    [rows],
  );
  const totals = useMemo(
    () =>
      computeExpenseTotals({
        items: itemInputs,
        ratesIncludeGst,
        otherCharges: toPaise(otherCharges),
        discount: toPaise(discount),
      }),
    [itemInputs, ratesIncludeGst, otherCharges, discount],
  );
  const totalQty = itemInputs.reduce((s, i) => s + (i.name ? i.quantity : 0), 0);

  if (!isOpen) return null;

  const updateRow = (key: number, patch: Partial<Row>) =>
    setRows((rs) =>
      rs.map((r) => {
        if (r.key !== key) return r;
        const next = { ...r, ...patch };
        // Picking a suggested item fills its usual unit and GST.
        if (patch.name !== undefined) {
          const typed = patch.name.trim().toLowerCase();
          const hit = suggestions.find((s) => s.name.toLowerCase() === typed);
          if (hit) {
            next.unit = hit.unit;
            next.gstRate = hit.gst ?? 0;
            next.gstType = r.gstType || 'GST';
          }
        }
        return next;
      }),
    );
  const removeRow = (key: number) => setRows((rs) => (rs.length > 1 ? rs.filter((r) => r.key !== key) : [newRow()]));

  const changeCategory = (picked: string) => {
    const c = expenseCategoryValue(picked);
    setCategory(c);
    setIsAsset(isPresetCategory(c) && ASSET_CATEGORIES.includes(c));
  };

  const autoTitle = titleFor(itemInputs);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const used = rows.map((r, idx) => ({ r, i: itemInputs[idx] })).filter(({ r }) => !isBlank(r));
    if (!used.length) return setError('Add at least one item with its rate');
    for (const [n, { i }] of used.entries()) {
      if (!i.name) return setError(`Item ${n + 1}: enter the item name`);
      if (!(i.quantity > 0)) return setError(`Item ${n + 1} (${i.name}): quantity must be more than 0`);
      if (!(i.rate > 0)) return setError(`Item ${n + 1} (${i.name}): enter the rate per ${i.unit}`);
    }
    if (vendorGstin.trim() && !/^[0-9]{2}[A-Z0-9]{13}$/i.test(vendorGstin.trim())) {
      return setError('GSTIN must be 15 characters, e.g. 23ABCDE1234F1Z5');
    }
    const items = used.map(({ i }) => i);
    const final = computeExpenseTotals({ items, ratesIncludeGst, otherCharges: toPaise(otherCharges), discount: toPaise(discount) });
    if (final.amount <= 0) return setError('The total must be more than ₹0. Check the discount.');
    if (!category.trim()) return setError('Choose or type a category');
    if (!paidAt) return setError('Enter the payment date');

    setSubmitting(true);
    try {
      const data = {
        title: title.trim() || undefined,
        category,
        paidTo: paidTo.trim() || undefined,
        vendorGstin: vendorGstin.trim().toUpperCase() || undefined,
        billNumber: billNumber.trim() || undefined,
        billDate: billDate || undefined,
        items,
        ratesIncludeGst,
        otherCharges: toPaise(otherCharges),
        discount: toPaise(discount),
        isAsset,
        paidAt,
        method,
        transactionId: method === 'cash' ? undefined : transactionId.trim() || undefined,
        notes: notes.trim() || undefined,
      };
      const saved = expense ? await expensesApi.update(expense.id, data) : await expensesApi.create(data);
      if (newBills.length > 0) {
        try {
          await expensesApi.uploadBill(saved.expense.id, newBills);
        } catch (uploadErr: unknown) {
          // The expense itself is saved: close, and say the bill still needs attaching.
          onSuccess();
          onClose();
          alert(
            `Expense saved, but the bill could not be attached${uploadErr instanceof Error ? `: ${uploadErr.message}` : ''}. Open Edit on it to attach the bill again.`,
          );
          return;
        }
      }
      onSuccess();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : (err as { message?: string })?.message || 'Failed to save expense');
    } finally {
      setSubmitting(false);
    }
  };

  const field =
    'w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-[#6E1D1D] focus:border-[#6E1D1D] text-slate-900 transition-colors';
  const cell =
    'w-full px-2 py-1.5 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-1 focus:ring-[#6E1D1D] focus:border-[#6E1D1D] text-slate-900';
  /*
   * globals.css styles every <select> (14px text, large padding, unlayered so it beats
   * Tailwind utilities). These "!" overrides make the selects match the inputs beside them.
   */
  const cellSelect =
    'w-full !rounded-md !border !border-slate-200 !bg-white !py-1.5 !pl-2 !pr-7 !text-xs !leading-5 !text-slate-900 !bg-[length:0.875rem] !bg-[position:right_0.4rem_center] focus:!border-[#6E1D1D] focus:!ring-1 focus:!ring-[#6E1D1D] focus:!shadow-none';
  const fieldSelect =
    'w-full !rounded-lg !border !border-slate-200 !bg-white !py-2 !pl-3 !pr-8 !text-xs !leading-5 !text-slate-900 !bg-[position:right_0.6rem_center] focus:!border-[#6E1D1D] focus:!ring-1 focus:!ring-[#6E1D1D] focus:!shadow-none';
  const label = 'block text-xs font-semibold text-slate-700 mb-1.5';
  const sectionTitle = 'text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-3';
  const smallMoney =
    'w-28 px-2 py-1 text-xs text-right font-mono bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-1 focus:ring-[#6E1D1D]';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
      <div className="bg-white rounded-2xl shadow-2xl max-w-5xl w-full max-h-[92vh] flex flex-col overflow-hidden border border-slate-200 animate-in fade-in zoom-in duration-200">
        {/* Header */}
        <div className="p-5 border-b border-slate-200 flex items-center justify-between bg-slate-50/70 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 flex items-center justify-center bg-[#6E1D1D] text-white rounded-lg font-bold text-sm shadow-2xs">₹</div>
            <div>
              <h3 className="text-base font-bold text-slate-900">{expense ? 'Edit Expense' : 'Record Expense'}</h3>
              <p className="text-xs text-slate-500">Enter the bill item by item: what was bought, how many, and at what rate.</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
            title="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 flex flex-col min-h-0">
          <div className="flex-1 overflow-y-auto p-6 space-y-7">
            {error && <div className="p-3 text-xs bg-red-50 border border-red-200 text-red-700 rounded-lg">{error}</div>}

            {/* 1. Bill details */}
            <section>
              <h4 className={sectionTitle}>1. Bill details</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div>
                  <label className={label}>
                    Category <span className="text-red-500">*</span>
                  </label>
                  <SearchSelect
                    value={expenseCategoryLabel(category)}
                    options={EXPENSE_CATEGORIES.map((c) => c.label)}
                    placeholder="Pick or type a category"
                    allowCustom
                    emptyText="No match — keep typing and press Enter to use it"
                    className={`${field} pr-9`}
                    onChange={changeCategory}
                  />
                  <p className="mt-1 text-[11px] text-slate-400">Pick from the list, or type your own and press Enter</p>
                </div>
                <div>
                  <label className={label}>Paid To (shop / vendor / person)</label>
                  <input
                    type="text"
                    placeholder="e.g. Croma, water supplier"
                    value={paidTo}
                    onChange={(e) => setPaidTo(e.target.value)}
                    maxLength={150}
                    className={field}
                  />
                </div>
                <div>
                  <label className={label}>
                    Vendor GSTIN <span className="text-slate-400 font-normal">(if on bill)</span>
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. 23ABCDE1234F1Z5"
                    value={vendorGstin}
                    onChange={(e) => setVendorGstin(e.target.value.toUpperCase())}
                    maxLength={15}
                    className={`${field} font-mono uppercase`}
                  />
                </div>
                <div>
                  <label className={label}>Bill / Receipt No.</label>
                  <input
                    type="text"
                    placeholder="e.g. INV-2291"
                    value={billNumber}
                    onChange={(e) => setBillNumber(e.target.value)}
                    maxLength={100}
                    className={`${field} font-mono`}
                  />
                </div>
                <div>
                  <label className={label}>Bill Date</label>
                  <input type="date" value={billDate} onChange={(e) => setBillDate(e.target.value)} max={today()} className={field} />
                </div>
                <div>
                  <label className={label}>
                    Short Summary <span className="text-slate-400 font-normal">(optional)</span>
                  </label>
                  <input
                    type="text"
                    placeholder={autoTitle || 'e.g. Laptops for new sales team'}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    maxLength={150}
                    className={field}
                  />
                </div>
              </div>
            </section>

            {/* 2. Items */}
            <section>
              <div className="flex flex-wrap items-end justify-between gap-2 mb-3">
                <h4 className={`${sectionTitle} mb-0`}>2. Items</h4>
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={ratesIncludeGst}
                    onChange={(e) => setRatesIncludeGst(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#6E1D1D]"
                  />
                  Rates already include GST <span className="text-slate-400">(shop receipts / MRP)</span>
                </label>
              </div>

              <div className="rounded-xl border border-slate-200 overflow-x-auto">
                <table className="w-full min-w-190 text-xs">
                  <thead className="bg-slate-50 text-slate-500 font-bold uppercase tracking-wider text-[10px] border-b border-slate-200">
                    <tr>
                      <th className="px-3 py-2.5 text-left w-8">#</th>
                      <th className="px-2 py-2.5 text-left">
                        Item <span className="text-red-500">*</span>
                      </th>
                      <th className="px-2 py-2.5 text-left w-20">
                        Qty <span className="text-red-500">*</span>
                      </th>
                      <th className="px-2 py-2.5 text-left w-24">Unit</th>
                      <th className="px-2 py-2.5 text-left w-32">
                        Rate / unit (₹) <span className="text-red-500">*</span>
                      </th>
                      <th className="px-2 py-2.5 text-left w-36">Tax (GST / IGST)</th>
                      <th className="px-3 py-2.5 text-right w-32">Amount</th>
                      <th className="px-2 py-2.5 w-9" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rows.map((r, idx) => {
                      const line = totals.lines[idx];
                      return (
                        <tr key={r.key} className="align-top">
                          <td className="px-3 py-2 pt-3.5 text-slate-400 font-mono">{idx + 1}</td>
                          <td className="px-2 py-2">
                            <input
                              type="text"
                              list="expense-item-suggestions"
                              placeholder="Pick or type, e.g. Laptop, Water bottles"
                              value={r.name}
                              onChange={(e) => updateRow(r.key, { name: e.target.value })}
                              maxLength={200}
                              className={cell}
                            />
                          </td>
                          <td className="px-2 py-2">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={r.quantity}
                              onChange={(e) => updateRow(r.key, { quantity: e.target.value })}
                              className={`${cell} font-mono`}
                            />
                          </td>
                          <td className="px-2 py-2">
                            <input
                              type="text"
                              list="expense-unit-suggestions"
                              value={r.unit}
                              onChange={(e) => updateRow(r.key, { unit: e.target.value })}
                              maxLength={20}
                              className={cell}
                            />
                          </td>
                          <td className="px-2 py-2">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              placeholder="0.00"
                              value={r.rate}
                              onChange={(e) => updateRow(r.key, { rate: e.target.value })}
                              className={`${cell} font-mono`}
                            />
                          </td>
                          <td className="px-2 py-2">
                            <select
                              value={rowTaxKey(r)}
                              onChange={(e) => {
                                const { rate, type } = parseTaxKey(e.target.value);
                                updateRow(r.key, { gstRate: rate, gstType: type });
                              }}
                              className={cellSelect}
                              title={r.gstRate > 0 ? taxSplitText(r.gstRate, r.gstType) : 'No GST on this item'}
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
                              {/* Keep a rate that isn't in the list (e.g. 28%) visible */}
                              {r.gstRate > 0 && !INVOICE_TAX_OPTIONS.some((o) => o.key === rowTaxKey(r)) && (
                                <option value={rowTaxKey(r)}>
                                  {r.gstRate}% {r.gstType}
                                </option>
                              )}
                            </select>
                          </td>
                          <td className="px-3 py-2 pt-3 text-right">
                            <div className="font-mono font-semibold text-slate-900">{formatPaise(line?.total ?? 0)}</div>
                            {(line?.tax ?? 0) > 0 && (
                              <div className="text-[10px] text-slate-400 font-mono">
                                incl. {r.gstType} {formatPaise(line.tax)}
                              </div>
                            )}
                          </td>
                          <td className="px-2 py-2 pt-2.5">
                            <button
                              type="button"
                              onClick={() => removeRow(r.key)}
                              className="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-md transition-colors cursor-pointer"
                              title="Remove item"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setRows((rs) => [...rs, newRow()])}
                  disabled={rows.length >= 100}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#6E1D1D] bg-[#F8E6E6]/60 hover:bg-[#F8E6E6] border border-[#6E1D1D]/20 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" /> Add item
                </button>
                <span className="text-[11px] text-slate-500">
                  {rows.filter((r) => !isBlank(r)).length} item line(s) · total quantity {+totalQty.toFixed(3)}
                </span>
              </div>

              <datalist id="expense-item-suggestions">
                {suggestions.map((s) => (
                  <option key={s.name} value={s.name} />
                ))}
              </datalist>
              <datalist id="expense-unit-suggestions">
                {EXPENSE_UNITS.map((u) => (
                  <option key={u} value={u} />
                ))}
              </datalist>
            </section>

            {/* 3. Payment + totals */}
            <section className="grid grid-cols-1 lg:grid-cols-5 gap-6">
              <div className="lg:col-span-3 space-y-4">
                <h4 className={sectionTitle}>3. Payment</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className={label}>
                      Paid On <span className="text-red-500">*</span>
                    </label>
                    <input type="date" value={paidAt} onChange={(e) => setPaidAt(e.target.value)} max={today()} required className={field} />
                  </div>
                  <div>
                    <label className={label}>
                      Payment Method <span className="text-red-500">*</span>
                    </label>
                    <select
                      value={method}
                      onChange={(e) => {
                        const m = e.target.value as ExpenseMethod;
                        setMethod(m);
                        if (m === 'cash') setTransactionId('');
                      }}
                      className={fieldSelect}
                    >
                      {EXPENSE_METHODS.map((m) => (
                        <option key={m.value} value={m.value}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <label className={label}>
                    Transaction / Cheque / UTR Reference
                    {method === 'cash' && <span className="text-slate-400 font-normal ml-1.5">(Not applicable for Cash)</span>}
                  </label>
                  <input
                    type="text"
                    placeholder={method === 'cash' ? 'Not applicable for cash payments' : 'e.g. UTR-HDFC-99281726'}
                    value={method === 'cash' ? '' : transactionId}
                    onChange={(e) => setTransactionId(e.target.value)}
                    disabled={method === 'cash'}
                    maxLength={100}
                    className={`w-full px-3 py-2 text-xs border rounded-lg focus:outline-none font-mono transition-colors ${
                      method === 'cash'
                        ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                        : 'bg-white border-slate-200 focus:ring-1 focus:ring-[#6E1D1D] focus:border-[#6E1D1D] text-slate-900'
                    }`}
                  />
                </div>
                <div>
                  <label className={label}>Notes & Remarks</label>
                  <textarea
                    rows={2}
                    placeholder="e.g. Laptops issued to new sales joiners; warranty 3 years"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    maxLength={1000}
                    className={`${field} resize-y`}
                  />
                </div>
                {/* Bill upload (optional), saved with this expense */}
                <div>
                  <label className={label}>
                    Upload Bill <span className="font-normal text-slate-400">(optional · PDF / photo · up to {MAX_BILL_FILES})</span>
                  </label>
                  {(savedBills.length > 0 || newBills.length > 0) && (
                    <ul className="mb-2 space-y-1">
                      {savedBills.map((f) => (
                        <li key={f.key} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs">
                          <button
                            type="button"
                            onClick={() => f.url && openProtectedFile(f.url)}
                            className="flex min-w-0 items-center gap-1.5 text-left font-medium text-[#6E1D1D] hover:underline"
                          >
                            <FileText className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate">{f.name}</span>
                          </button>
                          <button
                            type="button"
                            title="Remove this bill"
                            onClick={async () => {
                              if (!expense || !confirm(`Remove "${f.name}" from this expense?`)) return;
                              try {
                                const res = await expensesApi.removeBill(expense.id, f.key);
                                setSavedBills(res.expense.billFiles);
                                onSuccess();
                              } catch (err) {
                                setError(err instanceof Error ? err.message : 'Could not remove the bill');
                              }
                            }}
                            className="shrink-0 text-slate-400 hover:text-red-600"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </li>
                      ))}
                      {newBills.map((f, i) => (
                        <li key={`${f.name}-${i}`} className="flex items-center justify-between gap-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs">
                          <span className="flex min-w-0 items-center gap-1.5 text-slate-700">
                            <FileText className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate">{f.name}</span>
                            <span className="shrink-0 text-slate-400">will upload on save</span>
                          </span>
                          <button
                            type="button"
                            title="Don't attach"
                            onClick={() => setNewBills((b) => b.filter((_, j) => j !== i))}
                            className="shrink-0 text-slate-400 hover:text-red-600"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {savedBills.length + newBills.length < MAX_BILL_FILES && (
                    <input
                      type="file"
                      accept={BILL_ACCEPT}
                      multiple
                      onChange={(e) => {
                        const picked = Array.from(e.target.files ?? []);
                        e.target.value = '';
                        const room = MAX_BILL_FILES - savedBills.length - newBills.length;
                        if (picked.length > room) setError(`Only ${MAX_BILL_FILES} bill files fit on one expense.`);
                        setNewBills((b) => [...b, ...picked.slice(0, room)]);
                      }}
                      className="block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-slate-700 hover:file:bg-slate-200"
                    />
                  )}
                </div>
                <label className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 bg-slate-50/60 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={isAsset}
                    onChange={(e) => setIsAsset(e.target.checked)}
                    className="mt-0.5 h-3.5 w-3.5 accent-[#6E1D1D]"
                  />
                  <span className="text-xs text-slate-700">
                    <span className="font-semibold">Keep as company asset</span>
                    <span className="block text-[11px] text-slate-500">
                      Tick for things that last for years (laptops, furniture, AC), not for things used up (water, tea, paper).
                    </span>
                  </span>
                </label>
              </div>

              <div className="lg:col-span-2">
                <h4 className={sectionTitle}>Bill total</h4>
                <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-2.5 text-xs">
                  <div className="flex justify-between text-slate-600">
                    <span>Subtotal {ratesIncludeGst && <span className="text-slate-400">(before GST)</span>}</span>
                    <span className="font-mono">{formatPaise(totals.subtotal)}</span>
                  </div>
                  {(() => {
                    const parts = taxBreakdown(
                      rows.map((r, idx) => ({ rate: r.gstRate, type: r.gstType, tax: totals.lines[idx]?.tax ?? 0 })),
                    );
                    return parts.length ? (
                      parts.map((p) => (
                        <div key={p.label} className="flex justify-between text-slate-600">
                          <span>{p.label}</span>
                          <span className="font-mono">{formatPaise(Math.round(p.amount))}</span>
                        </div>
                      ))
                    ) : (
                      <div className="flex justify-between text-slate-600">
                        <span>GST</span>
                        <span className="font-mono">{formatPaise(0)}</span>
                      </div>
                    );
                  })()}
                  <div className="flex items-center justify-between gap-3 text-slate-600">
                    <span>
                      Other charges <span className="text-slate-400">(delivery, installation)</span>
                    </span>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      placeholder="0"
                      value={otherCharges}
                      onChange={(e) => setOtherCharges(e.target.value)}
                      className={smallMoney}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-3 text-slate-600">
                    <span>Discount</span>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      placeholder="0"
                      value={discount}
                      onChange={(e) => setDiscount(e.target.value)}
                      className={smallMoney}
                    />
                  </div>
                  <div className="pt-2.5 mt-1 border-t border-slate-200 flex items-baseline justify-between">
                    <span className="text-sm font-bold text-slate-900">Total Paid</span>
                    <span className={`text-lg font-bold font-mono ${totals.amount < 0 ? 'text-red-600' : 'text-[#6E1D1D]'}`}>
                      {formatPaise(totals.amount)}
                    </span>
                  </div>
                </div>
              </div>
            </section>
          </div>

          {/* Footer */}
          <div className="px-6 py-4 border-t border-slate-200 bg-white flex items-center justify-between gap-3 shrink-0">
            <span className="text-xs text-slate-500">
              Total: <span className="font-mono font-bold text-slate-900">{formatPaise(Math.max(0, totals.amount))}</span>
            </span>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="px-4 py-2 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2 text-xs font-semibold bg-[#6E1D1D] hover:bg-[#581717] text-white rounded-lg shadow-2xs transition-colors disabled:opacity-50 cursor-pointer"
              >
                {submitting ? 'Saving...' : expense ? 'Save Changes' : 'Record Expense'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
