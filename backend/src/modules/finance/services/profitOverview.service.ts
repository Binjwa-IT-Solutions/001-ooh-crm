import { Types } from 'mongoose';
import { Invoice } from '../models/invoice.model.js';
import { PaymentOut } from '../models/paymentOut.model.js';
import { Expense } from '../models/expense.model.js';
import { PurchaseOrder } from '../../purchase-orders/purchase-order.model.js';
import { Payroll } from '../../payroll/payroll.model.js';
import { ValidationError } from '../../../core/errors/index.js';

/**
 * Company-level money summary for the Profit & Financial Dashboard cards.
 * Each figure is computed exactly like the page it comes from, so the numbers agree:
 *
 *  - Received In       = Σ amountReceived on Sales Invoices          (Invoices → Sales Invoices)
 *  - Disbursed / Paid  = Σ vendor payments on Purchase Invoices      (Invoices → Purchase Invoices)
 *  - Total Spent       = Σ amount of company expenses                (Payments → Expenses)
 *  - Paid Salaries     = Σ net payable of payroll slips marked Paid  (Payroll)
 *
 *  Total Expense = Total Spent + Paid Salaries
 *  Net Profit    = Received In − (Disbursed / Paid + Total Spent)
 *  Average Margin = Net Profit ÷ Received In × 100
 *
 * All amounts are paise. The period filters by the document's own date: invoice date,
 * purchase-invoice date, expense paid-on date and salary paid date.
 *
 * Each source also returns a table (columns + rows): the latest few rows for the
 * dashboard, or every row for the CSV export.
 */

export type ProfitOverviewRange = 'today' | 'month' | 'quarter' | 'all';
export const PROFIT_SOURCES = ['receivedIn', 'purchasePaid', 'expensesSpent', 'salariesPaid'] as const;
export type ProfitSourceKey = (typeof PROFIT_SOURCES)[number];

/** money = paise; category = expense category key (the client shows its label). */
export type OverviewColumnType = 'text' | 'date' | 'money' | 'category';

export interface OverviewColumn {
  key: string;
  label: string;
  type: OverviewColumnType;
}

export type OverviewRow = { id: string } & Record<string, string | number | null>;

export interface OverviewSource {
  total: number;
  count: number;
  columns: OverviewColumn[];
  rows: OverviewRow[];
}

export interface ProfitOverviewDto {
  range: ProfitOverviewRange;
  from: string | null;
  to: string;
  receivedIn: OverviewSource;
  purchasePaid: OverviewSource;
  expensesSpent: OverviewSource;
  salariesPaid: OverviewSource;
  totalExpense: number;
  totalRevenue: number;
  netProfit: number;
  averageMargin: number;
}

/** Rows shown on the dashboard per source; the export gets up to EXPORT_MAX. */
const PREVIEW_ROWS = 5;
const EXPORT_MAX = 5000;
const IST_OFFSET_MS = 330 * 60 * 1000;

const COLUMNS: Record<ProfitSourceKey, OverviewColumn[]> = {
  receivedIn: [
    { key: 'number', label: 'Invoice No.', type: 'text' },
    { key: 'party', label: 'Client', type: 'text' },
    { key: 'date', label: 'Invoice Date', type: 'date' },
    { key: 'status', label: 'Status', type: 'text' },
    { key: 'billed', label: 'Invoice Total', type: 'money' },
    { key: 'received', label: 'Received', type: 'money' },
    { key: 'balance', label: 'Balance', type: 'money' },
  ],
  purchasePaid: [
    { key: 'number', label: 'Purchase Invoice No.', type: 'text' },
    { key: 'vendor', label: 'Vendor', type: 'text' },
    { key: 'date', label: 'Invoice Date', type: 'date' },
    { key: 'lastPaid', label: 'Last Paid On', type: 'date' },
    { key: 'billed', label: 'Invoice Total', type: 'money' },
    { key: 'paid', label: 'Paid', type: 'money' },
    { key: 'balance', label: 'Balance', type: 'money' },
  ],
  expensesSpent: [
    { key: 'title', label: 'Expense', type: 'text' },
    { key: 'category', label: 'Category', type: 'category' },
    { key: 'paidTo', label: 'Paid To', type: 'text' },
    { key: 'billNumber', label: 'Bill No.', type: 'text' },
    { key: 'date', label: 'Paid On', type: 'date' },
    { key: 'method', label: 'Method', type: 'text' },
    { key: 'amount', label: 'Amount', type: 'money' },
  ],
  salariesPaid: [
    { key: 'employee', label: 'Employee', type: 'text' },
    { key: 'code', label: 'Emp. Code', type: 'text' },
    { key: 'month', label: 'Salary Month', type: 'text' },
    { key: 'date', label: 'Paid On', type: 'date' },
    { key: 'method', label: 'Method', type: 'text' },
    { key: 'gross', label: 'Gross', type: 'money' },
    { key: 'deductions', label: 'Deductions', type: 'money' },
    { key: 'net', label: 'Net Paid', type: 'money' },
  ],
};

/** Start of the period: today = midnight IST; month / quarter = last 30 / 90 days; all = none. */
export function rangeStart(range: ProfitOverviewRange, now: Date): Date | null {
  if (range === 'all') return null;
  if (range === 'today') {
    const ist = new Date(now.getTime() + IST_OFFSET_MS);
    ist.setUTCHours(0, 0, 0, 0);
    return new Date(ist.getTime() - IST_OFFSET_MS);
  }
  const days = range === 'quarter' ? 90 : 30;
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
}

const iso = (d?: Date | null) => (d ? new Date(d).toISOString() : null);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const UPPER = new Set(['upi', 'neft', 'rtgs', 'imps']);
/** "bank_transfer" → "Bank Transfer", "upi" → "UPI". */
const pretty = (v?: string | null) =>
  (v || '')
    .split(/[_\s]+/)
    .filter(Boolean)
    .map((w) => (UPPER.has(w.toLowerCase()) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');

async function salesReceived(from: Date | null, to: Date, limit: number): Promise<OverviewSource> {
  const filter: Record<string, unknown> = { isDeleted: false, type: 'sales_invoice' };
  filter.invoiceDate = from ? { $gte: from, $lte: to } : { $lte: to };
  const withMoney = { ...filter, amountReceived: { $gt: 0 } };
  // Same total as the Sales Invoices tab ("Received In"), restricted to the period.
  const [sum, count, docs] = await Promise.all([
    Invoice.aggregate<{ total: number }>([
      { $match: filter },
      { $group: { _id: null, total: { $sum: '$amountReceived' } } },
    ]),
    Invoice.countDocuments(withMoney),
    Invoice.find(withMoney)
      .sort({ invoiceDate: -1, createdAt: -1 })
      .limit(limit)
      .select('invoiceNumber partyName invoiceDate status amountReceived totalAmount balanceAmount')
      .lean(),
  ]);
  return {
    total: sum[0]?.total ?? 0,
    count,
    columns: COLUMNS.receivedIn,
    rows: docs.map((i) => ({
      id: String(i._id),
      number: i.invoiceNumber,
      party: i.partyName || '',
      date: iso(i.invoiceDate),
      status: i.status || '',
      billed: i.totalAmount || 0,
      received: i.amountReceived || 0,
      balance: i.balanceAmount || 0,
    })),
  };
}

async function purchaseInvoicePaid(from: Date | null, to: Date, limit: number): Promise<OverviewSource> {
  // Purchase Invoices are POs with documentType purchase_invoice; their "paid" is the
  // vendor payments (PaymentOut, paise) linked by poId — as on the Purchase Invoices tab.
  const pis = await PurchaseOrder.find({ deletedAt: null, documentType: 'purchase_invoice' })
    .select('poNumber purchaseInvoiceNumber purchaseInvoiceDate convertedAt createdAt vendorName totalAmount')
    .lean();
  const dateOf = (p: (typeof pis)[number]) => new Date(p.purchaseInvoiceDate || p.convertedAt || p.createdAt || 0);
  const inRange = pis.filter((p) => {
    const d = dateOf(p);
    return d <= to && (!from || d >= from);
  });
  if (!inRange.length) return { total: 0, count: 0, columns: COLUMNS.purchasePaid, rows: [] };

  const sums = await PaymentOut.aggregate<{ _id: Types.ObjectId; paise: number; last: Date }>([
    { $match: { poId: { $in: inRange.map((p) => p._id) }, deletedAt: null } },
    { $group: { _id: '$poId', paise: { $sum: '$amount' }, last: { $max: '$paidAt' } } },
  ]);
  const byId = new Map(sums.map((s) => [String(s._id), s]));
  const paid = inRange
    .map((p) => ({ p, s: byId.get(String(p._id)) }))
    .filter((x) => (x.s?.paise ?? 0) > 0)
    .sort((a, b) => new Date(b.s!.last).getTime() - new Date(a.s!.last).getTime());

  return {
    total: paid.reduce((acc, x) => acc + (x.s?.paise ?? 0), 0),
    count: paid.length,
    columns: COLUMNS.purchasePaid,
    rows: paid.slice(0, limit).map(({ p, s }) => {
      // PO totals are rupees; the dashboard works in paise.
      const billed = Math.round((p.totalAmount || 0) * 100);
      const paise = s?.paise ?? 0;
      return {
        id: String(p._id),
        number: p.purchaseInvoiceNumber || p.poNumber,
        vendor: p.vendorName || '',
        date: iso(dateOf(p)),
        lastPaid: iso(s?.last),
        billed,
        paid: paise,
        balance: Math.max(0, billed - paise),
      };
    }),
  };
}

async function expensesSpent(from: Date | null, to: Date, limit: number): Promise<OverviewSource> {
  const filter: Record<string, unknown> = { deletedAt: null };
  filter.paidAt = from ? { $gte: from, $lte: to } : { $lte: to };
  const [sum, count, docs] = await Promise.all([
    Expense.aggregate<{ total: number }>([
      { $match: filter },
      { $group: { _id: null, total: { $sum: '$amount' } } },
    ]),
    Expense.countDocuments(filter),
    Expense.find(filter)
      .sort({ paidAt: -1, createdAt: -1 })
      .limit(limit)
      .select('title category paidTo billNumber paidAt method amount')
      .lean(),
  ]);
  return {
    total: sum[0]?.total ?? 0,
    count,
    columns: COLUMNS.expensesSpent,
    rows: docs.map((e) => ({
      id: String(e._id),
      title: e.title,
      category: e.category || '',
      paidTo: e.paidTo || '',
      billNumber: e.billNumber || '',
      date: iso(e.paidAt),
      method: pretty(e.method),
      amount: e.amount || 0,
    })),
  };
}

async function salariesPaid(from: Date | null, to: Date, limit: number): Promise<OverviewSource> {
  const filter: Record<string, unknown> = { deletedAt: null, status: 'Paid' };
  // Slips paid before paidAt was recorded fall back to their payment date.
  const dateRange = from ? { $gte: from, $lte: to } : { $lte: to };
  filter.$or = [
    { paidAt: dateRange },
    { paidAt: null, paymentDate: dateRange },
    ...(from ? [] : [{ paidAt: null, paymentDate: null }]),
  ];
  const [sum, count, docs] = await Promise.all([
    Payroll.aggregate<{ total: number }>([
      { $match: filter },
      { $group: { _id: null, total: { $sum: '$netPayable' } } },
    ]),
    Payroll.countDocuments(filter),
    Payroll.find(filter)
      .sort({ paidAt: -1, paymentDate: -1, createdAt: -1 })
      .limit(limit)
      .populate('employeeId', 'fullName employeeCode')
      .select('employeeId salaryMonth salaryYear grossSalary deductions netPayable paidAt paymentDate paymentMethod')
      .lean(),
  ]);
  return {
    total: sum[0]?.total ?? 0,
    count,
    columns: COLUMNS.salariesPaid,
    rows: docs.map((p) => {
      const emp = p.employeeId as unknown as { fullName?: string; employeeCode?: string } | null;
      return {
        id: String(p._id),
        employee: emp?.fullName || 'Employee',
        code: emp?.employeeCode || '',
        month: `${MONTHS[(p.salaryMonth || 1) - 1]} ${p.salaryYear}`,
        date: iso(p.paidAt || p.paymentDate),
        method: pretty(p.paymentMethod),
        gross: p.grossSalary || 0,
        deductions: p.deductions || 0,
        net: p.netPayable || 0,
      };
    }),
  };
}

const LOADERS: Record<ProfitSourceKey, (from: Date | null, to: Date, limit: number) => Promise<OverviewSource>> = {
  receivedIn: salesReceived,
  purchasePaid: purchaseInvoicePaid,
  expensesSpent: expensesSpent,
  salariesPaid: salariesPaid,
};

export const profitOverviewService = {
  async get(range: ProfitOverviewRange): Promise<ProfitOverviewDto> {
    const to = new Date();
    const from = rangeStart(range, to);
    const [receivedIn, purchasePaid, expenses, salaries] = await Promise.all(
      PROFIT_SOURCES.map((k) => LOADERS[k](from, to, PREVIEW_ROWS)),
    );

    const totalRevenue = receivedIn.total;
    const totalExpense = expenses.total + salaries.total;
    const netProfit = receivedIn.total - (purchasePaid.total + expenses.total);
    const averageMargin = totalRevenue > 0 ? Math.round((netProfit / totalRevenue) * 10000) / 100 : 0;

    return {
      range,
      from: iso(from),
      to: to.toISOString(),
      receivedIn,
      purchasePaid,
      expensesSpent: expenses,
      salariesPaid: salaries,
      totalExpense,
      totalRevenue,
      netProfit,
      averageMargin,
    };
  },

  /**
   * Every row of one source (capped), for the Excel export. A custom window
   * (fromDate / toDate as YYYY-MM-DD, whole days in IST) overrides the preset range.
   */
  async exportSource(
    range: ProfitOverviewRange,
    source: string,
    custom?: { fromDate?: string; toDate?: string },
  ): Promise<OverviewSource & { from: string | null; to: string }> {
    if (!(PROFIT_SOURCES as readonly string[]).includes(source)) {
      throw new ValidationError(`Unknown source "${source}"`);
    }
    const ymd = /^\d{4}-\d{2}-\d{2}$/;
    let to = new Date();
    let from = rangeStart(range, to);
    if (custom?.fromDate || custom?.toDate) {
      if ((custom.fromDate && !ymd.test(custom.fromDate)) || (custom.toDate && !ymd.test(custom.toDate))) {
        throw new ValidationError('Dates must be YYYY-MM-DD');
      }
      from = custom.fromDate ? new Date(`${custom.fromDate}T00:00:00.000+05:30`) : null;
      if (custom.toDate) to = new Date(`${custom.toDate}T23:59:59.999+05:30`);
      if (from && from > to) throw new ValidationError('The start date is after the end date');
    }
    const data = await LOADERS[source as ProfitSourceKey](from, to, EXPORT_MAX);
    return { ...data, from: iso(from), to: to.toISOString() };
  },
};
