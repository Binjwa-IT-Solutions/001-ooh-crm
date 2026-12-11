'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Search, X } from 'lucide-react';
import { invoicesApi } from '../api';
import type { Invoice, PaymentMethod } from '../types';
import { formatDate, formatPaiseAmount } from '../utils/formatters';

interface PaymentInModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  /** Opened from an invoice: that invoice is selected and can't be changed. */
  invoiceId?: string;
  /** Kept for older callers; the invoice now supplies campaign / client. */
  defaultCampaignId?: string;
  defaultAmountRupees?: number;
  prefillData?: {
    campaignId?: string;
    clientId?: string;
    amountPaise?: number;
  };
}

const today = () => new Date().toISOString().slice(0, 10);

/** A sales invoice that can still take a payment. */
const isOpenInvoice = (inv: Invoice) =>
  inv.type === 'sales_invoice' && inv.status !== 'Cancelled' && (inv.balanceAmount || 0) > 0;

const isOverdue = (inv: Invoice) =>
  !!inv.dueDate && new Date(inv.dueDate).getTime() < new Date(today()).getTime() && inv.balanceAmount > 0;

/**
 * Record Client Payment — against a sales invoice. Picking the invoice fills in the
 * client, campaign and amounts; the payment is added to that invoice's Amount Received
 * and its balance / status update.
 */
export function PaymentInModal({ isOpen, onClose, onSuccess, invoiceId }: PaymentInModalProps) {
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [loadingInvoices, setLoadingInvoices] = useState(false);
  const [selectedId, setSelectedId] = useState(invoiceId || '');
  const [pinned, setPinned] = useState<Invoice | null>(null);
  const [query, setQuery] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);

  const [amountRupees, setAmountRupees] = useState('');
  const [receivedAt, setReceivedAt] = useState(today());
  const [method, setMethod] = useState<PaymentMethod>('bank_transfer');
  const [transactionId, setTransactionId] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Fresh form each time it opens
  useEffect(() => {
    if (!isOpen) return;
    setSelectedId(invoiceId || '');
    setQuery('');
    setAmountRupees('');
    setReceivedAt(today());
    setMethod('bank_transfer');
    setTransactionId('');
    setNotes('');
    setError(null);
  }, [isOpen, invoiceId]);

  // Open sales invoices; the search box also asks the server, so older ones can be found.
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      setLoadingInvoices(true);
      invoicesApi
        .getInvoices({ type: 'sales_invoice', search: query.trim() || undefined, pageSize: 100 })
        .then((res) => {
          if (!cancelled) setInvoices((res.invoices || []).filter(isOpenInvoice));
        })
        .catch(() => {
          if (!cancelled) setInvoices([]);
        })
        .finally(() => {
          if (!cancelled) setLoadingInvoices(false);
        });
    }, query ? 300 : 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isOpen, query]);

  // Opened from an invoice: load it even if it isn't in the list.
  useEffect(() => {
    if (!isOpen || !invoiceId) return;
    invoicesApi
      .getInvoiceById(invoiceId)
      .then((res) => setPinned(res.invoice || res.data || null))
      .catch(() => setPinned(null));
  }, [isOpen, invoiceId]);

  useEffect(() => {
    if (!pickerOpen) return;
    const onDown = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) setPickerOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [pickerOpen]);

  const selected = useMemo(
    () =>
      (pinned && pinned.id === selectedId ? pinned : null) ||
      invoices.find((inv) => inv.id === selectedId) ||
      null,
    [pinned, invoices, selectedId],
  );

  if (!isOpen) return null;

  const rupees = parseFloat(amountRupees);
  const balancePaise = selected?.balanceAmount || 0;
  const amountPaise = Number.isFinite(rupees) ? Math.round(rupees * 100) : 0;
  const balanceAfter = Math.max(0, balancePaise - amountPaise);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!selected) {
      setError('Select the invoice this payment is for');
      return;
    }
    if (!Number.isFinite(rupees) || rupees <= 0) {
      setError('Enter the amount received');
      return;
    }
    if (amountPaise > balancePaise) {
      setError(`The amount is more than the balance due (${formatPaiseAmount(balancePaise)})`);
      return;
    }
    if (!receivedAt) {
      setError('Enter the received date');
      return;
    }

    setSubmitting(true);
    try {
      await invoicesApi.recordPayment(selected.id, {
        amount: amountPaise,
        receivedAt: new Date(receivedAt).toISOString(),
        method,
        transactionId: method === 'cash' ? undefined : transactionId.trim() || undefined,
        notes: notes.trim() || undefined,
      });
      onSuccess();
      onClose();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : (err as { message?: string })?.message || 'Failed to record payment';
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
              <h3 className="text-base font-bold text-slate-900">Record Client Payment</h3>
              <p className="text-xs text-slate-500">Received against a sales invoice</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
            title="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="p-3 text-xs bg-red-50 border border-red-200 text-red-700 rounded-lg">{error}</div>
          )}

          {/* Invoice picker */}
          <div ref={pickerRef} className="relative">
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Select Invoice <span className="text-red-500">*</span>
            </label>
            <button
              type="button"
              disabled={!!invoiceId}
              onClick={() => setPickerOpen((o) => !o)}
              className={`${field} flex items-center justify-between gap-2 text-left disabled:bg-slate-50 disabled:cursor-default`}
            >
              {selected ? (
                <span className="truncate">
                  <span className="font-bold font-mono">{selected.invoiceNumber}</span>
                  <span className="text-slate-500"> · {selected.partyName || '—'}</span>
                </span>
              ) : (
                <span className="text-slate-400">Select a sales invoice…</span>
              )}
              {!invoiceId && <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />}
            </button>

            {pickerOpen && (
              <div className="absolute z-20 mt-1 w-full rounded-xl border border-slate-200 bg-white shadow-xl">
                <div className="relative border-b border-slate-100 p-2">
                  <Search className="absolute left-4 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    autoFocus
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search invoice # or client…"
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-2 text-xs focus:border-[#6E1D1D] focus:bg-white focus:outline-none"
                  />
                </div>
                <ul className="max-h-72 overflow-y-auto py-1">
                  {loadingInvoices ? (
                    <li className="px-3 py-4 text-center text-xs text-slate-400">Loading invoices…</li>
                  ) : invoices.length === 0 ? (
                    <li className="px-3 py-4 text-center text-xs text-slate-400">
                      {query ? 'No unpaid invoice matches.' : 'No sales invoices with a balance due.'}
                    </li>
                  ) : (
                    invoices.map((inv) => {
                      const overdue = isOverdue(inv);
                      return (
                        <li key={inv.id}>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedId(inv.id);
                              setPickerOpen(false);
                              setError(null);
                            }}
                            className={`w-full px-3 py-2 text-left hover:bg-[#F8E6E6] ${
                              inv.id === selectedId ? 'bg-[#F8E6E6]/60' : ''
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate text-xs">
                                <span className="font-bold font-mono text-slate-900">{inv.invoiceNumber}</span>
                                <span className="text-slate-600"> · {inv.partyName || '—'}</span>
                              </span>
                              <span className="shrink-0 text-xs font-bold text-[#6E1D1D]">
                                {formatPaiseAmount(inv.balanceAmount)} due
                              </span>
                            </div>
                            <div className="mt-0.5 flex items-center justify-between gap-2 text-[10px] text-slate-500">
                              <span>Total {formatPaiseAmount(inv.totalAmount)}</span>
                              <span className={overdue ? 'font-semibold text-rose-600' : ''}>
                                Due {formatDate(inv.dueDate)}
                                {overdue ? ' · Overdue' : ''}
                              </span>
                            </div>
                          </button>
                        </li>
                      );
                    })
                  )}
                </ul>
              </div>
            )}
          </div>

          {/* Filled from the invoice */}
          {selected && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs">
              <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
                <span className="text-slate-500">Client / Party</span>
                <span className="text-right font-semibold text-slate-900 truncate">{selected.partyName || '—'}</span>
                {selected.campaignName && (
                  <>
                    <span className="text-slate-500">Campaign</span>
                    <span className="text-right font-semibold text-slate-900 truncate">{selected.campaignName}</span>
                  </>
                )}
                <span className="text-slate-500">Invoice date</span>
                <span className="text-right text-slate-800">{formatDate(selected.invoiceDate)}</span>
                <span className="text-slate-500">Due date</span>
                <span className={`text-right ${isOverdue(selected) ? 'font-semibold text-rose-600' : 'text-slate-800'}`}>
                  {formatDate(selected.dueDate)}
                  {isOverdue(selected) ? ' (overdue)' : ''}
                </span>
                <span className="text-slate-500">Invoice total</span>
                <span className="text-right font-semibold text-slate-900">{formatPaiseAmount(selected.totalAmount)}</span>
                <span className="text-slate-500">Received so far</span>
                <span className="text-right font-semibold text-emerald-700">{formatPaiseAmount(selected.amountReceived)}</span>
                <span className="text-slate-500 font-semibold">Balance due</span>
                <span className="text-right font-bold text-[#6E1D1D]">{formatPaiseAmount(balancePaise)}</span>
              </div>
            </div>
          )}

          {/* Amount */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="block text-xs font-semibold text-slate-700">
                Amount Received (₹) <span className="text-red-500">*</span>
              </label>
              {selected && (
                <button
                  type="button"
                  onClick={() => setAmountRupees(String(balancePaise / 100))}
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
                placeholder="e.g. 50000"
                value={amountRupees}
                onChange={(e) => setAmountRupees(e.target.value)}
                disabled={!selected}
                required
                className="w-full pl-9 pr-3 py-2 text-sm font-semibold font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-[#6E1D1D] focus:border-[#6E1D1D] text-slate-900 transition-colors disabled:bg-slate-50"
              />
            </div>
            {selected && amountPaise > 0 && (
              <p className={`mt-1 text-[11px] ${amountPaise > balancePaise ? 'text-red-600 font-semibold' : 'text-slate-500'}`}>
                {amountPaise > balancePaise
                  ? `More than the balance due (${formatPaiseAmount(balancePaise)})`
                  : balanceAfter > 0
                  ? `${formatPaiseAmount(balanceAfter)} will still be due on ${selected.invoiceNumber}`
                  : `Clears ${selected.invoiceNumber} in full`}
              </p>
            )}
          </div>

          {/* Date & Method */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Received Date <span className="text-red-500">*</span>
              </label>
              <input
                type="date"
                value={receivedAt}
                onChange={(e) => setReceivedAt(e.target.value)}
                max={today()}
                required
                className={field}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Payment Method <span className="text-red-500">*</span>
              </label>
              <select
                value={method}
                onChange={(e) => {
                  const newMethod = e.target.value as PaymentMethod;
                  setMethod(newMethod);
                  if (newMethod === 'cash') setTransactionId('');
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

          {/* Transaction / Reference ID */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Transaction / Cheque / UTR Reference
              {method === 'cash' && <span className="text-slate-400 font-normal ml-1.5">(Not applicable for Cash)</span>}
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

          {/* Notes */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">Notes & Remarks</label>
            <textarea
              rows={2}
              placeholder="Optional payment notes..."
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
              {submitting ? 'Saving...' : 'Save Payment'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
