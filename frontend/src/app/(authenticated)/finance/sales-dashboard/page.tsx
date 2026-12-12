'use client';

import React, { useState } from 'react';
import { useSalesDashboard } from '@/modules/finance/hooks/use-sales-dashboard';
import {
  InvoiceStatusBreakdown,
  MonthlySalesChart,
  PaymentMethodsBreakdown,
  SalesSummaryCards,
  SalespersonTable,
  TopClientsTable,
  salesOverviewSheets,
} from '@/modules/finance/components/SalesRevenueOverview';
import { RecentPaymentsTable } from '@/modules/finance/components/RecentPaymentsTable';
import { PaymentInModal } from '@/modules/finance/components/PaymentInModal';
import { CampaignDetailModal } from '@/modules/finance/components/CampaignDetailModal';
import { PaymentInDetailModal } from '@/modules/finance/components/PaymentInDetailModal';
import { RefreshCw, Download, Plus } from 'lucide-react';
import type { PaymentIn } from '@/modules/finance/types';
import { financeApi, type ProfitOverviewRange } from '@/modules/finance/api';
import { downloadXlsx } from '@/shared/xlsx';
import { RequireAuth } from '@/shared/auth/require-auth';

const RANGES: Array<{ key: ProfitOverviewRange; label: string; long: string }> = [
  { key: 'all', label: 'All time', long: 'All time' },
  { key: 'today', label: 'Today', long: 'Today' },
  { key: 'month', label: 'Last 30 days', long: 'Last 30 days' },
  { key: 'quarter', label: 'Last 90 days', long: 'Last 90 days' },
];

export default function SalesDashboardPage() {
  // All time by default, so the totals match the Sales Invoices page.
  const [range, setRange] = useState<ProfitOverviewRange>('all');
  const { data, loading, error, refresh } = useSalesDashboard(range);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [selectedCampaignId, setSelectedCampaignId] = useState<string | null>(null);
  const [selectedPayment, setSelectedPayment] = useState<PaymentIn | null>(null);
  const o = data.overview;
  const rangeLong = RANGES.find((r) => r.key === range)?.long ?? 'All time';

  const handleExport = () => {
    if (!o) return;
    downloadXlsx(`sales-revenue_${range}_${new Date().toISOString().slice(0, 10)}`, salesOverviewSheets(o, rangeLong));
  };

  const handleReconcile = async (paymentId: string) => {
    try {
      await financeApi.reconcilePaymentIn(paymentId);
      refresh();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Failed to verify payment');
    }
  };

  return (
    <RequireAuth permission="finance.view_reports">
      <div className="p-6 max-w-7xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-black text-gray-900 tracking-tight">Sales Revenue Dashboard</h1>
            <p className="text-xs text-gray-500 mt-1">
              How much we billed clients, how much they have paid, and what is still to collect — from Sales Invoices
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="bg-gray-100 p-1 rounded-lg flex items-center gap-1 border border-gray-200">
              {RANGES.map((r) => (
                <button
                  key={r.key}
                  onClick={() => setRange(r.key)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all ${
                    range === r.key ? 'bg-white text-gray-900 shadow-xs' : 'text-gray-600 hover:text-gray-900'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>

            <button
              onClick={() => refresh()}
              disabled={loading}
              className="p-2 text-gray-600 hover:text-gray-900 bg-white hover:bg-gray-50 border border-gray-200 rounded-lg shadow-xs transition-colors"
              title="Refresh"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>

            <button
              onClick={handleExport}
              disabled={!o}
              className="px-3.5 py-2 text-xs font-semibold bg-white hover:bg-gray-50 text-gray-700 border border-gray-200 rounded-lg shadow-xs transition-colors flex items-center gap-1.5 disabled:opacity-50"
              title="Download this dashboard as an Excel file"
            >
              <Download className="w-4 h-4 text-emerald-600" />
              <span>Export Excel</span>
            </button>

            <button
              onClick={() => setShowPaymentModal(true)}
              className="px-4 py-2 text-xs font-bold bg-[#8B2424] hover:bg-[#6E1D1D] text-white rounded-lg shadow-xs transition-colors flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>Record Payment</span>
            </button>
          </div>
        </div>

        {error && (
          <div className="p-4 bg-red-50 border border-red-200 text-red-800 rounded-xl text-xs font-medium">{error}</div>
        )}

        {/* 1. The four numbers */}
        <SalesSummaryCards overview={o} />
        <p className="-mt-3 text-[11px] text-gray-500">
          Period: <strong className="text-gray-700">{rangeLong}</strong>, by invoice date. Hover the{' '}
          <span className="font-semibold">ⓘ</span> on a card to see how it is worked out.
        </p>

        {/* 2. Trend */}
        <MonthlySalesChart monthly={o?.monthly ?? []} />

        {o && (
          <>
            {/* 3. Invoice status & payment methods */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <InvoiceStatusBreakdown overview={o} />
              <PaymentMethodsBreakdown overview={o} />
            </div>

            {/* 4. Salesperson & clients */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <SalespersonTable overview={o} />
              <TopClientsTable overview={o} />
            </div>
          </>
        )}

        {/* 5. Latest payments */}
        <RecentPaymentsTable
          title="Latest Payments Received"
          payments={data.recentPayments}
          loading={loading && !o}
          onNewPayment={() => setShowPaymentModal(true)}
          onViewDetails={(p) => setSelectedPayment(p)}
          onReconcile={handleReconcile}
          isFinanceOrAdmin={true}
        />

        {/* Modals */}
        <PaymentInModal isOpen={showPaymentModal} onClose={() => setShowPaymentModal(false)} onSuccess={() => refresh()} />

        <PaymentInDetailModal
          payment={selectedPayment}
          onClose={() => setSelectedPayment(null)}
          onOpenCampaign={(id) => {
            setSelectedPayment(null);
            setSelectedCampaignId(id);
          }}
        />

        <CampaignDetailModal campaignId={selectedCampaignId} onClose={() => setSelectedCampaignId(null)} />
      </div>
    </RequireAuth>
  );
}
