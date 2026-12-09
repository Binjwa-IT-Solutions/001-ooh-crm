import assert from 'node:assert/strict';
import test from 'node:test';
import mongoose from 'mongoose';

import { QuotationsService } from './quotations.service.js';
import { Quotation } from './quotations.model.js';
import { Lead } from '../leads/leads.model.js';
import { createQuotationSchema } from './quotations.validator.js';

const FAKE_CTX = { user: { id: '64b7f9a1c2d3e4f5a6b7c8d9' } } as any;

test('days inclusive and paise and tax calculation', async () => {
  const origLeadFindOne = (Lead as any).findOne;
  const origCreate = (Quotation as any).create;
  const CounterModel = mongoose.models.Counter as any;
  const origFindByIdAndUpdate = CounterModel?.findByIdAndUpdate;

  try {
    if (CounterModel) {
      CounterModel.findByIdAndUpdate = async () => ({ seq: 1 });
    }
    (Lead as any).findOne = async () => ({ _id: '64b7f9a1c2d3e4f5a6b7c8d0', companyName: 'ACME Corp' });
    (Quotation as any).create = async (payload: any) => ({
      ...payload,
      _id: '64b7f9a1c2d3e4f5a6b7c8d1',
      populate: async () => {},
    });

    const data = {
      leadId: '64b7f9a1c2d3e4f5a6b7c8d0',
      clientName: 'ACME',
      sites: [
        { siteId: '64b7f9a1c2d3e4f5a6b7c8d1', ratePerDay: 1000, startDate: '2026-08-01', endDate: '2026-08-03' },
      ],
    };

    const created = await QuotationsService.create(data as any, FAKE_CTX);
    // Legacy client sending a per-day rate: days = 3, 1000 rupees/day -> stored as a total rate of 300000 paise
    assert.equal(created.sites[0].days, 3);
    assert.equal(created.sites[0].rate, 300000);
    assert.equal(created.sites[0].amount, 300000);
    assert.equal(created.subtotal, 300000);
    // tax 18% of 300000 = 54000
    assert.equal(created.taxAmount, 54000);
    assert.equal(created.total, 354000);
    assert.equal(created.status, 'Draft');
    assert.equal(created.taxPercent, 18);
  } finally {
    (Lead as any).findOne = origLeadFindOne;
    (Quotation as any).create = origCreate;
    if (CounterModel && origFindByIdAndUpdate) {
      CounterModel.findByIdAndUpdate = origFindByIdAndUpdate;
    }
  }
});

test('rate is the total for the duration (not × days); duration and size are optional', async () => {
  const origLeadFindOne = (Lead as any).findOne;
  const origCreate = (Quotation as any).create;
  const CounterModel = mongoose.models.Counter as any;
  const origFindByIdAndUpdate = CounterModel?.findByIdAndUpdate;

  try {
    if (CounterModel) {
      CounterModel.findByIdAndUpdate = async () => ({ seq: 3 });
    }
    (Lead as any).findOne = async () => ({ _id: '64b7f9a1c2d3e4f5a6b7c8d0', companyName: 'ACME Corp' });
    (Quotation as any).create = async (payload: any) => ({ ...payload, populate: async () => {} });

    const input = createQuotationSchema.parse({
      leadId: '64b7f9a1c2d3e4f5a6b7c8d0',
      sites: [
        { description: 'Vijay Nagar hoarding', rate: 50000, days: 30, taxPercent: 18 },
        { description: 'Bypass unipole', rate: 20000, days: '', size: '' },
      ],
    });

    const created = await QuotationsService.create(input as any, FAKE_CTX);
    assert.equal(created.sites[0].rate, 5000000);
    assert.equal(created.sites[0].days, 30);
    assert.equal(created.sites[0].amount, 5000000, '30 days does not multiply the rate');
    assert.equal(created.sites[1].days, null, 'duration is optional');
    assert.equal(created.sites[1].size, '');
    assert.equal(created.sites[1].amount, 2000000);
    assert.equal(created.subtotal, 7000000);
  } finally {
    (Lead as any).findOne = origLeadFindOne;
    (Quotation as any).create = origCreate;
    if (CounterModel && origFindByIdAndUpdate) {
      CounterModel.findByIdAndUpdate = origFindByIdAndUpdate;
    }
  }
});

test('a line without a rate is rejected with a clear message', () => {
  const result = createQuotationSchema.safeParse({
    leadId: '64b7f9a1c2d3e4f5a6b7c8d0',
    sites: [{ description: 'Hoarding' }],
  });
  assert.equal(result.success, false);
  assert.ok(!result.success && result.error.issues.some((i) => i.message === 'Enter the rate for this site'));
});

test('per-line GST rate, typed-in site and size are kept', async () => {
  const origLeadFindOne = (Lead as any).findOne;
  const origCreate = (Quotation as any).create;
  const CounterModel = mongoose.models.Counter as any;
  const origFindByIdAndUpdate = CounterModel?.findByIdAndUpdate;

  try {
    if (CounterModel) {
      CounterModel.findByIdAndUpdate = async () => ({ seq: 2 });
    }
    (Lead as any).findOne = async () => ({ _id: '64b7f9a1c2d3e4f5a6b7c8d0', companyName: 'ACME Corp' });
    (Quotation as any).create = async (payload: any) => ({ ...payload, populate: async () => {} });

    const input = createQuotationSchema.parse({
      leadId: '64b7f9a1c2d3e4f5a6b7c8d0',
      sites: [
        { siteId: '', description: 'Vijay Nagar Square Hoarding', size: '20 x 10 ft', ratePerDay: 1000, days: 10, taxPercent: 5 },
      ],
    });
    const created = await QuotationsService.create(input, FAKE_CTX);

    assert.equal(created.sites[0].siteId, null);
    assert.equal(created.sites[0].description, 'Vijay Nagar Square Hoarding');
    assert.equal(created.sites[0].size, '20 x 10 ft');
    // 10 days x ₹1000 = ₹10,000 → 5% GST = ₹500
    assert.equal(created.subtotal, 1000000);
    assert.equal(created.taxAmount, 50000);
    assert.equal(created.taxPercent, 5);
    assert.equal(created.total, 1050000);

    // Neither a site nor a name: rejected.
    assert.throws(() =>
      createQuotationSchema.parse({
        leadId: '64b7f9a1c2d3e4f5a6b7c8d0',
        sites: [{ siteId: '', description: '', ratePerDay: 1000 }],
      }),
    );
  } finally {
    (Lead as any).findOne = origLeadFindOne;
    (Quotation as any).create = origCreate;
    if (CounterModel && origFindByIdAndUpdate) {
      CounterModel.findByIdAndUpdate = origFindByIdAndUpdate;
    }
  }
});

test('only Draft can be edited', async () => {
  const origFindOne = (Quotation as any).findOne;
  try {
    (Quotation as any).findOne = () => ({
      _id: '64b7f9a1c2d3e4f5a6b7c8d9',
      status: 'Sent',
      sites: [],
      subtotal: 0,
      taxAmount: 0,
      total: 0,
      save: async () => ({}),
    });

    let thrown = false;
    try {
      await QuotationsService.update('64b7f9a1c2d3e4f5a6b7c8d9', { clientName: 'X' }, FAKE_CTX);
    } catch (err: any) {
      thrown = true;
      assert.ok(/Only Draft/.test(err.message));
    }
    assert.ok(thrown, 'Expected validation error when editing non-Draft');
  } finally {
    (Quotation as any).findOne = origFindOne;
  }
});

test('send generates 32-character trackingToken and sets status to Sent', async () => {
  const origFindOne = (Quotation as any).findOne;
  try {
    const mockDoc: any = {
      _id: '64b7f9a1c2d3e4f5a6b7c8d9',
      status: 'Draft',
      save: async function () { return this; },
    };
    (Quotation as any).findOne = () => mockDoc;

    const result = await QuotationsService.send('64b7f9a1c2d3e4f5a6b7c8d9', 'client@test.com', 'Please review', FAKE_CTX);

    assert.equal(result.quotation.status, 'Sent');
    assert.equal(typeof result.trackingToken, 'string');
    assert.equal(result.trackingToken.length, 32);
    assert.equal(result.publicUrl, `/q/${result.trackingToken}`);
  } finally {
    (Quotation as any).findOne = origFindOne;
  }
});

test('acceptPublic rejects expired proposal', async () => {
  const origFindOne = (Quotation as any).findOne;
  try {
    const pastDate = new Date(Date.now() - 24 * 60 * 60 * 1000); // yesterday
    const mockDoc: any = {
      _id: '64b7f9a1c2d3e4f5a6b7c8d9',
      status: 'Sent',
      validUntil: pastDate,
      save: async function () { return this; },
    };
    (Quotation as any).findOne = () => mockDoc;

    let thrown = false;
    try {
      await QuotationsService.acceptPublic('expired-token');
    } catch (err: any) {
      thrown = true;
      assert.ok(/expired/.test(err.message));
    }
    assert.ok(thrown, 'Expected expired validation error');
  } finally {
    (Quotation as any).findOne = origFindOne;
  }
});
