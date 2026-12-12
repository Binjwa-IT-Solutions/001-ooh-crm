'use client';

import React from 'react';
import { CheckCircle, Clock, X } from 'lucide-react';

import { EXPENSE_METHODS, expenseCategoryLabel, type Expense } from '../expenses';
import { formatDate, formatPaise } from '../utils/formatters';
import { taxBreakdown, taxLabel, taxSplitText } from '../tax';

const qty = (q: number) => (Number.isInteger(q) ? String(q) : String(+q.toFixed(3)));

/** Read-only view of one expense: bill details, every item line, totals and payment. */
export function ExpenseDetailModal({ expense, onClose }: { expense: Expense | null; onClose: () => void }) {
  if (!expense) return null;
  const e = expense;
  const methodLabel = EXPENSE_METHODS.find((m) => m.value === e.method)?.label || e.method;

  const Row = ({ k, v, mono }: { k: string; v: React.ReactNode; mono?: boolean }) => (
    <div className="flex justify-between gap-4 py-2 border-b border-slate-100 last:border-0">
      <span className="text-sm text-slate-500 shrink-0">{k}</span>
      <span className={`text-sm text-slate-900 font-medium text-right break-words ${mono ? 'font-mono' : ''}`}>{v || '—'}</span>
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4" onClick={onClose}>
      <div
        className="bg-white rounded-2xl shadow-2xl max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden border border-slate-200"
        onClick={(ev) => ev.stopPropagation()}
      >
        <div className="p-5 border-b border-slate-200 flex items-start justify-between gap-4 bg-slate-50/70 shrink-0">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2 py-0.5 text-[11px] font-semibold bg-red-50 text-[#6E1D1D] rounded-md border border-red-200">
                {expenseCategoryLabel(e.category)}
              </span>
              {e.isAsset && (
                <span className="px-2 py-0.5 text-[11px] font-semibold bg-indigo-50 text-indigo-700 rounded-md border border-indigo-200">
                  Company asset
                </span>
              )}
              {e.reconciled ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] font-semibold bg-emerald-50 text-emerald-700 rounded-full border border-emerald-200">
                  <CheckCircle className="w-3 h-3" /> Reconciled
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] font-semibold bg-amber-50 text-amber-700 rounded-full border border-amber-200">
                  <Clock className="w-3 h-3" /> Pending Audit
                </span>
              )}
            </div>
            <h3 className="mt-2 text-lg font-bold text-slate-900">{e.title}</h3>
            <p className="text-2xl font-bold font-mono text-[#6E1D1D] mt-1">{formatPaise(e.amount)}</p>
          </div>
          <button onClick={onClose} className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer" title="Close">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Items */}
          {e.items.length > 0 ? (
            <div className="rounded-xl border border-slate-200 overflow-x-auto">
              <table className="w-full min-w-150 text-sm">
                <thead className="bg-slate-50 text-slate-500 font-bold uppercase tracking-wider text-[10px] border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2.5 text-left w-8">#</th>
                    <th className="px-3 py-2.5 text-left">Item</th>
                    <th className="px-3 py-2.5 text-right">Qty</th>
                    <th className="px-3 py-2.5 text-right">Rate</th>
                    <th className="px-3 py-2.5 text-right">Tax</th>
                    <th className="px-3 py-2.5 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {e.items.map((it, i) => (
                    <tr key={i}>
                      <td className="px-3 py-2.5 text-slate-400 font-mono text-xs">{i + 1}</td>
                      <td className="px-3 py-2.5 font-medium text-slate-900">{it.name}</td>
                      <td className="px-3 py-2.5 text-right font-mono whitespace-nowrap">
                        {qty(it.quantity)} <span className="text-slate-400 text-xs">{it.unit}</span>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono whitespace-nowrap">{formatPaise(it.rate)}</td>
                      <td className="px-3 py-2.5 text-right font-mono whitespace-nowrap text-slate-600">
                        {it.gstRate > 0 ? taxLabel(it.gstRate, it.gstType ?? 'GST') : 'No GST'}
                        {it.taxAmount > 0 && (
                          <span className="block text-[11px] text-slate-400">
                            {taxSplitText(it.gstRate, it.gstType ?? 'GST')} · {formatPaise(it.taxAmount)}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-semibold whitespace-nowrap">{formatPaise(it.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm text-slate-500">No item breakdown was recorded for this expense.</p>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">Bill & payment</h4>
              <Row k="Paid to" v={e.paidTo} />
              <Row k="Vendor GSTIN" v={e.vendorGstin} mono />
              <Row k="Bill / receipt no." v={e.billNumber} mono />
              <Row k="Bill date" v={e.billDate ? formatDate(e.billDate) : ''} />
              <Row k="Paid on" v={formatDate(e.paidAt)} />
              <Row k="Method" v={methodLabel} />
              <Row k="Reference" v={e.transactionId} mono />
              <Row k="Recorded by" v={e.recordedByName} />
              {e.reconciled && <Row k="Verified by" v={`${e.reconciledByName || '—'}${e.reconciledAt ? ` · ${formatDate(e.reconciledAt)}` : ''}`} />}
            </div>
            <div>
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">Totals</h4>
              <Row k={e.ratesIncludeGst ? 'Subtotal (before GST)' : 'Subtotal'} v={formatPaise(e.subtotal)} mono />
              {(() => {
                const parts = taxBreakdown(e.items.map((it) => ({ rate: it.gstRate, type: it.gstType ?? 'GST', tax: it.taxAmount })));
                return parts.length ? (
                  parts.map((p) => <Row key={p.label} k={p.label} v={formatPaise(Math.round(p.amount))} mono />)
                ) : (
                  <Row k="GST" v={formatPaise(e.taxAmount)} mono />
                );
              })()}
              {e.otherCharges > 0 && <Row k="Other charges" v={formatPaise(e.otherCharges)} mono />}
              {e.discount > 0 && <Row k="Discount" v={`− ${formatPaise(e.discount)}`} mono />}
              <div className="flex justify-between gap-4 pt-3 mt-1 border-t border-slate-200">
                <span className="text-sm font-bold text-slate-900">Total paid</span>
                <span className="text-base font-bold font-mono text-[#6E1D1D]">{formatPaise(e.amount)}</span>
              </div>
              {e.notes && (
                <div className="mt-5">
                  <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">Notes</h4>
                  <p className="text-sm text-slate-700 whitespace-pre-wrap">{e.notes}</p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
