'use client';

import React, { useEffect, useState } from 'react';
import { X, CheckCircle, TrendingUp, AlertTriangle, Layers, FileText } from 'lucide-react';
import { financeApi } from '../api';
import type { CampaignFinance, PaymentIn, PaymentOut, ExpenseBreakdown } from '../types';
import { formatPaise, formatPercent, formatDate } from '../utils/formatters';

const METHOD_LABELS: Record<string, string> = {
  bank_transfer: 'Bank Transfer',
  upi: 'UPI',
  cheque: 'Cheque',
  credit_card: 'Credit Card',
  cash: 'Cash',
};

interface CampaignDetailModalProps {
  campaignId: string | null;
  onClose: () => void;
}

export function CampaignDetailModal({ campaignId, onClose }: CampaignDetailModalProps) {
  const [finance, setFinance] = useState<CampaignFinance | null>(null);
  const [paymentsIn, setPaymentsIn] = useState<PaymentIn[]>([]);
  const [paymentsOut, setPaymentsOut] = useState<PaymentOut[]>([]);
  const [breakdown, setBreakdown] = useState<ExpenseBreakdown | null>(null);
  const [loading, setLoading] = useState(true);

  const isValidId = Boolean(
    campaignId &&
    campaignId !== 'undefined' &&
    campaignId !== 'null' &&
    /^[0-9a-fA-F]{24}$/.test(campaignId.trim())
  );

  useEffect(() => {
    if (!isValidId || !campaignId) return;

    let mounted = true;
    setLoading(true);

    Promise.all([
      financeApi.getCampaignFinance(campaignId),
      financeApi.getPaymentsIn({ campaignId, limit: 100 }),
      financeApi.getPaymentsOut({ campaignId, limit: 100 }),
      financeApi.getExpenseBreakdown(campaignId),
    ])
      .then(([fRes, inRes, outRes, bRes]) => {
        if (!mounted) return;
        setFinance(fRes.finance);
        setPaymentsIn(inRes.payments || []);
        setPaymentsOut(outRes.payments || []);
        setBreakdown(bRes);
      })
      .catch((err) => console.error(err))
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [campaignId, isValidId]);

  if (!isValidId || !campaignId) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl max-w-5xl w-full max-h-[92vh] flex flex-col overflow-hidden border border-gray-200 animate-in fade-in zoom-in duration-200">
        {/* Modal Header */}
        <div className="px-7 py-5 border-b border-gray-200 flex items-center justify-between bg-gray-50/60">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="px-2.5 py-1 text-sm font-mono font-bold bg-red-100 text-[#A4161A] rounded-md">
                {finance?.campaignCode || 'CAMPAIGN'}
              </span>
              <h2 className="text-xl font-bold text-gray-900">
                {finance?.campaignName || 'Campaign Financial Rollup'}
              </h2>
            </div>
            <p className="text-sm text-gray-600 mt-1.5">Profit &amp; loss breakdown for this campaign</p>
          </div>
          <button
            onClick={onClose}
            title="Close"
            className="p-2 text-gray-500 hover:text-gray-800 hover:bg-gray-100 rounded-full transition-colors"
          >
            <X className="w-6 h-6" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="px-7 py-6 overflow-y-auto space-y-7">
          {loading ? (
            <div className="h-64 flex items-center justify-center text-gray-400">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#E63946]" />
            </div>
          ) : finance ? (
            <>
              {/* Summary KPIs */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="p-5 bg-gray-50 rounded-xl border border-gray-200">
                  <span className="text-xs font-bold text-gray-600 uppercase tracking-wider">Contract Value</span>
                  <div className="text-2xl font-bold text-gray-900 mt-1.5">{formatPaise(finance.contractedValue)}</div>
                  <span className="text-sm text-gray-600">Agreed client quote</span>
                </div>

                <div className="p-5 bg-emerald-50 rounded-xl border border-emerald-200">
                  <span className="text-xs font-bold text-emerald-800 uppercase tracking-wider">Revenue Received</span>
                  <div className="text-2xl font-bold text-emerald-700 mt-1.5">{formatPaise(finance.revenue)}</div>
                  <span className="text-sm text-emerald-700 font-semibold">
                    {formatPercent(finance.percentageReceived)} collected
                  </span>
                </div>

                <div className="p-5 bg-amber-50 rounded-xl border border-amber-200">
                  <span className="text-xs font-bold text-amber-800 uppercase tracking-wider">Expenses (Paid)</span>
                  <div className="text-2xl font-bold text-amber-700 mt-1.5">{formatPaise(finance.expenses)}</div>
                  <span className="text-sm text-amber-700 font-semibold">
                    {finance.paymentOutCount} vendor payment{finance.paymentOutCount === 1 ? '' : 's'}
                  </span>
                </div>

                <div
                  className={`p-5 rounded-xl border ${
                    finance.profit >= 0
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                      : 'bg-red-50 border-red-300 text-red-900'
                  }`}
                >
                  <span className="text-xs font-bold uppercase tracking-wider">Net Profit</span>
                  <div className="text-2xl font-bold mt-1.5">{formatPaise(finance.profit)}</div>
                  <span className="text-sm font-bold">Margin: {formatPercent(finance.margin)}</span>
                </div>
              </div>

              {/* Expense Breakdown */}
              <div className="bg-gray-50 rounded-xl p-5 border border-gray-200">
                <h4 className="text-sm font-bold text-gray-900 uppercase tracking-wider mb-4">Vendor Expense Distribution</h4>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-5">
                  {(
                    [
                      ['Media / Sites', finance.expenses_media],
                      ['Production / Print', finance.expenses_production],
                      ['Logistics', finance.expenses_logistics],
                      ['Other Overhead', finance.expenses_other],
                    ] as const
                  ).map(([label, value]) => (
                    <div key={label}>
                      <span className="text-sm text-gray-600">{label}</span>
                      <p className="text-base font-bold text-gray-900 mt-0.5">{formatPaise(value)}</p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Recent In / Out Transactions */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Client Payments */}
                <section className="rounded-xl border border-gray-200 p-5">
                  <h4 className="mb-4 flex items-center justify-between text-sm font-bold uppercase tracking-wider text-gray-900">
                    <span>Client Payments In</span>
                    <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800">
                      {paymentsIn.length}
                    </span>
                  </h4>
                  <div className="space-y-3">
                    {paymentsIn.length === 0 ? (
                      <p className="text-sm text-gray-500 italic">No client payments yet</p>
                    ) : (
                      paymentsIn.map((p) => (
                        <PaymentCard
                          key={p.id || p._id}
                          title={p.clientName || p.client?.name || 'Client not recorded'}
                          amount={formatPaise(p.amount)}
                          tone="in"
                          rows={[
                            ['Received on', formatDate(p.receivedAt)],
                            ['Invoice', p.invoiceNumber || ''],
                            ['Method', METHOD_LABELS[p.method] || p.method],
                            ['Reference', p.transactionId || ''],
                            ['Notes', p.notes || ''],
                          ]}
                        />
                      ))
                    )}
                  </div>
                </section>

                {/* Vendor Payments */}
                <section className="rounded-xl border border-gray-200 p-5">
                  <h4 className="mb-4 flex items-center justify-between text-sm font-bold uppercase tracking-wider text-gray-900">
                    <span>Vendor Payments Out</span>
                    <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-800">
                      {paymentsOut.length}
                    </span>
                  </h4>
                  <div className="space-y-3">
                    {paymentsOut.length === 0 ? (
                      <p className="text-sm text-gray-500 italic">No vendor payments yet</p>
                    ) : (
                      paymentsOut.map((p) => (
                        <PaymentCard
                          key={p.id || p._id}
                          title={p.vendorName || 'Vendor'}
                          amount={formatPaise(p.amount)}
                          tone="out"
                          rows={[
                            ['Paid on', formatDate(p.paidAt)],
                            ['Category', CATEGORY_LABELS[p.category] || p.category || ''],
                            ['Method', METHOD_LABELS[p.method] || p.method],
                            ['Reference', p.transactionId || ''],
                            ['Vendor bill', p.vendorInvoice || ''],
                            ['Notes', p.notes || ''],
                          ]}
                        />
                      ))
                    )}
                  </div>
                </section>
              </div>
            </>
          ) : (
            <p className="text-center text-base text-gray-600 py-8">Failed to load campaign detail</p>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-7 py-4 border-t border-gray-200 flex items-center justify-end gap-3 bg-gray-50">
          <button
            onClick={onClose}
            className="px-5 py-2.5 text-sm font-semibold bg-gray-200 hover:bg-gray-300 text-gray-900 rounded-lg transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

const CATEGORY_LABELS: Record<string, string> = {
  media_cost: 'Media cost',
  production_cost: 'Production / Print',
  logistics: 'Logistics',
  other: 'Other',
};

/** One payment: who + amount on top, then labelled details (empty ones left out). */
function PaymentCard({
  title,
  amount,
  tone,
  rows,
}: {
  title: string;
  amount: string;
  tone: 'in' | 'out';
  rows: Array<[string, string]>;
}) {
  const shown = rows.filter(([, value]) => value && value.trim());
  return (
    <div className="rounded-lg border border-gray-200 bg-gray-50/70 p-4">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 text-base font-bold text-gray-900 break-words">{title}</p>
        <p className={`shrink-0 text-base font-bold ${tone === 'in' ? 'text-emerald-700' : 'text-amber-700'}`}>{amount}</p>
      </div>
      {shown.length > 0 && (
        <dl className="mt-2.5 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
          {shown.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-gray-600">{label}</dt>
              <dd className={`text-gray-900 break-words ${label === 'Reference' ? 'font-mono text-[13px]' : 'font-medium'}`}>
                {value}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}