'use client';

import React, { useState } from 'react';
import { financeApi } from '@/modules/finance/api';
import type { PaymentOut } from '@/modules/finance/types';
import { PaymentOutModal } from '@/modules/finance/components/PaymentOutModal';
import { CampaignDetailModal } from '@/modules/finance/components/CampaignDetailModal';
import { formatPaise, formatDate } from '@/modules/finance/utils/formatters';
import { usePagedList, type PagedQuery } from '@/modules/finance/hooks/use-paged-list';
import { Pagination } from '@/shared/ui/pagination';
import { RequireAuth } from '@/shared/auth/require-auth';
import { useAuth } from '@/shared/auth/auth-context';
import { RowActions } from '@/modules/finance/components/RowActions';
import {
  PaymentsShell,
  PaymentStatCard,
  TableMessageRow,
  TableSkeletonRows,
} from '@/modules/finance/components/PaymentsShell';
import { RefreshCw, Plus, CheckCircle, Clock, FileText, Search, ArrowUpRight } from 'lucide-react';

// Constants, so the list is only loaded again when the search, filters or page change.
const DEFAULT_FILTERS = { category: 'all', method: 'all', status: 'all' };
const loadPayments = ({ page, pageSize, search, filters }: PagedQuery<typeof DEFAULT_FILTERS>) =>
  financeApi.getPaymentsOut({
    page,
    limit: pageSize,
    search: search || undefined,
    category: filters.category === 'all' ? undefined : filters.category,
    method: filters.method === 'all' ? undefined : filters.method,
    reconciled: filters.status === 'all' ? undefined : filters.status === 'reconciled',
  });

export default function PaymentsOutPage() {
  const { user, hasPermission } = useAuth();
  // A reconciled payment is only changed by Admin / GM (the server checks the same).
  const isTopAdmin = ['admin', 'manager'].includes(user?.role || '');
  const canEdit = (p: PaymentOut) => hasPermission('finance.update_payment') && (!p.reconciled || isTopAdmin);
  const canDelete = (p: PaymentOut) => hasPermission('finance.delete_payment') && (!p.reconciled || isTopAdmin);
  const list = usePagedList('out', loadPayments, DEFAULT_FILTERS);
  const payments = list.result?.payments ?? [];
  const loaded = !!list.result;
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<PaymentOut | null>(null);
  const [selectedCampaignId, setSelectedCampaignId] = useState<string | null>(null);

  const handleReconcile = async (id: string) => {
    try {
      await financeApi.reconcilePaymentOut(id);
      list.refresh();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : (err as { message?: string })?.message || 'Failed to reconcile expense';
      alert(msg);
    }
  };

  const handleDelete = async (p: PaymentOut) => {
    const name = `to ${p.vendorName || 'this vendor'}`;
    if (
      !confirm(
        `Delete the payment of ${formatPaise(p.amount)} ${name}?\n\nThe bills it paid will show that amount as due again, unless other payments cover them.`,
      )
    )
      return;
    try {
      await financeApi.deletePaymentOut(p.id || p._id!);
      list.refresh();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : (err as { message?: string })?.message || 'Failed to delete payment');
    }
  };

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

  const getCategoryBadge = (cat: string) => {
    switch (cat) {
      case 'media_cost':
        return <span className="px-2 py-0.5 text-[11px] font-semibold bg-red-50 text-[#6E1D1D] rounded-md border border-red-200">Media Cost</span>;
      case 'production_cost':
        return <span className="px-2 py-0.5 text-[11px] font-semibold bg-amber-50 text-amber-700 rounded-md border border-amber-200">Production</span>;
      case 'logistics':
        return <span className="px-2 py-0.5 text-[11px] font-semibold bg-blue-50 text-blue-700 rounded-md border border-blue-200">Logistics</span>;
      default:
        return <span className="px-2 py-0.5 text-[11px] font-semibold bg-slate-100 text-slate-700 rounded-md border border-slate-200">{cat || 'Other'}</span>;
    }
  };

  // For everything that matches the search and filters, not only this page.
  const total = list.result?.total ?? 0;
  const totalAmount = list.result?.totalAmount ?? 0;
  const reconciledCount = list.result?.reconciledCount ?? 0;
  const pendingCount = total - reconciledCount;
  const countText = `across ${loaded ? total : '…'} ${list.narrowed ? 'matching ' : ''}vendor payments`;

  return (
    <RequireAuth permission="finance.view_payments">
      <PaymentsShell
        active="out"
        refreshKey={list.version}
        actions={
          <>
            <button
              onClick={list.refresh}
              disabled={list.loading}
              className="p-2 text-slate-600 hover:text-slate-900 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg shadow-2xs transition-colors"
              title="Refresh"
            >
              <RefreshCw className={`w-4 h-4 ${list.loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              onClick={() => setShowModal(true)}
              className="inline-flex items-center gap-2 rounded-lg bg-[#6E1D1D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#581717] transition-all"
            >
              <Plus className="h-4 w-4" />
              Record Payment
            </button>
          </>
        }
      >
      {/* Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <PaymentStatCard
          label="Total Disbursed"
          value={formatPaise(totalAmount)}
          hint={countText}
          icon={<FileText className="h-4 w-4" />}
          loading={!loaded}
        />
        <PaymentStatCard
          label="Reconciled"
          value={reconciledCount}
          hint="verified with vendor invoice"
          icon={<CheckCircle className="h-4 w-4" />}
          tone="emerald"
          loading={!loaded}
        />
        <PaymentStatCard
          label="Pending Audit"
          value={pendingCount}
          hint="awaiting finance manager signoff"
          icon={<Clock className="h-4 w-4" />}
          tone="amber"
          loading={!loaded}
        />
      </div>

      {/* Ledger Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
        {/* Table Header Controls */}
        <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900">Recent Vendor Payments (Payment-Out)</h3>
            <p className="text-xs text-slate-500 mt-0.5">Real-time ledger of recorded vendor disbursements and expenses</p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Search */}
            <div className="relative flex-1 sm:w-60">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Search vendor, invoice, txn, amount..."
                maxLength={100}
                value={list.search}
                onChange={(e) => list.setSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#6E1D1D]/20 focus:border-[#6E1D1D] text-slate-900 transition-colors"
              />
            </div>

            {/* Status Filter */}
            <select
              value={list.filters.status}
              onChange={(e) => list.setFilter('status', e.target.value)}
              className="px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#6E1D1D]/20 focus:border-[#6E1D1D] text-slate-700 font-medium transition-colors"
            >
              <option value="all">All Statuses</option>
              <option value="reconciled">Reconciled</option>
              <option value="pending">Pending Audit</option>
            </select>

            {/* Category Filter */}
            <select
              value={list.filters.category}
              onChange={(e) => list.setFilter('category', e.target.value)}
              className="px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#6E1D1D]/20 focus:border-[#6E1D1D] text-slate-700 font-medium transition-colors"
            >
              <option value="all">All Categories</option>
              <option value="media_cost">Media Cost</option>
              <option value="production_cost">Production</option>
              <option value="logistics">Logistics</option>
              <option value="other">Other</option>
            </select>

            {/* Method Filter */}
            <select
              value={list.filters.method}
              onChange={(e) => list.setFilter('method', e.target.value)}
              className="px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#6E1D1D]/20 focus:border-[#6E1D1D] text-slate-700 font-medium transition-colors"
            >
              <option value="all">All Methods</option>
              <option value="bank_transfer">Bank Transfer</option>
              <option value="upi">UPI</option>
              <option value="cheque">Cheque</option>
              <option value="credit_card">Credit Card</option>
              <option value="cash">Cash</option>
            </select>

            <button
              onClick={() => setShowModal(true)}
              className="px-3.5 py-1.5 text-xs font-semibold bg-[#6E1D1D] hover:bg-[#581717] text-white rounded-lg shadow-2xs transition-colors whitespace-nowrap flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Record Payment</span>
            </button>
          </div>
        </div>

        {/* Table Content */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-600">
            <thead className="bg-slate-50 text-slate-500 font-bold uppercase tracking-wider text-[10px] border-b border-slate-200">
              <tr>
                <th className="px-4 sm:px-5 py-3">Payment Date</th>
                <th className="px-4 sm:px-5 py-3">Client Name</th>
                <th className="px-4 sm:px-5 py-3">Campaign</th>
                <th className="px-4 sm:px-5 py-3">Vendor</th>
                <th className="px-4 sm:px-5 py-3 text-right">Amount (₹)</th>
                <th className="px-4 sm:px-5 py-3">Category</th>
                <th className="px-4 sm:px-5 py-3">Method</th>
                <th className="px-4 sm:px-5 py-3">Txn Reference</th>
                <th className="px-4 sm:px-5 py-3">Status</th>
                <th className="px-4 sm:px-5 py-3">Recorded By</th>
                <th className="px-4 sm:px-5 py-3 text-center">Actions</th>
              </tr>
            </thead>
            <tbody className={`divide-y divide-slate-100 transition-opacity ${list.stale ? 'opacity-50' : ''}`}>
              {!loaded && !list.error ? (
                <TableSkeletonRows cols={11} />
              ) : list.error || payments.length === 0 ? (
                <TableMessageRow
                  cols={11}
                  emptyText="No payment records found"
                  error={list.error}
                  onRetry={list.refresh}
                  onClear={list.narrowed ? list.clear : undefined}
                />
              ) : (
                payments.map((payment) => (
                  <tr
                    key={payment.id || payment._id}
                    className="hover:bg-slate-50/80 transition-colors cursor-pointer group"
                    onClick={() => {
                      if (payment.campaignId && payment.campaignId !== 'undefined' && payment.campaignId !== 'null') {
                        setSelectedCampaignId(payment.campaignId);
                      }
                    }}
                  >
                    <td className="px-4 sm:px-5 py-3.5 whitespace-nowrap font-medium text-slate-900">
                      {formatDate(payment.paidAt)}
                    </td>
                    <td className="px-4 sm:px-5 py-3.5">
                      <div className="font-semibold text-slate-900 line-clamp-1">
                        {payment.clientName || payment.client?.name || '—'}
                      </div>
                    </td>
                    <td className="px-4 sm:px-5 py-3.5">
                      <div className="font-semibold text-slate-900 group-hover:text-[#6E1D1D] transition-colors line-clamp-1">
                        {payment.campaignName || 'Campaign'}
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono">
                        {payment.campaignCode || payment.campaignId}
                      </div>
                    </td>
                    <td className="px-4 sm:px-5 py-3.5">
                      <div className="font-semibold text-slate-900 line-clamp-1">
                        {payment.vendorName || 'Vendor'}
                      </div>
                      {payment.vendorInvoice && (
                        <div className="text-[11px] text-slate-400 font-mono">
                          Inv: {payment.vendorInvoice}
                        </div>
                      )}
                    </td>
                    <td className="px-4 sm:px-5 py-3.5 text-right whitespace-nowrap font-mono font-bold text-slate-900">
                      {formatPaise(payment.amount)}
                    </td>
                    <td className="px-4 sm:px-5 py-3.5 whitespace-nowrap">
                      {getCategoryBadge(payment.category)}
                    </td>
                    <td className="px-4 sm:px-5 py-3.5 whitespace-nowrap">
                      {getMethodBadge(payment.method)}
                    </td>
                    <td className="px-4 sm:px-5 py-3.5 font-mono text-[11px] text-slate-500">
                      {payment.transactionId || '—'}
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
                        {!payment.reconciled && (
                          <button
                            onClick={() => handleReconcile(payment.id || payment._id!)}
                            className="px-2 py-1 text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-md shadow-2xs transition-colors"
                            title="Verify & Reconcile Payment"
                          >
                            Verify
                          </button>
                        )}
                        <button
                          onClick={() => {
                            if (payment.campaignId && payment.campaignId !== 'undefined' && payment.campaignId !== 'null') {
                              setSelectedCampaignId(payment.campaignId);
                            }
                          }}
                          className="p-1 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-md transition-colors"
                          title="View Details"
                        >
                          <ArrowUpRight className="w-4 h-4" />
                        </button>
                        <RowActions
                          onEdit={canEdit(payment) ? () => setEditing(payment) : undefined}
                          onDelete={canDelete(payment) ? () => handleDelete(payment) : undefined}
                        />
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <Pagination
          page={list.page}
          pageSize={list.pageSize}
          total={list.result?.total ?? 0}
          onPageChange={list.setPage}
          onPageSizeChange={list.setPageSize}
          disabled={list.loading}
        />
      </div>

      <PaymentOutModal
        isOpen={showModal || !!editing}
        payment={editing}
        onClose={() => {
          setShowModal(false);
          setEditing(null);
        }}
        onSuccess={list.refresh}
      />

      <CampaignDetailModal
        campaignId={selectedCampaignId}
        onClose={() => setSelectedCampaignId(null)}
      />
      </PaymentsShell>
    </RequireAuth>
  );
}
