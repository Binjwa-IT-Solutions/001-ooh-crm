import { Router } from 'express';
import { requireAuth } from '../../../core/auth/auth-middleware.js';
import { requireAnyPermission, requirePermission } from '../../../core/rbac/index.js';
import { FinanceController } from '../controllers/finance.controller.js';
import { InvoiceController } from '../controllers/invoice.controller.js';
import { ExpenseController } from '../controllers/expense.controller.js';
import { bankAccountController } from '../controllers/bankAccount.controller.js';
import { clientController } from '../controllers/client.controller.js';
import { uploadMany } from '../../../core/files/index.js';
import { VENDOR_DOCUMENT_MIME_TYPES } from '../../vendors/vendor.routes.js';

/** A bill is a scan / photo / PDF. */
const EXPENSE_BILL_MIME_TYPES = ['application/pdf', 'image/jpeg', 'image/jpg', 'image/png', 'image/webp'];

const router = Router();

// ============================================================================
// Public Unauthenticated Invoice Access (for WhatsApp / Email Client Sharing)
// ============================================================================
router.get('/invoices/public/:token', InvoiceController.getPublicInvoice);
router.get('/invoices/public/:token/pdf', InvoiceController.downloadPublicPdf);

// ============================================================================
// Sales & Proforma Invoices
// ============================================================================
// finance.create_proforma (Operations Manager): proforma only — enforced in the controller.
router.post(
  '/invoices',
  requireAuth,
  requireAnyPermission('finance.manage', 'finance.create_proforma'),
  InvoiceController.createInvoice
);

router.get(
  '/invoices',
  requireAuth,
  requirePermission('finance.view_payments'),
  InvoiceController.listInvoices
);

router.get(
  '/invoices/:id',
  requireAuth,
  requirePermission('finance.view_payments'),
  InvoiceController.getInvoiceById
);

router.patch(
  '/invoices/:id',
  requireAuth,
  requireAnyPermission('finance.manage', 'finance.create_proforma'),
  InvoiceController.updateInvoice
);

router.delete(
  '/invoices/:id',
  requireAuth,
  requirePermission('finance.delete_payment'),
  InvoiceController.deleteInvoice
);

router.post(
  '/invoices/:id/duplicate',
  requireAuth,
  requirePermission('finance.manage'),
  InvoiceController.duplicateInvoice
);

router.post(
  '/invoices/:id/convert',
  requireAuth,
  requirePermission('finance.manage'),
  InvoiceController.convertToSalesInvoice
);

router.post(
  '/invoices/:id/payments',
  requireAuth,
  requirePermission('finance.create_payment_in'),
  InvoiceController.recordPayment
);

router.get(
  '/invoices/:id/pdf',
  requireAuth,
  requirePermission('finance.view_payments'),
  InvoiceController.downloadPdf
);

// Parties (clients) created by Finance from the Create Sales Invoice form.
router.get(
  '/parties',
  requireAuth,
  requirePermission('finance.view_payments'),
  clientController.list
);

// Search box on the invoice form: saved parties + CRM leads (billing fields only).
router.get(
  '/parties/options',
  requireAuth,
  requirePermission('finance.view_payments'),
  clientController.options
);

// "Create Party" on the invoice form — also from a Proforma Invoice (finance.create_proforma).
router.post(
  '/parties',
  requireAuth,
  requireAnyPermission('finance.manage', 'finance.create_proforma'),
  clientController.create
);

router.post(
  '/parties/:id/documents',
  requireAuth,
  requireAnyPermission('finance.manage', 'finance.create_proforma'),
  uploadMany('files', 10, VENDOR_DOCUMENT_MIME_TYPES),
  clientController.addDocuments
);

router.get(
  '/parties/:partyId/recent-prices',
  requireAuth,
  requirePermission('finance.view_payments'),
  InvoiceController.getRecentPartyPrices
);

// ============================================================================
// Bank Accounts
// ============================================================================
router.get(
  '/bank-accounts',
  requireAuth,
  requirePermission('finance.view_payments'),
  bankAccountController.getBankAccounts
);

router.post(
  '/bank-accounts',
  requireAuth,
  requirePermission('finance.manage'),
  bankAccountController.createBankAccount
);

router.patch(
  '/bank-accounts/:id',
  requireAuth,
  requirePermission('finance.manage'),
  bankAccountController.updateBankAccount
);

router.patch(
  '/bank-accounts/:id/default',
  requireAuth,
  requirePermission('finance.manage'),
  bankAccountController.setDefaultBankAccount
);

router.delete(
  '/bank-accounts/:id',
  requireAuth,
  requirePermission('finance.manage'),
  bankAccountController.deleteBankAccount
);

// ============================================================================
// F1: Payments In (Client Payments)
// ============================================================================
// Party payments: one bank receipt spread over the client's invoices, oldest first.
// (Declared before '/payments-in/:id' so the paths aren't read as an id.)
router.post(
  '/payments-in/party',
  requireAuth,
  requirePermission('finance.create_payment_in'),
  FinanceController.createPartyPaymentIn
);

router.get(
  '/payments-in/parties',
  requireAuth,
  requirePermission('finance.create_payment_in'),
  FinanceController.listClientParties
);

router.get(
  '/payments-in/outstanding',
  requireAuth,
  requirePermission('finance.create_payment_in'),
  FinanceController.getClientOutstanding
);

router.post(
  '/payments-in/tds-preview',
  requireAuth,
  requirePermission('finance.create_payment_in'),
  FinanceController.previewTds
);

router.post(
  '/payments-in',
  requireAuth,
  requirePermission('finance.create_payment_in'),
  FinanceController.createPaymentIn
);

router.get(
  '/payments-in',
  requireAuth,
  requirePermission('finance.view_payments'),
  FinanceController.listPaymentsIn
);

router.get(
  '/payments-in/:id',
  requireAuth,
  requirePermission('finance.view_payments'),
  FinanceController.getPaymentInById
);

router.patch(
  '/payments-in/:id',
  requireAuth,
  requirePermission('finance.update_payment'),
  FinanceController.updatePaymentIn
);

router.delete(
  '/payments-in/:id',
  requireAuth,
  requirePermission('finance.delete_payment'),
  FinanceController.deletePaymentIn
);

router.patch(
  '/payments-in/:id/tds-match',
  requireAuth,
  requirePermission('finance.reconcile_payment'),
  FinanceController.setTdsMatched
);

router.patch(
  '/payments-in/:id/reconcile',
  requireAuth,
  requirePermission('finance.reconcile_payment'),
  FinanceController.reconcilePaymentIn
);

// ============================================================================
// F2: Payments Out (Vendor Payments)
// ============================================================================
// Party payments: one payment spread over the vendor's purchase invoices, oldest first.
router.post(
  '/payments-out/party',
  requireAuth,
  requirePermission('finance.create_payment_out'),
  FinanceController.createPartyPaymentOut
);

router.post(
  '/payments-out/tds-preview',
  requireAuth,
  requirePermission('finance.create_payment_out'),
  FinanceController.previewVendorTds
);

router.patch(
  '/payments-out/:id/tds-deposit',
  requireAuth,
  requirePermission('finance.reconcile_payment'),
  FinanceController.setTdsDeposited
);

router.get(
  '/payments-out/parties',
  requireAuth,
  requirePermission('finance.create_payment_out'),
  FinanceController.listVendorParties
);

router.get(
  '/payments-out/outstanding',
  requireAuth,
  requirePermission('finance.create_payment_out'),
  FinanceController.getVendorOutstanding
);

router.post(
  '/payments-out',
  requireAuth,
  requirePermission('finance.create_payment_out'),
  FinanceController.createPaymentOut
);

router.get(
  '/payments-out',
  requireAuth,
  requirePermission('finance.view_payments'),
  FinanceController.listPaymentsOut
);

router.get(
  '/payments-out/:id',
  requireAuth,
  requirePermission('finance.view_payments'),
  FinanceController.getPaymentOutById
);

router.patch(
  '/payments-out/:id',
  requireAuth,
  requirePermission('finance.update_payment'),
  FinanceController.updatePaymentOut
);

router.delete(
  '/payments-out/:id',
  requireAuth,
  requirePermission('finance.delete_payment'),
  FinanceController.deletePaymentOut
);

router.patch(
  '/payments-out/:id/reconcile',
  requireAuth,
  requirePermission('finance.reconcile_payment'),
  FinanceController.reconcilePaymentOut
);

// ============================================================================
// Expenses (Payments → Expenses): company expenses, not tied to a vendor / campaign
// ============================================================================
router.get('/expenses', requireAuth, requirePermission('finance.view_payments'), ExpenseController.list);
router.get('/expenses/:id', requireAuth, requirePermission('finance.view_payments'), ExpenseController.getById);
router.post('/expenses', requireAuth, requirePermission('finance.create_payment_out'), ExpenseController.create);
router.post(
  '/expenses/:id/bill',
  requireAuth,
  requirePermission('finance.create_payment_out'),
  uploadMany('files', 5, EXPENSE_BILL_MIME_TYPES),
  ExpenseController.addBillFiles
);
router.delete('/expenses/:id/bill', requireAuth, requirePermission('finance.update_payment'), ExpenseController.removeBillFile);
router.patch(
  '/expenses/:id/reconcile',
  requireAuth,
  requirePermission('finance.reconcile_payment'),
  ExpenseController.reconcile
);
router.patch('/expenses/:id', requireAuth, requirePermission('finance.update_payment'), ExpenseController.update);
router.delete('/expenses/:id', requireAuth, requirePermission('finance.delete_payment'), ExpenseController.remove);
// ============================================================================
// F3 / F4 / F5: Reports, Analytics & Dashboards
// ============================================================================
router.get(
  '/campaigns/:campaignId/finance',
  requireAuth,
  requirePermission('finance.view_reports'),
  FinanceController.getCampaignFinance
);

router.get(
  '/profit-leaderboard',
  requireAuth,
  requirePermission('finance.view_reports'),
  FinanceController.getProfitLeaderboard
);

router.get(
  '/low-margin-campaigns',
  requireAuth,
  requirePermission('finance.view_reports'),
  FinanceController.getLowMarginCampaigns
);

router.get(
  '/revenue-by-agent',
  requireAuth,
  requirePermission('finance.view_reports'),
  FinanceController.getRevenueByAgent
);

router.get(
  '/summary',
  requireAuth,
  requirePermission('finance.view_reports'),
  FinanceController.getSummary
);

router.get(
  '/profit-overview',
  requireAuth,
  requirePermission('finance.view_leadership_reports'),
  FinanceController.getProfitOverview
);

router.get(
  '/sales-overview',
  requireAuth,
  requirePermission('finance.view_reports'),
  FinanceController.getSalesOverview
);

// Reports → Tax (GST returns): ?from=YYYY-MM-DD&to=YYYY-MM-DD
router.get(
  '/reports/gst/sales',
  requireAuth,
  requirePermission('finance.view_reports'),
  FinanceController.getGstSalesReport
);

router.get(
  '/reports/gst/purchase',
  requireAuth,
  requirePermission('finance.view_reports'),
  FinanceController.getGstPurchaseReport
);

// Reports → TDS: TDS deducted by clients: ?from=YYYY-MM-DD&to=YYYY-MM-DD
router.get(
  '/reports/tds',
  requireAuth,
  requirePermission('finance.view_reports'),
  FinanceController.getTdsReport
);

// Reports → TDS Payable: TDS we deducted on vendor payments
router.get(
  '/reports/tds-payable',
  requireAuth,
  requirePermission('finance.view_reports'),
  FinanceController.getTdsPayableReport
);

// Reports → Ledger: ?from=&to= optional (all time when left out)
router.get(
  '/reports/ledger',
  requireAuth,
  requirePermission('finance.view_reports'),
  FinanceController.getLedgerParties
);

router.get(
  '/reports/ledger/:key',
  requireAuth,
  requirePermission('finance.view_reports'),
  FinanceController.getLedgerStatement
);

router.get(
  '/profit-overview/export',
  requireAuth,
  requirePermission('finance.view_leadership_reports'),
  FinanceController.exportProfitOverviewSource
);

router.get(
  '/profit-trends',
  requireAuth,
  requirePermission('finance.view_reports'),
  FinanceController.getProfitTrends
);

router.get(
  '/expense-breakdown',
  requireAuth,
  requirePermission('finance.view_reports'),
  FinanceController.getExpenseBreakdown
);

router.post(
  '/jobs/run-rollup',
  requireAuth,
  requirePermission('finance.manage'),
  FinanceController.runRollupJob
);

export default router;
