'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCircle, Clock, ExternalLink, X } from 'lucide-react';

import { financeApi, invoicesApi } from '../api';
import type { Invoice, PaymentIn } from '../types';
import { formatDate, formatPaise, formatPaiseAmount } from '../utils/formatters';

const METHOD_LABELS: Record<string, string> = {
  bank_transfer: 'Bank Transfer',
  upi: 'UPI',
  cheque: 'Cheque',
  credit_card: 'Credit Card',
  cash: 'Cash',
};

/**
 * One client payment: who paid, how, and the invoice it went against (with that
 * invoice's balance). Opening the campaign's whole P&L is a separate, optional step.
 */
export function PaymentInDetailModal({
  payment,
  onClose,
  onOpenCampaign,
}: {
  payment: PaymentIn | null;
  onClose: () => void;
  /** Shown only when the payment belongs to a campaign. */
  onOpenCampaign?: (campaignId: string) => void;
}) {
  const [detail, setDetail] = useState<PaymentIn | null>(payment);
  const [invoice, setInvoice] = useState<Invoice | null>(null);

  useEffect(() => {
    setDetail(payment);
    setInvoice(null);
    if (!payment) return;
    let cancelled = false;
    const id = payment.id || payment._id;
    if (id) {
      financeApi
        .getPaymentInById(id)
        .then((res) => {
          if (!cancelled && res.payment) setDetail(res.payment);
        })
        .catch(() => {});
    }
    if (payment.invoiceId) {
      invoicesApi
        .getInvoiceById(payment.invoiceId)
        .then((res) => {
          if (!cancelled) setInvoice(res.invoice || res.data || null);
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [payment]);

  if (!payment || !detail) return null;

  const p = detail;
  const payer = p.clientName || p.client?.name || invoice?.partyName || 'Client not recorded';
  const hasCampaign = Boolean(p.campaignId && p.campaignId !== 'undefined' && p.campaignId !== 'null');

  const rows: Array<[string, string]> = (
    [
      ['Received on', formatDate(p.receivedAt)],
      ['Payment method', METHOD_LABELS[p.method] || p.method],
      ['Reference / UTR', p.transactionId || ''],
      ['Notes', p.notes || ''],
      ['Recorded by', p.recordedBy?.name ? `${p.recordedBy.name} · ${formatDate(p.recordedAt)}` : ''],
      ['Campaign', hasCampaign ? [p.campaignCode, p.campaignName].filter(Boolean).join(' · ') : 'Not linked to a campaign'],
    ] as Array<[string, string]>
  ).filter(([, v]) => v && v.trim());

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-2xl animate-in fade-in zoom-in duration-200">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-gray-200 bg-gray-50/60 px-6 py-5">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-gray-600">Payment received from</p>
            <h2 className="mt-0.5 text-xl font-bold text-gray-900 break-words">{payer}</h2>
            <p className="mt-2 text-3xl font-bold text-emerald-700">{formatPaise(p.amount)}</p>
            <span
              className={`mt-2 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                p.reconciled
                  ? 'border border-emerald-200 bg-emerald-50 text-emerald-700'
                  : 'border border-amber-200 bg-amber-50 text-amber-700'
              }`}
            >
              {p.reconciled ? <CheckCircle className="h-3.5 w-3.5" /> : <Clock className="h-3.5 w-3.5" />}
              {p.reconciled ? 'Reconciled' : 'Pending audit'}
            </span>
          </div>
          <button
            onClick={onClose}
            title="Close"
            className="rounded-full p-2 text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-800"
          >
            <X className="h-6 w-6" />
          </button>
        </div>

        <div className="space-y-5 px-6 py-5">
          {/* Payment details */}
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2.5 text-sm">
            {rows.map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-gray-600">{label}</dt>
                <dd
                  className={`break-words text-gray-900 ${
                    label === 'Reference / UTR' ? 'font-mono text-[13px]' : 'font-medium'
                  } ${label === 'Campaign' && !hasCampaign ? 'italic text-gray-500' : ''}`}
                >
                  {value}
                </dd>
              </div>
            ))}
          </dl>

          {/* A party payment: the invoices it pays, oldest first, and any advance */}
          {p.partyKey && (
            <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-4">
              <h3 className="text-sm font-bold uppercase tracking-wider text-gray-900">Applied to (oldest invoice first)</h3>
              <ul className="mt-2 space-y-1 text-sm">
                {(p.allocations || []).map((a) => (
                  <li key={a.invoiceId} className="flex items-center justify-between gap-3">
                    <Link href={`/finance/invoices/${a.invoiceId}`} className="font-mono font-semibold text-[#6E1D1D] hover:underline">
                      {a.invoiceNumber || 'Invoice'}
                    </Link>
                    <span className="font-semibold text-gray-900">{formatPaiseAmount(a.amount)}</span>
                  </li>
                ))}
                {(p.advance || 0) > 0 && (
                  <li className="flex items-center justify-between gap-3 border-t border-gray-200 pt-1">
                    <span className="text-gray-700">Advance (fills the next invoice)</span>
                    <span className="font-semibold text-emerald-700">{formatPaiseAmount(p.advance || 0)}</span>
                  </li>
                )}
              </ul>
            </div>
          )}

          {/* The invoice it was paid against */}
          {p.invoiceId && !p.partyKey && (
            <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-4">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-sm font-bold uppercase tracking-wider text-gray-900">
                  Invoice {p.invoiceNumber || invoice?.invoiceNumber || ''}
                </h3>
                <Link
                  href={`/finance/invoices/${p.invoiceId}`}
                  className="inline-flex items-center gap-1 text-sm font-semibold text-[#6E1D1D] hover:underline"
                >
                  Open invoice <ExternalLink className="h-3.5 w-3.5" />
                </Link>
              </div>
              {invoice ? (
                <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-sm">
                  <dt className="text-gray-600">Billed to</dt>
                  <dd className="font-medium text-gray-900">{invoice.partyName || '—'}</dd>
                  <dt className="text-gray-600">Invoice date</dt>
                  <dd className="font-medium text-gray-900">{formatDate(invoice.invoiceDate)}</dd>
                  <dt className="text-gray-600">Invoice total</dt>
                  <dd className="font-semibold text-gray-900">{formatPaiseAmount(invoice.totalAmount)}</dd>
                  <dt className="text-gray-600">Received in total</dt>
                  <dd className="font-semibold text-emerald-700">{formatPaiseAmount(invoice.amountReceived)}</dd>
                  <dt className="text-gray-600">Balance due</dt>
                  <dd className={`font-bold ${invoice.balanceAmount > 0 ? 'text-[#6E1D1D]' : 'text-emerald-700'}`}>
                    {invoice.balanceAmount > 0 ? formatPaiseAmount(invoice.balanceAmount) : 'Fully paid'}
                  </dd>
                  <dt className="text-gray-600">Status</dt>
                  <dd className="font-medium text-gray-900">{invoice.status}</dd>
                </dl>
              ) : (
                <p className="mt-2 text-sm text-gray-500">Loading invoice…</p>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-gray-200 bg-gray-50 px-6 py-4">
          {hasCampaign && onOpenCampaign ? (
            <button
              onClick={() => onOpenCampaign(p.campaignId)}
              className="text-sm font-semibold text-[#6E1D1D] hover:underline"
            >
              View campaign P&amp;L
            </button>
          ) : (
            <span />
          )}
          <button
            onClick={onClose}
            className="rounded-lg bg-gray-200 px-5 py-2.5 text-sm font-semibold text-gray-900 transition-colors hover:bg-gray-300"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
