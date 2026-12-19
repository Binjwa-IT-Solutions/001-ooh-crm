import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';

import { connectDatabase, disconnectDatabase, assertTestDatabase } from '../../core/db/connect.js';
import type { RequestContext } from '../../core/context.js';
import { AuthUser } from '../../core/auth/auth-model.js';
import { Vendor } from '../vendors/vendor.model.js';
import { PurchaseOrder } from './purchase-order.model.js';
import { PaymentOut } from '../finance/models/paymentOut.model.js';
import { paymentOutService } from '../finance/services/paymentOut.service.js';
import {
  cancelPurchaseOrder,
  convertToPurchaseInvoice,
  createPurchaseOrder,
  duplicatePurchaseOrder,
  getPurchaseOrderById,
  issuePurchaseOrder,
  recordPurchaseOrderPayment,
  updatePurchaseOrder,
} from './purchase-order.service.js';

/** Quick actions on the Invoices page: audit trail, duplicate, edit after issue. */
describe('Purchase order quick actions', () => {
  let ctx: RequestContext;
  let vendorId: string;

  before(async () => {
    await connectDatabase({ isTestConnection: true });
  });
  after(async () => {
    await disconnectDatabase();
  });

  beforeEach(async () => {
    assertTestDatabase();
    await PurchaseOrder.deleteMany({});
    await PaymentOut.deleteMany({});
    await Vendor.deleteMany({});
    await AuthUser.deleteMany({});
    const user = await AuthUser.create({
      email: 'finance@po.test',
      passwordHash: 'hash123',
      role: 'finance',
      name: 'Finance Person',
      status: 'Active',
    });
    ctx = { user: { id: String(user._id), email: user.email, name: 'Finance Person', role: 'finance', permissions: [] } } as unknown as RequestContext;
    const vendor = await Vendor.create({
      name: 'Apex Billboard Networks',
      vendorType: 'Company',
      registrationStatus: 'Registered',
      primaryContact: { name: 'Vendor Bob', designation: 'Manager', mobileNumber: '9876543210', email: 'apex@po.test' },
      state: 'Maharashtra',
      citiesServed: ['Mumbai'],
      status: 'Active',
    });
    vendorId = String(vendor._id);
  });

  const newPO = () =>
    createPurchaseOrder(
      { vendorId, lineItems: [{ item: 'Hoarding', qty: 1, rate: 10000, tax: 18 }] } as never,
      ctx,
    );

  it('records an audit trail from creation through edits and issue', async () => {
    const po = await newPO();
    assert.equal(po.editHistory?.length, 1);
    assert.match(po.editHistory![0].changesSummary, /Purchase Order created/);
    assert.equal(po.editHistory![0].modifiedByName, 'Finance Person');

    const edited = await updatePurchaseOrder(String(po._id), { lineItems: [{ item: 'Hoarding', qty: 2, rate: 10000, tax: 18 }] } as never, ctx);
    assert.match(edited.editHistory!.at(-1)!.changesSummary, /Total: ₹11,800 → ₹23,600/);

    const issued = await issuePurchaseOrder(String(po._id), ctx);
    assert.match(issued.editHistory!.at(-1)!.changesSummary, /issued/);
  });

  it('can be edited after it is issued (logged), but not once cancelled', async () => {
    const po = await newPO();
    await issuePurchaseOrder(String(po._id), ctx);
    const edited = await updatePurchaseOrder(String(po._id), { roundOff: 0.4 } as never, ctx);
    assert.equal(edited.status, 'Issued');
    assert.equal(edited.editHistory!.at(-1)!.note, 'Edited after issue');

    await cancelPurchaseOrder(String(po._id), ctx);
    await assert.rejects(() => updatePurchaseOrder(String(po._id), { roundOff: 0 } as never, ctx), /cancelled/i);
  });

  it('duplicates into a new Draft with its own number', async () => {
    const po = await newPO();
    await issuePurchaseOrder(String(po._id), ctx);
    const copy = await duplicatePurchaseOrder(String(po._id), ctx);
    assert.notEqual(String(copy._id), String(po._id));
    assert.notEqual(copy.poNumber, po.poNumber);
    assert.equal(copy.status, 'Draft');
    assert.equal(copy.totalAmount, po.totalAmount);
    assert.equal(copy.lineItems.length, 1);
    assert.equal(copy.editHistory?.length, 1);
    assert.match(copy.editHistory![0].changesSummary, new RegExp(`Duplicated from ${po.poNumber}`));
  });

  it('a vendor payment fills the oldest purchase invoice first; the rest is an advance', async () => {
    const newPI = async (date: string) => {
      const po = await newPO(); // ₹11,800
      await issuePurchaseOrder(String(po._id), ctx);
      return convertToPurchaseInvoice(String(po._id), { invoiceDate: date } as never, ctx);
    };
    const older = await newPI('2026-11-01');
    const newer = await newPI('2026-12-01');

    // Recorded from the newer bill's page: ₹11,800 clears the older one, ₹3,200 goes on the newer.
    const res = await recordPurchaseOrderPayment(String(newer._id), { amount: 15000, paidAt: new Date(), method: 'bank_transfer' } as never, ctx);
    assert.equal(res.order.paidAmount, 3200);
    assert.equal(res.order.paymentStatus, 'Partial');
    assert.equal(res.payments[0].amount, 3200);
    assert.equal(res.payments[0].paymentTotal, 15000);
    const o = await getPurchaseOrderById(String(older._id));
    assert.equal(o.paymentStatus, 'Paid');

    // ₹10,000 more: ₹8,600 clears the newer bill, ₹1,400 is an advance.
    const more = await paymentOutService.createPartyPaymentOut(
      { vendorId, amount: 1000000, paidAt: new Date(), method: 'upi', category: 'media_cost', attachments: [] },
      ctx,
    );
    assert.equal(more.advance, 140000);
    assert.equal((await getPurchaseOrderById(String(newer._id))).paymentStatus, 'Paid');

    // Cancelling the older bill moves its money onto the newer one and the advance.
    await cancelPurchaseOrder(String(older._id), ctx);
    const after = await paymentOutService.getPaymentOutById(more.id, ctx);
    assert.equal(after.allocations.length, 0);
    assert.equal(after.advance, 1000000);
  });
});
