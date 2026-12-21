'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { financeApi } from '@/modules/finance/api';
import type { PaymentIn } from '@/modules/finance/types';
import { RecentPaymentsTable } from '@/modules/finance/components/RecentPaymentsTable';
import { PaymentInModal } from '@/modules/finance/components/PaymentInModal';
import { CampaignDetailModal } from '@/modules/finance/components/CampaignDetailModal';
import { PaymentInDetailModal } from '@/modules/finance/components/PaymentInDetailModal';
import { formatPaise } from '@/modules/finance/utils/formatters';
import { RequireAuth } from '@/shared/auth/require-auth';
import { useAuth } from '@/shared/auth/auth-context';
import {
  PaymentsShell,
  PaymentStatCard,
  readPaymentsCache,
  writePaymentsCache,
} from '@/modules/finance/components/PaymentsShell';
import { RefreshCw, Plus, CheckCircle, Clock, FileText } from 'lucide-react';

type InCache = { payments: PaymentIn[]; totalAmount: number };

export default function PaymentsInPage() {
  const { user, hasPermission } = useAuth();
  // A reconciled payment is only changed by Admin / GM (the server checks the same).
  const isTopAdmin = ['admin', 'manager'].includes(user?.role || '');
  const canEdit = (p: PaymentIn) => hasPermission('finance.update_payment') && (!p.reconciled || isTopAdmin);
  const canDelete = (p: PaymentIn) => hasPermission('finance.delete_payment') && (!p.reconciled || isTopAdmin);
  // Start from the last loaded data (if any) so switching tabs doesn't flash zeros.
  const [cached] = useState(() => readPaymentsCache<InCache>('in'));
  const [payments, setPayments] = useState<PaymentIn[]>(cached?.payments ?? []);
  const [totalAmount, setTotalAmount] = useState(cached?.totalAmount ?? 0);
  const [loaded, setLoaded] = useState(!!cached);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<PaymentIn | null>(null);
  const [selectedCampaignId, setSelectedCampaignId] = useState<string | null>(null);
  const [selectedPayment, setSelectedPayment] = useState<PaymentIn | null>(null);

  const fetchPayments = useCallback(async () => {
    setLoading(true);
    try {
      const res = await financeApi.getPaymentsIn({ limit: 100 });
      const next = { payments: res.payments || [], totalAmount: res.totalAmount || 0 };
      writePaymentsCache('in', next);
      setPayments(next.payments);
      setTotalAmount(next.totalAmount);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    fetchPayments();
  }, [fetchPayments]);

  const handleReconcile = async (id: string) => {
    try {
      await financeApi.reconcilePaymentIn(id);
      fetchPayments();
    } catch (err: any) {
      alert(err?.message || 'Failed to reconcile payment');
    }
  };

  const handleDelete = async (p: PaymentIn) => {
    const name = `from ${p.clientName || p.client?.name || 'this client'}`;
    if (
      !confirm(
        `Delete the payment of ${formatPaise(p.amount)} ${name}?\n\nThe bills it paid will show that amount as due again, unless other payments cover them.`,
      )
    )
      return;
    try {
      await financeApi.deletePaymentIn(p.id || p._id!);
      fetchPayments();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : (err as { message?: string })?.message || 'Failed to delete payment');
    }
  };

  const reconciledCount = payments.filter((p) => p.reconciled).length;
  const pendingCount = payments.length - reconciledCount;

  return (
    <RequireAuth permission="finance.view_payments">
      <PaymentsShell
        active="in"
        refreshKey={totalAmount}
        actions={
          <>
            <button
              onClick={fetchPayments}
              disabled={loading}
              className="p-2 text-slate-600 hover:text-slate-900 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg shadow-2xs transition-colors"
              title="Refresh"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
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
          label="Total Received"
          value={formatPaise(totalAmount)}
          hint={loaded ? `across ${payments.length} client payments` : 'across … client payments'}
          icon={<FileText className="h-4 w-4" />}
          loading={!loaded}
        />
        <PaymentStatCard
          label="Reconciled"
          value={reconciledCount}
          hint="verified against bank statements"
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
      <RecentPaymentsTable
        loading={!loaded}
        payments={payments}
        onNewPayment={() => setShowModal(true)}
        onViewDetails={(p) => setSelectedPayment(p)}
        onReconcile={handleReconcile}
        isFinanceOrAdmin={true}
        onEdit={setEditing}
        onDelete={handleDelete}
        canEdit={canEdit}
        canDelete={canDelete}
      />

      <PaymentInModal
        isOpen={showModal || !!editing}
        payment={editing}
        onClose={() => {
          setShowModal(false);
          setEditing(null);
        }}
        onSuccess={fetchPayments}
      />

      <PaymentInDetailModal
        payment={selectedPayment}
        onClose={() => setSelectedPayment(null)}
        onOpenCampaign={(id) => {
          setSelectedPayment(null);
          setSelectedCampaignId(id);
        }}
      />

      <CampaignDetailModal
        campaignId={selectedCampaignId}
        onClose={() => setSelectedCampaignId(null)}
      />
      </PaymentsShell>
    </RequireAuth>
  );
}
