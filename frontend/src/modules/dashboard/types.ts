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
  expenseSummary?: ExpenseSummary | null;
  trends: Array<{
    date: string;
    revenue: number;
    expenses: number;
    profit: number;
    margin: number;
  }> | null;
  alerts: DashboardAlert[];
}
