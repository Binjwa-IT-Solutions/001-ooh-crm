import { Invoice } from '../finance/models/invoice.model.js';
import { PurchaseOrder } from '../purchase-orders/purchase-order.model.js';
import { ValidationError } from '../../core/errors/index.js';

/**
 * Operations Manager dashboard → summary cards: total sales, total purchase and profit
 * for a period (whole company, billed amounts, as on the ledger).
 *
 *  Sales    = Σ Sales Invoices (not cancelled) dated in the period       — invoice date
 *  Purchase = Σ Purchase Invoices (not cancelled) dated in the period    — purchase-invoice date
 *  Profit   = Sales − Purchase
 *
 * Each figure comes with GST (the bill totals) and without GST (total − GST), so the card
 * can show either. All amounts are paise (purchase invoices are stored in rupees).
 */

export interface MoneyFigure {
  /** Bill totals, GST included. */
  withGst: number;
  /** GST in those totals. */
  gst: number;
  /** withGst − gst. */
  withoutGst: number;
  count: number;
}

export interface OpsSummary {
  /** YYYY-MM-DD, inclusive (India time). */
  from: string;
  to: string;
  sales: MoneyFigure;
  purchase: MoneyFigure;
  profit: { withGst: number; withoutGst: number };
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Start of `from` and end of `to`, India time. */
export function istBounds(from: string, to: string): { start: Date; end: Date } {
  if (!ISO_DAY.test(from) || !ISO_DAY.test(to)) throw new ValidationError('Give the period as from=YYYY-MM-DD and to=YYYY-MM-DD');
  const start = new Date(`${from}T00:00:00.000+05:30`);
  const end = new Date(`${to}T23:59:59.999+05:30`);
  if (isNaN(start.getTime()) || isNaN(end.getTime())) throw new ValidationError('Invalid date');
  if (start > end) throw new ValidationError('The "from" date is after the "to" date');
  return { start, end };
}

const figure = (rows: Array<{ total: number; gst: number }>): MoneyFigure => {
  const withGst = rows.reduce((s, r) => s + r.total, 0);
  const gst = rows.reduce((s, r) => s + r.gst, 0);
  return { withGst, gst, withoutGst: withGst - gst, count: rows.length };
};

/** Pure: the summary from invoices (paise) and purchase invoices (rupees). */
export function buildOpsSummary(
  from: string,
  to: string,
  invoices: Array<{ totalAmount?: number; taxAmount?: number }>,
  purchases: Array<{ totalAmount?: number; gstAmount?: number }>,
): OpsSummary {
  const sales = figure(invoices.map((i) => ({ total: Math.round(i.totalAmount || 0), gst: Math.round(i.taxAmount || 0) })));
  const purchase = figure(
    purchases.map((p) => ({ total: Math.round((p.totalAmount || 0) * 100), gst: Math.round((p.gstAmount || 0) * 100) })),
  );
  return {
    from,
    to,
    sales,
    purchase,
    profit: { withGst: sales.withGst - purchase.withGst, withoutGst: sales.withoutGst - purchase.withoutGst },
  };
}

export async function getOpsSummary(from: string, to: string): Promise<OpsSummary> {
  const { start, end } = istBounds(from, to);
  const [invoices, purchases] = await Promise.all([
    Invoice.find({
      type: 'sales_invoice',
      isDeleted: false,
      status: { $ne: 'Cancelled' },
      invoiceDate: { $gte: start, $lte: end },
    })
      .select('totalAmount taxAmount')
      .lean(),
    // A purchase invoice is dated by its bill date (older ones: when converted, else the PO date).
    PurchaseOrder.find({
      deletedAt: null,
      documentType: 'purchase_invoice',
      status: { $ne: 'Cancelled' },
      $or: [
        { purchaseInvoiceDate: { $gte: start, $lte: end } },
        { purchaseInvoiceDate: null, convertedAt: { $gte: start, $lte: end } },
        { purchaseInvoiceDate: null, convertedAt: null, poDate: { $gte: start, $lte: end } },
      ],
    } as Record<string, any>)
      .select('totalAmount gstAmount')
      .lean(),
  ]);
  return buildOpsSummary(from, to, invoices, purchases);
}
