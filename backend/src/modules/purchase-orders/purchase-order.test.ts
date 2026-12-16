import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';

import { connectDatabase, disconnectDatabase, assertTestDatabase } from '../../core/db/connect.js';
import type { RequestContext } from '../../core/context.js';
import { AuthUser } from '../../core/auth/auth-model.js';
import { Vendor } from '../vendors/vendor.model.js';
import { PurchaseOrder } from './purchase-order.model.js';
import {
  cancelPurchaseOrder,
  createPurchaseOrder,
  duplicatePurchaseOrder,
  issuePurchaseOrder,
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
});
