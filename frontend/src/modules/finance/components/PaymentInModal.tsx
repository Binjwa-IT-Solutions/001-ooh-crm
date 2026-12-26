'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { financeApi, invoicesApi } from '../api';
import type { PartyOutstanding, PaymentIn, PaymentMethod, TdsPreview } from '../types';
import { formatPaiseAmount, toDateInput } from '../utils/formatters';
import { AllocationPreview, EditAllocationNote, OutstandingCard, PartyPicker, clientPartyKey } from './PartyPaymentParts';

interface PaymentInModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  /** Opened from an invoice: that invoice's client is selected and can't be changed. */
  invoiceId?: string;
  /** Edit this payment instead of recording a new one. Its client can't be changed. */
  payment?: PaymentIn | null;
  /** Kept for older callers; the client's invoices now supply campaign / amounts. */
  defaultCampaignId?: string;
  defaultAmountRupees?: number;
  prefillData?: {
    campaignId?: string;
    clientId?: string;
    amountPaise?: number;
  };
}

const TDS_RATES = [1, 2, 5, 10];

const today = () => new Date().toISOString().slice(0, 10);

/**
 * Record Client Payment — from a client (party). The amount is spread over the client's
 * sales invoices oldest first; whatever is left after every invoice is paid is kept as
 * the client's advance and fills the next invoice raised.
 */
export function PaymentInModal({ isOpen, onClose, onSuccess, invoiceId, payment }: PaymentInModalProps) {
  const [party, setParty] = useState<{ key: string; name: string } | null>(null);
  const [fetched, setFetched] = useState<PartyOutstanding | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);

  const [amountRupees, setAmountRupees] = useState('');
  const [receivedAt, setReceivedAt] = useState(today());
  const [method, setMethod] = useState<PaymentMethod>('bank_transfer');
  const [transactionId, setTransactionId] = useState('');
  const [notes, setNotes] = useState('');
  // TDS the client deducted before paying
  const [tdsOn, setTdsOn] = useState(false);
  const [tdsRateSel, setTdsRateSel] = useState('2'); // '1'|'2'|'5'|'10'|'custom'
  const [tdsCustom, setTdsCustom] = useState('');
  const [tdsEdited, setTdsEdited] = useState(false);
  const [tdsRupees, setTdsRupees] = useState('');
  const [tdsPreview, setTdsPreview] = useState<TdsPreview | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Fresh form each time it opens
  useEffect(() => {
    if (!isOpen) return;
    setParty(payment ? { key: payment.partyKey || '', name: payment.clientName || payment.client?.name || '' } : null);
    setFetched(null);
    setFailedKey(null);
    setAmountRupees(payment ? String(payment.amount / 100) : '');
    setReceivedAt(payment ? toDateInput(payment.receivedAt) : today());
    setMethod(payment?.method ?? 'bank_transfer');
    setTransactionId(payment?.transactionId ?? '');
    setNotes(payment?.notes ?? '');
    const hasTds = !!payment && (payment.tdsAmount ?? 0) > 0;
    const r = payment?.tdsRate ?? 0;
    setTdsOn(hasTds);
    setTdsRateSel(hasTds ? (TDS_RATES.includes(r) ? String(r) : 'custom') : '2');
    setTdsCustom(hasTds && !TDS_RATES.includes(r) ? String(r) : '');
    setTdsEdited(false);
    setTdsRupees(hasTds ? String((payment!.tdsAmount ?? 0) / 100) : '');
    setTdsPreview(null);
    setError(null);
  }, [isOpen, invoiceId, payment]);

  // Opened from an invoice: its client is the party.
  useEffect(() => {
    if (!isOpen || !invoiceId) return;
    invoicesApi
      .getInvoiceById(invoiceId)
      .then((res) => {
        const inv = res.invoice || res.data;
        if (inv) setParty({ key: clientPartyKey(inv.partyId, inv.partyName), name: inv.partyName || '' });
      })
      .catch(() => setError('Could not load the invoice'));
  }, [isOpen, invoiceId]);

  // The party's open invoices and advance.
  useEffect(() => {
    if (!isOpen || !party || payment) return;
    let cancelled = false;
    const key = party.key;
    financeApi
      .getClientOutstanding(party.key)
      .then((res) => {
        if (cancelled) return;
        setFetched({ ...res, key });
        // Pre-select the % this client's type usually deducts (still changeable).
        const r = res.suggestedTdsRate;
        if (r == null) return;
        setTdsRateSel(TDS_RATES.includes(r) ? String(r) : 'custom');
        setTdsCustom(TDS_RATES.includes(r) ? '' : String(r));
      })
      .catch(() => !cancelled && setFailedKey(key));
    return () => {
      cancelled = true;
    };
  }, [isOpen, party, payment]);

  const tdsRatePct = tdsRateSel === 'custom' ? parseFloat(tdsCustom) || 0 : Number(tdsRateSel);
  const bankPaise = Math.round((parseFloat(amountRupees) || 0) * 100);
  const manualTdsPaise = tdsEdited ? Math.round((parseFloat(tdsRupees) || 0) * 100) : undefined;
  const previewKey = party?.key;
  const paymentId = payment ? payment.id || payment._id : undefined;

  // Server works out the TDS on each bill's taxable share (debounced).
  useEffect(() => {
    if (!isOpen || !tdsOn || !previewKey || !(bankPaise > 0)) return;
    let cancelled = false;
    const t = setTimeout(() => {
      financeApi
        .previewTds({
          partyKey: previewKey,
          amount: bankPaise,
          receivedAt: receivedAt ? new Date(receivedAt).toISOString() : undefined,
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
  }, [isOpen, tdsOn, previewKey, bankPaise, receivedAt, tdsRatePct, manualTdsPaise, tdsEdited, paymentId]);

  const loadParties = useCallback(
    (search?: string) => financeApi.getClientParties(search).then((r) => r.parties || []),
    [],
  );

  // The open bills of the party now selected (a reply for an earlier pick is ignored).
  const outstanding = party && fetched?.key === party.key ? fetched : null;
  const loadingOutstanding = !!party && !outstanding && failedKey !== party.key;

  if (!isOpen) return null;

  const rupees = parseFloat(amountRupees);
  const amountPaise = Number.isFinite(rupees) ? Math.round(rupees * 100) : 0;
  const livePreview = tdsOn && amountPaise > 0 ? tdsPreview : null;
  const tdsPaise = tdsOn ? (livePreview?.tdsAmount ?? manualTdsPaise ?? 0) : 0;
  const settledPaise = amountPaise + tdsPaise;
  const tdsFields = tdsOn
    ? { tdsRate: tdsRatePct, ...(tdsEdited && { tdsAmount: manualTdsPaise ?? 0 }) }
    : { tdsRate: 0, tdsAmount: 0 };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!party) {
      setError('Select the client this payment is from');
      return;
    }
    if (!Number.isFinite(rupees) || rupees <= 0) {
      setError('Enter the amount received');
      return;
    }
    if (!receivedAt) {
      setError('Enter the received date');
      return;
    }

    setSubmitting(true);
    try {
      if (payment) {
        await financeApi.updatePaymentIn(payment.id || payment._id!, {
          amount: amountPaise,
          // Left alone when unchanged, so the time saved with it is kept.
          ...(receivedAt !== toDateInput(payment.receivedAt) && { receivedAt: new Date(receivedAt).toISOString() }),
          method,
          transactionId: method === 'cash' ? '' : transactionId.trim(),
          notes: notes.trim(),
          ...tdsFields,
        });
        onSuccess();
        onClose();
        return;
      }
      await financeApi.createPartyPaymentIn({
        partyKey: party.key,
        amount: amountPaise,
        receivedAt: new Date(receivedAt).toISOString(),
        method,
        transactionId: method === 'cash' ? undefined : transactionId.trim() || undefined,
        notes: notes.trim() || undefined,
        ...(tdsOn && tdsFields),
      });
      onSuccess();
      onClose();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : (err as { message?: string })?.message || 'Failed to save payment';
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
              <h3 className="text-base font-bold text-slate-900">{payment ? 'Edit Client Payment' : 'Record Client Payment'}</h3>
              <p className="text-xs text-slate-500">Applied to the client&apos;s invoices, oldest first</p>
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

          <PartyPicker
            label="Client / Party"
            placeholder="Select the client…"
            selected={party}
            locked={!!invoiceId || !!payment}
            load={loadParties}
            onSelect={(p) => {
              setParty({ key: p.key, name: p.name });
              setError(null);
            }}
          />

          {payment ? (
            <EditAllocationNote
              parts={(payment.allocations || []).map((a) => ({ id: a.invoiceId, number: a.invoiceNumber, amount: a.amount }))}
              advance={payment.partyKey ? payment.advance : 0}
            />
          ) : (
            party && <OutstandingCard data={outstanding} loading={loadingOutstanding} />
          )}

          {/* Amount */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label className="block text-xs font-semibold text-slate-700">
                Amount Received (₹) <span className="text-red-500">*</span>
              </label>
              {outstanding && outstanding.totalOutstanding > 0 && (
                <button
                  type="button"
                  onClick={() => setAmountRupees(String(outstanding.totalOutstanding / 100))}
                  className="text-[11px] font-semibold text-[#6E1D1D] hover:underline"
                >
                  Full outstanding ({formatPaiseAmount(outstanding.totalOutstanding)})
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
                disabled={!party}
                required
                className="w-full pl-9 pr-3 py-2 text-sm font-semibold font-mono bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-1 focus:ring-[#6E1D1D] focus:border-[#6E1D1D] text-slate-900 transition-colors disabled:bg-slate-50"
              />
            </div>
            {!tdsOn && outstanding && <AllocationPreview bills={outstanding.bills} amount={amountPaise} />}
          </div>

          {/* TDS deducted by the party */}
          <div className="rounded-lg border border-amber-200 bg-amber-50/40 p-3">
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
              <input type="checkbox" checked={tdsOn} onChange={(e) => setTdsOn(e.target.checked)} disabled={!party} />
              TDS deducted by client
              <span className="font-normal text-slate-500">(kept as TDS Receivable for 26AS / AIS)</span>
            </label>
            {tdsOn && (
              <div className="mt-3 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">TDS %</label>
                    <select
                      value={tdsRateSel}
                      onChange={(e) => {
                        setTdsRateSel(e.target.value);
                        setTdsEdited(false);
                      }}
                      className={field}
                    >
                      {TDS_RATES.map((r) => (
                        <option key={r} value={r}>
                          {r}%
                        </option>
                      ))}
                      <option value="custom">Custom…</option>
                    </select>
                    {tdsRateSel === 'custom' && (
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
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      TDS amount (₹) <span className="font-normal text-slate-400">auto, editable</span>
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
                      <button
                        type="button"
                        onClick={() => setTdsEdited(false)}
                        className="mt-1 text-[11px] font-semibold text-[#6E1D1D] hover:underline"
                      >
                        Recalculate from %
                      </button>
                    )}
                  </div>
                </div>
                <dl className="grid grid-cols-3 gap-2 text-[11px]">
                  <div className="rounded-md bg-white border border-slate-200 p-2">
                    <dt className="text-slate-500">Net bank received</dt>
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
                <p className="text-[11px] text-slate-500">TDS is on the amount without GST. Only on bills (no TDS on advance). Balance reduces by bank received + TDS.</p>
                {outstanding && <AllocationPreview bills={outstanding.bills} amount={settledPaise} />}
              </div>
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
              disabled={submitting || !party}
              className="px-5 py-2 text-xs font-semibold bg-[#6E1D1D] hover:bg-[#581717] text-white rounded-lg shadow-2xs transition-colors flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Saving...' : payment ? 'Save Changes' : 'Save Payment'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
