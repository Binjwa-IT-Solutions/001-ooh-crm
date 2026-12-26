'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { X } from 'lucide-react';

import { getPurchaseOrder } from '@/modules/purchase-orders/api';
import { getVendorName } from '@/modules/purchase-orders/format';
import type { POPaymentMethod } from '@/modules/purchase-orders/types';
import { financeApi } from '../api';
import { TDS_SECTIONS, type PartyOutstanding, type PaymentOut, type PaymentOutCategory, type TdsPreview } from '../types';
import { formatPaiseAmount, toDateInput } from '../utils/formatters';
import { AllocationPreview, EditAllocationNote, OutstandingCard, PartyPicker } from './PartyPaymentParts';

interface PaymentOutModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  /** Opened from a Purchase Invoice: its vendor is selected and locked. */
  purchaseInvoiceId?: string;
  /** Edit this payment instead of recording a new one. Its vendor can't be changed. */
  payment?: PaymentOut | null;
  /** Kept for older callers; the vendor's purchase invoices now supply campaign / amounts. */
  defaultCampaignId?: string;
}

/** Index of the section + % in TDS_SECTIONS, or -1 (custom). */
const sectionIndex = (section: string | undefined, rate: number) =>
  TDS_SECTIONS.findIndex((s) => s.section === section && s.rate === rate);

const today = () => new Date().toISOString().slice(0, 10);

/**
 * Record Vendor Payment — to a vendor. The amount is spread over the vendor's purchase
 * invoices oldest first; whatever is left after every bill is paid is kept as an advance
 * and fills the vendor's next purchase invoice.
 */
export function PaymentOutModal({ isOpen, onClose, onSuccess, purchaseInvoiceId, payment }: PaymentOutModalProps) {
  const [vendor, setVendor] = useState<{ key: string; name: string; vendorId: string } | null>(null);
  const [fetched, setFetched] = useState<PartyOutstanding | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);

  const [amountRupees, setAmountRupees] = useState('');
  const [paidAt, setPaidAt] = useState(today());
  const [method, setMethod] = useState<POPaymentMethod>('bank_transfer');
  const [category, setCategory] = useState<PaymentOutCategory>('media_cost');
  const [vendorInvoice, setVendorInvoice] = useState('');
  const [transactionId, setTransactionId] = useState('');
  const [notes, setNotes] = useState('');
  // TDS we deduct before paying the vendor
  const [tdsOn, setTdsOn] = useState(false);
  const [tdsOpt, setTdsOpt] = useState('0'); // index into TDS_SECTIONS, or 'custom'
  const [tdsCustom, setTdsCustom] = useState('');
  const [tdsEdited, setTdsEdited] = useState(false);
  const [tdsRupees, setTdsRupees] = useState('');
  const [tdsPreview, setTdsPreview] = useState<TdsPreview | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Fresh form each time it opens.
  useEffect(() => {
    if (!isOpen) return;
    setVendor(
      payment ? { key: `v:${payment.vendorId}`, vendorId: payment.vendorId, name: payment.vendorName || '' } : null,
    );
    setFetched(null);
    setFailedKey(null);
    setAmountRupees(payment ? String(payment.amount / 100) : '');
    setPaidAt(payment ? toDateInput(payment.paidAt) : today());
    setMethod(payment?.method ?? 'bank_transfer');
    setCategory(payment?.category ?? 'media_cost');
    setVendorInvoice(payment?.vendorInvoice ?? '');
    setTransactionId(payment?.transactionId ?? '');
    setNotes(payment?.notes ?? '');
    const hasTds = !!payment && (payment.tdsAmount ?? 0) > 0;
    const idx = hasTds ? sectionIndex(payment!.tdsSection, payment!.tdsRate ?? 0) : 0;
    setTdsOn(hasTds);
    setTdsOpt(idx >= 0 ? String(idx) : 'custom');
    setTdsCustom(hasTds && idx < 0 ? String(payment!.tdsRate ?? '') : '');
    setTdsEdited(false);
    setTdsRupees(hasTds ? String((payment!.tdsAmount ?? 0) / 100) : '');
    setTdsPreview(null);
    setError(null);
  }, [isOpen, purchaseInvoiceId, payment]);

  // Opened from a Purchase Invoice: its vendor is the party.
  useEffect(() => {
    if (!isOpen || !purchaseInvoiceId) return;
    getPurchaseOrder(purchaseInvoiceId)
      .then((res) => {
        const pi = res.data;
        if (!pi) return;
        const vendorId = typeof pi.vendorId === 'string' ? pi.vendorId : String((pi.vendorId as { _id?: string })?._id || '');
        if (!vendorId) return;
        setVendor({ key: `v:${vendorId}`, vendorId, name: getVendorName(pi.vendorId, pi.vendorName) });
        setVendorInvoice(pi.vendorInvoiceNumber || '');
      })
      .catch(() => setError('Could not load the purchase invoice'));
  }, [isOpen, purchaseInvoiceId]);

  // The vendor's open purchase invoices and our advance with them.
  useEffect(() => {
    if (!isOpen || !vendor || payment) return;
    let cancelled = false;
    const key = vendor.key;
    financeApi
      .getVendorOutstanding(vendor.vendorId)
      .then((res) => {
        if (cancelled) return;
        setFetched({ ...res, key });
        // Pre-select the section / % this vendor's type usually carries (still changeable).
        if (res.suggestedTdsRate != null) {
          const i = sectionIndex(res.suggestedTdsSection, res.suggestedTdsRate);
          setTdsOpt(i >= 0 ? String(i) : 'custom');
          setTdsCustom(i >= 0 ? '' : String(res.suggestedTdsRate));
        }
      })
      .catch(() => !cancelled && setFailedKey(key));
    return () => {
      cancelled = true;
    };
  }, [isOpen, vendor, payment]);

  const tdsPick = tdsOpt === 'custom' ? null : TDS_SECTIONS[Number(tdsOpt)];
  const tdsRatePct = tdsPick ? tdsPick.rate : parseFloat(tdsCustom) || 0;
  const tdsSection = tdsPick ? tdsPick.section : '';
  const bankPaise = Math.round((parseFloat(amountRupees) || 0) * 100);
  const manualTdsPaise = tdsEdited ? Math.round((parseFloat(tdsRupees) || 0) * 100) : undefined;
  const previewVendorId = vendor?.vendorId;
  const paymentId = payment ? payment.id || payment._id : undefined;

  // The server works out the TDS on each bill's taxable value (debounced).
  useEffect(() => {
    if (!isOpen || !tdsOn || !previewVendorId || !(bankPaise > 0)) return;
    let cancelled = false;
    const t = setTimeout(() => {
      financeApi
        .previewVendorTds({
          vendorId: previewVendorId,
          amount: bankPaise,
          paidAt: paidAt ? new Date(paidAt).toISOString() : undefined,
          tdsRate: tdsRatePct,
          ...(manualTdsPaise != null && { tdsAmount: manualTdsPaise }),
          paymentId,
        })
        .then((p) => {
          if (cancelled) return;
          setTdsPreview(p);
          if (!tdsEdited) setTdsRupees(String(p.tdsAmount / 100));
        })
        .catch(() => !cancelled && setTdsPreview(null));
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [isOpen, tdsOn, previewVendorId, bankPaise, paidAt, tdsRatePct, manualTdsPaise, tdsEdited, paymentId]);

  const loadVendors = useCallback(
    (search?: string) => financeApi.getVendorParties(search).then((r) => r.parties || []),
    [],
  );

  // The open bills of the party now selected (a reply for an earlier pick is ignored).
  const outstanding = vendor && fetched?.key === vendor.key ? fetched : null;
  const loadingOutstanding = !!vendor && !outstanding && failedKey !== vendor.key;

  if (!isOpen) return null;

  const amount = parseFloat(amountRupees);
  const amountOk = Number.isFinite(amount) && amount > 0;
  const amountPaise = amountOk ? Math.round(amount * 100) : 0;
  const livePreview = tdsOn && amountPaise > 0 ? tdsPreview : null;
  const tdsPaise = tdsOn ? (livePreview?.tdsAmount ?? manualTdsPaise ?? 0) : 0;
  const settledPaise = amountPaise + tdsPaise;
  const tdsFields = tdsOn
    ? { tdsRate: tdsRatePct, tdsSection, ...(tdsEdited && { tdsAmount: manualTdsPaise ?? 0 }) }
    : { tdsRate: 0, tdsAmount: 0, tdsSection: '' };

  // An older payment saved without a reference can still be edited without one.
  const needsReference = method !== 'cash' && !(payment && payment.method === method && !payment.transactionId);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!vendor) return setError('Select the vendor this payment is to');
    if (!amountOk) return setError('Enter the amount paid');
    if (!paidAt) return setError('Enter the payment date');
    if (needsReference && !transactionId.trim()) {
      return setError(method === 'cheque' ? 'Enter the cheque number' : 'Enter the transaction / UTR reference');
    }

    setSubmitting(true);
    try {
      if (payment) {
        await financeApi.updatePaymentOut(payment.id || payment._id!, {
          amount: amountPaise,
          // Left alone when unchanged, so the time saved with it is kept.
          ...(paidAt !== toDateInput(payment.paidAt) && { paidAt }),
          method,
          category,
          transactionId: method === 'cash' ? '' : transactionId.trim(),
          vendorInvoice: vendorInvoice.trim(),
          notes: notes.trim(),
          ...tdsFields,
        });
        onSuccess();
        onClose();
        return;
      }
      await financeApi.createPartyPaymentOut({
        vendorId: vendor.vendorId,
        amount: amountPaise,
        paidAt,
        method,
        category,
        transactionId: method === 'cash' ? '' : transactionId.trim(),
        vendorInvoice: vendorInvoice.trim(),
        notes: notes.trim(),
        ...(tdsOn && tdsFields),
      });
      onSuccess();
      onClose();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : (err as { message?: string })?.message || 'Failed to save vendor payment';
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
              <h3 className="text-base font-bold text-slate-900">{payment ? 'Edit Vendor Payment' : 'Record Vendor Payment'}</h3>
              <p className="text-xs text-slate-500">Applied to the vendor&apos;s purchase invoices, oldest first</p>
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

          <PartyPicker
            label="Vendor"
            placeholder="Select the vendor…"
            selected={vendor}
            locked={!!purchaseInvoiceId || !!payment}
            load={loadVendors}
            onSelect={(p) => {
              setVendor({ key: p.key, name: p.name, vendorId: p.vendorId || p.key.slice(2) });
              setError(null);
            }}
          />

          {payment ? (
            <EditAllocationNote
              parts={(payment.allocations || []).map((a) => ({ id: a.poId, number: a.number, amount: a.amount }))}
              advance={payment.partyKey ? payment.advance : 0}
            />
          ) : (
            vendor && <OutstandingCard data={outstanding} loading={loadingOutstanding} />
          )}

          {/* Amount & Category */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="block text-xs font-semibold text-slate-700">
                  Amount Paid (₹) <span className="text-red-500">*</span>
                </label>
                {outstanding && outstanding.totalOutstanding > 0 && (
                  <button
                    type="button"
                    onClick={() => setAmountRupees(String(outstanding.totalOutstanding / 100))}
                    className="text-[11px] font-semibold text-[#6E1D1D] hover:underline"
                    title={`Full outstanding: ${formatPaiseAmount(outstanding.totalOutstanding)}`}
                  >
                    Full outstanding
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
                  disabled={!vendor}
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
          {!tdsOn && outstanding && amountOk && (
            <div className="-mt-2">
              <AllocationPreview bills={outstanding.bills} amount={amountPaise} />
            </div>
          )}

          {/* TDS deducted by us (TDS Payable) */}
          <div className="rounded-lg border border-amber-200 bg-amber-50/40 p-3">
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
              <input type="checkbox" checked={tdsOn} onChange={(e) => setTdsOn(e.target.checked)} disabled={!vendor} />
              TDS deducted by us
              <span className="font-normal text-slate-500">(kept as TDS Payable, to deposit with the government)</span>
            </label>
            {tdsOn && (
              <div className="mt-3 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Section / TDS %</label>
                    <select
                      value={tdsOpt}
                      onChange={(e) => {
                        setTdsOpt(e.target.value);
                        setTdsEdited(false);
                      }}
                      className={field}
                    >
                      {TDS_SECTIONS.map((s, i) => (
                        <option key={s.label} value={i}>
                          {s.label}
                        </option>
                      ))}
                      <option value="custom">Other / custom %…</option>
                    </select>
                    {tdsOpt === 'custom' && (
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="any"
                        placeholder="%"
                        value={tdsCustom}
                        onChange={(e) => {
                          setTdsCustom(e.target.value);
                          setTdsEdited(false);
                        }}
                        className={`${field} mt-1.5`}
                      />
                    )}
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      TDS (₹) <span className="font-normal text-slate-400">auto, editable</span>
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={tdsRupees}
                      onChange={(e) => {
                        setTdsEdited(true);
                        setTdsRupees(e.target.value);
                      }}
                      className={`${field} font-mono`}
                    />
                    {tdsEdited && (
                      <button type="button" onClick={() => setTdsEdited(false)} className="mt-1 text-[11px] font-semibold text-[#6E1D1D] hover:underline">
                        Recalculate from %
                      </button>
                    )}
                  </div>
                </div>
                <dl className="grid grid-cols-3 gap-2 text-[11px]">
                  <div className="rounded-md bg-white border border-slate-200 p-2">
                    <dt className="text-slate-500">Paid to vendor</dt>
                    <dd className="font-semibold font-mono text-slate-900">{formatPaiseAmount(amountPaise)}</dd>
                  </div>
                  <div className="rounded-md bg-white border border-slate-200 p-2">
                    <dt className="text-slate-500">TDS{livePreview ? ` on ${formatPaiseAmount(livePreview.base)}` : ''}</dt>
                    <dd className="font-semibold font-mono text-amber-700">{formatPaiseAmount(tdsPaise)}</dd>
                  </div>
                  <div className="rounded-md bg-white border border-slate-200 p-2">
                    <dt className="text-slate-500">Bills settled</dt>
                    <dd className="font-semibold font-mono text-emerald-700">{formatPaiseAmount(settledPaise)}</dd>
                  </div>
                </dl>
                {livePreview && livePreview.base <= 0 && (
                  <p className="rounded-md border border-amber-300 bg-amber-100/60 p-2 text-[11px] font-semibold text-amber-800">
                    No open bill to apply TDS on. TDS is only on bills, so untick it or record this as an advance without TDS.
                  </p>
                )}
                <p className="text-[11px] text-slate-500">TDS is on the bill amount without GST. Only on bills (no TDS on advance). Balance reduces by amount paid + TDS.</p>
                {outstanding && <AllocationPreview bills={outstanding.bills} amount={settledPaise} />}
              </div>
            )}
          </div>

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
                  needsReference && <span className="text-red-500"> *</span>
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
              disabled={submitting || !vendor}
              className="px-5 py-2 text-xs font-semibold bg-[#6E1D1D] hover:bg-[#581717] text-white rounded-lg shadow-2xs transition-colors flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Saving...' : payment ? 'Save Changes' : 'Record Payment'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
