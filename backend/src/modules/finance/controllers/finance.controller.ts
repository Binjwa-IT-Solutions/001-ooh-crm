import { Request, Response } from 'express';
import { Types } from 'mongoose';
import { paymentInService } from '../services/paymentIn.service.js';
import { paymentOutService } from '../services/paymentOut.service.js';
import { campaignFinanceService } from '../services/campaignFinance.service.js';
import { profitOverviewService, type ProfitOverviewRange } from '../services/profitOverview.service.js';
import { salesOverviewService } from '../services/salesOverview.service.js';
import { profitCalculationJob } from '../../../jobs/profitCalculation.job.js';
import {
  createPaymentInSchema,
  updatePaymentInSchema,
  listPaymentsInQuerySchema,
  createPaymentOutSchema,
  createPartyPaymentInSchema,
  tdsPreviewSchema,
  vendorTdsPreviewSchema,
  createPartyPaymentOutSchema,
  updatePaymentOutSchema,
  listPaymentsOutQuerySchema,
  profitLeaderboardQuerySchema,
  lowMarginQuerySchema,
  revenueByAgentQuerySchema,
  profitTrendsQuerySchema,
  expenseBreakdownQuerySchema,
} from '../validators/finance.validator.js';
import { UnauthorizedError, ValidationError } from '../../../core/errors/index.js';
import { gstReportsService, type GstRange } from '../services/gstReports.service.js';
import { ledgerService, type LedgerRange } from '../services/ledger.service.js';
import {
  TDS_SECTIONS,
  partyTaxInfo,
  previewTds,
  previewVendorTds,
  tdsPayableReport,
  tdsReport,
  vendorTaxInfo,
} from '../services/tds.service.js';
import {
  clientOutstanding,
  listClientParties,
  listVendorParties,
  vendorOutstanding,
} from '../services/allocation.service.js';

/** Optional ?from=&to= (YYYY-MM-DD, inclusive); both left out = all time. */
function ledgerRange(query: Request['query']): LedgerRange {
  const from = query.from ? String(query.from) : '';
  const to = query.to ? String(query.to) : '';
  if ((from && !ISO_DAY.test(from)) || (to && !ISO_DAY.test(to))) {
    throw new ValidationError('Give dates as YYYY-MM-DD');
  }
  if (from && to && from > to) throw new ValidationError('The "from" date is after the "to" date');
  return { ...(from ? { from } : {}), ...(to ? { to } : {}) };
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** ?from=YYYY-MM-DD&to=YYYY-MM-DD (inclusive) for Reports → Tax. */
function gstRange(query: Request['query']): GstRange {
  const from = String(query.from ?? '');
  const to = String(query.to ?? '');
  if (!ISO_DAY.test(from) || !ISO_DAY.test(to) || isNaN(Date.parse(from)) || isNaN(Date.parse(to))) {
    throw new ValidationError('Give the period as from=YYYY-MM-DD and to=YYYY-MM-DD');
  }
  if (from > to) throw new ValidationError('The "from" date is after the "to" date');
  return { from, to };
}

function overviewRange(raw: unknown): ProfitOverviewRange {
  const v = String(raw || 'all');
  return (['today', 'month', 'quarter', 'all'] as const).includes(v as ProfitOverviewRange) ? (v as ProfitOverviewRange) : 'all';
}

export class FinanceController {
  // ==========================================================================
  // F1: PaymentIn (Client Payments)
  // ==========================================================================

  static async createPaymentIn(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    const input = createPaymentInSchema.parse(req.body);
    const result = await paymentInService.createPaymentIn(input, req.ctx);
    res.status(201).json({ message: 'Client payment recorded', payment: result });
  }

  /** A payment from a client, spread over its sales invoices oldest first. */
  static async createPartyPaymentIn(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    const input = createPartyPaymentInSchema.parse(req.body);
    const result = await paymentInService.createPartyPaymentIn(input, req.ctx);
    res.status(201).json({ message: 'Client payment recorded', payment: result });
  }

  /** Clients for the Record Client Payment picker, with what each owes. */
  static async listClientParties(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    res.status(200).json({ parties: await listClientParties(req.query.search ? String(req.query.search) : undefined) });
  }

  /** ?key=c:… — a client's open invoices (oldest first) and advance. */
  static async getClientOutstanding(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    const key = String(req.query.key ?? '');
    if (!key) throw new ValidationError('Select the client');
    // Client type / PAN and the TDS % it suggests ride along for the Record Payment form.
    const [outstanding, tax] = await Promise.all([clientOutstanding(key), partyTaxInfo(key)]);
    res.status(200).json({ ...outstanding, ...tax });
  }

  /** Record Payment → TDS: TDS, taxable base and settled amount for a bank amount and TDS %. */
  static async previewTds(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    const input = tdsPreviewSchema.parse(req.body);
    const r = await previewTds({
      partyKey: input.partyKey,
      amount: input.amount,
      receivedAt: input.receivedAt ?? new Date(),
      tdsRate: input.tdsRate,
      tdsAmount: input.tdsAmount ?? null,
      paymentId: input.paymentId,
    });
    res.status(200).json({ tdsAmount: r.tdsAmount, base: r.base, settled: r.settled, advance: r.advance, parts: r.parts });
  }

  /** Vendor payment → TDS deducted by us: TDS, taxable base and settled amount. */
  static async previewVendorTds(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    const input = vendorTdsPreviewSchema.parse(req.body);
    const r = await previewVendorTds({
      vendorId: input.vendorId,
      amount: input.amount,
      paidAt: input.paidAt ?? new Date(),
      tdsRate: input.tdsRate,
      tdsAmount: input.tdsAmount ?? null,
      paymentId: input.paymentId,
    });
    res.status(200).json({ tdsAmount: r.tdsAmount, base: r.base, settled: r.settled, advance: r.advance });
  }

  /** Reports → TDS Payable: TDS we deducted on vendor payments. */
  static async getTdsPayableReport(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    res.status(200).json(await tdsPayableReport(gstRange(req.query)));
  }

  /** Tick / untick "deposited with the government" on a vendor payment's TDS. */
  static async setTdsDeposited(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    const deposited = req.body?.deposited === true;
    const challanNo = typeof req.body?.challanNo === 'string' ? req.body.challanNo : '';
    const rawDate = req.body?.depositedAt;
    const depositedAt = rawDate && !Number.isNaN(Date.parse(String(rawDate))) ? new Date(String(rawDate)) : null;
    const payment = await paymentOutService.setTdsDeposited(String(req.params.id), deposited, req.ctx, {
      challanNo,
      depositedAt,
    });
    res.status(200).json({ message: deposited ? 'Marked as deposited' : 'Deposit mark removed', payment });
  }

  /** Reports → TDS: TDS deducted by clients, with the 26AS match state. */
  static async getTdsReport(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    res.status(200).json(await tdsReport(gstRange(req.query)));
  }

  /** Tick / untick "seen in 26AS" on a payment's TDS. */
  static async setTdsMatched(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    const matched = req.body?.matched === true;
    const payment = await paymentInService.setTdsMatched(String(req.params.id), matched, req.ctx);
    res.status(200).json({ message: matched ? 'Marked as matched with 26AS' : 'Match removed', payment });
  }

  static async listPaymentsIn(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    const query = listPaymentsInQuerySchema.parse(req.query);
    const result = await paymentInService.listPaymentsIn(query, req.ctx);
    res.status(200).json(result);
  }

  static async getPaymentInById(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    const id = req.params.id as string;
    const result = await paymentInService.getPaymentInById(id, req.ctx);
    res.status(200).json({ payment: result });
  }

  static async updatePaymentIn(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    const id = req.params.id as string;
    const input = updatePaymentInSchema.parse(req.body);
    const result = await paymentInService.updatePaymentIn(id, input, req.ctx);
    res.status(200).json({ message: 'Payment updated', payment: result });
  }

  static async deletePaymentIn(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    const id = req.params.id as string;
    const result = await paymentInService.deletePaymentIn(id, req.ctx);
    res.status(200).json(result);
  }

  static async reconcilePaymentIn(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    const id = req.params.id as string;
    const result = await paymentInService.reconcilePaymentIn(id, req.ctx);
    res.status(200).json({ message: 'Payment reconciled', payment: result });
  }

  // ==========================================================================
  // F2: PaymentOut (Vendor Payments)
  // ==========================================================================

  static async createPaymentOut(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    const input = createPaymentOutSchema.parse(req.body);
    const result = await paymentOutService.createPaymentOut(input, req.ctx);
    res.status(201).json({ message: 'Vendor payment recorded', payment: result });
  }

  /** A payment to a vendor, spread over its purchase invoices oldest first. */
  static async createPartyPaymentOut(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    const input = createPartyPaymentOutSchema.parse(req.body);
    const result = await paymentOutService.createPartyPaymentOut(input, req.ctx);
    res.status(201).json({ message: 'Vendor payment recorded', payment: result });
  }

  /** Vendors for the Record Vendor Payment picker, with what we owe each. */
  static async listVendorParties(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    res.status(200).json({ parties: await listVendorParties(req.query.search ? String(req.query.search) : undefined) });
  }

  /** ?vendorId= — a vendor's open purchase invoices (oldest first) and our advance. */
  static async getVendorOutstanding(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    const vendorId = String(req.query.vendorId ?? '');
    if (!Types.ObjectId.isValid(vendorId)) throw new ValidationError('Select the vendor');
    res.status(200).json({ ...(await vendorOutstanding(vendorId)), ...(await vendorTaxInfo(vendorId)), tdsSections: TDS_SECTIONS });
  }

  static async listPaymentsOut(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    const query = listPaymentsOutQuerySchema.parse(req.query);
    const result = await paymentOutService.listPaymentsOut(query, req.ctx);
    res.status(200).json(result);
  }

  static async getPaymentOutById(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    const id = req.params.id as string;
    const result = await paymentOutService.getPaymentOutById(id, req.ctx);
    res.status(200).json({ payment: result });
  }

  static async updatePaymentOut(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    const id = req.params.id as string;
    const input = updatePaymentOutSchema.parse(req.body);
    const result = await paymentOutService.updatePaymentOut(id, input, req.ctx);
    res.status(200).json({ message: 'Payment updated', payment: result });
  }

  static async deletePaymentOut(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    const id = req.params.id as string;
    const result = await paymentOutService.deletePaymentOut(id, req.ctx);
    res.status(200).json(result);
  }

  static async reconcilePaymentOut(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    const id = req.params.id as string;
    const result = await paymentOutService.reconcilePaymentOut(id, req.ctx);
    res.status(200).json({ message: 'Payment reconciled', payment: result });
  }

  // ==========================================================================
  // F3 / F4 / F5: Reports, Analytics & Dashboards
  // ==========================================================================

  static async getCampaignFinance(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    const campaignId = req.params.campaignId as string;
    if (!campaignId || !Types.ObjectId.isValid(campaignId)) {
      throw new ValidationError('Invalid campaign ID');
    }
    const result = await campaignFinanceService.getCampaignFinance(campaignId);
    res.status(200).json({ finance: result });
  }

  static async getProfitLeaderboard(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    const query = profitLeaderboardQuerySchema.parse(req.query);
    const result = await campaignFinanceService.getProfitLeaderboard(query.limit, query.sortBy);
    res.status(200).json({ leaderboard: result });
  }

  static async getLowMarginCampaigns(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    const query = lowMarginQuerySchema.parse(req.query);
    const result = await campaignFinanceService.getLowMarginCampaigns(query.threshold);
    res.status(200).json({ lowMarginCampaigns: result });
  }

  static async getRevenueByAgent(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    const query = revenueByAgentQuerySchema.parse(req.query);
    const result = await campaignFinanceService.getRevenueByAgent(query.fromDate, query.toDate);
    res.status(200).json({ revenueByAgent: result });
  }

  static async getSummary(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    const result = await campaignFinanceService.getSummary(req.ctx);
    res.status(200).json(result);
  }

  /** Profit & Financial Dashboard cards: Received In, Purchase-Invoice payouts, Expenses, Salaries. */
  static async getProfitOverview(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    const result = await profitOverviewService.get(overviewRange(req.query.range));
    res.status(200).json(result);
  }

  /** Sales Revenue Dashboard: billed / received / to collect from Sales Invoices. */
  static async getSalesOverview(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    const result = await salesOverviewService.get(overviewRange(req.query.range));
    res.status(200).json(result);
  }

  /** Reports → Tax → Sales: GSTR-1, B2B and B2CS for the period. */
  static async getGstSalesReport(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    res.status(200).json(await gstReportsService.sales(gstRange(req.query)));
  }

  /** Reports → Tax → Purchase: GSTR-2 for the period. */
  static async getGstPurchaseReport(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    res.status(200).json(await gstReportsService.purchase(gstRange(req.query)));
  }

  /** Reports → Ledger: every client and vendor with debit / credit / balance. */
  static async getLedgerParties(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    res.status(200).json(await ledgerService.parties(ledgerRange(req.query)));
  }

  /** Reports → Ledger → one party: opening balance, vouchers, closing balance. */
  static async getLedgerStatement(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    res.status(200).json(await ledgerService.statement(String(req.params.key), ledgerRange(req.query)));
  }

  /** Every row behind one dashboard card source, for its Export button. */
  static async exportProfitOverviewSource(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    const result = await profitOverviewService.exportSource(overviewRange(req.query.range), String(req.query.source || ''), {
      fromDate: req.query.fromDate ? String(req.query.fromDate) : undefined,
      toDate: req.query.toDate ? String(req.query.toDate) : undefined,
    });
    res.status(200).json(result);
  }

  static async getProfitTrends(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    const query = profitTrendsQuerySchema.parse(req.query);
    const result = await campaignFinanceService.getProfitTrends(query.campaignId, query.days);
    res.status(200).json({ trends: result });
  }

  static async getExpenseBreakdown(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    const query = expenseBreakdownQuerySchema.parse(req.query);
    const result = await campaignFinanceService.getExpenseBreakdown(query.campaignId);
    res.status(200).json(result);
  }

  static async runRollupJob(req: Request, res: Response) {
    if (!req.ctx) throw new UnauthorizedError();
    const result = await profitCalculationJob();
    res.status(200).json({ message: 'Rollup calculation completed', ...result });
  }
}
