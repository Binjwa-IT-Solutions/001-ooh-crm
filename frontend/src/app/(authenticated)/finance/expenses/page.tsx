'use client';

import React, { useState } from 'react';
import { RefreshCw, Plus, CheckCircle, Clock, FileText, Search } from 'lucide-react';

import { EXPENSE_CATEGORIES, expenseCategoryLabel, expensesApi, isPresetCategory, type Expense } from '@/modules/finance/expenses';
import { ExpenseModal } from '@/modules/finance/components/ExpenseModal';
import { RowActions } from '@/modules/finance/components/RowActions';
import { ExpenseDetailModal } from '@/modules/finance/components/ExpenseDetailModal';
import {
  PaymentsShell,
  PaymentStatCard,
  TableMessageRow,
  TableSkeletonRows,
} from '@/modules/finance/components/PaymentsShell';
import { formatPaise, formatDate } from '@/modules/finance/utils/formatters';
import { usePagedList, type PagedQuery } from '@/modules/finance/hooks/use-paged-list';
import { Pagination } from '@/shared/ui/pagination';
import { openProtectedFile } from '@/shared/api/open-file';
import { RequireAuth } from '@/shared/auth/require-auth';
import { useAuth } from '@/shared/auth/auth-context';

// Constants, so the list is only loaded again when the search, filters or page change.
const DEFAULT_FILTERS = { category: 'all', method: 'all', status: 'all' };
const loadExpenses = ({ page, pageSize, search, filters }: PagedQuery<typeof DEFAULT_FILTERS>) =>
  expensesApi.list({
    page,
    limit: pageSize,
    search: search || undefined,
    category: filters.category === 'all' ? undefined : filters.category,
    method: filters.method === 'all' ? undefined : filters.method,
    reconciled: filters.status === 'all' ? undefined : filters.status === 'reconciled',
  });

const errMsg = (err: unknown, fallback: string) =>
  err instanceof Error ? err.message : (err as { message?: string })?.message || fallback;

export default function ExpensesPage() {
  const { user, hasPermission } = useAuth();
  const canRecord = hasPermission('finance.create_payment_out');
  const canVerify = hasPermission('finance.reconcile_payment');
  const canEdit = hasPermission('finance.update_payment');
  const canDelete = hasPermission('finance.delete_payment');
  const isTopAdmin = ['admin', 'superadmin', 'manager'].includes(user?.role || '');

  const list = usePagedList('expenses', loadExpenses, DEFAULT_FILTERS);
  const expenses = list.result?.expenses ?? [];
  const loaded = !!list.result;
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<Expense | null>(null);
  const [selected, setSelected] = useState<Expense | null>(null);

  const handleReconcile = async (id: string) => {
    try {
      await expensesApi.reconcile(id);
      list.refresh();
    } catch (err) {
      alert(errMsg(err, 'Failed to verify expense'));
    }
  };

  const handleDelete = async (e: Expense) => {
    if (!confirm(`Delete the expense "${e.title}" (${formatPaise(e.amount)})?`)) return;
    try {
      await expensesApi.remove(e.id);
      list.refresh();
    } catch (err) {
      alert(errMsg(err, 'Failed to delete expense'));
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
      case 'cash':
        return <span className="px-2 py-0.5 text-[11px] font-semibold bg-slate-100 text-slate-700 rounded-md border border-slate-200">Cash</span>;
      default:
        return <span className="px-2 py-0.5 text-[11px] font-semibold bg-slate-100 text-slate-700 rounded-md border border-slate-200">{method}</span>;
    }
  };

  const getCategoryBadge = (cat: string) => (
    <span className="px-2 py-0.5 text-[11px] font-semibold bg-red-50 text-[#6E1D1D] rounded-md border border-red-200">
      {expenseCategoryLabel(cat)}
    </span>
  );

  // For everything that matches the search and filters, not only this page.
  const total = list.result?.total ?? 0;
  const totalAmount = list.result?.totalAmount ?? 0;
  const reconciledCount = list.result?.reconciledCount ?? 0;
  const pendingCount = total - reconciledCount;
  const countText = `across ${loaded ? total : '…'} ${list.narrowed ? 'matching ' : ''}company expenses`;
  const selectCls =
    'px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#6E1D1D]/20 focus:border-[#6E1D1D] text-slate-700 font-medium transition-colors';

  return (
    <RequireAuth permission="finance.view_payments">
      <PaymentsShell
        active="expenses"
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
            {canRecord && (
              <button
                onClick={() => setShowModal(true)}
                className="inline-flex items-center gap-2 rounded-lg bg-[#6E1D1D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#581717] transition-all"
              >
                <Plus className="h-4 w-4" />
                Record Expense
              </button>
            )}
          </>
        }
      >
        {/* Summary Cards */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <PaymentStatCard
            label="Total Spent"
            value={formatPaise(totalAmount)}
            hint={countText}
            icon={<FileText className="h-4 w-4" />}
            loading={!loaded}
          />
          <PaymentStatCard
            label="Reconciled"
            value={reconciledCount}
            hint="verified with bill / bank statement"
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
          <div className="p-4 sm:p-5 border-b border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900">Company Expenses</h3>
              <p className="text-xs text-slate-500 mt-0.5">Rent, bills, supplies, travel and other miscellaneous spends</p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative flex-1 sm:w-60">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Search item, paid to, bill, amount..."
                  maxLength={100}
                  value={list.search}
                  onChange={(e) => list.setSearch(e.target.value)}
                  className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#6E1D1D]/20 focus:border-[#6E1D1D] text-slate-900 transition-colors"
                />
              </div>

              <select value={list.filters.status} onChange={(e) => list.setFilter('status', e.target.value)} className={selectCls}>
                <option value="all">All Statuses</option>
                <option value="reconciled">Reconciled</option>
                <option value="pending">Pending Audit</option>
              </select>

              <select value={list.filters.category} onChange={(e) => list.setFilter('category', e.target.value)} className={selectCls}>
                <option value="all">All Categories</option>
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
                {/* Categories typed in by hand on saved expenses */}
                {(list.result?.categories ?? [])
                  .filter((c) => !isPresetCategory(c))
                  .sort((a, b) => a.localeCompare(b))
                  .map((c) => (
                    <option key={`custom-${c}`} value={c}>
                      {c}
                    </option>
                  ))}
              </select>

              <select value={list.filters.method} onChange={(e) => list.setFilter('method', e.target.value)} className={selectCls}>
                <option value="all">All Methods</option>
                <option value="bank_transfer">Bank Transfer</option>
                <option value="upi">UPI</option>
                <option value="cheque">Cheque</option>
                <option value="credit_card">Credit Card</option>
                <option value="cash">Cash</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-slate-600">
              <thead className="bg-slate-50 text-slate-500 font-bold uppercase tracking-wider text-[10px] border-b border-slate-200">
                <tr>
                  <th className="px-4 sm:px-5 py-3">Payment Date</th>
                  <th className="px-4 sm:px-5 py-3">Expense</th>
                  <th className="px-4 sm:px-5 py-3">Paid To</th>
                  <th className="px-4 sm:px-5 py-3 text-right">Amount (₹)</th>
                  <th className="px-4 sm:px-5 py-3">Category</th>
                  <th className="px-4 sm:px-5 py-3">Method</th>
                  <th className="px-4 sm:px-5 py-3">Reference & Notes</th>
                  <th className="px-4 sm:px-5 py-3">Status</th>
                  <th className="px-4 sm:px-5 py-3">Recorded By</th>
                  <th className="px-4 sm:px-5 py-3 text-center">Actions</th>
                </tr>
              </thead>
              <tbody className={`divide-y divide-slate-100 transition-opacity ${list.stale ? 'opacity-50' : ''}`}>
                {!loaded && !list.error ? (
                  <TableSkeletonRows cols={10} />
                ) : list.error || expenses.length === 0 ? (
                  <TableMessageRow
                    cols={10}
                    emptyText="No expense records found"
                    error={list.error}
                    onRetry={list.refresh}
                    onClear={list.narrowed ? list.clear : undefined}
                  />
                ) : (
                  expenses.map((exp) => (
                    <tr key={exp.id} className="hover:bg-slate-50/80 transition-colors cursor-pointer group" onClick={() => setSelected(exp)}>
                      <td className="px-4 sm:px-5 py-3.5 whitespace-nowrap font-medium text-slate-900">{formatDate(exp.paidAt)}</td>
                      <td className="px-4 sm:px-5 py-3.5">
                        <div className="font-semibold text-slate-900 group-hover:text-[#6E1D1D] transition-colors line-clamp-1">{exp.title}</div>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-400">
                          {exp.items?.length > 0 && (
                            <span>
                              {exp.items.length} item{exp.items.length > 1 ? 's' : ''}
                              {exp.taxAmount > 0 && ` · GST ${formatPaise(exp.taxAmount)}`}
                            </span>
                          )}
                          {exp.billNumber && <span className="font-mono">Bill: {exp.billNumber}</span>}
                          {exp.isAsset && (
                            <span className="px-1.5 py-px text-[10px] font-semibold bg-indigo-50 text-indigo-700 rounded border border-indigo-200">
                              Asset
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 sm:px-5 py-3.5">
                        <div className="font-semibold text-slate-900 line-clamp-1">{exp.paidTo || '—'}</div>
                      </td>
                      <td className="px-4 sm:px-5 py-3.5 text-right whitespace-nowrap font-mono font-bold text-slate-900">
                        {formatPaise(exp.amount)}
                      </td>
                      <td className="px-4 sm:px-5 py-3.5 whitespace-nowrap">{getCategoryBadge(exp.category)}</td>
                      <td className="px-4 sm:px-5 py-3.5 whitespace-nowrap">{getMethodBadge(exp.method)}</td>
                      <td className="px-4 sm:px-5 py-3.5 max-w-[220px]">
                        <div className="font-mono text-[11px] text-slate-500">{exp.transactionId || '—'}</div>
                        {exp.billFiles?.map((f) => (
                          <button
                            key={f.key}
                            type="button"
                            onClick={() => f.url && openProtectedFile(f.url)}
                            className="mt-0.5 flex max-w-full items-center gap-1 text-[11px] font-medium text-[#6E1D1D] hover:underline"
                            title={`Open bill: ${f.name}`}
                          >
                            <FileText className="h-3 w-3 shrink-0" />
                            <span className="truncate">{f.name}</span>
                          </button>
                        ))}
                        {exp.notes && (
                          <div className="text-[11px] text-slate-500 line-clamp-2" title={exp.notes}>
                            {exp.notes}
                          </div>
                        )}
                      </td>
                      <td className="px-4 sm:px-5 py-3.5 whitespace-nowrap">
                        {exp.reconciled ? (
                          <span
                            className="inline-flex items-center gap-1 px-2.5 py-0.5 text-[10px] font-semibold bg-emerald-50 text-emerald-700 rounded-full border border-emerald-200"
                            title={exp.reconciledByName ? `Verified by ${exp.reconciledByName}` : undefined}
                          >
                            <CheckCircle className="w-3 h-3" /> Reconciled
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-[10px] font-semibold bg-amber-50 text-amber-700 rounded-full border border-amber-200">
                            <Clock className="w-3 h-3" /> Pending Audit
                          </span>
                        )}
                      </td>
                      <td className="px-4 sm:px-5 py-3.5 whitespace-nowrap text-slate-600">{exp.recordedByName || 'Staff'}</td>
                      <td className="px-4 sm:px-5 py-3.5 text-center whitespace-nowrap" onClick={(ev) => ev.stopPropagation()}>
                        <div className="flex items-center justify-center gap-1.5">
                          {canVerify && !exp.reconciled && (
                            <button
                              onClick={() => handleReconcile(exp.id)}
                              className="px-2 py-1 text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-md shadow-2xs transition-colors"
                              title="Verify & Reconcile Expense"
                            >
                              Verify
                            </button>
                          )}
                          <RowActions
                            onEdit={canEdit && (!exp.reconciled || isTopAdmin) ? () => setEditing(exp) : undefined}
                            onDelete={canDelete && (!exp.reconciled || isTopAdmin) ? () => handleDelete(exp) : undefined}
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

        <ExpenseModal
          isOpen={showModal || !!editing}
          expense={editing}
          onClose={() => {
            setShowModal(false);
            setEditing(null);
          }}
          onSuccess={list.refresh}
        />
        <ExpenseDetailModal expense={selected} onClose={() => setSelected(null)} />
      </PaymentsShell>
    </RequireAuth>
  );
}
