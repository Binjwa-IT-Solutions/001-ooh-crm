import { api } from '@/shared/api/client';
import type {
  PaymentIn,
  PaymentOut,
  CampaignFinance,
  ProfitTrendPoint,
  ExpenseBreakdown,
  RevenueByAgent,
  FinanceSummary,
  PaginatedList,
  CreatePaymentInPayload,
  CreatePaymentOutPayload,
  CreatePartyPaymentInPayload,
  CreatePartyPaymentOutPayload,
  PartyOption,
  PartyOutstanding,
  TdsPayableReport,
  TdsPreview,
  TdsReport,
} from './types';

export const financeApi = {
  // ==========================================================================
  // F1: Payments In (Client Payments)
  // ==========================================================================
  async getPaymentsIn(params: {
    campaignId?: string;
    fromDate?: string;
    toDate?: string;
    method?: string;
    reconciled?: boolean;
    search?: string;
    page?: number;
    /** Rows per page, at most 100. */
    limit?: number;
  } = {}): Promise<PaginatedList<PaymentIn>> {
    const searchParams = new URLSearchParams();
    if (params.campaignId) searchParams.set('campaignId', params.campaignId);
    if (params.fromDate) searchParams.set('fromDate', params.fromDate);
    if (params.toDate) searchParams.set('toDate', params.toDate);
    if (params.method) searchParams.set('method', params.method);
    if (params.reconciled !== undefined) searchParams.set('reconciled', String(params.reconciled));
    if (params.search) searchParams.set('search', params.search);
    if (params.page) searchParams.set('page', String(params.page));
    if (params.limit) searchParams.set('pageSize', String(params.limit));

    const qs = searchParams.toString();
    return api.get<PaginatedList<PaymentIn>>(`/api/finance/payments-in${qs ? `?${qs}` : ''}`);
  },

  async getPaymentInById(id: string): Promise<{ payment: PaymentIn }> {
    return api.get<{ payment: PaymentIn }>(`/api/finance/payments-in/${id}`);
  },

  async createPaymentIn(data: CreatePaymentInPayload): Promise<{ message: string; payment: PaymentIn }> {
    return api.post<{ message: string; payment: PaymentIn }>('/api/finance/payments-in', data);
  },

  /** A payment from a client, spread over its sales invoices oldest first (rest = advance). */
  async createPartyPaymentIn(data: CreatePartyPaymentInPayload): Promise<{ message: string; payment: PaymentIn }> {
    return api.post<{ message: string; payment: PaymentIn }>('/api/finance/payments-in/party', data);
  },

  /** Clients we raised sales invoices for, with what each owes (paise). */
  async getClientParties(search?: string): Promise<{ parties: PartyOption[] }> {
    const qs = search?.trim() ? `?search=${encodeURIComponent(search.trim())}` : '';
    return api.get<{ parties: PartyOption[] }>(`/api/finance/payments-in/parties${qs}`);
  },

  /** A client's open invoices, oldest first, and its advance (paise). */
  async getClientOutstanding(key: string): Promise<PartyOutstanding> {
    return api.get<PartyOutstanding>(`/api/finance/payments-in/outstanding?key=${encodeURIComponent(key)}`);
  },

  /** TDS / base / bills settled for a bank amount, as the server will save it. */
  async previewTds(data: { partyKey: string; amount: number; receivedAt?: string; tdsRate: number; tdsAmount?: number; paymentId?: string }): Promise<TdsPreview> {
    return api.post<TdsPreview>('/api/finance/payments-in/tds-preview', data);
  },

  async getTdsReport(from?: string, to?: string): Promise<TdsReport> {
    const qs = new URLSearchParams();
    if (from) qs.set('from', from);
    if (to) qs.set('to', to);
    return api.get<TdsReport>(`/api/finance/reports/tds${qs.toString() ? `?${qs}` : ''}`);
  },

  async setTdsMatched(id: string, matched: boolean): Promise<{ message: string }> {
    return api.patch<{ message: string }>(`/api/finance/payments-in/${id}/tds-match`, { matched });
  },

  async updatePaymentIn(id: string, data: Partial<CreatePaymentInPayload> & { tdsRate?: number; tdsAmount?: number }): Promise<{ message: string; payment: PaymentIn }> {
    return api.patch<{ message: string; payment: PaymentIn }>(`/api/finance/payments-in/${id}`, data);
  },

  async deletePaymentIn(id: string): Promise<{ success: boolean; message: string }> {
    return api.delete<{ success: boolean; message: string }>(`/api/finance/payments-in/${id}`);
  },

  async reconcilePaymentIn(id: string): Promise<{ message: string; payment: PaymentIn }> {
    return api.patch<{ message: string; payment: PaymentIn }>(`/api/finance/payments-in/${id}/reconcile`, {});
  },

  // ==========================================================================
  // F2: Payments Out (Vendor Payments)
  // ==========================================================================
  async getPaymentsOut(params: {
    campaignId?: string;
    vendorId?: string;
    category?: string;
    fromDate?: string;
    toDate?: string;
    method?: string;
    reconciled?: boolean;
    search?: string;
    page?: number;
    /** Rows per page, at most 100. */
    limit?: number;
  } = {}): Promise<PaginatedList<PaymentOut>> {
    const searchParams = new URLSearchParams();
    if (params.campaignId) searchParams.set('campaignId', params.campaignId);
    if (params.vendorId) searchParams.set('vendorId', params.vendorId);
    if (params.category) searchParams.set('category', params.category);
    if (params.fromDate) searchParams.set('fromDate', params.fromDate);
    if (params.toDate) searchParams.set('toDate', params.toDate);
    if (params.method) searchParams.set('method', params.method);
    if (params.reconciled !== undefined) searchParams.set('reconciled', String(params.reconciled));
    if (params.search) searchParams.set('search', params.search);
    if (params.page) searchParams.set('page', String(params.page));
    if (params.limit) searchParams.set('pageSize', String(params.limit));

    const qs = searchParams.toString();
    return api.get<PaginatedList<PaymentOut>>(`/api/finance/payments-out${qs ? `?${qs}` : ''}`);
  },

  async getPaymentOutById(id: string): Promise<{ payment: PaymentOut }> {
    return api.get<{ payment: PaymentOut }>(`/api/finance/payments-out/${id}`);
  },

  async createPaymentOut(data: CreatePaymentOutPayload): Promise<{ message: string; payment: PaymentOut }> {
    return api.post<{ message: string; payment: PaymentOut }>('/api/finance/payments-out', data);
  },

  /** A payment to a vendor, spread over its purchase invoices oldest first (rest = advance). */
  async createPartyPaymentOut(data: CreatePartyPaymentOutPayload): Promise<{ message: string; payment: PaymentOut }> {
    return api.post<{ message: string; payment: PaymentOut }>('/api/finance/payments-out/party', data);
  },

  /** Active vendors, with what we owe each (paise). */
  async getVendorParties(search?: string): Promise<{ parties: PartyOption[] }> {
    const qs = search?.trim() ? `?search=${encodeURIComponent(search.trim())}` : '';
    return api.get<{ parties: PartyOption[] }>(`/api/finance/payments-out/parties${qs}`);
  },

  /** A vendor's open purchase invoices, oldest first, and our advance with them (paise). */
  async getVendorOutstanding(vendorId: string): Promise<PartyOutstanding> {
    return api.get<PartyOutstanding>(`/api/finance/payments-out/outstanding?vendorId=${encodeURIComponent(vendorId)}`);
  },

  /** TDS we deduct / base / bills settled for an amount paid to the vendor. */
  async previewVendorTds(data: { vendorId: string; amount: number; paidAt?: string; tdsRate: number; tdsAmount?: number; paymentId?: string }): Promise<TdsPreview> {
    return api.post<TdsPreview>('/api/finance/payments-out/tds-preview', data);
  },

  /** Reports → TDS Payable (TDS Payable). */
  async getTdsPayableReport(from?: string, to?: string): Promise<TdsPayableReport> {
    const qs = new URLSearchParams();
    if (from) qs.set('from', from);
    if (to) qs.set('to', to);
    return api.get<TdsPayableReport>(`/api/finance/reports/tds-payable${qs.toString() ? `?${qs}` : ''}`);
  },

  async setTdsDeposited(id: string, deposited: boolean, challan?: { challanNo: string; depositedAt?: string }): Promise<{ message: string }> {
    return api.patch<{ message: string }>(`/api/finance/payments-out/${id}/tds-deposit`, { deposited, ...challan });
  },

  async updatePaymentOut(id: string, data: Partial<CreatePaymentOutPayload> & { tdsRate?: number; tdsAmount?: number; tdsSection?: string }): Promise<{ message: string; payment: PaymentOut }> {
    return api.patch<{ message: string; payment: PaymentOut }>(`/api/finance/payments-out/${id}`, data);
  },

  async deletePaymentOut(id: string): Promise<{ success: boolean; message: string }> {
    return api.delete<{ success: boolean; message: string }>(`/api/finance/payments-out/${id}`);
  },

  async reconcilePaymentOut(id: string): Promise<{ message: string; payment: PaymentOut }> {
    return api.patch<{ message: string; payment: PaymentOut }>(`/api/finance/payments-out/${id}/reconcile`, {});
  },

  // ==========================================================================
  // F3 / F4 / F5: Rollups & Reports
  // ==========================================================================
  async getCampaignFinance(campaignId: string): Promise<{ finance: CampaignFinance }> {
    if (!campaignId || campaignId === 'undefined' || campaignId === 'null') {
      throw new Error('Invalid campaign ID');
    }
    return api.get<{ finance: CampaignFinance }>(`/api/finance/campaigns/${campaignId}/finance`);
  },

  async getProfitLeaderboard(limit = 10, sortBy = 'profit'): Promise<{ leaderboard: CampaignFinance[] }> {
    return api.get<{ leaderboard: CampaignFinance[] }>(`/api/finance/profit-leaderboard?limit=${limit}&sortBy=${sortBy}`);
  },

  async getLowMarginCampaigns(threshold = 10): Promise<{ lowMarginCampaigns: CampaignFinance[] }> {
    return api.get<{ lowMarginCampaigns: CampaignFinance[] }>(`/api/finance/low-margin-campaigns?threshold=${threshold}`);
  },

  async getRevenueByAgent(fromDate?: string, toDate?: string): Promise<{ revenueByAgent: RevenueByAgent[] }> {
    const params = new URLSearchParams();
    if (fromDate) params.set('fromDate', fromDate);
    if (toDate) params.set('toDate', toDate);
    const qs = params.toString();
    return api.get<{ revenueByAgent: RevenueByAgent[] }>(`/api/finance/revenue-by-agent${qs ? `?${qs}` : ''}`);
  },

  async getSummary(): Promise<FinanceSummary> {
    return api.get<FinanceSummary>('/api/finance/summary');
  },

  /** Sales Revenue Dashboard: billed / received / to collect from Sales Invoices (paise). */
  async getSalesOverview(range: ProfitOverviewRange = 'all'): Promise<SalesOverview> {
    return api.get<SalesOverview>(`/api/finance/sales-overview?range=${range}`);
  },

  /** Profit & Financial Dashboard cards (company-level, paise), with their sources. */
  async getProfitOverview(range: ProfitOverviewRange = 'all'): Promise<ProfitOverview> {
    return api.get<ProfitOverview>(`/api/finance/profit-overview?range=${range}`);
  },

  /**
   * Every row behind one card source, for the section Excel export. fromDate / toDate
   * (YYYY-MM-DD, whole days) override the preset range; leave both empty for all time.
   */
  async exportProfitSource(
    source: ProfitSourceKey,
    window: { fromDate?: string; toDate?: string },
  ): Promise<ProfitOverviewSource> {
    const params = new URLSearchParams({ source, range: 'all' });
    if (window.fromDate) params.set('fromDate', window.fromDate);
    if (window.toDate) params.set('toDate', window.toDate);
    return api.get<ProfitOverviewSource>(`/api/finance/profit-overview/export?${params.toString()}`);
  },

  async getProfitTrends(days = 30, campaignId?: string): Promise<{ trends: ProfitTrendPoint[] }> {
    const params = new URLSearchParams({ days: String(days) });
    if (campaignId && campaignId !== 'undefined' && campaignId !== 'null') {
      params.set('campaignId', campaignId);
    }
    return api.get<{ trends: ProfitTrendPoint[] }>(`/api/finance/profit-trends?${params.toString()}`);
  },

  async getExpenseBreakdown(campaignId?: string): Promise<ExpenseBreakdown> {
    const params = new URLSearchParams();
    if (campaignId && campaignId !== 'undefined' && campaignId !== 'null') {
      params.set('campaignId', campaignId);
    }
    const qs = params.toString();
    return api.get<ExpenseBreakdown>(`/api/finance/expense-breakdown${qs ? `?${qs}` : ''}`);
  },

  async runRollupJob(): Promise<{ message: string; processed: number; totalRevenue: number; totalExpenses: number; totalProfit: number }> {
    return api.post<{ message: string; processed: number; totalRevenue: number; totalExpenses: number; totalProfit: number }>('/api/finance/jobs/run-rollup', {});
  },
};

export const invoicesApi = {
  // ==========================================================================
  // Invoices & Proforma Invoices
  // ==========================================================================
  async getInvoices(params: {
    type?: 'sales_invoice' | 'proforma';
    status?: string;
    partyId?: string;
    campaignId?: string;
    search?: string;
    startDate?: string;
    endDate?: string;
    page?: number;
    pageSize?: number;
  } = {}): Promise<import('./types').PaginatedInvoices> {
    const searchParams = new URLSearchParams();
    if (params.type) searchParams.set('type', params.type);
    if (params.status && params.status !== 'all') searchParams.set('status', params.status);
    if (params.partyId) searchParams.set('partyId', params.partyId);
    if (params.campaignId) searchParams.set('campaignId', params.campaignId);
    if (params.search) searchParams.set('search', params.search);
    if (params.startDate) searchParams.set('startDate', params.startDate);
    if (params.endDate) searchParams.set('endDate', params.endDate);
    if (params.page) searchParams.set('page', String(params.page));
    if (params.pageSize) searchParams.set('pageSize', String(params.pageSize));

    const qs = searchParams.toString();
    return api.get<import('./types').PaginatedInvoices>(`/api/finance/invoices${qs ? `?${qs}` : ''}`);
  },

  async getInvoiceById(id: string): Promise<{ success: boolean; invoice: import('./types').Invoice; data: import('./types').Invoice }> {
    return api.get<{ success: boolean; invoice: import('./types').Invoice; data: import('./types').Invoice }>(`/api/finance/invoices/${id}`);
  },

  async createInvoice(data: import('./types').CreateInvoicePayload): Promise<{ success: boolean; message: string; invoice: import('./types').Invoice }> {
    return api.post<{ success: boolean; message: string; invoice: import('./types').Invoice }>('/api/finance/invoices', data);
  },

  async updateInvoice(id: string, data: import('./types').UpdateInvoicePayload): Promise<{ success: boolean; message: string; invoice: import('./types').Invoice }> {
    return api.patch<{ success: boolean; message: string; invoice: import('./types').Invoice }>(`/api/finance/invoices/${id}`, data);
  },

  async deleteInvoice(id: string): Promise<{ success: boolean; message: string }> {
    return api.delete<{ success: boolean; message: string }>(`/api/finance/invoices/${id}`);
  },

  async duplicateInvoice(id: string): Promise<{ success: boolean; message: string; invoice: import('./types').Invoice }> {
    return api.post<{ success: boolean; message: string; invoice: import('./types').Invoice }>(`/api/finance/invoices/${id}/duplicate`, {});
  },

  async recordPayment(id: string, data: {
    amount: number;
    receivedAt: string;
    method: string;
    transactionId?: string;
    notes?: string;
    attachments?: string[];
  }): Promise<{ success: boolean; message: string; data: { invoice: import('./types').Invoice; payment: any } }> {
    return api.post<{ success: boolean; message: string; data: { invoice: import('./types').Invoice; payment: any } }>(`/api/finance/invoices/${id}/payments`, data);
  },

  async getRecentPartyPrices(partyId: string, itemName?: string): Promise<{ success: boolean; prices: import('./types').RecentPricePoint[]; data: import('./types').RecentPricePoint[] }> {
    const qs = itemName ? `?item=${encodeURIComponent(itemName)}` : '';
    return api.get<{ success: boolean; prices: import('./types').RecentPricePoint[]; data: import('./types').RecentPricePoint[] }>(`/api/finance/parties/${partyId}/recent-prices${qs}`);
  },

  async convertToSalesInvoice(id: string): Promise<{ success: boolean; message: string; invoice: import('./types').Invoice }> {
    return api.post<{ success: boolean; message: string; invoice: import('./types').Invoice }>(`/api/finance/invoices/${id}/convert`, {});
  },

  async getPublicInvoice(token: string): Promise<{
    success: boolean;
    invoice: import('./types').Invoice;
    data: import('./types').Invoice;
    /** Sent with the invoice because the shared page has no login. */
    companySignature?: import('@/shared/document-signature').CompanySignature;
    /** Default office address (Settings → Company settings). */
    companyAddressLines?: string[];
  }> {
    return api.get(`/api/finance/invoices/public/${token}`);
  },

  getPdfDownloadUrl(id: string): string {
    return `/api/finance/invoices/${id}/pdf`;
  },

  getPublicPdfDownloadUrl(token: string): string {
    return `/api/finance/invoices/public/${token}/pdf`;
  },
};

export const bankAccountsApi = {
  async getBankAccounts(): Promise<{ success: boolean; data: import('./types').BankAccount[] }> {
    return api.get<{ success: boolean; data: import('./types').BankAccount[] }>('/api/finance/bank-accounts');
  },

  async createBankAccount(data: import('./types').CreateBankAccountPayload): Promise<{ success: boolean; data: import('./types').BankAccount }> {
    return api.post<{ success: boolean; data: import('./types').BankAccount }>('/api/finance/bank-accounts', data);
  },

  async updateBankAccount(id: string, data: Partial<import('./types').CreateBankAccountPayload>): Promise<{ success: boolean; data: import('./types').BankAccount }> {
    return api.patch<{ success: boolean; data: import('./types').BankAccount }>(`/api/finance/bank-accounts/${id}`, data);
  },

  async setDefault(id: string): Promise<{ success: boolean; data: import('./types').BankAccount }> {
    return api.patch<{ success: boolean; data: import('./types').BankAccount }>(`/api/finance/bank-accounts/${id}/default`, {});
  },

  async deleteBankAccount(id: string): Promise<{ success: boolean; message: string }> {
    return api.delete<{ success: boolean; message: string }>(`/api/finance/bank-accounts/${id}`);
  },
};

/** A billing party (client) created by Finance — same fields as a vendor. */
export interface FinanceParty {
  _id: string;
  name: string;
  clientType: string;
  gstNumber?: string;
  panNumber?: string;
  state?: string;
  citiesServed?: string[];
  paymentTerms?: string;
  /** Registered (GST) address. */
  permanentAddress?: string;
  billingSameAsPermanent?: boolean;
  /** Where invoices are billed (equals permanentAddress when billingSameAsPermanent). */
  billingAddress?: string;
  primaryContact?: { name?: string; email?: string; phone?: string };
  status?: string;
}

/** A CRM lead as the invoice form sees it (billing fields only). */
export interface PartyLeadOption {
  id: string;
  companyName: string;
  contactPerson?: string;
  mobile?: string;
  email?: string;
  companyAddress?: string;
  city?: string;
  state?: string;
  gstNumber?: string;
  panNumber?: string;
  clientType?: string;
  /** "Net 30", "Net 45" or custom text — sets the invoice's due date. */
  paymentTerms?: string;
}

export const partiesApi = {
  /** Saved parties + CRM leads matching the typed text (30 of each at most). */
  async options(search?: string): Promise<{ success: boolean; data: { parties: FinanceParty[]; leads: PartyLeadOption[] } }> {
    const q = search ? `?search=${encodeURIComponent(search)}` : '';
    return api.get(`/api/finance/parties/options${q}`);
  },

  async list(search?: string): Promise<{ success: boolean; data: FinanceParty[] }> {
    const q = search ? `?search=${encodeURIComponent(search)}` : '';
    return api.get<{ success: boolean; data: FinanceParty[] }>(`/api/finance/parties${q}`);
  },

  async create(data: Record<string, unknown>): Promise<{ success: boolean; message: string; data: FinanceParty }> {
    return api.post<{ success: boolean; message: string; data: FinanceParty }>('/api/finance/parties', data);
  },

  /** Uploads in batches of 10 (the server's per-request limit). */
  async uploadDocuments(id: string, files: Array<{ file: File; type: string }>) {
    for (let i = 0; i < files.length; i += 10) {
      const form = new FormData();
      for (const { file, type } of files.slice(i, i + 10)) {
        form.append('files', file);
        form.append('types', type);
      }
      await api.post(`/api/finance/parties/${id}/documents`, form);
    }
  },
};

export type ProfitOverviewRange = 'today' | 'month' | 'quarter' | 'all';

export type ProfitSourceKey = 'receivedIn' | 'purchasePaid' | 'expensesSpent' | 'salariesPaid';

/** money = paise; category = expense category key. */
export interface ProfitOverviewColumn {
  key: string;
  label: string;
  type: 'text' | 'date' | 'money' | 'category';
}

export type ProfitOverviewRow = { id: string } & Record<string, string | number | null>;

export interface ProfitOverviewSource {
  /** paise */
  total: number;
  count: number;
  columns: ProfitOverviewColumn[];
  /** The latest rows (dashboard) or every row (export). */
  rows: ProfitOverviewRow[];
}

export interface ProfitOverview {
  range: ProfitOverviewRange;
  from: string | null;
  to: string;
  /** Sales Invoices → Received In */
  receivedIn: ProfitOverviewSource;
  /** Purchase Invoices → Disbursed / Paid */
  purchasePaid: ProfitOverviewSource;
  /** Payments → Expenses → Total Spent */
  expensesSpent: ProfitOverviewSource;
  /** Payroll slips marked Paid */
  salariesPaid: ProfitOverviewSource;
  totalExpense: number;
  totalRevenue: number;
  netProfit: number;
  /** % of Received In */
  averageMargin: number;
}

export type InvoicePayState = 'paid' | 'partly_paid' | 'not_paid' | 'overdue';

/* ------------------------------------------------ Reports → Tax (GST returns) */

/** One row per invoice per tax rate. Amounts in rupees (2 decimals). */
export interface GstRow {
  invoiceId: string;
  invoiceNumber: string;
  /** Purchase only: the vendor's own bill number. */
  originalInvoiceNumber?: string;
  /** YYYY-MM-DD */
  invoiceDate: string;
  gstin: string;
  name: string;
  stateCode: string;
  stateName: string;
  invoiceValue: number;
  /** False on an invoice's extra-rate rows. */
  firstOfInvoice: boolean;
  rate: number;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  cess: number;
  totalTax: number;
}

export interface GstTotals {
  invoiceValue: number;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  cess: number;
  totalTax: number;
}

export interface B2csRow {
  type: 'OE';
  stateCode: string;
  stateName: string;
  rate: number;
  taxable: number;
  cess: number;
}

export interface SalesGstReport {
  range: { from: string; to: string };
  gstr1: { rows: GstRow[]; totals: GstTotals };
  b2b: {
    rows: GstRow[];
    summary: { recipients: number; invoices: number; invoiceValue: number; taxable: number; cess: number };
  };
  b2cs: { rows: B2csRow[]; summary: { taxable: number; cess: number } };
}

export interface PurchaseGstReport {
  range: { from: string; to: string };
  gstr2: { rows: GstRow[]; totals: GstTotals };
}

/* ------------------------------------------------------ Reports → Ledger */

export type LedgerVchType =
  | 'Sales Invoice'
  | 'Proforma Invoice'
  | 'Purchase Order'
  | 'Purchase Invoice'
  | 'Receipt'
  | 'TDS'
  | 'Payment';

/** One voucher in a party's account. Rupees. */
export interface LedgerEntry {
  id: string;
  /** YYYY-MM-DD */
  date: string;
  particulars: string;
  vchType: LedgerVchType;
  vchNo: string;
  debit: number;
  credit: number;
  /** False for Proforma Invoices and Purchase Orders: listed, not in the balance. */
  counted: boolean;
  href?: string;
}

/** A client or vendor with its totals. balance = debit − credit (> 0 Dr: they owe us; < 0 Cr: we owe them). */
export interface LedgerParty {
  key: string;
  kind: 'client' | 'vendor';
  name: string;
  gstin: string;
  debit: number;
  credit: number;
  balance: number;
  vouchers: number;
  lastDate: string;
}

export interface LedgerRange {
  from?: string;
  to?: string;
}

export interface LedgerPartiesResponse {
  range: LedgerRange;
  parties: LedgerParty[];
  totals: { debit: number; credit: number };
}

export interface LedgerStatement {
  party: LedgerParty;
  range: LedgerRange;
  opening: number;
  entries: LedgerEntry[];
  totals: { debit: number; credit: number };
  closing: number;
  /** Our company, for the statement header (PDF / Excel). */
  company: { name: string; addressLines: string[]; phone: string; email: string; gstin: string };
  /** The party's address / contact, for the statement header. */
  details: { address: string; phone: string; email: string };
}

const rangeQuery = (r: LedgerRange) => {
  const q = new URLSearchParams();
  if (r.from) q.set('from', r.from);
  if (r.to) q.set('to', r.to);
  const s = q.toString();
  return s ? `?${s}` : '';
};

export const reportsApi = {
  /** Every client and vendor with debit / credit / balance (all time when no range). */
  async ledgerParties(range: LedgerRange = {}): Promise<LedgerPartiesResponse> {
    return api.get<LedgerPartiesResponse>(`/api/finance/reports/ledger${rangeQuery(range)}`);
  },
  /** One party's account: opening balance, vouchers, closing balance. */
  async ledgerStatement(key: string, range: LedgerRange = {}): Promise<LedgerStatement> {
    return api.get<LedgerStatement>(`/api/finance/reports/ledger/${encodeURIComponent(key)}${rangeQuery(range)}`);
  },
  /** GSTR-1, B2B and B2CS — sales invoices (not proformas, not cancelled) dated from..to (inclusive). */
  async gstSales(from: string, to: string): Promise<SalesGstReport> {
    return api.get<SalesGstReport>(`/api/finance/reports/gst/sales?from=${from}&to=${to}`);
  },
  /** GSTR-2 — purchase invoices dated from..to (inclusive). */
  async gstPurchase(from: string, to: string): Promise<PurchaseGstReport> {
    return api.get<PurchaseGstReport>(`/api/finance/reports/gst/purchase?from=${from}&to=${to}`);
  },
};

/** Sales Revenue Dashboard data. All amounts in paise. */
export interface SalesOverview {
  range: ProfitOverviewRange;
  from: string | null;
  to: string;
  invoiceCount: number;
  /** Σ sales invoice totals (cancelled left out) */
  billed: number;
  /** Σ amount received on sales invoices */
  received: number;
  /** Σ unpaid balance */
  toCollect: number;
  /** unpaid balance past the due date */
  overdue: number;
  overdueCount: number;
  collectedPercent: number;
  byState: Array<{ key: InvoicePayState; label: string; count: number; billed: number; toCollect: number }>;
  bySalesperson: Array<{ id: string; name: string; invoices: number; billed: number; received: number; toCollect: number }>;
  topClients: Array<{ name: string; invoices: number; billed: number; received: number; toCollect: number }>;
  /** Last 12 months: billed by invoice date, received by payment date. */
  monthly: Array<{ month: string; label: string; billed: number; received: number }>;
  byMethod: Array<{ method: string; label: string; count: number; amount: number }>;
}
