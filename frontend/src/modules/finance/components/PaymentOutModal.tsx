'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Search, X } from 'lucide-react';

import { getPurchaseOrders, recordPurchaseOrderPayment } from '@/modules/purchase-orders/api';
import { formatDate, getCampaignName, getVendorName } from '@/modules/purchase-orders/format';
import type { POPaymentMethod, PurchaseOrder } from '@/modules/purchase-orders/types';
import type { PaymentOutCategory } from '../types';

interface PaymentOutModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  /** Opened from a Purchase Invoice: that invoice is selected and locked. */
  purchaseInvoiceId?: string;
  /** Kept for older callers; the Purchase Invoice now supplies campaign / vendor. */
  defaultCampaignId?: string;
}

const today = () => new Date().toISOString().slice(0, 10);
const rupees = (n: number) => `₹${(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

const total = (pi: PurchaseOrder) => pi.totalAmount || 0;
const balance = (pi: PurchaseOrder) => Math.max(0, pi.balanceAmount ?? total(pi) - (pi.paidAmount || 0));
/** A Purchase Invoice that can still be paid. */
const isPayable = (pi: PurchaseOrder) =>
  pi.status !== 'Draft' && pi.status !== 'Cancelled' && balance(pi) > 0.005;

const piNumber = (pi: PurchaseOrder) => pi.purchaseInvoiceNumber || pi.poNumber;

/**
 * Record Vendor Payment — against a Purchase Invoice. Picking the invoice fills in the
 * vendor, campaign and amounts; the payment is saved as a Vendor Payment linked to the
 * invoice, so it shows in the invoice's Payment History and lowers its balance.
 */
export function PaymentOutModal({ isOpen, onClose, onSuccess, purchaseInvoiceId }: PaymentOutModalProps) {
  const [invoices, setInvoices] = useState<PurchaseOrder[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedId, setSelectedId] = useState(purchaseInvoiceId || '');
  const [query, setQuery] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);

  const [amountRupees, setAmountRupees] = useState('');
  const [paidAt, setPaidAt] = useState(today());
  const [method, setMethod] = useState<POPaymentMethod>('bank_transfer');
  const [category, setCategory] = useState<PaymentOutCategory>('media_cost');
  const [vendorInvoice, setVendorInvoice] = useState('');
  const [transactionId, setTransactionId] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Fresh form each time it opens; load the Purchase Invoices.
  useEffect(() => {
    if (!isOpen) return;
    setSelectedId(purchaseInvoiceId || '');
    setQuery('');
    setAmountRupees('');
    setPaidAt(today());
    setMethod('bank_transfer');
    setCategory('media_cost');
    setVendorInvoice('');
    setTransactionId('');
    setNotes('');
    setError(null);

    let cancelled = false;
    setLoading(true);
    getPurchaseOrders({ documentType: 'purchase_invoice' })
      .then((res) => {
        if (!cancelled) setInvoices(res.data || []);
      })
      .catch(() => {
        if (!cancelled) setInvoices([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, purchaseInvoiceId]);

  useEffect(() => {
    if (!pickerOpen) return;
    const onDown = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) setPickerOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [pickerOpen]);

  const payable = useMemo(() => {
    const term = query.trim().toLowerCase();
    return invoices.filter(isPayable).filter((pi) => {
      if (!term) return true;
      return [piNumber(pi), pi.poNumber, pi.vendorInvoiceNumber, getVendorName(pi.vendorId, pi.vendorName), getCampaignName(pi.campaignId, pi.campaignName)]
        .filter(Boolean)
        .some((s) => String(s).toLowerCase().includes(term));
    });
  }, [invoices, query]);

  const selected = useMemo(() => invoices.find((pi) => pi._id === selectedId) || null, [invoices, selectedId]);

  if (!isOpen) return null;

  const choose = (pi: PurchaseOrder) => {
    setSelectedId(pi._id);
    setPickerOpen(false);
    setError(null);
    setVendorInvoice(pi.vendorInvoiceNumber || '');
  };

  const due = selected ? balance(selected) : 0;
  const amount = parseFloat(amountRupees);
  const amountOk = Number.isFinite(amount) && amount > 0;
  const after = Math.max(0, Math.round((due - (amountOk ? amount : 0)) * 100) / 100);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!selected) return setError('Select the Purchase Invoice this payment is for');
    if (!amountOk) return setError('Enter the amount paid');
    if (amount > due + 0.005) return setError(`The amount is more than the balance due (${rupees(due)})`);
    if (!paidAt) return setError('Enter the payment date');
    if (method !== 'cash' && !transactionId.trim()) {
      return setError(method === 'cheque' ? 'Enter the cheque number' : 'Enter the transaction / UTR reference');
    }

    setSubmitting(true);
    try {
      await recordPurchaseOrderPayment(selected._id, {
        amount: Math.round(amount * 100) / 100,
        paidAt,
        method,
        category,
        transactionId: method === 'cash' ? '' : transactionId.trim(),
        vendorInvoice: vendorInvoice.trim(),
        notes: notes.trim(),
      });
      onSuccess();
      onClose();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : (err as { message?: string })?.message || 'Failed to record vendor payment';
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const field =
    'w-full px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-[#6E1D1D] focus:border-[#6E1D1D] text-slate-900 transition-colors';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full border border-slate-200 animate-in fade-in zoom-in duration-200">
        {/* Header */}
        <div className="p-5 border-b border-slate-200 flex items-center justify-between bg-slate-50/70 rounded-t-2xl">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 flex items-center justify-center bg-[#6E1D1D] text-white rounded-lg font-bold text-sm shadow-2xs">
              ₹
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">Record Vendor Payment</h3>
              <p className="text-xs text-slate-500">Paid against a purchase invoice</p>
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

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && <div className="p-3 text-xs bg-red-50 border border-red-200 text-red-700 rounded-lg">{error}</div>}

          {/* Purchase Invoice picker */}
          <div ref={pickerRef} className="relative">
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Select Purchase Invoice <span className="text-red-500">*</span>
            </label>
            <button
              type="button"
              disabled={!!purchaseInvoiceId}
              onClick={() => setPickerOpen((o) => !o)}
              className={`${field} flex items-center justify-between gap-2 text-left disabled:bg-slate-50 disabled:cursor-default`}
            >
              {selected ? (
                <span className="truncate">
                  <span className="font-bold font-mono">{piNumber(selected)}</span>
                  <span className="text-slate-500"> · {getVendorName(selected.vendorId, selected.vendorName)}</span>
                </span>
              ) : (
                <span className="text-slate-400">{loading ? 'Loading purchase invoices…' : 'Select a purchase invoice…'}</span>
              )}
              {!purchaseInvoiceId && <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />}
            </button>

            {pickerOpen && (
              <div className="absolute z-20 mt-1 w-full rounded-xl border border-slate-200 bg-white shadow-xl">
                <div className="relative border-b border-slate-100 p-2">
                  <Search className="absolute left-4 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    autoFocus
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search invoice #, vendor, vendor bill #, campaign…"
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-2 text-xs focus:border-[#6E1D1D] focus:bg-white focus:outline-none"
                  />
                </div>
                <ul className="max-h-72 overflow-y-auto py-1">
                  {loading ? (
                    <li className="px-3 py-4 text-center text-xs text-slate-400">Loading purchase invoices…</li>
                  ) : payable.length === 0 ? (
                    <li className="px-3 py-4 text-center text-xs text-slate-400">
                      {query ? 'No unpaid purchase invoice matches.' : 'No purchase invoices with a balance due.'}
                    </li>
                  ) : (
                    payable.map((pi) => (
                      <li key={pi._id}>
                        <button
                          type="button"
                          onClick={() => choose(pi)}
                          className={`w-full px-3 py-2 text-left hover:bg-[#F8E6E6] ${pi._id === selectedId ? 'bg-[#F8E6E6]/60' : ''}`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-xs">
                              <span className="font-bold font-mono text-slate-900">{piNumber(pi)}</span>
                              <span className="text-slate-600"> · {getVendorName(pi.vendorId, pi.vendorName)}</span>
                            </span>
                            <span className="shrink-0 text-xs font-bold text-[#6E1D1D]">{rupees(balance(pi))} due</span>
                          </div>
                          <div className="mt-0.5 flex items-center justify-between gap-2 text-[10px] text-slate-500">
                            <span className="truncate">
                              Total {rupees(total(pi))}
                              {pi.vendorInvoiceNumber ? ` · Bill ${pi.vendorInvoiceNumber}` : ''}
                            </span>
                            <span className="shrink-0">{formatDate(pi.purchaseInvoiceDate || pi.convertedAt || pi.createdAt)}</span>
                          </div>
                        </button>
                      </li>
                    ))
                  )}
                </ul>
              </div>
            )}
          </div>

          {/* Filled from the Purchase Invoice */}
          {selected && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs">
              <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
                <span className="text-slate-500">Vendor</span>
                <span className="text-right font-semibold text-slate-900 truncate">
                  {getVendorName(selected.vendorId, selected.vendorName)}
                </span>
                <span className="text-slate-500">Campaign</span>
                <span className="text-right font-semibold text-slate-900 truncate">
                  {getCampaignName(selected.campaignId, selected.campaignName)}
                </span>
                <span className="text-slate-500">Invoice date</span>
                <span className="text-right text-slate-800">
                  {formatDate(selected.purchaseInvoiceDate || selected.convertedAt || selected.createdAt)}
                </span>
                {selected.vendorInvoiceNumber && (
                  <>
                    <span className="text-slate-500">Vendor bill no.</span>
                    <span className="text-right font-mono text-slate-800">{selected.vendorInvoiceNumber}</span>
                  </>
                )}
                <span className="text-slate-500">Invoice total</span>
                <span className="text-right font-semibold text-slate-900">{rupees(total(selected))}</span>
                <span className="text-slate-500">Paid so far</span>
                <span className="text-right font-semibold text-emerald-700">{rupees(selected.paidAmount || 0)}</span>
                <span className="text-slate-500 font-semibold">Balance due</span>
                <span className="text-right font-bold text-[#6E1D1D]">{rupees(due)}</span>
              </div>
            </div>
          )}

          {/* Amount & Category */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="block text-xs font-semibold text-slate-700">
                  Amount Paid (₹) <span className="text-red-500">*</span>
                </label>
                {selected && (
                  <button
                    type="button"
                    onClick={() => setAmountRupees(String(due))}
                    className="text-[11px] font-semibold text-[#6E1D1D] hover:underline"
                  >
                    Full balance
                  </button>
                )}
              </div>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-semibold text-slate-400 pointer-events-none">₹</span>
                <input
                  type="number"
                  min="0.01"
                  step="any"
                  placeholder="e.g. 30000"
                  value={amountRupees}
                  onChange={(e) => setAmountRupees(e.target.value)}
                  disabled={!selected}
                  required
                  className="w-full pl-9 pr-3 py-2 text-sm font-semibold font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-[#6E1D1D] focus:border-[#6E1D1D] text-slate-900 transition-colors disabled:bg-slate-50"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Expense Category <span className="text-red-500">*</span>
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as PaymentOutCategory)}
                required
                className={field}
              >
                <option value="media_cost">Media Cost (Billboard/Site)</option>
                <option value="production_cost">Production (Printing/Flex)</option>
                <option value="logistics">Logistics & Mounting</option>
                <option value="other">Other Overhead</option>
              </select>
            </div>
          </div>
          {selected && amountOk && (
            <p className={`-mt-2 text-[11px] ${amount > due + 0.005 ? 'text-red-600 font-semibold' : 'text-slate-500'}`}>
              {amount > due + 0.005
                ? `More than the balance due (${rupees(due)})`
                : after > 0
                ? `${rupees(after)} will still be due on ${piNumber(selected)}`
                : `Clears ${piNumber(selected)} in full`}
            </p>
          )}

          {/* Date & Method */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Payment Date <span className="text-red-500">*</span>
              </label>
              <input type="date" value={paidAt} onChange={(e) => setPaidAt(e.target.value)} max={today()} required className={field} />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Payment Method <span className="text-red-500">*</span>
              </label>
              <select
                value={method}
                onChange={(e) => {
                  const m = e.target.value as POPaymentMethod;
                  setMethod(m);
                  if (m === 'cash') setTransactionId('');
                }}
                required
                className={field}
              >
                <option value="bank_transfer">Bank Transfer (NEFT/RTGS)</option>
                <option value="upi">UPI / QR Code</option>
                <option value="cheque">Cheque</option>
                <option value="credit_card">Credit Card</option>
                <option value="cash">Cash</option>
              </select>
            </div>
          </div>

          {/* Vendor Invoice & Reference */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Vendor Invoice No.</label>
              <input
                type="text"
                placeholder="e.g. INV-2026-881"
                value={vendorInvoice}
                onChange={(e) => setVendorInvoice(e.target.value)}
                className={`${field} font-mono`}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                {method === 'cheque' ? 'Cheque No.' : 'Txn / UTR Reference'}
                {method === 'cash' ? (
                  <span className="text-slate-400 font-normal ml-1.5">(Not for cash)</span>
                ) : (
                  <span className="text-red-500"> *</span>
                )}
              </label>
              <input
                type="text"
                placeholder={method === 'cash' ? 'Not applicable for cash payments' : 'e.g. UTR-HDFC-99281726'}
                value={method === 'cash' ? '' : transactionId}
                onChange={(e) => setTransactionId(e.target.value)}
                disabled={method === 'cash'}
                className={`w-full px-3 py-2 text-xs border rounded-lg focus:outline-none font-mono transition-colors ${
                  method === 'cash'
                    ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                    : 'bg-white border-slate-200 focus:ring-1 focus:ring-[#6E1D1D] focus:border-[#6E1D1D] text-slate-900'
                }`}
              />
            </div>
          </div>

          {/* Notes */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Notes & Remarks</label>
            <textarea
              rows={2}
              placeholder="Optional remarks..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className={`${field} resize-y`}
            />
          </div>

          {/* Footer */}
          <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2.5">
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
              disabled={submitting || !selected}
              className="px-5 py-2 text-xs font-semibold bg-[#6E1D1D] hover:bg-[#581717] text-white rounded-lg shadow-2xs transition-colors flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Saving...' : 'Record Payment'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
