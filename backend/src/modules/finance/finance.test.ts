import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { Types } from 'mongoose';
import { connectDatabase, disconnectDatabase, assertTestDatabase } from '../../core/db/connect.js';
import { type RequestContext } from '../../core/context.js';
import { AuthUser } from '../../core/auth/auth-model.js';
import { Employee } from '../employees/employees.model.js';
import { Campaign, CampaignStatus } from '../campaigns/campaign.model.js';
import { Vendor } from '../vendors/vendor.model.js';
import { Lead } from '../leads/leads.model.js';
import { PaymentIn } from './models/paymentIn.model.js';
import { PaymentOut } from './models/paymentOut.model.js';
import { CampaignFinance } from './models/campaignFinance.model.js';
import { ProfitLog } from './models/profitLog.model.js';
import { paymentInService } from './services/paymentIn.service.js';
import { paymentOutService } from './services/paymentOut.service.js';
import { campaignFinanceService } from './services/campaignFinance.service.js';
import { createExpenseSchema, expenseService, listExpensesQuerySchema } from './services/expense.service.js';
import { Expense } from './models/expense.model.js';
import { Invoice } from './models/invoice.model.js';
import { PurchaseOrder } from '../purchase-orders/purchase-order.model.js';
import { listPaymentsInQuerySchema, listPaymentsOutQuerySchema } from './validators/finance.validator.js';
import { profitCalculationJob } from '../../jobs/profitCalculation.job.js';

describe('Track F: Finance Module Backend Integration Tests', () => {
  let adminUser: any;
  let adminEmp: any;
  let adminCtx: RequestContext;
  let testCampaign: any;
  let testVendor: any;

  before(async () => {
    await connectDatabase({ isTestConnection: true });
  });

  after(async () => {
    await disconnectDatabase();
  });

  beforeEach(async () => {
    assertTestDatabase();
    await PaymentIn.deleteMany({});
    await PaymentOut.deleteMany({});
    await CampaignFinance.deleteMany({});
    await ProfitLog.deleteMany({});
    await Campaign.deleteMany({});
    await Vendor.deleteMany({});
    await Employee.deleteMany({});
    await AuthUser.deleteMany({});

    adminUser = await AuthUser.create({
      email: 'admin@mediaoctus.com',
      passwordHash: 'hash123',
      role: 'admin',
      name: 'Admin User',
      status: 'Active',
    });

    adminEmp = await Employee.create({
      employeeCode: 'MO-EMP-ADM1',
      fullName: 'Admin User',
      workEmail: 'admin@mediaoctus.com',
      department: 'Finance',
      designation: 'CFO',
      userId: adminUser._id,
      status: 'Active',
    });

    adminCtx = {
      user: {
        id: adminUser._id.toString(),
        email: adminUser.email,
        name: adminUser.name,
        role: adminUser.role,
        permissions: [
          'finance.create_payment_in',
          'finance.create_payment_out',
          'finance.view_payments',
          'finance.update_payment',
          'finance.delete_payment',
          'finance.reconcile_payment',
          'finance.view_reports',
          'finance.view_leadership_reports',
        ] as any,
      },
    };

    const testLead = await Lead.create({
      companyName: 'Coca-Cola India',
      contactPerson: 'John Doe',
      mobile: '9876543210',
      source: 'Manual',
      status: 'Won',
      assignedTo: adminEmp._id,
      createdBy: adminEmp._id,
    });

    testCampaign = await Campaign.create({
      name: 'Coca Cola Summer OOH Campaign',
      campaignCode: 'CAMP-COCA-001',
      contractedValue: 10000000, // ₹100,000 in paise
      status: CampaignStatus.APPROVED,
      city: 'Mumbai',
      leadId: testLead._id,
      startDate: new Date('2026-06-01'),
      endDate: new Date('2026-06-30'),
      createdBy: adminEmp._id,
    });

    testVendor = await Vendor.create({
      name: 'Apex Billboard Networks',
      vendorType: 'Company',
      registrationStatus: 'Registered',
      primaryContact: {
        name: 'Vendor Bob',
        designation: 'Manager',
        mobileNumber: '9876543210',
        email: 'apex@media.test',
      },
      state: 'Maharashtra',
      citiesServed: ['Mumbai'],
      status: 'Active',
    });
  });

  it('F1 & F3: records PaymentIn and automatically updates CampaignFinance revenue & margin', async () => {
    const payment = await paymentInService.createPaymentIn(
      {
        campaignId: testCampaign._id.toString(),
        amount: 5000000, // ₹50,000 in paise
        receivedAt: new Date(),
        method: 'bank_transfer',
        transactionId: 'TXN-BANK-001',
        notes: 'Initial 50% advance for billboard booking',
      },
      adminCtx
    );

    assert.ok(payment._id);
    assert.equal(payment.amount, 5000000);
    assert.equal(payment.method, 'bank_transfer');
    assert.equal(payment.reconciled, false);

    const finance = await campaignFinanceService.getCampaignFinance(testCampaign._id.toString());
    assert.equal(finance.revenue, 5000000);
    assert.equal(finance.paymentInCount, 1);
    assert.equal(finance.expenses, 0);
    assert.equal(finance.profit, 5000000);
    assert.equal(finance.margin, 100);
    assert.equal(finance.paymentStatus, 'partial');
    assert.equal(finance.percentageReceived, 50);
  });

  it('F2 & F3: records PaymentOut and recalculates expenses by category and margin', async () => {
    // 1. Add revenue of ₹100,000
    await paymentInService.createPaymentIn(
      {
        campaignId: testCampaign._id.toString(),
        amount: 10000000,
        receivedAt: new Date(),
        method: 'bank_transfer',
      },
      adminCtx
    );

    // 2. Add media expense of ₹40,000
    await paymentOutService.createPaymentOut(
      {
        campaignId: testCampaign._id.toString(),
        vendorId: testVendor._id.toString(),
        amount: 4000000,
        paidAt: new Date(),
        method: 'bank_transfer',
        category: 'media_cost',
        vendorInvoice: 'INV-APEX-101',
      },
      adminCtx
    );

    // 3. Add production expense of ₹20,000
    await paymentOutService.createPaymentOut(
      {
        campaignId: testCampaign._id.toString(),
        vendorId: testVendor._id.toString(),
        amount: 2000000,
        paidAt: new Date(),
        method: 'upi',
        category: 'production_cost',
      },
      adminCtx
    );

    const finance = await campaignFinanceService.getCampaignFinance(testCampaign._id.toString());
    assert.equal(finance.revenue, 10000000);
    assert.equal(finance.expenses, 6000000);
    assert.equal(finance.expenses_media, 4000000);
    assert.equal(finance.expenses_production, 2000000);
    assert.equal(finance.profit, 4000000); // ₹40,000 profit
    assert.equal(finance.margin, 40); // 40% margin
    assert.equal(finance.paymentStatus, 'complete');
  });

  it('F1 & F2: Soft delete properly updates CampaignFinance rollup', async () => {
    const payment = await paymentInService.createPaymentIn(
      {
        campaignId: testCampaign._id.toString(),
        amount: 5000000,
        receivedAt: new Date(),
        method: 'upi',
      },
      adminCtx
    );

    let finance = await campaignFinanceService.getCampaignFinance(testCampaign._id.toString());
    assert.equal(finance.revenue, 5000000);

    // Soft delete payment
    await paymentInService.deletePaymentIn(payment._id.toString(), adminCtx);

    finance = await campaignFinanceService.getCampaignFinance(testCampaign._id.toString());
    assert.equal(finance.revenue, 0);
    assert.equal(finance.paymentInCount, 0);
  });

  it('F1 & F2: Reconciliation flow updates status and prevents unauthorized changes', async () => {
    const payment = await paymentInService.createPaymentIn(
      {
        campaignId: testCampaign._id.toString(),
        amount: 3000000,
        receivedAt: new Date(),
        method: 'cheque',
        transactionId: 'CHQ-99001',
      },
      adminCtx
    );

    const reconciled = await paymentInService.reconcilePaymentIn(payment._id.toString(), adminCtx);
    assert.equal(reconciled.reconciled, true);
    assert.ok(reconciled.reconciledAt);
    assert.equal(reconciled.reconciledBy?.id, adminEmp._id.toString());
  });

  it('F3: Profit calculation nightly job generates snapshots in ProfitLog', async () => {
    // Setup campaign with revenue & expenses
    await paymentInService.createPaymentIn(
      {
        campaignId: testCampaign._id.toString(),
        amount: 8000000,
        receivedAt: new Date(),
        method: 'bank_transfer',
      },
      adminCtx
    );

    await paymentOutService.createPaymentOut(
      {
        campaignId: testCampaign._id.toString(),
        vendorId: testVendor._id.toString(),
        amount: 5000000,
        paidAt: new Date(),
        method: 'bank_transfer',
        category: 'media_cost',
      },
      adminCtx
    );

    const jobResult = await profitCalculationJob();
    assert.equal(jobResult.processed, 1);
    assert.equal(jobResult.lossesCount, 0);

    const logs = await ProfitLog.find({ campaignId: testCampaign._id });
    assert.equal(logs.length, 1);
    assert.equal(logs[0].profit, 3000000);
    assert.equal(logs[0].margin, 37.5);
  });

  it('F4 & F5: Analytics queries (leaderboard, summary, breakdown, revenue by agent)', async () => {
    await paymentInService.createPaymentIn(
      {
        campaignId: testCampaign._id.toString(),
        amount: 10000000,
        receivedAt: new Date(),
        method: 'bank_transfer',
      },
      adminCtx
    );

    await paymentOutService.createPaymentOut(
      {
        campaignId: testCampaign._id.toString(),
        vendorId: testVendor._id.toString(),
        amount: 3000000,
        paidAt: new Date(),
        method: 'bank_transfer',
        category: 'media_cost',
      },
      adminCtx
    );

    // Summary
    const summary = await campaignFinanceService.getSummary(adminCtx);
    assert.equal(summary.totalRevenue, 10000000);
    assert.equal(summary.totalExpenses, 3000000);
    assert.equal(summary.totalProfit, 7000000);
    assert.equal(summary.averageMargin, 70);

    // Leaderboard
    const leaderboard = await campaignFinanceService.getProfitLeaderboard(5, 'profit');
    assert.equal(leaderboard.length, 1);
    assert.equal(leaderboard[0].profit, 7000000);

    // Breakdown
    const breakdown = await campaignFinanceService.getExpenseBreakdown(testCampaign._id.toString());
    assert.equal(breakdown.percentages.media, 100);
    assert.equal(breakdown.media, 3000000);
    assert.equal(breakdown.production, 0);
  });

  it('F3: Safely handles invalid campaign IDs without crashing with BSONError', async () => {
    await assert.rejects(
      async () => {
        await campaignFinanceService.getCampaignFinance('undefined');
      },
      {
        name: 'ValidationError',
        message: 'Invalid campaign ID',
      }
    );

    await assert.rejects(
      async () => {
        await campaignFinanceService.getCampaignFinance('invalid-id-123');
      },
      {
        name: 'ValidationError',
        message: 'Invalid campaign ID',
      }
    );
  });

  it('F1 & F2: Cash payment rule enforces blank transaction reference', async () => {
    // 1. PaymentIn with Cash: transactionId should be empty string
    const cashIn = await paymentInService.createPaymentIn(
      {
        campaignId: testCampaign._id.toString(),
        amount: 2500000,
        receivedAt: new Date(),
        method: 'cash',
        transactionId: 'ACCIDENTAL-INPUT',
      },
      adminCtx
    );
    assert.equal(cashIn.method, 'cash');
    assert.equal(cashIn.transactionId, '');

    // 2. PaymentOut with Cash: transactionId should be empty string
    const cashOut = await paymentOutService.createPaymentOut(
      {
        campaignId: testCampaign._id.toString(),
        vendorId: testVendor._id.toString(),
        amount: 1000000,
        paidAt: new Date(),
        method: 'cash',
        category: 'other',
        transactionId: 'ACCIDENTAL-INPUT-2',
      },
      adminCtx
    );
    assert.equal(cashOut.method, 'cash');
    assert.equal(cashOut.transactionId, '');
  });

  it('editing / deleting an older invoice payment (no party key) updates the invoice', async () => {
    const invoiceId = new Types.ObjectId();
    await Invoice.collection.insertOne({
      _id: invoiceId,
      type: 'sales_invoice',
      invoiceNumber: 'EDIT-DEL-1',
      invoiceDate: new Date('2026-05-01'),
      partyName: 'Edit Delete Client',
      partyId: null,
      totalAmount: 100000,
      amountReceived: 60000,
      balanceAmount: 40000,
      status: 'Partially Paid',
      isDeleted: false,
    } as any);
    try {
      const { insertedId } = await PaymentIn.collection.insertOne({
        invoiceId,
        campaignId: null,
        amount: 60000,
        receivedAt: new Date('2026-05-02'),
        method: 'upi',
        recordedBy: adminEmp._id,
        recordedAt: new Date(),
        reconciled: false,
        deletedAt: null,
      } as any);

      await paymentInService.updatePaymentIn(String(insertedId), { amount: 100000 }, adminCtx);
      let inv = await Invoice.findById(invoiceId).lean();
      assert.equal(inv!.amountReceived, 100000);
      assert.equal(inv!.status, 'Paid');

      await paymentInService.deletePaymentIn(String(insertedId), adminCtx);
      inv = await Invoice.findById(invoiceId).lean();
      assert.equal(inv!.amountReceived, 0);
      assert.equal(inv!.balanceAmount, 100000);
      assert.equal(inv!.status, 'Sent');
    } finally {
      await Invoice.collection.deleteOne({ _id: invoiceId });
    }
  });

  it('editing the category / deleting a vendor party payment refreshes its campaign', async () => {
    const { insertedId } = await PaymentOut.collection.insertOne({
      partyKey: `v:${testVendor._id}`,
      vendorId: testVendor._id,
      campaignId: testCampaign._id,
      allocations: [],
      amount: 50000,
      paidAt: new Date('2026-05-02'),
      method: 'upi',
      category: 'media_cost',
      recordedBy: adminEmp._id,
      recordedAt: new Date(),
      reconciled: false,
      deletedAt: null,
    } as any);
    const campaignId = testCampaign._id.toString();
    await campaignFinanceService.updateCampaignFinance(campaignId);
    const start = await campaignFinanceService.getCampaignFinance(campaignId);

    await paymentOutService.updatePaymentOut(String(insertedId), { category: 'logistics' }, adminCtx);
    const edited = await campaignFinanceService.getCampaignFinance(campaignId);
    assert.equal(edited.expenses_media, 0);
    assert.equal(edited.expenses_logistics, start.expenses_media);

    await paymentOutService.deletePaymentOut(String(insertedId), adminCtx);
    const gone = await campaignFinanceService.getCampaignFinance(campaignId);
    assert.equal(gone.expenses, 0);
  });

  it('edits an expense: totals are worked out again and reconciled ones need Admin / GM', async () => {
    const bill = (rate: number) =>
      createExpenseSchema.parse({
        category: 'office_supplies',
        items: [{ name: 'Chair', quantity: 2, unit: 'pcs', rate, gstRate: 18 }],
        paidAt: '2026-05-02',
        method: 'upi',
        transactionId: 'UTR1',
      });
    const created = await expenseService.create(bill(10000), adminCtx);
    try {
      assert.equal(created.amount, 23600);
      const edited = await expenseService.update(created.id, { ...bill(20000), method: 'cash' }, adminCtx);
      assert.equal(edited.id, created.id);
      assert.equal(edited.amount, 47200);
      assert.equal(edited.transactionId, '');
      assert.equal(edited.recordedByName, created.recordedByName);

      await expenseService.reconcile(created.id, adminCtx);
      const financeCtx = { ...adminCtx, user: { ...adminCtx.user, role: 'finance' as any } };
      await assert.rejects(expenseService.update(created.id, bill(1), financeCtx), { name: 'ForbiddenError' });
    } finally {
      await Expense.deleteOne({ _id: created.id });
    }
  });

  describe('Payments lists: pages, search and totals', () => {
    const when = new Date('2026-05-02');
    const row = (over: Record<string, unknown>) => ({
      amount: 1000,
      method: 'upi',
      notes: '',
      transactionId: '',
      recordedBy: adminEmp._id,
      recordedAt: when,
      reconciled: false,
      deletedAt: null,
      createdAt: when,
      updatedAt: when,
      ...over,
    });
    const listIn = (q: Record<string, unknown>) =>
      paymentInService.listPaymentsIn(listPaymentsInQuerySchema.parse(q), adminCtx);
    const listOut = (q: Record<string, unknown>) =>
      paymentOutService.listPaymentsOut(listPaymentsOutQuerySchema.parse(q), adminCtx);

    it('client payments: every entry is on exactly one page; totals cover all pages', async () => {
      await PaymentIn.collection.insertMany(
        Array.from({ length: 45 }, (_, i) =>
          row({ receivedAt: when, partyName: `Client ${i}`, method: i < 30 ? 'upi' : 'cheque', reconciled: i % 5 === 0 }),
        ) as any[],
      );
      const pages = await Promise.all([1, 2, 3].map((page) => listIn({ page, pageSize: 20 })));
      assert.deepEqual(pages.map((p) => p.payments.length), [20, 20, 5]);
      assert.equal(new Set(pages.flatMap((p) => p.payments.map((x) => x.id))).size, 45);
      assert.equal(pages[2].totalPages, 3);
      assert.equal(pages[2].totalAmount, 45000);
      assert.equal(pages[2].reconciledCount, 9);

      const upiPending = await listIn({ method: 'upi', reconciled: 'false', pageSize: 5 });
      assert.equal(upiPending.payments.length, 5);
      assert.equal(upiPending.total, 24);
      assert.equal(upiPending.totalAmount, 24000);
      assert.equal(upiPending.reconciledCount, 0);
    });

    it('client payments: search covers the whole list, not the page', async () => {
      const invoiceId = new Types.ObjectId();
      await Invoice.collection.insertOne({
        _id: invoiceId,
        type: 'sales_invoice',
        invoiceNumber: 'SRCH-778',
        partyName: 'Old Jewellery LLP',
        totalAmount: 1,
        isDeleted: false,
      } as any);
      try {
        await PaymentIn.collection.insertMany([
          ...Array.from({ length: 25 }, () => row({ receivedAt: when, partyName: 'Someone Else' })),
          // Older than all the others, so never on page 1. No partyName: the invoice names the client.
          row({ receivedAt: new Date('2025-01-01'), invoiceId, amount: 5324800, transactionId: 'NEFT(77)' }),
          row({ receivedAt: new Date('2025-01-02'), partyName: 'Split Co', allocations: [{ invoiceId, amount: 5 }] }),
        ] as any[]);
        const count = async (search: string) => (await listIn({ search })).total;
        assert.equal(await count('jewellery'), 2);
        assert.equal(await count('srch-778'), 2);
        assert.equal(await count('neft(77)'), 1);
        assert.equal(await count('53,248'), 1);
        assert.equal(await count('53248'), 1);
        assert.equal(await count('split co'), 1);
        assert.equal(await count('nothing like this'), 0);
      } finally {
        await Invoice.collection.deleteOne({ _id: invoiceId });
      }
    });

    it('client payments: a campaign that is not shown on the row is not searched', async () => {
      const invoiceId = new Types.ObjectId();
      await Invoice.collection.insertOne({
        _id: invoiceId, type: 'sales_invoice', invoiceNumber: 'NC-1', partyName: 'X', campaignId: null, isDeleted: false,
      } as any);
      try {
        await PaymentIn.collection.insertMany([
          row({ receivedAt: when, invoiceId, campaignId: testCampaign._id }),
          row({ receivedAt: when, campaignId: testCampaign._id }),
        ] as any[]);
        const res = await listIn({ search: 'summer ooh' });
        assert.equal(res.total, 1);
        assert.match(res.payments[0].campaignName!, /Summer OOH/);
      } finally {
        await Invoice.collection.deleteOne({ _id: invoiceId });
      }
    });

    it('vendor payments: pages, purchase invoice number, vendor and amount search', async () => {
      const poId = new Types.ObjectId();
      await PurchaseOrder.collection.insertOne({ _id: poId, poNumber: 'SRCH-PO-9', purchaseInvoiceNumber: 'SRCH-PI-9' } as any);
      try {
        await PaymentOut.collection.insertMany([
          ...Array.from({ length: 24 }, () =>
            row({ paidAt: when, vendorId: new Types.ObjectId(), category: 'other', reconciled: true }),
          ),
          row({
            paidAt: new Date('2025-01-01'),
            vendorId: testVendor._id,
            category: 'media_cost',
            amount: 259650,
            allocations: [{ poId, amount: 259650 }],
          }),
        ] as any[]);
        const p2 = await listOut({ page: 2 });
        assert.equal(p2.payments.length, 5);
        assert.equal(p2.total, 25);
        assert.equal(p2.totalAmount, 24000 + 259650);
        assert.equal(p2.reconciledCount, 24);
        for (const search of ['srch-pi-9', 'SRCH-PO-9', 'apex', '2,596.50']) {
          assert.equal((await listOut({ search })).total, 1, search);
        }
      } finally {
        await PurchaseOrder.collection.deleteOne({ _id: poId });
      }
    });

    it('expenses: status filter, search, totals and every category in use', async () => {
      await Expense.deleteMany({});
      try {
        await Expense.collection.insertMany([
          ...Array.from({ length: 22 }, () => row({ paidAt: when, title: 'Tea', category: 'pantry_housekeeping', reconciled: true })),
          row({ paidAt: new Date('2025-01-01'), title: 'Sign board', category: 'Diwali decor', amount: 75000 }),
        ] as any[]);
        const list = (q: Record<string, unknown>) => expenseService.list(listExpensesQuerySchema.parse(q));
        const all = await list({ limit: 20 });
        assert.equal(all.expenses.length, 20);
        assert.equal(all.total, 23);
        assert.equal(all.reconciledCount, 22);
        assert.deepEqual([...all.categories].sort(), ['Diwali decor', 'pantry_housekeeping']);
        const pending = await list({ reconciled: 'false', limit: 20 });
        assert.equal(pending.total, 1);
        assert.equal(pending.totalAmount, 75000);
        assert.equal((await list({ search: '750' })).total, 1);
        assert.equal((await list({ search: 'sign' })).total, 1);
      } finally {
        await Expense.deleteMany({});
      }
    });
  });
});
