import mongoose from 'mongoose';
import { Lead } from '../leads/leads.model.js';
import { Campaign } from '../campaigns/campaign.model.js';
import { Quotation } from '../quotations/quotations.model.js';
import { Site } from '../sites/site.model.js';
import { Vendor } from '../vendors/vendor.model.js';
import { PurchaseOrder } from '../purchase-orders/purchase-order.model.js';
import { Proof } from '../proofs/proof.model.js';
import { EscalationModel } from '../escalations/escalation.model.js';
import { Invoice } from '../finance/models/invoice.model.js';
import { PaymentIn } from '../finance/models/paymentIn.model.js';
import { PaymentOut } from '../finance/models/paymentOut.model.js';
import { CampaignFinance } from '../finance/models/campaignFinance.model.js';
import { campaignFinanceService } from '../finance/services/campaignFinance.service.js';
import { Payroll } from '../payroll/payroll.model.js';
import { Expense } from '../finance/models/expense.model.js';
import { profitOverviewService } from '../finance/services/profitOverview.service.js';

export interface BusinessSummary {
  totalLeads?: number;
  totalClients?: number;
  totalCampaigns?: number;
  activeCampaigns?: number;
  totalQuotations?: number;
  pendingQuotations?: number;
  totalSites?: number;
  activeSites?: number;
  totalVendors?: number;
  pendingTasks?: number;
  pendingProofs?: number;
}

export interface FinancialOverview {
  totalClientPaymentsReceived: number; // in paise
  totalVendorPaymentsMade: number; // in paise
  clientOutstandingReceivables: number; // in paise
  vendorOutstandingPayables: number; // in paise
  totalInvoicedAmount: number; // in paise
  totalVendorBills: number; // in paise
  campaignRevenue: number; // in paise
  campaignExpenses: number; // in paise
  netProfit: number; // in paise
  averageMargin: number; // percentage
  pipelineContracted: number; // in paise
  overdueReceivables: number; // in paise
  overdueInvoicesCount: number;
  pendingInvoicesCount: number;
  reconciledPaymentsInCount: number;
  unreconciledPaymentsInCount: number;
  reconciledPaymentsOutCount: number;
  unreconciledPaymentsOutCount: number;
  pendingPayrollAmount?: number; // in paise
  pendingPayrollCount?: number;
  /** Vendor payments made against Purchase Invoices (paise). */
  purchaseInvoicePaid?: number;
  /** Company expenses (Payments → Expenses), paise. */
  expensesSpent?: number;
  expensesCount?: number;
  /** Salary slips marked Paid, paise. */
  salariesPaid?: number;
  salariesPaidCount?: number;
  /** Expenses + paid salaries, paise. */
  totalExpense?: number;
}

export interface MoneyMovementItem {
  id: string;
  type: 'in' | 'out';
  /** What the movement is, for its label and link. */
  kind?: 'client_payment' | 'vendor_payment' | 'expense' | 'salary';
  date: string;
  partyName: string;
  refNumber: string;
  campaignName: string;
  amount: number; // in paise
  method: string;
  transactionId: string;
  reconciled: boolean;
  status: string;
  /** Expense category key (expenses only). */
  category?: string;
}

export interface ExpenseCategoryTotal {
  category: string;
  total: number; // in paise
  count: number;
}

/** Company expenses (all time): spend per category and the latest entries. */
export interface ExpenseSummary {
  total: number; // in paise
  count: number;
  byCategory: ExpenseCategoryTotal[];
  recent: MoneyMovementItem[];
}

export interface ClientReceivableItem {
  id: string;
  invoiceNumber: string;
  partyName: string;
  totalAmount: number; // in paise
  amountReceived: number; // in paise
  balanceAmount: number; // in paise
  dueDate: string;
  status: string;
  isOverdue: boolean;
}

export interface VendorPayableItem {
  id: string;
  vendorName: string;
  reference: string;
  totalAmount: number; // in paise
  amountPaid: number; // in paise
  balanceAmount: number; // in paise
  dueDate: string;
  status: string;
  category: string;
  method: string;
}

export interface DashboardAlert {
  id: string;
  type: 'danger' | 'warning' | 'info';
  title: string;
  description: string;
  count?: number;
  link: string;
}

export interface AdminDashboardData {
  userRole: string;
  permissions: string[];
  businessSummary: BusinessSummary;
  financialOverview: FinancialOverview | null;
  expectedFromClients: ClientReceivableItem[] | null;
  moneyToBePaidToVendors: VendorPayableItem[] | null;
  moneyMovement: MoneyMovementItem[] | null;
  expenseSummary: ExpenseSummary | null;
  trends: any[] | null;
  alerts: DashboardAlert[];
}

export const dashboardService = {
  async getOverview(permissions: readonly string[], role: string): Promise<AdminDashboardData> {
    const hasPerm = (p: string) => permissions.includes(p);
    const hasFinanceView = hasPerm('finance.view') || hasPerm('finance.view_payments') || hasPerm('finance.view_reports');
    const hasFinanceReports = hasPerm('finance.view_reports') || hasPerm('finance.view_leadership_reports');

    const businessSummary: BusinessSummary = {};
    const alerts: DashboardAlert[] = [];

    // Parallel fetch for permitted modules
    const tasks: Promise<void>[] = [];

    // Leads & Clients
    if (hasPerm('leads.view')) {
      tasks.push(
        (async () => {
          const [totalLeads, totalClients] = await Promise.all([
            Lead.countDocuments({ deletedAt: null }),
            Lead.countDocuments({ status: 'Won', deletedAt: null }),
          ]);
          businessSummary.totalLeads = totalLeads;
          businessSummary.totalClients = totalClients;
        })()
      );
    }

    // Campaigns
    if (hasPerm('campaigns.view')) {
      tasks.push(
        (async () => {
          const [totalCampaigns, activeCampaigns] = await Promise.all([
            Campaign.countDocuments({ deletedAt: null }),
            Campaign.countDocuments({
              status: { $in: ['Approved' as any, 'InProgress' as any] },
              deletedAt: null,
            }),
          ]);
          businessSummary.totalCampaigns = totalCampaigns;
          businessSummary.activeCampaigns = activeCampaigns;
        })()
      );
    }

    // Quotations
    if (hasPerm('quotations.view')) {
      tasks.push(
        (async () => {
          const [totalQuotations, pendingQuotations] = await Promise.all([
            Quotation.countDocuments({ deletedAt: null }),
            Quotation.countDocuments({
              status: { $in: ['Draft', 'Sent'] },
              deletedAt: null,
            }),
          ]);
          businessSummary.totalQuotations = totalQuotations;
          businessSummary.pendingQuotations = pendingQuotations;

          if (pendingQuotations > 0) {
            alerts.push({
              id: 'pending-quotations',
              type: 'info',
              title: 'Pending Quotations',
              description: `${pendingQuotations} quotation(s) are awaiting client response or approval`,
              count: pendingQuotations,
              link: '/quotations',
            });
          }
        })()
      );
    }

    // Sites / ATR
    if (hasPerm('sites.view')) {
      tasks.push(
        (async () => {
          const [totalSites, activeSites] = await Promise.all([
            Site.countDocuments({ deletedAt: null }),
            Site.countDocuments({ availability: 'Available' as any, deletedAt: null }),
          ]);
          businessSummary.totalSites = totalSites;
          businessSummary.activeSites = activeSites;
        })()
      );
    }

    // Vendors
    if (hasPerm('vendors.view')) {
      tasks.push(
        (async () => {
          const totalVendors = await Vendor.countDocuments({
            status: 'Active',
            deletedAt: null,
          });
          businessSummary.totalVendors = totalVendors;
        })()
      );
    }

    // Tasks / Escalations
    if (hasPerm('tasks.view')) {
      tasks.push(
        (async () => {
          const pendingTasks = await EscalationModel.countDocuments();
          businessSummary.pendingTasks = pendingTasks;

          if (pendingTasks > 0) {
            alerts.push({
              id: 'active-escalations',
              type: 'warning',
              title: 'Operational Escalations',
              description: `${pendingTasks} active SLA escalation(s) require supervisor attention`,
              count: pendingTasks,
              link: '/escalations',
            });
          }
        })()
      );
    }

    // Proofs
    if (hasPerm('proofs.view')) {
      tasks.push(
        (async () => {
          const pendingProofs = await Proof.countDocuments({ status: 'Pending', deletedAt: null });
          businessSummary.pendingProofs = pendingProofs;

          if (pendingProofs > 0) {
            alerts.push({
              id: 'pending-proofs',
              type: 'warning',
              title: 'Pending Proofs of Display',
              description: `${pendingProofs} proof photo(s) submitted awaiting approval`,
              count: pendingProofs,
              link: '/proofs',
            });
          }
        })()
      );
    }

    let financialOverview: FinancialOverview | null = null;
    let expectedFromClients: ClientReceivableItem[] | null = null;
    let moneyToBePaidToVendors: VendorPayableItem[] | null = null;
    let moneyMovement: MoneyMovementItem[] | null = null;
    let expenseSummary: ExpenseSummary | null = null;
    let trends: any[] | null = null;

    if (hasFinanceView) {
      tasks.push(
        (async () => {
          const now = new Date();

          const [
            paymentsIn,
            paymentsOut,
            invoices,
            campaignFinances,
            purchaseInvoices,
            recentExpenses,
            recentSalaries,
            profit,
            expenseByCategory,
          ] = await Promise.all([
            PaymentIn.find({ deletedAt: null })
              .populate('clientId', 'companyName')
              .populate('campaignId', 'name campaignCode')
              .populate('invoiceId', 'invoiceNumber partyName')
              .sort({ receivedAt: -1 })
              .lean(),
            PaymentOut.find({ deletedAt: null })
              .populate('vendorId', 'name')
              .populate('campaignId', 'name campaignCode')
              .sort({ paidAt: -1 })
              .lean(),
            // Sales Invoices only — proformas are not bills, so they are not receivables.
            Invoice.find({ isDeleted: { $ne: true }, type: 'sales_invoice' }).sort({ dueDate: 1 }).lean(),
            CampaignFinance.find({ deletedAt: null }).lean(),
            PurchaseOrder.find({ deletedAt: null, documentType: 'purchase_invoice', status: { $ne: 'Cancelled' } })
              .populate('vendorId', 'name')
              .lean(),
            Expense.find({ deletedAt: null }).sort({ paidAt: -1, createdAt: -1 }).limit(20).lean(),
            Payroll.find({ deletedAt: null, status: 'Paid' })
              .sort({ paidAt: -1, paymentDate: -1, createdAt: -1 })
              .limit(20)
              .populate('employeeId', 'fullName')
              .lean(),
            // Same numbers as the Profit & Financial Dashboard (all time).
            profitOverviewService.get('all'),
            Expense.aggregate<{ _id: string; total: number; count: number }>([
              { $match: { deletedAt: null, paidAt: { $lte: now } } },
              { $group: { _id: '$category', total: { $sum: '$amount' }, count: { $sum: 1 } } },
              { $sort: { total: -1 } },
            ]),
          ]);

          // 1. Client payments: reconciliation counts from the payment records.
          let reconciledPaymentsInCount = 0;
          let unreconciledPaymentsInCount = 0;
          for (const p of paymentsIn) {
            if (p.reconciled) reconciledPaymentsInCount++;
            else unreconciledPaymentsInCount++;
          }

          // 2. Vendor payments made (every vendor payment record).
          let totalVendorPaymentsMade = 0;
          let reconciledPaymentsOutCount = 0;
          let unreconciledPaymentsOutCount = 0;
          for (const p of paymentsOut) {
            totalVendorPaymentsMade += p.amount || 0;
            if (p.reconciled) reconciledPaymentsOutCount++;
            else unreconciledPaymentsOutCount++;
          }

          // 3. Sales invoices: billed, still to collect, overdue.
          let totalInvoicedAmount = 0;
          let clientOutstandingReceivables = 0;
          let overdueReceivables = 0;
          let overdueInvoicesCount = 0;
          let pendingInvoicesCount = 0;
          const clientReceivablesList: ClientReceivableItem[] = [];

          for (const inv of invoices) {
            if (inv.status === 'Cancelled') continue;
            const total = inv.totalAmount || 0;
            const received = inv.amountReceived || 0;
            const balance = inv.balanceAmount !== undefined ? inv.balanceAmount : Math.max(0, total - received);
            totalInvoicedAmount += total;
            if (balance <= 0) continue;

            clientOutstandingReceivables += balance;
            pendingInvoicesCount++;
            const dueDate = inv.dueDate ? new Date(inv.dueDate) : null;
            const isOverdue = Boolean(dueDate) && dueDate! < now;
            if (isOverdue) {
              overdueReceivables += balance;
              overdueInvoicesCount++;
            }
            clientReceivablesList.push({
              id: String(inv._id),
              invoiceNumber: inv.invoiceNumber || 'INV',
              partyName: inv.partyName || 'Client',
              totalAmount: total,
              amountReceived: received,
              balanceAmount: balance,
              dueDate: inv.dueDate ? new Date(inv.dueDate).toISOString() : '',
              status: inv.status,
              isOverdue,
            });
          }
          clientReceivablesList.sort((a, b) => {
            if (a.isOverdue && !b.isOverdue) return -1;
            if (!a.isOverdue && b.isOverdue) return 1;
            return b.balanceAmount - a.balanceAmount;
          });
          expectedFromClients = clientReceivablesList.slice(0, 10);

          // 4. Campaign rollups: only for the low-margin alert and the contracted pipeline.
          let pipelineContracted = 0;
          let lowMarginCount = 0;
          for (const cf of campaignFinances) {
            pipelineContracted += cf.contractedValue || 0;
            if (cf.margin < 15 && cf.margin !== 0) lowMarginCount++;
          }

          // 5. Vendor bills: Purchase Invoices minus the vendor payments made against them.
          //    (Purchase Orders are commitments, not bills — nothing is owed until converted.)
          const piPaid = await PaymentOut.aggregate<{ _id: mongoose.Types.ObjectId; paise: number }>([
            { $match: { poId: { $in: purchaseInvoices.map((p) => p._id) }, deletedAt: null } },
            { $group: { _id: '$poId', paise: { $sum: '$amount' } } },
          ]);
          const paidByPi = new Map(piPaid.map((s) => [String(s._id), s.paise]));
          let totalVendorBills = 0;
          let vendorOutstandingPayables = 0;
          const vendorPayablesList: VendorPayableItem[] = [];
          for (const pi of purchaseInvoices) {
            const total = Math.round((pi.totalAmount || 0) * 100); // PO amounts are rupees
            const paid = paidByPi.get(String(pi._id)) ?? 0;
            const balance = Math.max(0, total - paid);
            totalVendorBills += total;
            vendorOutstandingPayables += balance;
            if (balance > 0) {
              const piDate = pi.purchaseInvoiceDate || pi.convertedAt || pi.createdAt;
              vendorPayablesList.push({
                id: String(pi._id),
                vendorName: (pi.vendorId as any)?.name || pi.vendorName || 'Vendor',
                reference: pi.purchaseInvoiceNumber || pi.poNumber || 'Purchase Invoice',
                totalAmount: total,
                amountPaid: paid,
                balanceAmount: balance,
                dueDate: piDate ? new Date(piDate).toISOString() : '',
                status: paid > 0 ? 'Partly paid' : 'Not paid',
                category: 'Purchase Invoice',
                method: '',
              });
            }
          }
          vendorPayablesList.sort((a, b) => b.balanceAmount - a.balanceAmount);
          moneyToBePaidToVendors = vendorPayablesList.slice(0, 10);

          financialOverview = {
            totalClientPaymentsReceived: profit.receivedIn.total,
            totalVendorPaymentsMade,
            clientOutstandingReceivables,
            vendorOutstandingPayables,
            totalInvoicedAmount,
            totalVendorBills,
            campaignRevenue: profit.totalRevenue,
            campaignExpenses: profit.purchasePaid.total + profit.expensesSpent.total,
            netProfit: profit.netProfit,
            averageMargin: profit.averageMargin,
            pipelineContracted,
            overdueReceivables,
            overdueInvoicesCount,
            pendingInvoicesCount,
            reconciledPaymentsInCount,
            unreconciledPaymentsInCount,
            reconciledPaymentsOutCount,
            unreconciledPaymentsOutCount,
            purchaseInvoicePaid: profit.purchasePaid.total,
            expensesSpent: profit.expensesSpent.total,
            expensesCount: profit.expensesSpent.count,
            salariesPaid: profit.salariesPaid.total,
            salariesPaidCount: profit.salariesPaid.count,
            totalExpense: profit.totalExpense,
          };

          // 6. Money in & out: client payments, vendor payments, expenses, salaries.
          const movement: MoneyMovementItem[] = [];
          for (const pin of paymentsIn.slice(0, 20)) {
            const inv = pin.invoiceId as any;
            movement.push({
              id: String(pin._id),
              type: 'in',
              kind: 'client_payment',
              date: pin.receivedAt ? new Date(pin.receivedAt).toISOString() : new Date().toISOString(),
              partyName: inv?.partyName || (pin.clientId as any)?.companyName || 'Client',
              refNumber: inv?.invoiceNumber || pin.transactionId || 'Client payment',
              campaignName: (pin.campaignId as any)?.name || '',
              amount: pin.amount,
              method: pin.method,
              transactionId: pin.transactionId || '',
              reconciled: pin.reconciled,
              status: pin.reconciled ? 'Verified' : 'To verify',
            });
          }
          for (const pout of paymentsOut.slice(0, 20)) {
            movement.push({
              id: String(pout._id),
              type: 'out',
              kind: 'vendor_payment',
              date: pout.paidAt ? new Date(pout.paidAt).toISOString() : new Date().toISOString(),
              partyName: (pout.vendorId as any)?.name || 'Vendor',
              refNumber: pout.vendorInvoice || pout.transactionId || 'Vendor payment',
              campaignName: (pout.campaignId as any)?.name || '',
              amount: pout.amount,
              method: pout.method,
              transactionId: pout.transactionId || '',
              reconciled: pout.reconciled,
              status: pout.reconciled ? 'Verified' : 'To verify',
            });
          }
          for (const e of recentExpenses) {
            movement.push({
              id: String(e._id),
              type: 'out',
              kind: 'expense',
              date: e.paidAt ? new Date(e.paidAt).toISOString() : new Date().toISOString(),
              partyName: e.paidTo || 'Expense',
              refNumber: e.title || 'Expense',
              campaignName: '',
              amount: e.amount || 0,
              method: e.method,
              transactionId: e.transactionId || '',
              reconciled: Boolean(e.reconciled),
              status: e.reconciled ? 'Verified' : 'To verify',
              category: e.category || '',
            });
          }
          const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
          for (const s of recentSalaries) {
            const when = s.paidAt || s.paymentDate || s.createdAt;
            movement.push({
              id: String(s._id),
              type: 'out',
              kind: 'salary',
              date: when ? new Date(when).toISOString() : new Date().toISOString(),
              partyName: (s.employeeId as any)?.fullName || 'Employee',
              refNumber: `Salary ${MONTHS[(s.salaryMonth || 1) - 1]} ${s.salaryYear}`,
              campaignName: '',
              amount: s.netPayable || 0,
              method: s.paymentMethod || '',
              transactionId: s.transactionReference || '',
              reconciled: true,
              status: 'Paid',
            });
          }
          movement.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
          moneyMovement = movement.slice(0, 25);

          // Expenses on their own, so they never get pushed out by other payments.
          expenseSummary = {
            total: profit.expensesSpent.total,
            count: profit.expensesSpent.count,
            byCategory: expenseByCategory.map((c) => ({
              category: c._id || 'other',
              total: c.total,
              count: c.count,
            })),
            recent: movement.filter((m) => m.kind === 'expense').slice(0, 10),
          };

          // Finance alerts
          if (overdueInvoicesCount > 0) {
            alerts.push({
              id: 'overdue-invoices',
              type: 'danger',
              title: 'Overdue client invoices',
              description: `${overdueInvoicesCount} sales invoice(s) with ₹${(overdueReceivables / 100).toLocaleString('en-IN')} unpaid after the due date`,
              count: overdueInvoicesCount,
              link: '/finance/invoices?tab=sales',
            });
          }
          if (lowMarginCount > 0) {
            alerts.push({
              id: 'low-margin-campaigns',
              type: 'warning',
              title: 'Low margin campaigns',
              description: `${lowMarginCount} campaign(s) earning less than 15% margin`,
              count: lowMarginCount,
              link: '/finance/profit-dashboard',
            });
          }
          if (unreconciledPaymentsInCount > 0) {
            alerts.push({
              id: 'unreconciled-payments-in',
              type: 'info',
              title: 'Client payments to verify',
              description: `${unreconciledPaymentsInCount} client payment(s) not yet checked against the bank statement`,
              count: unreconciledPaymentsInCount,
              link: '/finance/payments-in',
            });
          }
          if (unreconciledPaymentsOutCount > 0) {
            alerts.push({
              id: 'unreconciled-payments-out',
              type: 'info',
              title: 'Vendor payments to verify',
              description: `${unreconciledPaymentsOutCount} vendor payment(s) not yet checked against the bank statement`,
              count: unreconciledPaymentsOutCount,
              link: '/finance/payments-out',
            });
          }
          if (vendorOutstandingPayables > 0) {
            alerts.push({
              id: 'upcoming-vendor-payables',
              type: 'warning',
              title: 'Vendor bills to pay',
              description: `₹${(vendorOutstandingPayables / 100).toLocaleString('en-IN')} still to pay on ${vendorPayablesList.length} purchase invoice(s)`,
              count: vendorPayablesList.length,
              link: '/finance/invoices?tab=purchase_invoices',
            });
          }
        })()
      );
    }

    // Payroll: slips not yet paid. Kept separate (salary permissions) and attached after
    // all tasks finish, so it never races the finance block above.
    let pendingPayroll: { amount: number; count: number } | null = null;
    if (hasPerm('payroll.view') || hasPerm('salary.view')) {
      tasks.push(
        (async () => {
          try {
            const pendingPayrolls = await Payroll.find({
              status: { $in: ['Draft', 'Pending', 'Processed'] },
              deletedAt: null,
            })
              .select('netPayable')
              .lean();
            // netPayable is already paise.
            const amount = pendingPayrolls.reduce((acc, pr) => acc + (pr.netPayable || 0), 0);
            pendingPayroll = { amount, count: pendingPayrolls.length };

            if (pendingPayrolls.length > 0) {
              alerts.push({
                id: 'pending-payroll',
                type: 'warning',
                title: 'Salaries waiting to be paid',
                description: `${pendingPayrolls.length} salary slip(s) totalling ₹${(amount / 100).toLocaleString('en-IN')} not yet paid`,
                count: pendingPayrolls.length,
                link: '/finance/payroll',
              });
            }
          } catch (pErr) {
            console.warn('[dashboardService] failed to fetch payroll stats:', pErr);
          }
        })()
      );
    }

    // Trends (reused from existing campaign finance service)
    if (hasFinanceReports) {
      tasks.push(
        (async () => {
          try {
            trends = await campaignFinanceService.getProfitTrends(undefined, 30);
          } catch (err) {
            console.warn('[dashboardService] failed to fetch profit trends:', err);
            trends = [];
          }
        })()
      );
    }

    await Promise.all(tasks);

    const pp = pendingPayroll as { amount: number; count: number } | null;
    if (financialOverview && pp) {
      (financialOverview as FinancialOverview).pendingPayrollAmount = pp.amount;
      (financialOverview as FinancialOverview).pendingPayrollCount = pp.count;
    }

    return {
      userRole: role,
      permissions: [...permissions],
      businessSummary,
      financialOverview,
      expectedFromClients,
      moneyToBePaidToVendors,
      moneyMovement,
      expenseSummary,
      trends,
      alerts,
    };
  },
};
