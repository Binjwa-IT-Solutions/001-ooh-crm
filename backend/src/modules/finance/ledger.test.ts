// @ts-ignore
import assert from 'node:assert/strict';
// @ts-ignore
import { describe, it } from 'node:test';
import { buildLedger, partyStatement, partySummary, clientKey, vendorKey } from './services/ledger.service.js';

/** Reports → Ledger builder (pure, no database). Invoices / payments in paise, POs in rupees. */
const src = {
  invoices: [
    { _id: 'si1', type: 'sales_invoice', invoiceNumber: 'INV-001', invoiceDate: new Date('2026-12-10T00:00:00Z'), partyId: 'p1', partyName: 'tarun', gstin: '23abcde1234f1z5', totalAmount: 82600000 },
    { _id: 'si2', type: 'sales_invoice', invoiceNumber: 'INV-002', invoiceDate: new Date('2026-11-05T00:00:00Z'), partyId: 'p1', partyName: 'tarun', gstin: '', totalAmount: 14000 },
    { _id: 'pf1', type: 'proforma', invoiceNumber: 'PI-001', invoiceDate: new Date('2026-12-01T00:00:00Z'), partyId: 'p1', partyName: 'tarun', totalAmount: 50000 },
    // No saved party: keyed by name
    { _id: 'si3', type: 'sales_invoice', invoiceNumber: 'INV-003', invoiceDate: new Date('2026-12-11T00:00:00Z'), partyId: null, partyName: 'Walk-in Ravi', totalAmount: 11800 },
  ],
  paymentsIn: [
    { _id: 'r1', invoiceId: 'si1', amount: 82600000, receivedAt: new Date('2026-12-12T00:00:00Z'), method: 'bank_transfer', transactionId: 'UTR123' },
    { _id: 'r2', invoiceId: 'si2', amount: 9500, receivedAt: new Date('2026-11-20T00:00:00Z'), method: 'cash' },
    // Not tied to an invoice: goes to its lead
    { _id: 'r3', invoiceId: null, clientId: 'lead9', amount: 100000, receivedAt: new Date('2026-12-02T00:00:00Z'), method: 'upi' },
  ],
  purchases: [
    { _id: 'po1', documentType: 'purchase_order', poNumber: 'PO-001', poDate: new Date('2026-12-01T00:00:00Z'), vendorId: 'v1', vendorName: 'CM ADDMEDIA', totalAmount: 2596 },
    { _id: 'pi1', documentType: 'purchase_invoice', poNumber: 'PO-002', purchaseInvoiceNumber: 'MO-PI-2026-0001', vendorInvoiceNumber: '113', purchaseInvoiceDate: new Date('2026-12-04T00:00:00Z'), vendorId: 'v1', vendorName: 'CM ADDMEDIA', vendorGstin: '27ACBPZ7731L1ZY', totalAmount: 2596.5 },
  ],
  paymentsOut: [
    { _id: 'p1', vendorId: 'v1', amount: 200000, paidAt: new Date('2026-12-06T00:00:00Z'), method: 'cheque', transactionId: '' },
    // Vendor only known from a payment
    { _id: 'p2', vendorId: 'v2', amount: 50000, paidAt: new Date('2026-12-07T00:00:00Z'), method: 'cash' },
  ],
  vendors: new Map([
    ['v1', { name: 'CM ADDMEDIA', gstin: '' }],
    ['v2', { name: 'Satlink Advertising', gstin: '19AAJCS4795GIZQ' }],
  ]),
  leads: new Map([['lead9', 'Puja Advertising Agency']]),
};

describe('Ledger', () => {
  const parties = buildLedger(src);

  it('lists every client and vendor once', () => {
    assert.deepEqual([...parties.keys()].sort(), [
      clientKey('lead9', ''),
      clientKey(null, 'Walk-in Ravi'),
      clientKey('p1', 'tarun'),
      vendorKey('v1'),
      vendorKey('v2'),
    ].sort());
    assert.equal(parties.get(clientKey('lead9', ''))!.name, 'Puja Advertising Agency');
    assert.equal(parties.get(vendorKey('v2'))!.name, 'Satlink Advertising');
    assert.equal(parties.get(clientKey('p1', 'tarun'))!.gstin, '23ABCDE1234F1Z5');
  });

  it('client: sales invoices debit, receipts credit, proforma shown but not counted', () => {
    const p = parties.get(clientKey('p1', 'tarun'))!;
    assert.deepEqual(
      p.entries.map((e) => [e.date, e.vchType, e.vchNo, e.debit, e.credit, e.counted]),
      [
        ['2026-11-05', 'Sales Invoice', 'INV-002', 140, 0, true],
        ['2026-11-20', 'Receipt', 'RCPT-' + 'r2'.toUpperCase(), 0, 95, true],
        ['2026-12-01', 'Proforma Invoice', 'PI-001', 500, 0, false],
        ['2026-12-10', 'Sales Invoice', 'INV-001', 826000, 0, true],
        ['2026-12-12', 'Receipt', 'UTR123', 0, 826000, true],
      ],
    );
    const s = partySummary(p, {});
    assert.equal(s.debit, 826140);
    assert.equal(s.credit, 826095);
    assert.equal(s.balance, 45); // they still owe ₹45
    assert.equal(s.vouchers, 5);
  });

  it('vendor: purchase invoices credit, payments debit, purchase orders not counted', () => {
    const v = parties.get(vendorKey('v1'))!;
    assert.deepEqual(
      v.entries.map((e) => [e.vchType, e.vchNo, e.debit, e.credit, e.counted]),
      [
        ['Purchase Order', 'PO-001', 0, 2596, false],
        ['Purchase Invoice', 'MO-PI-2026-0001', 0, 2596.5, true],
        ['Payment', 'PMT-P1', 2000, 0, true],
      ],
    );
    assert.equal(v.gstin, '27ACBPZ7731L1ZY');
    assert.equal(partySummary(v, {}).balance, -596.5); // we still owe ₹596.50 (Cr)
  });

  it('a period carries the earlier balance in as the opening balance', () => {
    const st = partyStatement(parties.get(clientKey('p1', 'tarun'))!, { from: '2026-12-01', to: '2026-12-31' });
    assert.equal(st.opening, 45); // Nov: 140 billed − 95 received
    assert.deepEqual(st.entries.map((e) => e.vchNo), ['PI-001', 'INV-001', 'UTR123']);
    assert.deepEqual(st.totals, { debit: 826000, credit: 826000 });
    assert.equal(st.closing, 45);
  });
});
