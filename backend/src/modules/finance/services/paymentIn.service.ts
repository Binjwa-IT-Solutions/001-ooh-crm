import { Types } from 'mongoose';
import { PaymentIn, type IPaymentIn } from '../models/paymentIn.model.js';
import { campaignFinanceService } from './campaignFinance.service.js';
import Campaign from '../../campaigns/campaign.model.js';
import { Lead } from '../../leads/leads.model.js';
import { Employee } from '../../employees/employees.model.js';
import { NotFoundError, ValidationError, ForbiddenError } from '../../../core/errors/index.js';
import { toObjectId } from '../../../core/db/basePlugin.js';
import type { RequestContext } from '../../../core/context.js';
import { amountFromSearch, containsRegex, listTotals, reconciledFilter } from './listQuery.js';
import { Invoice } from '../models/invoice.model.js';
import { clientOutstanding, reallocateClient, resyncClientPayment } from './allocation.service.js';
import { TDS_NEEDS_BILL_MSG, previewTds } from './tds.service.js';
import type {
  CreatePaymentInInput,
  CreatePartyPaymentInInput,
  UpdatePaymentInInput,
  ListPaymentsInQuery,
} from '../validators/finance.validator.js';

export interface PaymentInDto {
  id: string;
  _id: string;
  /** The sales invoice this payment was recorded against, if any. */
  invoiceId?: string | null;
  invoiceNumber?: string;
  /** Ledger key of the client, for a payment spread over the party's invoices. */
  partyKey?: string | null;
  /** Invoices this payment pays, oldest first (paise). */
  allocations: Array<{ invoiceId: string; invoiceNumber: string; amount: number }>;
  /** Paise not used on any invoice yet (party advance). */
  advance: number;
  campaignId: string;
  campaignCode?: string;
  campaignName?: string;
  clientId?: string | null;
  clientName?: string;
  client?: {
    id: string;
    name: string;
  } | null;
  /** What reached the bank (paise). */
  amount: number;
  /** TDS the client deducted (paise), % and the taxable value it was worked on. */
  tdsAmount: number;
  tdsRate: number;
  tdsBase: number;
  /** Bills settled by this payment: amount + tdsAmount. */
  settled: number;
  tdsMatched: boolean;
  tdsMatchedAt?: string | null;
  receivedAt: string;
  method: string;
  transactionId?: string;
  notes?: string;
  recordedBy: {
    id: string;
    name: string;
    email: string;
  } | null;
  recordedAt: string;
  reconciled: boolean;
  reconciledAt?: string | null;
  reconciledBy?: {
    id: string;
    name: string;
  } | null;
  attachments: string[];
  createdAt: string;
  updatedAt: string;
}

export interface PaginatedPaymentsIn {
  payments: PaymentInDto[];
  total: number;
  count: number;
  totalAmount: number;
  /** Of every matching payment, how many are reconciled. */
  reconciledCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

function iso(date?: Date | null): string | null {
  return date ? date.toISOString() : null;
}

function toPaymentInDto(doc: IPaymentIn): PaymentInDto {
  const invoiceRef = doc.invoiceId as any;
  const linkedInvoice = invoiceRef && typeof invoiceRef === 'object' && invoiceRef.invoiceNumber ? invoiceRef : null;
  // An invoice payment belongs to the invoice's campaign. Older ones were tied to a guessed
  // campaign (the first in the database); don't show that one.
  const wrongCampaign =
    linkedInvoice &&
    String(linkedInvoice.campaignId || '') !==
      String((doc.campaignId as any)?._id || doc.campaignId || '');
  const campaign = wrongCampaign ? null : (doc.campaignId as any);
  const recorder = doc.recordedBy as any;
  const reconciler = doc.reconciledBy as any;

  const campaignIdStr = campaign?._id
    ? String(campaign._id)
    : campaign
    ? String(campaign)
    : '';
  const clientDoc = doc.clientId as any;
  const campLead = campaign?.leadId as any;
  const resolvedLead =
    campLead && typeof campLead === 'object' && (campLead.companyName || campLead.contactPerson)
      ? campLead
      : clientDoc && typeof clientDoc === 'object' && (clientDoc.companyName || clientDoc.contactPerson)
      ? clientDoc
      : null;

  const invoiceDoc = linkedInvoice;
  // Invoice payments name the invoice's party (a Party, not a Lead).
  // Who paid: the invoice's party first (that is who was billed), else the campaign's client.
  const clientName =
    invoiceDoc?.partyName || doc.partyName || resolvedLead?.companyName || resolvedLead?.contactPerson || '';
  const allocations = (doc.allocations || []).map((a: any) => ({
    invoiceId: String(a.invoiceId?._id || a.invoiceId),
    invoiceNumber: a.invoiceId?.invoiceNumber || '',
    amount: a.amount || 0,
  }));
  const allocatedTotal = allocations.reduce((s, a) => s + a.amount, 0);
  const clientIdStr = resolvedLead?._id
    ? String(resolvedLead._id)
    : doc.clientId
    ? String(doc.clientId)
    : campLead?._id
    ? String(campLead._id)
    : campaign?.leadId && !wrongCampaign
    ? String(campaign.leadId)
    : null;

  return {
    id: String(doc._id),
    _id: String(doc._id),
    invoiceId: invoiceDoc ? String(invoiceDoc._id) : doc.invoiceId ? String(doc.invoiceId) : null,
    invoiceNumber: invoiceDoc?.invoiceNumber || allocations[0]?.invoiceNumber || '',
    partyKey: doc.partyKey || null,
    allocations,
    advance: doc.partyKey ? Math.max(0, (doc.amount || 0) + (doc.tdsAmount || 0) - allocatedTotal) : 0,
    campaignId: campaignIdStr,
    campaignCode: campaign?.campaignCode || '',
    campaignName: campaign?.name || '',
    clientId: clientIdStr,
    clientName,
    client: clientIdStr ? { id: clientIdStr, name: clientName } : null,
    amount: doc.amount,
    tdsAmount: doc.tdsAmount || 0,
    tdsRate: doc.tdsRate || 0,
    tdsBase: doc.tdsBase || 0,
    settled: (doc.amount || 0) + (doc.tdsAmount || 0),
    tdsMatched: Boolean(doc.tdsMatched),
    tdsMatchedAt: iso(doc.tdsMatchedAt),
    receivedAt: (iso(doc.receivedAt) || new Date().toISOString()) as string,
    method: doc.method,
    transactionId: doc.transactionId || '',
    notes: doc.notes || '',
    recordedBy: recorder
      ? {
          id: String(recorder._id || doc.recordedBy),
          name: recorder.fullName || recorder.name || 'Staff',
          email: recorder.workEmail || recorder.email || '',
        }
      : null,
    recordedAt: (iso(doc.recordedAt) || new Date().toISOString()) as string,
    reconciled: Boolean(doc.reconciled),
    reconciledAt: iso(doc.reconciledAt),
    reconciledBy: reconciler
      ? {
          id: String(reconciler._id || doc.reconciledBy),
          name: reconciler.fullName || reconciler.name || 'Auditor',
        }
      : null,
    attachments: doc.attachments || [],
    createdAt: (iso(doc.createdAt) || new Date().toISOString()) as string,
    updatedAt: (iso(doc.updatedAt) || new Date().toISOString()) as string,
  };
}

/** Everything the DTO reads. */
const PAYMENT_IN_POPULATE = [
  {
    path: 'campaignId',
    select: 'name campaignCode contractedValue leadId',
    populate: { path: 'leadId', select: 'companyName contactPerson' },
  },
  { path: 'clientId', select: 'companyName contactPerson' },
  { path: 'invoiceId', select: 'invoiceNumber partyName campaignId' },
  { path: 'allocations.invoiceId', select: 'invoiceNumber' },
  { path: 'recordedBy', select: 'fullName workEmail' },
  { path: 'reconciledBy', select: 'fullName workEmail' },
];

async function recorderEmployeeId(ctx: RequestContext): Promise<Types.ObjectId> {
  const emp = await Employee.findOne({ userId: toObjectId(ctx.user.id), deletedAt: null });
  if (emp) return emp._id as Types.ObjectId;
  const anyEmp = await Employee.findOne({ deletedAt: null });
  return anyEmp ? (anyEmp._id as Types.ObjectId) : toObjectId(ctx.user.id);
}

async function loadPaymentInDto(id: unknown): Promise<PaymentInDto> {
  const doc = await PaymentIn.findById(id).populate(PAYMENT_IN_POPULATE as any);
  if (!doc) throw new NotFoundError('Payment not found');
  return toPaymentInDto(doc);
}

export const paymentInService = {
  /**
   * Record a payment from a client (party): one PaymentIn for the full amount, spread
   * over the party's sales invoices oldest first. What is left after every invoice is
   * paid stays as the party's advance and fills the next invoice raised.
   */
  async createPartyPaymentIn(input: CreatePartyPaymentInInput, ctx: RequestContext): Promise<PaymentInDto> {
    const party = await clientOutstanding(input.partyKey).catch(() => null);
    if (!party || (!party.name && party.bills.length === 0)) {
      throw new NotFoundError('Party not found: record a sales invoice for this client first');
    }
    const partyId = input.partyKey.startsWith('c:') && !input.partyKey.startsWith('c:name:') ? input.partyKey.slice(2) : '';
    const isCash = input.method === 'cash';

    // TDS the client deducted: worked out from the % (on the taxable value, GST left out)
    // unless it was typed by hand.
    const wantsTds = (input.tdsRate ?? 0) > 0 || (input.tdsAmount ?? 0) > 0;
    const tds = wantsTds
      ? await previewTds({
          partyKey: input.partyKey,
          amount: input.amount,
          receivedAt: input.receivedAt,
          tdsRate: input.tdsRate ?? 0,
          tdsAmount: input.tdsAmount ?? null,
        })
      : null;
    if (tds && tds.base <= 0) throw new ValidationError(TDS_NEEDS_BILL_MSG);

    const created = await PaymentIn.create({
      campaignId: null,
      clientId: partyId && Types.ObjectId.isValid(partyId) ? toObjectId(partyId) : null,
      invoiceId: null,
      partyKey: input.partyKey,
      partyName: party.name,
      allocations: [],
      amount: input.amount,
      tdsAmount: tds?.tdsAmount ?? 0,
      tdsRate: tds ? input.tdsRate ?? 0 : 0,
      tdsBase: tds?.base ?? 0,
      receivedAt: input.receivedAt,
      method: input.method,
      transactionId: isCash ? '' : input.transactionId || '',
      notes: input.notes || '',
      recordedBy: await recorderEmployeeId(ctx),
      recordedAt: new Date(),
      reconciled: false,
      attachments: input.attachments || [],
    });

    await reallocateClient(input.partyKey, ctx.user.id);
    return loadPaymentInDto(created._id);
  },

  /** Create a new client payment (Payment-In) */
  async createPaymentIn(
    input: CreatePaymentInInput,
    ctx: RequestContext,
    /** Set by invoice payments: the payment belongs to the invoice; the campaign is optional. */
    opts: { invoiceId?: Types.ObjectId } = {},
  ): Promise<PaymentInDto> {
    const wantsCampaign = Boolean(input.campaignId) && input.campaignId !== '000000000000000000000000';
    const campaign = wantsCampaign ? await Campaign.findById(toObjectId(input.campaignId)) : null;
    if (wantsCampaign && !campaign) {
      throw new NotFoundError('Campaign not found');
    }
    if (!campaign && !opts.invoiceId) {
      throw new NotFoundError('Campaign not found');
    }
    const campaignId = campaign ? (campaign._id as Types.ObjectId) : null;

    let recordedByEmpId: Types.ObjectId | null = null;
    const emp = await Employee.findOne({ userId: toObjectId(ctx.user.id), deletedAt: null });
    if (emp) {
      recordedByEmpId = emp._id as Types.ObjectId;
    } else {
      const anyEmp = await Employee.findOne({ deletedAt: null });
      if (anyEmp) recordedByEmpId = anyEmp._id as Types.ObjectId;
      else recordedByEmpId = toObjectId(ctx.user.id);
    }

    const isCash = input.method === 'cash';
    const created = await PaymentIn.create({
      campaignId,
      clientId: input.clientId ? toObjectId(input.clientId) : campaign?.leadId || null,
      invoiceId: opts.invoiceId ?? null,
      amount: input.amount,
      receivedAt: input.receivedAt,
      method: input.method,
      transactionId: isCash ? '' : (input.transactionId || ''),
      notes: input.notes || '',
      recordedBy: recordedByEmpId,
      recordedAt: new Date(),
      reconciled: false,
      attachments: input.attachments || [],
    });

    // TRIGGER: Automatically recalculate campaign finance rollup
    if (campaignId) await campaignFinanceService.updateCampaignFinance(campaignId);

    await created.populate([
      {
        path: 'campaignId',
        select: 'name campaignCode contractedValue leadId',
        populate: { path: 'leadId', select: 'companyName contactPerson' },
      },
      { path: 'clientId', select: 'companyName contactPerson' },
      { path: 'recordedBy', select: 'fullName workEmail' },
    ]);

    return toPaymentInDto(created);
  },

  /** List payments with pagination, scoping and filters */
  async listPaymentsIn(query: ListPaymentsInQuery, ctx: RequestContext): Promise<PaginatedPaymentsIn> {
    const filter: Record<string, unknown> = { deletedAt: null };

    if (query.campaignId && Types.ObjectId.isValid(query.campaignId)) {
      filter.campaignId = toObjectId(query.campaignId);
    }

    if (query.clientId && Types.ObjectId.isValid(query.clientId)) {
      filter.clientId = toObjectId(query.clientId);
    }

    if (query.method) {
      filter.method = query.method;
    }

    if (query.reconciled !== undefined) {
      filter.reconciled = reconciledFilter(query.reconciled);
    }

    if (query.fromDate || query.toDate) {
      filter.receivedAt = {};
      if (query.fromDate) (filter.receivedAt as any).$gte = new Date(query.fromDate);
      if (query.toDate) (filter.receivedAt as any).$lte = new Date(query.toDate);
    }

    if (query.search?.trim()) {
      const regex = containsRegex(query.search);

      const matchingLeads = await Lead.find({
        $or: [{ companyName: regex }, { contactPerson: regex }],
      }).select('_id');
      const leadIds = matchingLeads.map((l) => l._id);

      const matchingCampaigns = await Campaign.find({
        $or: [
          { name: regex },
          { campaignCode: regex },
          ...(leadIds.length > 0 ? [{ leadId: { $in: leadIds } }] : []),
        ],
      }).select('_id');
      const campIds = matchingCampaigns.map((c) => c._id);

      const orConditions: any[] = [
        { transactionId: regex },
        { notes: regex },
        { partyName: regex },
      ];
      // Invoice number, the name billed (older payments don't carry it) or the invoice's campaign.
      const invoiceIds = await Invoice.find({
        $or: [
          { partyName: regex },
          { invoiceNumber: regex },
          ...(campIds.length > 0 ? [{ campaignId: { $in: campIds } }] : []),
        ],
      }).distinct('_id');
      if (invoiceIds.length > 0) {
        orConditions.push({ invoiceId: { $in: invoiceIds } }, { 'allocations.invoiceId': { $in: invoiceIds } });
      }
      // An invoice payment shows its invoice's campaign, not its own (see toPaymentInDto).
      if (campIds.length > 0) {
        orConditions.push({ campaignId: { $in: campIds }, invoiceId: null });
      }
      if (leadIds.length > 0) {
        orConditions.push({ clientId: { $in: leadIds } });
      }
      const amount = amountFromSearch(query.search);
      if (amount !== null) orConditions.push({ amount });
      filter.$or = orConditions;
    }

    const page = Math.max(1, query.page || 1);
    const pageSize = Math.min(100, Math.max(1, query.pageSize || 20));
    const skip = (page - 1) * pageSize;

    const [documents, { total, totalAmount, reconciledCount }] = await Promise.all([
      PaymentIn.find(filter)
        .sort({ receivedAt: -1, createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(pageSize)
        .populate({
          path: 'campaignId',
          select: 'name campaignCode contractedValue leadId',
          populate: { path: 'leadId', select: 'companyName contactPerson' },
        })
        .populate('clientId', 'companyName contactPerson')
        .populate('invoiceId', 'invoiceNumber partyName campaignId')
        .populate('allocations.invoiceId', 'invoiceNumber')
        .populate('recordedBy', 'fullName workEmail')
        .populate('reconciledBy', 'fullName workEmail'),
      listTotals(PaymentIn, filter),
    ]);

    return {
      payments: documents.map(toPaymentInDto),
      total,
      count: documents.length,
      totalAmount,
      reconciledCount,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  },

  /** Get single Payment-In by ID */
  async getPaymentInById(id: string, ctx: RequestContext): Promise<PaymentInDto> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundError('Payment not found');
    }

    const doc = await PaymentIn.findOne({ _id: toObjectId(id), deletedAt: null })
      .populate({
        path: 'campaignId',
        select: 'name campaignCode contractedValue leadId',
        populate: { path: 'leadId', select: 'companyName contactPerson' },
      })
      .populate('clientId', 'companyName contactPerson')
      .populate('invoiceId', 'invoiceNumber partyName campaignId')
      .populate('allocations.invoiceId', 'invoiceNumber')
      .populate('recordedBy', 'fullName workEmail')
      .populate('reconciledBy', 'fullName workEmail');

    if (!doc) {
      throw new NotFoundError('Payment not found');
    }

    return toPaymentInDto(doc);
  },

  /** Update an existing Payment-In */
  async updatePaymentIn(id: string, input: UpdatePaymentInInput, ctx: RequestContext): Promise<PaymentInDto> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundError('Payment not found');
    }

    const payment = await PaymentIn.findOne({ _id: toObjectId(id), deletedAt: null });
    if (!payment) {
      throw new NotFoundError('Payment not found');
    }

    // Do not allow updating if already reconciled unless Admin
    if (payment.reconciled && ctx.user.role !== 'admin' && ctx.user.role !== 'manager') {
      throw new ForbiddenError('Reconciled payments cannot be modified. Contact an administrator.');
    }

    if (input.amount !== undefined) payment.amount = input.amount;
    if (input.receivedAt !== undefined) payment.receivedAt = new Date(input.receivedAt);

    // TDS: worked out again from the % (or taken as typed) for the new amount / date.
    if (input.tdsRate !== undefined || input.tdsAmount !== undefined) {
      if (!payment.partyKey) throw new ValidationError('TDS can only be set on a payment recorded for a client');
      const rate = input.tdsRate ?? payment.tdsRate ?? 0;
      if (rate > 0 || (input.tdsAmount ?? 0) > 0) {
        const tds = await previewTds({
          partyKey: payment.partyKey,
          amount: payment.amount,
          receivedAt: payment.receivedAt,
          tdsRate: rate,
          tdsAmount: input.tdsAmount ?? null,
          paymentId: String(payment._id),
        });
        if (tds.base <= 0) throw new ValidationError(TDS_NEEDS_BILL_MSG);
        if (tds.tdsAmount !== (payment.tdsAmount || 0)) {
          payment.tdsMatched = false;
          payment.tdsMatchedAt = null;
          payment.tdsMatchedBy = null;
        }
        payment.tdsAmount = tds.tdsAmount;
        payment.tdsRate = rate;
        payment.tdsBase = tds.base;
      } else {
        payment.tdsAmount = 0;
        payment.tdsRate = 0;
        payment.tdsBase = 0;
        payment.tdsMatched = false;
        payment.tdsMatchedAt = null;
        payment.tdsMatchedBy = null;
      }
    }
    if (input.method !== undefined) {
      payment.method = input.method;
      if (input.method === 'cash') {
        payment.transactionId = '';
      }
    }
    if (input.transactionId !== undefined && payment.method !== 'cash') {
      payment.transactionId = input.transactionId;
    }
    if (input.notes !== undefined) payment.notes = input.notes;
    if (input.attachments !== undefined) payment.attachments = input.attachments;

    await payment.save();

    // A party payment: spread it again over the party's invoices (amount / date may have
    // changed) and refresh its campaigns' rollups.
    await resyncClientPayment(payment, ctx.user.id);

    return loadPaymentInDto(payment._id);
  },

  /** Soft-delete a Payment-In */
  async deletePaymentIn(id: string, ctx: RequestContext): Promise<{ success: boolean; message: string }> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundError('Payment not found');
    }

    const payment = await PaymentIn.findOne({ _id: toObjectId(id), deletedAt: null });
    if (!payment) {
      throw new NotFoundError('Payment not found');
    }

    if (payment.reconciled && ctx.user.role !== 'admin' && ctx.user.role !== 'manager') {
      throw new ForbiddenError('Reconciled payments cannot be deleted.');
    }

    payment.deletedAt = new Date();
    await payment.save();

    // The party's other payments fill the invoices this one paid.
    await resyncClientPayment(payment, ctx.user.id);

    return { success: true, message: 'Payment record deleted' };
  },

  /** Finance ticks (or unticks) that this payment's TDS shows in Form 26AS / AIS. */
  async setTdsMatched(id: string, matched: boolean, ctx: RequestContext): Promise<PaymentInDto> {
    if (!Types.ObjectId.isValid(id)) throw new NotFoundError('Payment not found');
    const payment = await PaymentIn.findOne({ _id: toObjectId(id), deletedAt: null });
    if (!payment) throw new NotFoundError('Payment not found');
    if (!(payment.tdsAmount && payment.tdsAmount > 0)) throw new ValidationError('This payment has no TDS');

    const emp = await Employee.findOne({ userId: toObjectId(ctx.user.id), deletedAt: null });
    payment.tdsMatched = matched;
    payment.tdsMatchedAt = matched ? new Date() : null;
    payment.tdsMatchedBy = matched ? ((emp?._id ?? toObjectId(ctx.user.id)) as Types.ObjectId) : null;
    await payment.save();
    return loadPaymentInDto(payment._id);
  },

  /** Reconcile payment */
  async reconcilePaymentIn(id: string, ctx: RequestContext): Promise<PaymentInDto> {
    if (!Types.ObjectId.isValid(id)) {
      throw new NotFoundError('Payment not found');
    }

    const payment = await PaymentIn.findOne({ _id: toObjectId(id), deletedAt: null });
    if (!payment) {
      throw new NotFoundError('Payment not found');
    }

    const emp = await Employee.findOne({ userId: toObjectId(ctx.user.id), deletedAt: null });
    const reconcilerId = emp ? emp._id : toObjectId(ctx.user.id);

    payment.reconciled = true;
    payment.reconciledAt = new Date();
    payment.reconciledBy = reconcilerId as Types.ObjectId;
    await payment.save();

    return loadPaymentInDto(payment._id);
  },
};
