export type PaymentMethod =
  | 'bank_transfer'
  | 'cheque'
  | 'cash'
  | 'upi'
  | 'credit_card';

export type PaymentOutCategory =
  | 'media_cost'
  | 'production_cost'
  | 'logistics'
  | 'other';

export type CampaignPaymentStatus = 'pending' | 'partial' | 'complete';

export interface RecordedBy {
  id: string;
  name: string;
  email?: string;
}

export interface ReconciledBy {
  id: string;
  name: string;
}

export interface PaymentIn {
  id: string;
  _id?: string;
  campaignId: string;
  campaignCode?: string;
  campaignName?: string;
  clientId?: string | null;
  clientName?: string;
  client?: {
    id: string;
    name: string;
  } | null;
  amount: number; // integer paise
  receivedAt: string;
  method: PaymentMethod;
  /** The sales invoice this payment was recorded against (the first one it pays). */
  invoiceId?: string | null;
  invoiceNumber?: string;
  /** Set for a payment spread over the client's invoices, oldest first. */
  partyKey?: string | null;
  /** Invoices this payment pays, oldest first (paise). */
  allocations?: Array<{ invoiceId: string; invoiceNumber: string; amount: number }>;
  /** Paise not used on any invoice yet (client advance). */
  advance?: number;
  /** TDS the client deducted (paise); `amount` is what reached the bank. */
  tdsAmount?: number;
  tdsRate?: number;
  tdsBase?: number;
  /** Bank + TDS: what was settled on the bills. */
  settled?: number;
  tdsMatched?: boolean;
  tdsMatchedAt?: string | null;
  transactionId?: string;
  notes?: string;
  recordedBy: RecordedBy | null;
  recordedAt: string;
  reconciled: boolean;
  reconciledAt?: string | null;
  reconciledBy?: ReconciledBy | null;
  attachments: string[];
  createdAt: string;
  updatedAt: string;
}

export interface PaymentOut {
  id: string;
  _id?: string;
  campaignId: string;
  campaignCode?: string;
  campaignName?: string;
  clientId?: string | null;
  clientName?: string;
  client?: {
    id: string;
    name: string;
  } | null;
  vendorId: string;
  vendorName?: string;
  poId?: string | null;
  /** Set for a payment spread over the vendor's purchase invoices, oldest first. */
  partyKey?: string | null;
  /** Purchase invoices this payment pays, oldest first (paise). */
  allocations?: Array<{ poId: string; number: string; amount: number }>;
  /** Paise not used on any purchase invoice yet (advance to the vendor). */
  advance?: number;
  /** Paid to the vendor (bank), paise. */
  amount: number;
  /** TDS we deducted (paise); the bills are settled by amount + tdsAmount. */
  tdsAmount?: number;
  tdsRate?: number;
  tdsSection?: string;
  tdsBase?: number;
  settled?: number;
  tdsDeposited?: boolean;
  tdsDepositedAt?: string | null;
  tdsChallanNo?: string;
  paidAt: string;
  method: PaymentMethod;
  category: PaymentOutCategory;
  vendorInvoice?: string;
  transactionId?: string;
  notes?: string;
  recordedBy: RecordedBy | null;
  recordedAt: string;
  reconciled: boolean;
  reconciledAt?: string | null;
  reconciledBy?: ReconciledBy | null;
  attachments: string[];
  createdAt: string;
  updatedAt: string;
}

export interface CampaignFinance {
  id: string;
  _id?: string;
  campaignId: string;
  campaignCode?: string;
  campaignName?: string;
  clientId?: string | null;
  clientName?: string;
  revenue: number;
  paymentInCount: number;
  lastPaymentInAt?: string | null;
  expenses: number;
  expenses_media: number;
  expenses_production: number;
  expenses_logistics: number;
  expenses_other: number;
  paymentOutCount: number;
  lastPaymentOutAt?: string | null;
  profit: number;
  margin: number;
  contractedValue: number;
  actualCost: number;
  budgetVariance: number;
  paymentStatus: CampaignPaymentStatus;
  percentageReceived: number;
  calculatedAt: string;
  campaignStartDate?: string | null;
  campaignEndDate?: string | null;
}

export interface ProfitLog {
  id: string;
  campaignId: string;
  logDate: string;
  revenue: number;
  expenses: number;
  profit: number;
  margin: number;
  timestamp: string;
  notes?: string;
}

export interface ProfitTrendPoint {
  date: string;
  revenue: number;
  expenses: number;
  profit: number;
  margin: number;
  count?: number;
}

export interface ExpenseBreakdown {
  media: number;
  production: number;
  logistics: number;
  other: number;
  /** Paid to vendors, bill not raised yet (not in Net Profit). */
  advance?: number;
  total: number;
  percentages: {
    media: number;
    production: number;
    logistics: number;
    other: number;
    advance?: number;
  };
}

export interface RevenueByAgent {
  agentId: string;
  agent?: string;
  agentName?: string;
  agentEmail?: string;
  revenue: number;
  campaignCount: number;
}

export interface FinanceSummary {
  totalRevenue: number;
  totalExpenses: number;
  totalProfit: number;
  averageMargin: number;
  pipelineTotal: number;
  activeCampaignsCount: number;
  totalPaymentsInCount: number;
  totalPaymentsOutCount: number;
  topCampaign?: {
    campaignId: string;
    campaignName: string;
    profit: number;
    margin: number;
  } | null;
}

export interface PaginatedList<T> {
  payments: T[];
  total: number;
  count: number;
  /** Sum of every matching entry, not only this page (paise). */
  totalAmount: number;
  /** Of every matching entry, how many are reconciled. */
  reconciledCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface CreatePaymentInPayload {
  campaignId: string;
  clientId?: string;
  amount: number; // in paise
  receivedAt: string;
  method: PaymentMethod;
  transactionId?: string;
  notes?: string;
  attachments?: string[];
}

export interface CreatePaymentOutPayload {
  campaignId: string;
  vendorId: string;
  poId?: string;
  amount: number; // in paise
  paidAt: string;
  method: PaymentMethod;
  category: PaymentOutCategory;
  vendorInvoice?: string;
  transactionId?: string;
  notes?: string;
  attachments?: string[];
}

export interface FinanceAlert {
  id: string;
  type: 'danger' | 'warning' | 'success' | 'info';
  title: string;
  message: string;
  campaignId?: string;
  campaignName?: string;
  amount?: number;
  margin?: number;
  actionText?: string;
}

// ============================================================================
// Invoice & Billing Types
// ============================================================================

export type InvoiceType = 'sales_invoice' | 'proforma';

export type InvoiceStatus =
  | 'Draft'
  | 'Sent'
  | 'Partially Paid'
  | 'Paid'
  | 'Overdue'
  | 'Cancelled';

export interface InvoiceItem {
  name: string;
  description?: string;
  hsn?: string;
  quantity: number;
  unit: string;
  discount?: number; // in integer paise
  rate: number; // in integer paise
  taxPercent: number;
  /** GST = CGST + SGST (half each); IGST = one inter-state tax. Older invoices: GST. */
  taxType?: 'GST' | 'IGST';
  taxAmount: number; // in integer paise
  amount: number; // in integer paise
}

export interface InvoiceEditLog {
  modifiedBy: { id: string; name: string } | null;
  modifiedAt: string;
  changesSummary: string;
  note?: string;
}

export interface BankDetails {
  bankName?: string;
  accountNumber?: string;
  ifsc?: string;
  branch?: string;
  accountHolderName?: string;
}

export interface Invoice {
  id: string;
  _id?: string;
  type: InvoiceType;
  invoicePrefix: string;
  invoiceNumber: string;
  shareToken?: string;
  partyId?: string | null;
  partyName: string;
  billingAddress: string;
  shippingAddress: string;
  gstin: string;
  placeOfSupply: string;
  contactPerson: string;
  contactMobile: string;
  contactEmail: string;
  campaignId?: string | null;
  campaignCode?: string;
  campaignName?: string;
  invoiceDate: string;
  dueDate: string;
  items: InvoiceItem[];
  subtotal: number; // in paise
  discount: number; // in paise
  additionalCharges: number; // in paise
  taxableAmount: number; // in paise
  taxAmount: number; // in paise
  tcs: number; // in paise
  roundOff: number; // in paise
  totalAmount: number; // in paise
  amountReceived: number; // in paise
  balanceAmount: number; // in paise
  status: InvoiceStatus;
  bankDetails?: BankDetails;
  /** Public share link only: the admin-set company bank + UPI QR (null when not set). */
  documentBank?: import('@/shared/company-profile').DocumentBank | null;
  termsAndConditions?: string;
  notes?: string;
  editHistory: InvoiceEditLog[];
  createdBy: {
    id: string;
    name: string;
    email?: string;
  } | null;
  payments?: Array<{
    id: string;
    /** Part of the payment applied to this invoice (paise). */
    amount: number;
    /** The whole payment, when it was spread over several invoices (paise). */
    paymentTotal?: number;
    receivedAt: string;
    method: string;
    transactionId?: string;
    notes?: string;
    reconciled: boolean;
  }>;
  createdAt: string;
  updatedAt: string;
}

export interface PaginatedInvoices {
  invoices: Invoice[];
  total: number;
  count: number;
  totalAmount: number;
  totalReceived: number;
  totalBalance: number;
  /** Every live invoice of this type, whatever the filters (tab badge). */
  typeTotal?: number;
  /** Invoices the summary cards add up (any status). */
  cardCount?: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface CreateInvoicePayload {
  type?: InvoiceType;
  invoicePrefix?: string;
  invoiceNumber?: string;
  partyId?: string | null;
  partyName: string;
  billingAddress?: string;
  shippingAddress?: string;
  gstin?: string;
  placeOfSupply?: string;
  contactPerson?: string;
  contactMobile?: string;
  contactEmail?: string;
  campaignId?: string | null;
  invoiceDate: string;
  dueDate: string;
  items: Array<{
    name: string;
    description?: string;
    hsn?: string;
    quantity: number;
    unit?: string;
    discount?: number; // in paise
    rate: number; // in paise
    taxPercent: number;
    taxType?: 'GST' | 'IGST';
  }>;
  discount?: number; // in paise
  additionalCharges?: number; // in paise
  tcs?: number; // in paise
  roundOff?: number; // in paise
  bankDetails?: BankDetails;
  termsAndConditions?: string;
  notes?: string;
  status?: InvoiceStatus;
}

export interface UpdateInvoicePayload extends Partial<CreateInvoicePayload> {
  editNote?: string;
}

export interface RecentPricePoint {
  invoiceNumber: string;
  invoiceDate: string;
  itemName: string;
  rate: number; // in paise
  quantity: number;
  unit: string;
  taxPercent: number;
}

export interface BankAccount {
  id: string;
  bankName: string;
  accountHolderName: string;
  accountNumber: string;
  ifsc: string;
  branch: string;
  accountType: 'Current' | 'Savings' | 'Overdraft';
  isDefault: boolean;
  isActive: boolean;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateBankAccountPayload {
  bankName: string;
  accountHolderName?: string;
  accountNumber: string;
  ifsc: string;
  branch: string;
  accountType?: 'Current' | 'Savings' | 'Overdraft';
  isDefault?: boolean;
  notes?: string;
}

// ============================================================================
// Party payments: one payment spread over a party's bills, oldest first
// ============================================================================

/** A client or vendor in the Record Payment picker. Amounts in paise. */
export interface PartyOption {
  key: string;
  vendorId?: string;
  name: string;
  outstanding: number;
  advance: number;
  openBills: number;
}

/** A bill that still has a balance. Amounts in paise. */
export interface OutstandingBill {
  id: string;
  number: string;
  date: string | null;
  dueDate: string | null;
  total: number;
  received: number;
  balance: number;
  campaignId: string | null;
}

export interface PartyOutstanding {
  key: string;
  kind: 'client' | 'vendor';
  name: string;
  /** Oldest first. */
  bills: OutstandingBill[];
  totalOutstanding: number;
  advance: number;
  /** Clients only. */
  clientType?: string | null;
  /** Vendors only. */
  vendorType?: string | null;
  panNumber?: string;
  gstin?: string;
  suggestedTdsRate?: number;
  suggestedTdsSection?: string;
}

/** Sections TDS is usually cut under on vendor payments (billboard / advertising business). */
export const TDS_SECTIONS: Array<{ section: string; label: string; rate: number }> = [
  { section: '194C', label: '194C – Contractor / advertising (Individual / HUF) 1%', rate: 1 },
  { section: '194C', label: '194C – Contractor / advertising (Company / Firm / LLP) 2%', rate: 2 },
  { section: '194J', label: '194J – Professional / technical fees 10%', rate: 10 },
  { section: '194H', label: '194H – Commission / brokerage 5%', rate: 5 },
  { section: '194I', label: '194I – Rent (land / building / site) 10%', rate: 10 },
  { section: '194I', label: '194I – Rent (plant / machinery) 2%', rate: 2 },
];

export interface CreatePartyPaymentInPayload {
  partyKey: string;
  amount: number; // paise
  receivedAt: string;
  method: PaymentMethod;
  transactionId?: string;
  notes?: string;
  /** TDS the client deducted: % and/or the amount (paise). */
  tdsRate?: number;
  tdsAmount?: number;
}

export interface TdsPreview {
  tdsAmount: number;
  base: number;
  settled: number;
  advance: number;
}

export interface TdsReportRow {
  paymentId: string;
  date: string;
  partyName: string;
  pan: string;
  gstin: string;
  invoices: string[];
  base: number;
  rate: number;
  tdsAmount: number;
  bank: number;
  method: string;
  transactionId: string;
  matched: boolean;
  matchedAt: string | null;
}

export interface TdsReport {
  range: { from: string; to: string };
  rows: TdsReportRow[];
  totals: { base: number; tdsAmount: number; bank: number; matched: number; pending: number };
}

export interface CreatePartyPaymentOutPayload {
  vendorId: string;
  amount: number; // paise
  paidAt: string;
  method: PaymentMethod;
  category?: PaymentOutCategory;
  vendorInvoice?: string;
  transactionId?: string;
  notes?: string;
  /** TDS we deduct: % + section, and/or the amount (paise). */
  tdsRate?: number;
  tdsAmount?: number;
  tdsSection?: string;
}

export interface TdsPayableRow {
  paymentId: string;
  date: string;
  vendorId: string;
  vendorName: string;
  pan: string;
  gstin: string;
  section: string;
  invoices: string[];
  base: number;
  rate: number;
  tdsAmount: number;
  paid: number;
  method: string;
  transactionId: string;
  deposited: boolean;
  depositedAt: string | null;
  challanNo: string;
}

export interface TdsPayableReport {
  range: { from: string; to: string };
  rows: TdsPayableRow[];
  totals: { base: number; tdsAmount: number; paid: number; deposited: number; pending: number };
}
