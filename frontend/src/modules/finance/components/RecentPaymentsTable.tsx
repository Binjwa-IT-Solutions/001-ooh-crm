'use client';

import React, { useState } from 'react';
import { Search, CheckCircle, Clock, ArrowUpRight, Plus } from 'lucide-react';
import type { PaymentIn } from '../types';
import { formatPaise, formatDate } from '../utils/formatters';
import { TableMessageRow, TableSkeletonRows } from './PaymentsShell';
import { RowActions } from './RowActions';

// The global `select` rule in globals.css is unlayered and beats Tailwind utilities, so the
// filters need `!` overrides to match the 36px search box and button.
const filterSelect =
  '!h-9 !rounded-lg !border !border-slate-200 !bg-slate-50 !py-0 !pl-3 !pr-8 !text-xs !leading-9 font-medium text-slate-700 transition-colors focus:outline-none focus:!border-[#6E1D1D] focus:ring-2 focus:ring-[#6E1D1D]/20';

type Filters = { method: string; status: string };

/** Set when the server searches and filters the whole list and `payments` is one page of it. */
export interface PaymentsTableControls {
  search: string;
  setSearch: (text: string) => void;
  filters: Filters;
  setFilter: (name: keyof Filters, value: string) => void;
  /** A search or filter is on. */
  narrowed: boolean;
  clear: () => void;
  /** The rows belong to an earlier page or search. */
  stale: boolean;
  error: string | null;
  refresh: () => void;
}

interface RecentPaymentsTableProps {
  payments: PaymentIn[];
  onViewDetails?: (payment: PaymentIn) => void;
  onNewPayment?: () => void;
  onReconcile?: (id: string) => Promise<void>;
  isFinanceOrAdmin?: boolean;
  /** Edit / Delete icons; left out when not given or when canEdit / canDelete says no. */
  onEdit?: (payment: PaymentIn) => void;
  onDelete?: (payment: PaymentIn) => void;
  canEdit?: (payment: PaymentIn) => boolean;
  canDelete?: (payment: PaymentIn) => boolean;
  /** First load: show placeholder rows instead of "No payment records found". */
  loading?: boolean;
  /** Heading; defaults to "Recent Client Payments (Payment-In)". */
  title?: string;
  /** Without it, the table searches and filters the rows it was given. */
  controls?: PaymentsTableControls;
  /** Under the rows, e.g. pagination. */
  footer?: React.ReactNode;
}

export function RecentPaymentsTable({
  payments,
  onViewDetails,
  onNewPayment,
  onReconcile,
  isFinanceOrAdmin = false,
  onEdit,
  onDelete,
  canEdit = () => true,
  canDelete = () => true,
  loading = false,
  title = 'Recent Client Payments (Payment-In)',
  controls,
  footer,
}: RecentPaymentsTableProps) {
  const [localSearch, setLocalSearch] = useState('');
  const [localFilters, setLocalFilters] = useState<Filters>({ method: 'all', status: 'all' });

  const search = controls ? controls.search : localSearch;
  const setSearch = controls ? controls.setSearch : setLocalSearch;
  const { method: methodFilter, status: statusFilter } = controls ? controls.filters : localFilters;
  const setFilter = (name: keyof Filters, value: string) =>
    controls ? controls.setFilter(name, value) : setLocalFilters((f) => ({ ...f, [name]: value }));

  const filtered = payments.filter((p) => {
    if (controls) return true;
    const matchesSearch =
      !search ||
      p.clientName?.toLowerCase().includes(search.toLowerCase()) ||
      p.client?.name?.toLowerCase().includes(search.toLowerCase()) ||
      p.campaignName?.toLowerCase().includes(search.toLowerCase()) ||
      p.campaignCode?.toLowerCase().includes(search.toLowerCase()) ||
      p.transactionId?.toLowerCase().includes(search.toLowerCase()) ||
      p.notes?.toLowerCase().includes(search.toLowerCase()) ||
      p.invoiceNumber?.toLowerCase().includes(search.toLowerCase());
    const matchesMethod = methodFilter === 'all' || p.method === methodFilter;
    const matchesStatus =
      statusFilter === 'all' ||
      (statusFilter === 'reconciled' && p.reconciled) ||
      (statusFilter === 'pending' && !p.reconciled);
    return matchesSearch && matchesMethod && matchesStatus;
  });

  const getMethodBadge = (method: string) => {
    switch (method) {
      case 'bank_transfer':
        return <span className="px-2 py-0.5 text-[11px] font-semibold bg-blue-50 text-blue-700 rounded-md border border-blue-200">Bank Transfer</span>;
      case 'upi':
        return <span className="px-2 py-0.5 text-[11px] font-semibold bg-emerald-50 text-emerald-700 rounded-md border border-emerald-200">UPI</span>;
      case 'cheque':
        return <span className="px-2 py-0.5 text-[11px] font-semibold bg-amber-50 text-amber-700 rounded-md border border-amber-200">Cheque</span>;
      case 'credit_card':
        return <span className="px-2 py-0.5 text-[11px] font-semibold bg-purple-50 text-purple-700 rounded-md border border-purple-200">Credit Card</span>;
      default:
        return <span className="px-2 py-0.5 text-[11px] font-semibold bg-slate-100 text-slate-700 rounded-md border border-slate-200">{method}</span>;
    }
  };

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
      {/* Table Header Controls */}
      <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-sm sm:text-base font-bold text-slate-900">{title}</h3>
          <p className="text-xs text-slate-500 mt-0.5">Real-time ledger of recorded customer collections</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Search */}
          <div className="relative flex-1 sm:w-60">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder={controls ? 'Search client, invoice, txn, amount...' : 'Search client, campaign, txn...'}
              maxLength={100}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-9 w-full pl-9 pr-3 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#6E1D1D]/20 focus:border-[#6E1D1D] text-slate-900 transition-colors"
            />
          </div>

          {/* Status Filter */}
          <select
            value={statusFilter}
            onChange={(e) => setFilter('status', e.target.value)}
            className={filterSelect}
          >
            <option value="all">All Statuses</option>
            <option value="reconciled">Reconciled</option>
            <option value="pending">Pending Audit</option>
          </select>

          {/* Method Filter */}
          <select
            value={methodFilter}
            onChange={(e) => setFilter('method', e.target.value)}
            className={filterSelect}
          >
            <option value="all">All Methods</option>
            <option value="bank_transfer">Bank Transfer</option>
            <option value="upi">UPI</option>
            <option value="cheque">Cheque</option>
            <option value="credit_card">Credit Card</option>
            <option value="cash">Cash</option>
          </select>

          {onNewPayment && (
            <button
              onClick={onNewPayment}
              className="h-9 px-3.5 text-xs font-semibold bg-[#6E1D1D] hover:bg-[#581717] text-white rounded-lg shadow-2xs transition-colors whitespace-nowrap flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Record Payment</span>
            </button>
          )}
        </div>
      </div>

      {/* Table Content */}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs text-slate-600">
          <thead className="bg-slate-50 text-slate-500 font-bold uppercase tracking-wider text-[10px] border-b border-slate-200">
            <tr>
              <th className="px-4 sm:px-5 py-3">Received Date</th>
              <th className="px-4 sm:px-5 py-3">Client Name</th>
              <th className="px-4 sm:px-5 py-3">Campaign</th>
              <th className="px-4 sm:px-5 py-3 text-right">Amount (₹)</th>
              <th className="px-4 sm:px-5 py-3">Method</th>
              <th className="px-4 sm:px-5 py-3">Reference &amp; Notes</th>
              <th className="px-4 sm:px-5 py-3">Status</th>
              <th className="px-4 sm:px-5 py-3">Recorded By</th>
              <th className="px-4 sm:px-5 py-3 text-center">Actions</th>
            </tr>
          </thead>
          <tbody className={`divide-y divide-slate-100 transition-opacity ${controls?.stale ? 'opacity-50' : ''}`}>
            {loading && payments.length === 0 ? (
              <TableSkeletonRows cols={9} />
            ) : controls?.error || filtered.length === 0 ? (
              <TableMessageRow
                cols={9}
                emptyText="No payment records found"
                error={controls?.error}
                onRetry={controls?.refresh}
                onClear={controls?.narrowed ? controls.clear : undefined}
              />
            ) : (
              filtered.map((payment) => (
                <tr
                  key={payment.id || payment._id}
                  className="hover:bg-slate-50/80 transition-colors cursor-pointer group"
                  onClick={() => {
                    onViewDetails?.(payment);
                  }}
                >
                  <td className="px-4 sm:px-5 py-3.5 whitespace-nowrap font-medium text-slate-900">
                    {formatDate(payment.receivedAt)}
                  </td>
                  <td className="px-4 sm:px-5 py-3.5">
                    <div className="font-semibold text-slate-900 line-clamp-1">
                      {payment.clientName || payment.client?.name || '—'}
                    </div>
                  </td>
                  <td className="px-4 sm:px-5 py-3.5">
                    <div className="font-semibold text-slate-900 group-hover:text-[#6E1D1D] transition-colors line-clamp-1">
                      {payment.campaignName || 'No campaign'}
                    </div>
                    <div className="text-[11px] text-slate-400 font-mono">
                      {payment.allocations && payment.allocations.length > 0
                        ? `Agst ${payment.allocations.map((a) => a.invoiceNumber).filter(Boolean).join(', ')}`
                        : payment.invoiceNumber
                        ? `Invoice ${payment.invoiceNumber}`
                        : payment.partyKey
                        ? 'On account'
                        : payment.campaignCode || payment.campaignId}
                      {payment.advance ? ` · Advance ${formatPaise(payment.advance)}` : ''}
                    </div>
                  </td>
                  <td className="px-4 sm:px-5 py-3.5 text-right whitespace-nowrap font-mono font-bold text-slate-900">
                    {formatPaise(payment.amount)}
                  </td>
                  <td className="px-4 sm:px-5 py-3.5 whitespace-nowrap">
                    {getMethodBadge(payment.method)}
                  </td>
                  <td className="px-4 sm:px-5 py-3.5 max-w-[220px]">
                    <div className="font-mono text-[11px] text-slate-600 truncate" title={payment.transactionId || ''}>
                      {payment.transactionId || '—'}
                    </div>
                    {payment.notes && (
                      <div className="text-[11px] text-slate-400 line-clamp-2" title={payment.notes}>
                        {payment.notes}
                      </div>
                    )}
                  </td>
                  <td className="px-4 sm:px-5 py-3.5 whitespace-nowrap">
                    {payment.reconciled ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-[10px] font-semibold bg-emerald-50 text-emerald-700 rounded-full border border-emerald-200">
                        <CheckCircle className="w-3 h-3" /> Reconciled
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-[10px] font-semibold bg-amber-50 text-amber-700 rounded-full border border-amber-200">
                        <Clock className="w-3 h-3" /> Pending Audit
                      </span>
                    )}
                  </td>
                  <td className="px-4 sm:px-5 py-3.5 whitespace-nowrap text-slate-600">
                    {payment.recordedBy?.name || 'Staff'}
                  </td>
                  <td className="px-4 sm:px-5 py-3.5 text-center whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                    <div className="flex items-center justify-center gap-1.5">
                      {!payment.reconciled && isFinanceOrAdmin && onReconcile && (
                        <button
                          onClick={() => onReconcile(payment.id || payment._id!)}
                          className="px-2 py-1 text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-md shadow-2xs transition-colors"
                          title="Verify & Reconcile Payment"
                        >
                          Verify
                        </button>
                      )}
                      <button
                        onClick={() => {
                          onViewDetails?.(payment);
                        }}
                        className="p-1 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-md transition-colors"
                        title="View Details"
                      >
                        <ArrowUpRight className="w-4 h-4" />
                      </button>
                      <RowActions
                        onEdit={onEdit && canEdit(payment) ? () => onEdit(payment) : undefined}
                        onDelete={onDelete && canDelete(payment) ? () => onDelete(payment) : undefined}
                      />
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {footer}
    </div>
  );
}
