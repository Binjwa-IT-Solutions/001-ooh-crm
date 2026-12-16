'use client';

import { useAuth } from '@/shared/auth/auth-context';

/**
 * Who may do what on the Invoices pages. Mirrors the backend rules:
 * - finance.manage (Finance, Admin, GM): everything.
 * - finance.create_proforma (Operations Manager): create / edit Proforma Invoices only.
 * - purchase_orders.manage (Operations Manager): create / edit / issue Purchase Orders, but
 *   Purchase Invoices and PO → Purchase Invoice conversion stay with finance.manage.
 * - The Operations Executive only views (finance.view_payments + purchase_orders.view).
 */
export function useInvoiceAccess() {
  const { user, hasPermission } = useAuth();
  const isFinanceOrAdmin = user?.role === 'finance' || user?.role === 'admin';
  const finance = hasPermission('finance.manage') || isFinanceOrAdmin;

  const canCreateProforma = finance || hasPermission('finance.create_proforma');
  const canManagePO = finance || hasPermission('purchase_orders.manage');

  return {
    /** Sales (tax) invoices: create, edit, duplicate. */
    canManageSales: finance,
    canCreateProforma,
    /** Proforma → Sales Invoice. */
    canConvertProforma: finance,
    canEditInvoice: (type: string | undefined) => (type === 'proforma' ? canCreateProforma : finance),
    canDuplicate: finance,
    canDeleteInvoice: hasPermission('finance.delete_payment'),
    canRecordPaymentIn: hasPermission('finance.create_payment_in'),
    canManagePO,
    /** Create / edit Purchase Invoices and convert PO → Purchase Invoice. */
    canManagePI: finance,
    canConvertPO: finance,
    canRecordPaymentOut: hasPermission('finance.create_payment_out'),
    canDeletePaymentOut: hasPermission('finance.delete_payment'),
    canCreateQuotation: hasPermission('quotations.create') || isFinanceOrAdmin,
    canSeeQuotations: hasPermission('quotations.view') || isFinanceOrAdmin,
  };
}
