// @ts-ignore
import assert from 'node:assert/strict';
// @ts-ignore
import { describe, it } from 'node:test';
import { buildPurchaseGstReport, buildSalesGstReport, rangeBounds } from './services/gstReports.service.js';

/** Reports → Tax: GSTR-1 / B2B / B2CS / GSTR-2 builders (pure, no database). */
const range = { from: '2026-05-01', to: '2026-05-31' };

// Sales invoices as stored: money in paise; taxAmount per line is what the invoice saved.
const salesInvoices = [
  {
    // B2B, intra-state, two rates → two rows
    _id: 'inv1',
    invoiceNumber: 'MO/26-27/12',
    invoiceDate: new Date('2026-05-28T00:00:00Z'),
    partyName: 'LAXMI AKS JEWELLERY LLP',
    gstin: '24AALFL9262C1ZA',
    placeOfSupply: 'Gujarat (24)',
    totalAmount: 10959000 + 693000,
    items: [
      { quantity: 1, rate: 8700000, discount: 0, taxPercent: 18, taxType: 'IGST', taxAmount: 1566000 },
      { quantity: 1, rate: 660000, discount: 0, taxPercent: 5, taxType: 'IGST', taxAmount: 33000 },
    ],
  },
  {
    // B2B, intra-state (CGST + SGST), line discount, odd paisa of tax
    _id: 'inv2',
    invoiceNumber: 'MO/26-27/11',
    invoiceDate: new Date('2026-05-22T00:00:00Z'),
    partyName: 'Shubhashish Homes Developer Private Limited',
    gstin: '23ABFCS5789K1ZQ',
    placeOfSupply: 'Madhya Pradesh (23)',
    totalAmount: 118000001,
    items: [{ quantity: 2, rate: 50000500, discount: 1000, taxPercent: 18, taxType: 'GST', taxAmount: 18000001 }],
  },
  {
    // B2C (no GSTIN), MP, 5%
    _id: 'inv3',
    invoiceNumber: 'MO/25-26/150',
    invoiceDate: new Date('2026-05-07T00:00:00Z'),
    partyName: 'Deepu Kumar',
    gstin: '',
    placeOfSupply: 'Madhya Pradesh (23)',
    totalAmount: 186600,
    items: [{ quantity: 1, rate: 177700, discount: 0, taxPercent: 5, taxType: 'GST', taxAmount: 8885 }],
  },
  {
    // B2C, same state + rate → grouped with inv3 in B2CS
    _id: 'inv4',
    invoiceNumber: 'MO/25-26/151',
    invoiceDate: new Date('2026-05-08T00:00:00Z'),
    partyName: 'Walk-in',
    gstin: '',
    placeOfSupply: 'Madhya Pradesh (23)',
    totalAmount: 105000,
    items: [{ quantity: 1, rate: 100000, discount: 0, taxPercent: 5, taxType: 'GST', taxAmount: 5000 }],
  },
];

describe('GST reports — sales (GSTR-1 / B2B / B2CS)', () => {
  const r = buildSalesGstReport(range, salesInvoices);

  it('GSTR-1 has one row per invoice per rate, sorted by date', () => {
    assert.deepEqual(
      r.gstr1.rows.map((x) => [x.invoiceNumber, x.rate, x.firstOfInvoice]),
      [
        ['MO/25-26/150', 5, true],
        ['MO/25-26/151', 5, true],
        ['MO/26-27/11', 18, true],
        ['MO/26-27/12', 5, true],
        ['MO/26-27/12', 18, false],
      ],
    );
  });

  it('splits GST into CGST + SGST (odd paisa to SGST) and keeps IGST whole', () => {
    const shubh = r.gstr1.rows.find((x) => x.invoiceNumber === 'MO/26-27/11')!;
    // taxable = round(2 × 500005.00) − 10.00 = 1000000.00
    assert.equal(shubh.taxable, 1000000);
    assert.equal(shubh.cgst, 90000);
    assert.equal(shubh.sgst, 90000.01);
    assert.equal(shubh.igst, 0);
    assert.equal(shubh.totalTax, 180000.01);
    assert.equal(shubh.stateCode, '23');
    assert.equal(shubh.stateName, 'Madhya Pradesh');

    const laxmi18 = r.gstr1.rows.find((x) => x.invoiceNumber === 'MO/26-27/12' && x.rate === 18)!;
    assert.equal(laxmi18.taxable, 87000);
    assert.equal(laxmi18.igst, 15660);
    assert.equal(laxmi18.cgst + laxmi18.sgst, 0);
    assert.equal(laxmi18.stateCode, '24');
  });

  it('totals count each invoice value once', () => {
    assert.equal(r.gstr1.totals.invoiceValue, (10959000 + 693000 + 118000001 + 186600 + 105000) / 100);
    assert.equal(r.gstr1.totals.taxable, 1777 + 1000 + 1000000 + 6600 + 87000);
  });

  it('B2B has only GSTIN invoices, with the summary counts', () => {
    assert.ok(r.b2b.rows.every((x) => x.gstin));
    assert.equal(r.b2b.rows.length, 3);
    assert.equal(r.b2b.summary.recipients, 2);
    assert.equal(r.b2b.summary.invoices, 2);
    assert.equal(r.b2b.summary.taxable, 1000000 + 6600 + 87000);
    assert.equal(r.b2b.summary.invoiceValue, (10959000 + 693000 + 118000001) / 100);
  });

  it('B2CS groups no-GSTIN sales by place of supply + rate', () => {
    assert.deepEqual(r.b2cs.rows, [
      { type: 'OE', stateCode: '23', stateName: 'Madhya Pradesh', rate: 5, taxable: 2777, cess: 0 },
    ]);
    assert.equal(r.b2cs.summary.taxable, 2777);
  });

  it('falls back to the GSTIN state, then the company state, for the place of supply', () => {
    const rep = buildSalesGstReport(range, [
      { _id: 'a', invoiceNumber: 'A', invoiceDate: '2026-05-02', partyName: 'X', gstin: '29AADCO9630N1ZS', placeOfSupply: '', totalAmount: 0, items: [] },
      { _id: 'b', invoiceNumber: 'B', invoiceDate: '2026-05-03', partyName: 'Y', gstin: '', placeOfSupply: '', totalAmount: 0, items: [] },
    ]);
    assert.deepEqual(rep.gstr1.rows.map((x) => [x.stateCode, x.stateName, x.rate, x.taxable]), [
      ['29', 'Karnataka', 0, 0],
      ['23', 'Madhya Pradesh', 0, 0],
    ]);
  });
});

describe('GST reports — purchase (GSTR-2)', () => {
  it('builds rows from purchase invoices (rupees), with the vendor bill number', () => {
    const r = buildPurchaseGstReport(range, [
      {
        _id: 'po1',
        purchaseInvoiceNumber: 'MO-PI-2026-0001',
        vendorInvoiceNumber: '124',
        purchaseInvoiceDate: new Date('2026-05-04T00:00:00Z'),
        vendorName: 'CENTURY BUSINESS MEDIA LIMITED',
        vendorGstin: '10AABCC4111G1ZM',
        totalAmount: 60652,
        lineItems: [
          { amount: 29000, tax: 18, taxType: 'IGST' },
          { amount: 22400, tax: 18, taxType: 'IGST' },
        ],
      },
      {
        _id: 'po2',
        poNumber: 'PO-7',
        vendorInvoiceNumber: '',
        poDate: new Date('2026-05-03T00:00:00Z'),
        vendorName: 'Local Printer',
        vendorGstin: '23AAAAA0000A1Z5',
        totalAmount: 1180,
        lineItems: [{ amount: 1000, tax: 18, taxType: 'GST' }],
      },
    ]);
    const rows = r.gstr2.rows;
    assert.deepEqual(rows.map((x) => x.invoiceNumber), ['PO-7', 'MO-PI-2026-0001']);
    const century = rows[1];
    assert.equal(century.originalInvoiceNumber, '124');
    assert.equal(century.stateCode, '10');
    assert.equal(century.stateName, 'Bihar');
    assert.equal(century.taxable, 51400);
    assert.equal(century.igst, 9252);
    assert.equal(century.invoiceValue, 60652);
    const local = rows[0];
    assert.equal(local.cgst, 90);
    assert.equal(local.sgst, 90);
    assert.equal(r.gstr2.totals.totalTax, 9252 + 180);
  });
});

describe('GST reports — period', () => {
  it('uses India-time day bounds, inclusive of the last day', () => {
    const { start, end } = rangeBounds({ from: '2026-05-01', to: '2026-05-31' });
    assert.equal(start.toISOString(), '2026-04-30T18:30:00.000Z');
    assert.equal(end.toISOString(), '2026-05-31T18:30:00.000Z');
  });
});
