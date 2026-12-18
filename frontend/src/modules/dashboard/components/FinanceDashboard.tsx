'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useAuth } from '@/shared/auth/auth-context';
import { useAdminDashboard } from '@/modules/dashboard/hooks/use-dashboard';
import type { MoneyMovementItem, ExpenseSummary } from '@/modules/dashboard/types';
import { expenseCategoryLabel } from '@/modules/finance/expenses';
import {
  formatPaise,
  formatPercent,
  formatDate,
} from '@/modules/finance/utils/formatters';
import { api } from '@/shared/api/client';
import { getCampaigns } from '@/modules/campaigns/api';
import { getPurchaseOrders } from '@/modules/purchase-orders/api';
import { getVendors } from '@/modules/vendors/api';
import type { Campaign } from '@/modules/campaigns/types';
import type { PurchaseOrder } from '@/modules/purchase-orders/types';
import type { Vendor } from '@/modules/vendors/types';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  ArrowUpRight,
  TrendingUp,
  DollarSign,
  AlertCircle,
  FileText,
  CreditCard,
  Building2,
  ShoppingCart,
  Megaphone,
  RefreshCw,
  Calendar,
  Lock,
  CheckCircle2,
  Clock,
  Layers,
  Bell,
  Eye,
  CheckCheck,
} from 'lucide-react';

interface NotificationItem {
  _id: string;
  type: string;
  title: string;
  body?: string;
  link?: string;
  readAt?: string | null;
  createdAt: string;
}

type MovementKind = NonNullable<MoneyMovementItem['kind']>;
const MOVEMENT_LABEL: Record<MovementKind, string> = {
  client_payment: 'Client payment',
  vendor_payment: 'Vendor payment',
  expense: 'Expense',
  salary: 'Salary',
};
const MOVEMENT_HREF: Record<MovementKind, string> = {
  client_payment: '/finance/payments-in',
  vendor_payment: '/finance/payments-out',
  expense: '/finance/expenses',
  salary: '/finance/payroll',
};
type MovementFilter = 'all' | MovementKind;
const MOVEMENT_FILTERS: { key: MovementFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'client_payment', label: 'Client payments' },
  { key: 'vendor_payment', label: 'Vendor payments' },
  { key: 'expense', label: 'Expenses' },
  { key: 'salary', label: 'Salaries' },
];
const movementKind = (m: MoneyMovementItem): MovementKind =>
  m.kind ?? (m.type === 'in' ? 'client_payment' : 'vendor_payment');

const METHOD_NAMES: Record<string, string> = { upi: 'UPI', neft: 'NEFT', rtgs: 'RTGS', imps: 'IMPS' };
/** "bank_transfer" → "Bank Transfer", "upi" → "UPI". */
const prettyMethod = (m?: string) =>
  (m || '—')
    .split('_')
    .map((w) => METHOD_NAMES[w.toLowerCase()] ?? w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');

export function FinanceDashboard() {
  const { user, hasPermission } = useAuth();
  const { data, loading, error, refresh } = useAdminDashboard();

  // Notifications state
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [notifLoading, setNotifLoading] = useState(false);

  // Sales & Operations Overview preview state
  const [salesOpsTab, setSalesOpsTab] = useState<'campaigns' | 'purchase_orders' | 'vendors'>('campaigns');

  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [salesOpsLoading, setSalesOpsLoading] = useState(false);

  // Recent money in & out: which kind to show
  const [movementFilter, setMovementFilter] = useState<MovementFilter>('all');

  // Receivables vs Payables active tab
  const [recPayTab, setRecPayTab] = useState<'receivables' | 'payables'>('receivables');

  // Today formatted
  const todayFormatted = new Intl.DateTimeFormat('en-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date());

  // Permissions check
  // Net profit follows the Profit dashboard's permission.
  const canViewProfit = hasPermission('finance.view_leadership_reports');
  const canViewPayroll = hasPermission('payroll.view') || hasPermission('salary.view');
  const canViewCampaigns = hasPermission('campaigns.view');
  const canViewPOs = hasPermission('purchase_orders.view');
  const canViewVendors = hasPermission('vendors.view');

  // Load user notifications
  useEffect(() => {
    let mounted = true;
    async function fetchNotifications() {
      try {
        setNotifLoading(true);
        const res = await api.get<{ notifications: NotificationItem[] }>('/api/notifications?limit=8');
        if (mounted && res?.notifications) {
          setNotifications(res.notifications);
        }
      } catch (err) {
        // Fallback silently if notifications endpoint fails
      } finally {
        if (mounted) setNotifLoading(false);
      }
    }
    fetchNotifications();
    return () => {
      mounted = false;
    };
  }, []);

  // Fetch Sales & Ops preview data according to active tab
  useEffect(() => {
    let mounted = true;

    async function loadTabPreview() {
      setSalesOpsLoading(true);
      try {
        if (salesOpsTab === 'campaigns' && canViewCampaigns && campaigns.length === 0) {
          const res = await getCampaigns();
          if (mounted && res?.data) setCampaigns(res.data.slice(0, 5));
        } else if (salesOpsTab === 'purchase_orders' && canViewPOs && purchaseOrders.length === 0) {
          const res = await getPurchaseOrders();
          if (mounted && res?.data) setPurchaseOrders(res.data.slice(0, 5));
        } else if (salesOpsTab === 'vendors' && canViewVendors && vendors.length === 0) {
          const res = await getVendors();
          if (mounted && res?.data) setVendors(res.data.slice(0, 5));
        }
      } catch (e) {
        // Silent failure in preview tab
      } finally {
        if (mounted) setSalesOpsLoading(false);
      }
    }

    loadTabPreview();
    return () => {
      mounted = false;
    };
  }, [salesOpsTab, canViewCampaigns, canViewPOs, canViewVendors]);

  async function markAllNotificationsRead() {
    try {
      await api.post('/api/notifications/read-all', {});
      setNotifications((prev) =>
        prev.map((n) => ({ ...n, readAt: n.readAt || new Date().toISOString() })),
      );
    } catch {
      // Ignore
    }
  }

  if (!user) return null;

  const fin = data?.financialOverview;
  const recentMovement = data?.moneyMovement || [];
  const expenseSummary = data?.expenseSummary ?? null;
  // Expenses come from their own list so other payments never push them out.
  const shownMovement =
    movementFilter === 'all'
      ? recentMovement.slice(0, 8)
      : movementFilter === 'expense' && expenseSummary
        ? expenseSummary.recent
        : recentMovement.filter((m) => movementKind(m) === movementFilter).slice(0, 10);
  const filterLabel = MOVEMENT_FILTERS.find((f) => f.key === movementFilter)?.label ?? '';
  const receivables = data?.expectedFromClients || [];
  const payables = data?.moneyToBePaidToVendors || [];
  const alerts = data?.alerts || [];

  return (
    <div className="space-y-6 pb-12 max-w-7xl mx-auto">
      {/* 1. Header Bar: Personalized Welcome & Finance Role Badge */}
      <div className="bg-white rounded-2xl border border-gray-200/80 p-5 sm:p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl sm:text-2xl font-black text-gray-900 tracking-tight">
              Finance Dashboard
            </h1>
            <span className="px-2.5 py-0.5 text-xs font-bold rounded-full bg-[#6E1D1D] text-white shadow-2xs">
              Finance Role
            </span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-gray-500 font-medium">
            <span className="flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5 text-gray-400" />
              <span>{todayFormatted}</span>
            </span>
            <span>·</span>
            <span className="font-semibold text-gray-700">{user.name}</span>
            <span>·</span>
            <span>Media Octus Enterprise CRM</span>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={() => refresh()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 hover:text-gray-900 transition-colors shadow-2xs disabled:opacity-50"
            title="Refresh financial data"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-[#6E1D1D]' : ''}`} />
            <span>Refresh Metrics</span>
          </button>
        </div>
      </div>

      {/* Error Banner */}
      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            onClick={() => refresh()}
            className="px-2.5 py-1 bg-red-100 hover:bg-red-200 text-red-900 rounded-md font-semibold"
          >
            Retry
          </button>
        </div>
      )}

      {/* Quick actions */}
      <section className="flex flex-wrap gap-2">
        {[
          { href: '/finance/invoices/new', label: 'New Sales Invoice', icon: <FileText className="w-3.5 h-3.5" />, show: hasPermission('finance.manage') },
          { href: '/finance/payments-in', label: 'Record Client Payment', icon: <ArrowDownToLine className="w-3.5 h-3.5" />, show: hasPermission('finance.create_payment_in') },
          { href: '/finance/payments-out', label: 'Record Vendor Payment', icon: <ArrowUpFromLine className="w-3.5 h-3.5" />, show: hasPermission('finance.create_payment_out') },
          { href: '/finance/expenses', label: 'Record Expense', icon: <CreditCard className="w-3.5 h-3.5" />, show: hasPermission('finance.create_payment_out') },
          { href: '/finance/payroll', label: 'Payroll', icon: <DollarSign className="w-3.5 h-3.5" />, show: canViewPayroll },
          { href: '/quotations', label: 'Quotations', icon: <FileText className="w-3.5 h-3.5" />, show: hasPermission('quotations.view') },
          { href: '/vendors', label: 'Vendors', icon: <Building2 className="w-3.5 h-3.5" />, show: canViewVendors },
        ]
          .filter((a) => a.show)
          .map((a) => (
            <Link
              key={a.href + a.label}
              href={a.href}
              className="inline-flex items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-700 shadow-2xs transition-colors hover:border-[#6E1D1D]/40 hover:text-[#6E1D1D]"
            >
              <span className="text-[#6E1D1D]">{a.icon}</span>
              {a.label}
            </Link>
          ))}
      </section>

      {/* SECTION A: Money summary */}
      <section className="space-y-4">
        <div>
          <h2 className="text-base font-bold text-gray-900 tracking-tight flex items-center gap-2">
            <span className="h-5 w-1 rounded-full bg-[#6E1D1D]" />
            <span>Money summary</span>
            <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-gray-100 text-gray-600">All time</span>
          </h2>
          <p className="text-xs text-gray-500 font-medium">
            Same figures as the Sales Revenue and Profit dashboards. Proformas are not counted as bills.
          </p>
        </div>

        {fin ? (
          <>
            <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">Money coming in</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <MetricCard
                tone="blue"
                icon={<FileText className="w-4 h-4" />}
                label="Total Billed"
                value={formatPaise(fin.totalInvoicedAmount)}
                hint="Sales invoice totals (cancelled left out)"
                footer={`${fin.pendingInvoicesCount} invoice(s) not fully paid`}
                href="/finance/invoices?tab=sales"
              />
              <MetricCard
                tone="emerald"
                icon={<ArrowDownToLine className="w-4 h-4" />}
                label="Money Received"
                value={formatPaise(fin.totalClientPaymentsReceived)}
                hint="Paid by clients on sales invoices"
                footer={`${fin.reconciledPaymentsInCount} verified · ${fin.unreconciledPaymentsInCount} to verify`}
                href="/finance/payments-in"
              />
              <MetricCard
                tone="amber"
                icon={<Clock className="w-4 h-4" />}
                label="Still to Collect"
                value={formatPaise(fin.clientOutstandingReceivables)}
                hint="Clients still owe this"
                footer={
                  fin.overdueInvoicesCount > 0
                    ? `${formatPaise(fin.overdueReceivables)} overdue · ${fin.overdueInvoicesCount} invoice(s)`
                    : 'Nothing overdue'
                }
                footerDanger={fin.overdueInvoicesCount > 0}
                href="/finance/invoices?tab=sales"
              />
              {canViewProfit ? (
                <MetricCard
                  tone={fin.netProfit >= 0 ? 'emerald' : 'red'}
                  icon={<TrendingUp className="w-4 h-4" />}
                  label="Net Profit"
                  value={formatPaise(fin.netProfit)}
                  hint="Received − (vendor bills paid + expenses)"
                  footer={`${formatPercent(fin.averageMargin)} margin`}
                  href="/finance/profit-dashboard"
                />
              ) : (
                <MetricCard
                  tone="gray"
                  icon={<Layers className="w-4 h-4" />}
                  label="Contracted (campaigns)"
                  value={formatPaise(fin.pipelineContracted)}
                  hint="Contract value of campaigns with finance records"
                  footer="From campaign rollups"
                  href="/campaigns"
                />
              )}
            </div>

            <p className="pt-1 text-[11px] font-bold uppercase tracking-wider text-rose-800">Money going out</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <MetricCard
                tone="rose"
                icon={<ShoppingCart className="w-4 h-4" />}
                label="Vendor Bills to Pay"
                value={formatPaise(fin.vendorOutstandingPayables)}
                hint="Unpaid balance on purchase invoices"
                footer={`of ${formatPaise(fin.totalVendorBills)} billed by vendors`}
                href="/finance/invoices?tab=purchase_invoices"
              />
              <MetricCard
                tone="rose"
                icon={<ArrowUpFromLine className="w-4 h-4" />}
                label="Paid to Vendors"
                value={formatPaise(fin.totalVendorPaymentsMade)}
                hint="All vendor payments recorded"
                footer={`${fin.reconciledPaymentsOutCount} verified · ${fin.unreconciledPaymentsOutCount} to verify`}
                href="/finance/payments-out"
              />
              <MetricCard
                tone="amber"
                icon={<CreditCard className="w-4 h-4" />}
                label="Company Expenses"
                value={formatPaise(fin.expensesSpent ?? 0)}
                hint="Office, travel, utilities and other bills"
                footer={`${fin.expensesCount ?? 0} expense(s) recorded`}
                href="/finance/expenses"
              />
              {canViewPayroll ? (
                <MetricCard
                  tone="purple"
                  icon={<DollarSign className="w-4 h-4" />}
                  label="Salaries Paid"
                  value={formatPaise(fin.salariesPaid ?? 0)}
                  hint={`${fin.salariesPaidCount ?? 0} salary slip(s) paid`}
                  footer={
                    (fin.pendingPayrollCount ?? 0) > 0
                      ? `${formatPaise(fin.pendingPayrollAmount ?? 0)} waiting · ${fin.pendingPayrollCount} slip(s)`
                      : 'No salaries waiting'
                  }
                  footerDanger={(fin.pendingPayrollCount ?? 0) > 0}
                  href="/finance/payroll"
                />
              ) : null}
            </div>
          </>
        ) : loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-32 rounded-xl border border-gray-100 bg-white p-4 shadow-xs">
                <div className="h-3 w-24 animate-pulse rounded bg-gray-100" />
                <div className="mt-4 h-7 w-32 animate-pulse rounded bg-gray-100" />
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-xl border border-gray-200 bg-white p-6 text-center text-xs text-gray-500">
            You don&apos;t have access to the money summary.
          </div>
        )}
      </section>

      {/* SECTION B: Financial Transactions (Money Movement Stream) */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-gray-900 tracking-tight flex items-center gap-2">
              <span className="h-5 w-1 rounded-full bg-[#6E1D1D]" />
              <span>Recent money in &amp; out</span>
            </h2>
            <p className="text-xs text-gray-500 font-medium">
              Latest client payments, vendor payments, company expenses and salaries, newest first.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Show">
            {MOVEMENT_FILTERS.map((f) => (
              <button
                key={f.key}
                type="button"
                role="tab"
                aria-selected={movementFilter === f.key}
                onClick={() => setMovementFilter(f.key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                  movementFilter === f.key
                    ? 'bg-[#6E1D1D] text-white border-[#6E1D1D]'
                    : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-gray-200/80 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-gray-50/80 border-b border-gray-200/80 text-[11px] font-bold text-gray-500 uppercase tracking-wider">
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Paid by / Paid to</th>
                  <th className="py-3 px-4">Reference</th>
                  <th className="py-3 px-4">{movementFilter === 'expense' ? 'Category' : 'Campaign / Category'}</th>
                  <th className="py-3 px-4">Method</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                  <th className="py-3 px-4 text-center">Status</th>
                  <th className="py-3 px-4 text-right">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 text-xs">
                {shownMovement.length > 0 ? (
                  shownMovement.map((tx) => (
                    <tr key={tx.id} className="hover:bg-gray-50/60 transition-colors">
                      <td className="py-3 px-4 whitespace-nowrap">
                        {tx.type === 'in' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                            <ArrowDownToLine className="w-3 h-3 text-emerald-600" />
                            <span>Client payment</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800">
                            <ArrowUpFromLine className="w-3 h-3 text-rose-600" />
                            <span>{MOVEMENT_LABEL[tx.kind ?? 'vendor_payment']}</span>
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-gray-600 whitespace-nowrap">
                        {formatDate(tx.date)}
                      </td>
                      <td className="py-3 px-4 font-semibold text-gray-900 max-w-[180px] truncate">
                        {tx.partyName || '—'}
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-gray-600 whitespace-nowrap">
                        {tx.refNumber || '—'}
                      </td>
                      <td className="py-3 px-4 text-gray-600 max-w-[180px] truncate">
                        {tx.kind === 'expense'
                          ? expenseCategoryLabel(tx.category || 'other')
                          : tx.campaignName || '—'}
                      </td>
                      <td className="py-3 px-4 text-gray-500 whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded-md bg-gray-100 text-gray-700 text-[10px] font-medium">
                          {prettyMethod(tx.method)}
                        </span>
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-black whitespace-nowrap ${
                          tx.type === 'in' ? 'text-emerald-700' : 'text-rose-700'
                        }`}
                      >
                        {tx.type === 'in' ? '+' : '-'}
                        {formatPaise(tx.amount)}
                      </td>
                      <td className="py-3 px-4 text-center whitespace-nowrap">
                        {tx.reconciled ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <CheckCircle2 className="w-2.5 h-2.5" />
                            <span>{tx.status || 'Verified'}</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                            <Clock className="w-2.5 h-2.5" />
                            <span>To verify</span>
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <Link
                          href={MOVEMENT_HREF[tx.kind ?? (tx.type === 'in' ? 'client_payment' : 'vendor_payment')]}
                          className="text-[#6E1D1D] hover:underline font-semibold text-xs inline-flex items-center gap-0.5"
                        >
                          <span>Open</span>
                          <ArrowUpRight className="w-3 h-3" />
                        </Link>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={9} className="py-8 text-center text-xs text-gray-400">
                      {movementFilter === 'all'
                        ? 'No money movement recorded yet.'
                        : `No ${filterLabel.toLowerCase()} recorded yet.`}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {movementFilter !== 'all' && (
            <div className="px-4 py-2.5 border-t border-gray-100 bg-gray-50/60 text-right">
              <Link
                href={MOVEMENT_HREF[movementFilter]}
                className="text-xs font-semibold text-[#6E1D1D] hover:underline inline-flex items-center gap-1"
              >
                <span>See all {filterLabel.toLowerCase()}</span>
                <ArrowUpRight className="w-3 h-3" />
              </Link>
            </div>
          )}
        </div>
      </section>

      {expenseSummary && <ExpenseBreakdown summary={expenseSummary} />}

      {/* SECTION C: Receivables and Payables */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-gray-900 tracking-tight flex items-center gap-2">
              <span className="h-5 w-1 rounded-full bg-[#6E1D1D]" />
              <span>Who owes us &amp; whom we owe</span>
            </h2>
            <p className="text-xs text-gray-500 font-medium">
              Sales invoices clients haven&apos;t fully paid (overdue first) and purchase invoices we still have to pay.
            </p>
          </div>

          <div className="flex items-center rounded-xl bg-gray-100 p-1 border border-gray-200 text-xs font-semibold">
            <button
              onClick={() => setRecPayTab('receivables')}
              className={`px-3 py-1.5 rounded-lg transition-colors ${
                recPayTab === 'receivables'
                  ? 'bg-white text-gray-900 shadow-2xs font-bold'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              Clients owe us ({receivables.length})
            </button>
            <button
              onClick={() => setRecPayTab('payables')}
              className={`px-3 py-1.5 rounded-lg transition-colors ${
                recPayTab === 'payables'
                  ? 'bg-white text-gray-900 shadow-2xs font-bold'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              We owe vendors ({payables.length})
            </button>
          </div>
        </div>

        {recPayTab === 'receivables' ? (
          <div className="bg-white rounded-xl border border-gray-200/80 shadow-xs overflow-hidden">
            <div className="p-3.5 bg-gray-50/60 border-b border-gray-100 flex items-center justify-between text-xs">
              <span className="font-semibold text-gray-700">
                Sales invoices not fully paid (top {receivables.length})
              </span>
              <Link
                href="/finance/invoices?tab=sales"
                className="font-semibold text-[#6E1D1D] hover:underline flex items-center gap-1"
              >
                <span>Open Sales Invoices</span>
                <ArrowUpRight className="w-3 h-3" />
              </Link>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-gray-50/40 border-b border-gray-200 text-[11px] font-bold text-gray-500 uppercase tracking-wider">
                    <th className="py-3 px-4">Invoice #</th>
                    <th className="py-3 px-4">Client Name</th>
                    <th className="py-3 px-4 text-right">Invoice Total</th>
                    <th className="py-3 px-4 text-right">Received</th>
                    <th className="py-3 px-4 text-right">Still to Collect</th>
                    <th className="py-3 px-4">Due Date</th>
                    <th className="py-3 px-4 text-center">Status</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 text-xs">
                  {receivables.length > 0 ? (
                    receivables.map((item) => (
                      <tr
                        key={item.id}
                        className={`hover:bg-gray-50/60 transition-colors ${
                          item.isOverdue ? 'bg-red-50/30' : ''
                        }`}
                      >
                        <td className="py-3 px-4 font-mono font-bold text-[#6E1D1D]">
                          {item.invoiceNumber}
                        </td>
                        <td className="py-3 px-4 font-semibold text-gray-900 max-w-[200px] truncate">
                          {item.partyName}
                        </td>
                        <td className="py-3 px-4 text-right font-medium text-gray-600">
                          {formatPaise(item.totalAmount)}
                        </td>
                        <td className="py-3 px-4 text-right font-medium text-emerald-700">
                          {formatPaise(item.amountReceived)}
                        </td>
                        <td className="py-3 px-4 text-right font-black text-rose-700">
                          {formatPaise(item.balanceAmount)}
                        </td>
                        <td className="py-3 px-4 text-gray-600 whitespace-nowrap">
                          {formatDate(item.dueDate)}
                        </td>
                        <td className="py-3 px-4 text-center whitespace-nowrap">
                          {item.isOverdue ? (
                            <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-red-100 text-red-800 border border-red-200">
                              OVERDUE
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 text-[10px] font-semibold rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                              {item.status || 'Pending'}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <Link
                            href={`/finance/invoices/${item.id}`}
                            className="text-[#6E1D1D] hover:underline font-semibold"
                          >
                            Open →
                          </Link>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-xs text-gray-400">
                        No unpaid sales invoices.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className="bg-white rounded-xl border border-gray-200/80 shadow-xs overflow-hidden">
            <div className="p-3.5 bg-gray-50/60 border-b border-gray-100 flex items-center justify-between text-xs">
              <span className="font-semibold text-gray-700">
                Purchase invoices not fully paid (top {payables.length})
              </span>
              <Link
                href="/finance/invoices?tab=purchase_invoices"
                className="font-semibold text-[#6E1D1D] hover:underline flex items-center gap-1"
              >
                <span>Open Purchase Invoices</span>
                <ArrowUpRight className="w-3 h-3" />
              </Link>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-gray-50/40 border-b border-gray-200 text-[11px] font-bold text-gray-500 uppercase tracking-wider">
                    <th className="py-3 px-4">Vendor Name</th>
                    <th className="py-3 px-4">Purchase Invoice</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Bill Total</th>
                    <th className="py-3 px-4 text-right">Amount Paid</th>
                    <th className="py-3 px-4 text-right">Still to Pay</th>
                    <th className="py-3 px-4">Bill Date</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 text-xs">
                  {payables.length > 0 ? (
                    payables.map((item) => (
                      <tr key={item.id} className="hover:bg-gray-50/60 transition-colors">
                        <td className="py-3 px-4 font-semibold text-gray-900 max-w-[200px] truncate">
                          {item.vendorName}
                        </td>
                        <td className="py-3 px-4 font-mono font-bold text-blue-900">
                          {item.reference || 'PO'}
                        </td>
                        <td className="py-3 px-4 text-gray-500">
                          <span className="px-2 py-0.5 rounded-md bg-gray-100 text-gray-700 text-[10px]">
                            {item.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-medium text-gray-600">
                          {formatPaise(item.totalAmount)}
                        </td>
                        <td className="py-3 px-4 text-right font-medium text-emerald-700">
                          {formatPaise(item.amountPaid)}
                        </td>
                        <td className="py-3 px-4 text-right font-black text-rose-700">
                          {formatPaise(item.balanceAmount)}
                        </td>
                        <td className="py-3 px-4 text-gray-600 whitespace-nowrap">
                          {formatDate(item.dueDate)}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <Link
                            href={`/purchase-orders?id=${item.id}&step=3`}
                            className="text-[#6E1D1D] hover:underline font-semibold"
                          >
                            Open →
                          </Link>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-xs text-gray-400">
                        No unpaid purchase invoices.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* SECTION D: Finance Notifications & Pending Actionable Alerts */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-gray-900 tracking-tight flex items-center gap-2">
              <span className="h-5 w-1 rounded-full bg-[#6E1D1D]" />
              <span>Things to do &amp; notifications</span>
            </h2>
            <p className="text-xs text-gray-500 font-medium">
              Overdue invoices, payments to verify, bills and salaries waiting, and your notifications.
            </p>
          </div>
          {notifications.some((n) => !n.readAt) && (
            <button
              onClick={markAllNotificationsRead}
              className="text-xs font-semibold text-[#6E1D1D] hover:underline flex items-center gap-1 self-start sm:self-auto"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              <span>Mark all read</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Actionable Alerts from Backend */}
          <div className="bg-white rounded-xl border border-gray-200/80 p-5 shadow-xs space-y-3">
            <h3 className="text-xs font-bold text-gray-700 uppercase tracking-wider flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-[#6E1D1D]" />
              <span>To do ({alerts.length})</span>
            </h3>

            {alerts.length > 0 ? (
              <div className="space-y-2.5">
                {alerts.map((alert) => (
                  <div
                    key={alert.id}
                    className={`p-3 rounded-xl border text-xs flex items-start justify-between gap-3 ${
                      alert.type === 'danger'
                        ? 'bg-rose-50/70 border-rose-200 text-rose-900'
                        : alert.type === 'warning'
                        ? 'bg-amber-50/70 border-amber-200 text-amber-900'
                        : 'bg-blue-50/70 border-blue-200 text-blue-900'
                    }`}
                  >
                    <div>
                      <div className="font-bold flex items-center gap-1.5">
                        <span>{alert.title}</span>
                        {alert.count !== undefined && alert.count > 0 && (
                          <span className="px-1.5 py-0.2 rounded-full bg-white text-[10px] font-black shadow-2xs">
                            {alert.count}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] opacity-90 mt-0.5">{alert.description}</p>
                    </div>
                    <Link
                      href={alert.link}
                      className="shrink-0 font-bold underline hover:opacity-80 text-[11px] pt-0.5"
                    >
                      Resolve →
                    </Link>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-6 text-center text-xs text-gray-400">
                Nothing needs attention right now.
              </div>
            )}
          </div>

          {/* User Notification Feed */}
          <div className="bg-white rounded-xl border border-gray-200/80 p-5 shadow-xs space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-gray-700 uppercase tracking-wider flex items-center gap-2">
                <Bell className="w-4 h-4 text-gray-500" />
                <span>Recent Notifications</span>
              </h3>
              <span className="text-[11px] text-gray-400">Live feed</span>
            </div>

            {notifications.length > 0 ? (
              <div className="space-y-2 max-h-72 overflow-y-auto no-scrollbar">
                {notifications.map((n) => (
                  <div
                    key={n._id}
                    className={`p-3 rounded-xl border text-xs transition-colors flex items-start justify-between gap-3 ${
                      !n.readAt
                        ? 'bg-[#FFF8F8] border-[#F0D0D0]'
                        : 'bg-gray-50/50 border-gray-100 text-gray-600'
                    }`}
                  >
                    <div>
                      <div className="font-semibold text-gray-900 flex items-center gap-2">
                        <span>{n.title}</span>
                        {!n.readAt && (
                          <span className="w-1.5 h-1.5 rounded-full bg-[#6E1D1D]" />
                        )}
                      </div>
                      {n.body && <p className="text-[11px] text-gray-500 mt-0.5">{n.body}</p>}
                      <span className="text-[10px] text-gray-400 mt-1 block">
                        {formatDate(n.createdAt)}
                      </span>
                    </div>
                    {n.link && (
                      <Link
                        href={n.link}
                        className="text-[11px] font-bold text-[#6E1D1D] hover:underline shrink-0"
                      >
                        Open
                      </Link>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-6 text-center text-xs text-gray-400">
                {notifLoading ? 'Fetching notifications...' : 'No notifications received.'}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* SECTION E: Sales and Operations at a glance */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-gray-900 tracking-tight flex items-center gap-2">
              <span className="h-5 w-1 rounded-full bg-[#6E1D1D]" />
              <span>Sales &amp; operations at a glance</span>
            </h2>
            <p className="text-xs text-gray-500 font-medium">
              Campaigns, purchase orders and vendors — for checking what to bill and pay.
            </p>
          </div>

          {/* Module Selector Tabs */}
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-gray-100 p-1 border border-gray-200 text-xs font-semibold">
            {canViewCampaigns && (
              <button
                onClick={() => setSalesOpsTab('campaigns')}
                className={`px-3 py-1.5 rounded-lg transition-colors flex items-center gap-1.5 ${
                  salesOpsTab === 'campaigns'
                    ? 'bg-white text-gray-900 shadow-2xs font-bold'
                    : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                <Megaphone className="w-3.5 h-3.5" />
                <span>Campaigns</span>
              </button>
            )}

            {canViewPOs && (
              <button
                onClick={() => setSalesOpsTab('purchase_orders')}
                className={`px-3 py-1.5 rounded-lg transition-colors flex items-center gap-1.5 ${
                  salesOpsTab === 'purchase_orders'
                    ? 'bg-white text-gray-900 shadow-2xs font-bold'
                    : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                <ShoppingCart className="w-3.5 h-3.5" />
                <span>Purchase Orders</span>
              </button>
            )}

            {canViewVendors && (
              <button
                onClick={() => setSalesOpsTab('vendors')}
                className={`px-3 py-1.5 rounded-lg transition-colors flex items-center gap-1.5 ${
                  salesOpsTab === 'vendors'
                    ? 'bg-white text-gray-900 shadow-2xs font-bold'
                    : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                <Building2 className="w-3.5 h-3.5" />
                <span>Vendors</span>
              </button>
            )}

          </div>
        </div>

        {/* What Finance can do here */}
        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-2 text-xs text-slate-700">
          <Lock className="w-4 h-4 text-slate-500 shrink-0" />
          <span>
            You can <strong>create</strong> campaigns and vendors. Sales and operations records are otherwise
            view-only for Finance.
          </span>
        </div>

        {/* Tab Content Tables */}
        <div className="bg-white rounded-xl border border-gray-200/80 shadow-xs overflow-hidden">
          {salesOpsLoading ? (
            <div className="p-10 text-center text-xs text-gray-500">
              <div className="mx-auto h-6 w-6 animate-spin rounded-full border-2 border-gray-200 border-t-[#6E1D1D] mb-2" />
              Loading authorized records...
            </div>
          ) : salesOpsTab === 'campaigns' && canViewCampaigns ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-gray-50/80 border-b border-gray-200 text-[11px] font-bold text-gray-500 uppercase tracking-wider">
                    <th className="py-3 px-4">Campaign Code</th>
                    <th className="py-3 px-4">Campaign Name</th>
                    <th className="py-3 px-4">Client</th>
                    <th className="py-3 px-4">Timeline</th>
                    <th className="py-3 px-4 text-center">Status</th>
                    <th className="py-3 px-4 text-right">View Detail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 text-xs">
                  {campaigns.length > 0 ? (
                    campaigns.map((c) => {
                      const clientLabel =
                        typeof c.leadId === 'object' && c.leadId
                          ? c.leadId.companyName || c.leadId.name || '—'
                          : '—';
                      return (
                        <tr key={c._id} className="hover:bg-gray-50/60">
                          <td className="py-3 px-4 font-mono font-bold text-[#6E1D1D]">
                            {c.campaignCode || c._id.slice(-6)}
                          </td>
                          <td className="py-3 px-4 font-semibold text-gray-900">{c.name}</td>
                          <td className="py-3 px-4 text-gray-600">{clientLabel}</td>
                          <td className="py-3 px-4 text-gray-500 text-[11px]">
                            {formatDate(c.startDate)} - {formatDate(c.endDate)}
                          </td>
                          <td className="py-3 px-4 text-center">
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-gray-100 text-gray-700">
                              {c.status}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right">
                            <Link
                              href="/campaigns"
                              className="inline-flex items-center gap-1 text-xs font-semibold text-[#6E1D1D] hover:underline"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>View</span>
                            </Link>
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-xs text-gray-400">
                        No campaigns found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          ) : salesOpsTab === 'purchase_orders' && canViewPOs ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-gray-50/80 border-b border-gray-200 text-[11px] font-bold text-gray-500 uppercase tracking-wider">
                    <th className="py-3 px-4">PO #</th>
                    <th className="py-3 px-4">Vendor</th>
                    <th className="py-3 px-4">Campaign</th>
                    <th className="py-3 px-4 text-right">Amount</th>
                    <th className="py-3 px-4 text-center">Status</th>
                    <th className="py-3 px-4 text-right">View Detail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 text-xs">
                  {purchaseOrders.length > 0 ? (
                    purchaseOrders.map((po) => (
                      <tr key={po._id} className="hover:bg-gray-50/60">
                        <td className="py-3 px-4 font-mono font-bold text-blue-900">{po.poNumber}</td>
                        <td className="py-3 px-4 font-semibold text-gray-900">{po.vendorName}</td>
                        <td className="py-3 px-4 text-gray-600 max-w-[200px] truncate">
                          {po.campaignName || '—'}
                        </td>
                        <td className="py-3 px-4 text-right font-bold text-gray-900">
                          ₹{po.totalAmount.toLocaleString('en-IN')}
                        </td>
                        <td className="py-3 px-4 text-center">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-gray-100 text-gray-700">
                            {po.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <Link
                            href="/finance/invoices?tab=purchase_orders"
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[#6E1D1D] hover:underline"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>View</span>
                          </Link>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-xs text-gray-400">
                        No purchase orders found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          ) : salesOpsTab === 'vendors' && canViewVendors ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-gray-50/80 border-b border-gray-200 text-[11px] font-bold text-gray-500 uppercase tracking-wider">
                    <th className="py-3 px-4">Vendor Name</th>
                    <th className="py-3 px-4">Contact</th>
                    <th className="py-3 px-4">City / State</th>
                    <th className="py-3 px-4">GST / PAN</th>
                    <th className="py-3 px-4 text-center">Status</th>
                    <th className="py-3 px-4 text-right">View Detail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 text-xs">
                  {vendors.length > 0 ? (
                    vendors.map((v) => (
                      <tr key={v._id} className="hover:bg-gray-50/60">
                        <td className="py-3 px-4 font-semibold text-gray-900">{v.name}</td>
                        <td className="py-3 px-4 text-gray-600">{v.contactPerson || v.email || '—'}</td>
                        <td className="py-3 px-4 text-gray-500">
                          {v.city ? `${v.city}, ` : ''}
                          {v.state || '—'}
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px] text-gray-600">
                          {v.gstNumber || v.panNumber || '—'}
                        </td>
                        <td className="py-3 px-4 text-center">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-800">
                            {v.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <Link
                            href="/vendors"
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[#6E1D1D] hover:underline"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>View</span>
                          </Link>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-xs text-gray-400">
                        No vendors found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="p-8 text-center text-xs text-gray-500">
              You are not authorized to view this operational module.
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

const TONES: Record<string, { border: string; label: string; icon: string; value: string }> = {
  blue: { border: 'border-blue-200/80', label: 'text-blue-800', icon: 'bg-blue-50 text-blue-600 border-blue-100', value: 'text-gray-900' },
  emerald: { border: 'border-emerald-200/80', label: 'text-emerald-800', icon: 'bg-emerald-50 text-emerald-600 border-emerald-100', value: 'text-emerald-700' },
  amber: { border: 'border-amber-200/80', label: 'text-amber-800', icon: 'bg-amber-50 text-amber-600 border-amber-100', value: 'text-gray-900' },
  rose: { border: 'border-rose-200/80', label: 'text-rose-800', icon: 'bg-rose-50 text-rose-600 border-rose-100', value: 'text-rose-700' },
  red: { border: 'border-red-300', label: 'text-red-800', icon: 'bg-red-50 text-red-600 border-red-100', value: 'text-red-700' },
  purple: { border: 'border-purple-200/80', label: 'text-purple-800', icon: 'bg-purple-50 text-purple-600 border-purple-100', value: 'text-gray-900' },
  gray: { border: 'border-gray-200/80', label: 'text-gray-700', icon: 'bg-gray-50 text-gray-600 border-gray-100', value: 'text-gray-900' },
};

/** One money figure on the Finance Dashboard: label, value, a plain-words hint and a link. */
function MetricCard({
  tone,
  icon,
  label,
  value,
  hint,
  footer,
  footerDanger,
  href,
}: {
  tone: keyof typeof TONES;
  icon: React.ReactNode;
  label: string;
  value: string;
  hint: string;
  footer: string;
  footerDanger?: boolean;
  href: string;
}) {
  const t = TONES[tone];
  return (
    <div className={`bg-white rounded-xl p-4 border ${t.border} shadow-xs hover:shadow-md transition-shadow flex flex-col justify-between`}>
      <div>
        <div className="flex items-center justify-between">
          <span className={`text-xs font-bold uppercase tracking-wider ${t.label}`}>{label}</span>
          <div className={`p-2 rounded-lg border ${t.icon}`}>{icon}</div>
        </div>
        <div className={`mt-3 text-2xl font-black tracking-tight ${t.value}`}>{value}</div>
        <p className="mt-1 text-[11px] text-gray-500">{hint}</p>
      </div>
      <div className="mt-3 pt-2.5 border-t border-gray-100 flex items-center justify-between gap-2 text-[11px]">
        <span className={`font-medium ${footerDanger ? 'text-red-600' : 'text-gray-600'}`}>{footer}</span>
        <Link href={href} className="shrink-0 font-semibold text-[#6E1D1D] hover:underline flex items-center gap-0.5">
          <span>View</span>
          <ArrowUpRight className="w-3 h-3" />
        </Link>
      </div>
    </div>
  );
}

/** How many categories get their own bar; the rest fold into "Everything else". */
const TOP_CATEGORIES = 6;

/** "Where the money went": company expenses by category + the latest entries. */
function ExpenseBreakdown({ summary }: { summary: ExpenseSummary }) {
  const top = summary.byCategory.slice(0, TOP_CATEGORIES);
  const rest = summary.byCategory.slice(TOP_CATEGORIES);
  const rows = top.map((c) => ({ key: c.category, label: expenseCategoryLabel(c.category), total: c.total, count: c.count }));
  if (rest.length > 0) {
    rows.push({
      key: '__rest',
      label: `Everything else (${rest.length} categories)`,
      total: rest.reduce((a, c) => a + c.total, 0),
      count: rest.reduce((a, c) => a + c.count, 0),
    });
  }
  const max = Math.max(1, ...rows.map((r) => r.total));
  const share = (v: number) => (summary.total > 0 ? Math.round((v / summary.total) * 1000) / 10 : 0);

  return (
    <section className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-gray-900 tracking-tight flex items-center gap-2">
            <span className="h-5 w-1 rounded-full bg-amber-500" />
            <span>Where the money went</span>
          </h2>
          <p className="text-xs text-gray-500 font-medium">
            Company expenses by category (all time): {formatPaise(summary.total)} across {summary.count} expense(s).
          </p>
        </div>
        <Link
          href="/finance/expenses"
          className="text-xs font-semibold text-[#6E1D1D] hover:underline inline-flex items-center gap-1"
        >
          <span>Open Expenses</span>
          <ArrowUpRight className="w-3 h-3" />
        </Link>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        {/* Spend by category */}
        <div className="lg:col-span-3 bg-white rounded-xl border border-gray-200/80 shadow-xs p-4">
          <h3 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-3">Spend by category</h3>
          {rows.length === 0 ? (
            <p className="py-8 text-center text-xs text-gray-400">No expenses recorded yet.</p>
          ) : (
            <ul className="space-y-2.5">
              {rows.map((r) => (
                <li
                  key={r.key}
                  className="group grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-3 text-xs"
                  title={`${r.label}: ${formatPaise(r.total)} · ${r.count} expense(s) · ${share(r.total)}% of all expenses`}
                >
                  <span className="font-semibold text-gray-800 truncate">{r.label}</span>
                  <span className="h-2.5 rounded-full bg-gray-100 overflow-hidden">
                    <span
                      className="block h-full rounded-full bg-amber-500 group-hover:bg-amber-600 transition-colors"
                      style={{ width: `${Math.max(2, (r.total / max) * 100)}%` }}
                    />
                  </span>
                  <span className="text-right whitespace-nowrap">
                    <span className="font-bold text-gray-900">{formatPaise(r.total)}</span>
                    <span className="text-gray-400 ml-1.5">{share(r.total)}%</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Latest expenses */}
        <div className="lg:col-span-2 bg-white rounded-xl border border-gray-200/80 shadow-xs p-4">
          <h3 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-3">Latest expenses</h3>
          {summary.recent.length === 0 ? (
            <p className="py-8 text-center text-xs text-gray-400">No expenses recorded yet.</p>
          ) : (
            <ul className="divide-y divide-gray-100">
              {summary.recent.slice(0, 5).map((e) => (
                <li key={e.id} className="py-2 flex items-start justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <p className="font-semibold text-gray-900 truncate">{e.refNumber}</p>
                    <p className="text-gray-500 truncate">
                      {expenseCategoryLabel(e.category || 'other')}
                      {e.partyName && e.partyName !== 'Expense' ? ` · ${e.partyName}` : ''} · {formatDate(e.date)}
                    </p>
                  </div>
                  <span className="font-bold text-rose-700 whitespace-nowrap">{formatPaise(e.amount)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
