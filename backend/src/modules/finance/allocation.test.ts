// @ts-ignore
import assert from 'node:assert/strict';
// @ts-ignore
import { describe, it } from 'node:test';
import { allocateFifo, previewFifo, type FifoBill, type FifoPayment } from './services/allocation.service.js';

/** Party FIFO allocation (pure, no database). Amounts in paise. */
const L = (rupees: number) => rupees * 100;

// Shubhashish Homes, from the ledger: #152 (₹11,80,000, ₹11,70,000 already received),
// #11 (₹11,80,000), #13 (₹24,160).
const bills: FifoBill[] = [
  { id: 'inv13', number: '13', date: '2026-05-28', total: L(24160), campaignId: 'cB' },
  { id: 'inv152', number: '152', date: '2026-05-02', total: L(1180000), campaignId: 'cA' },
  { id: 'inv11', number: '11', date: '2026-05-22', total: L(1180000), campaignId: null },
];
const first: FifoPayment = { id: 'r1', date: '2026-05-07', amount: L(1170000) };

const parts = (r: ReturnType<typeof allocateFifo>, id: string) =>
  (r.allocations.get(id) ?? []).map((a) => [a.billId, a.amount / 100]);

describe('Party FIFO allocation', () => {
  it('fills the oldest bill first and spills over to the next (screenshot case)', () => {
    const r = allocateFifo(bills, [first, { id: 'r2', date: '2026-06-09', amount: L(1191960) }]);
    assert.deepEqual(parts(r, 'r1'), [['inv152', 1170000]]);
    assert.deepEqual(parts(r, 'r2'), [
      ['inv152', 10000],
      ['inv11', 1180000],
      ['inv13', 1960],
    ]);
    assert.equal(r.received.get('inv152'), L(1180000));
    assert.equal(r.received.get('inv11'), L(1180000));
    assert.equal(r.received.get('inv13'), L(1960));
    assert.equal(r.totalAdvance, 0);
  });

  it('carries the campaign of each bill on its allocation', () => {
    const r = allocateFifo(bills, [{ id: 'r', date: '2026-06-01', amount: L(1180000 + 1180000 + 100) }]);
    assert.deepEqual(
      (r.allocations.get('r') ?? []).map((a) => a.campaignId),
      ['cA', null, 'cB'],
    );
  });

  it('keeps money above every balance as an advance', () => {
    const r = allocateFifo(bills, [{ id: 'big', date: '2026-06-01', amount: L(2400000) }]);
    assert.equal(r.advance.get('big'), L(2400000 - 1180000 - 1180000 - 24160));
    assert.equal(r.totalAdvance, L(15840));
    assert.equal(r.received.get('inv13'), L(24160));
  });

  it('a new bill takes the advance', () => {
    const pay = [{ id: 'big', date: '2026-06-01', amount: L(2400000) }];
    const withNew = allocateFifo([...bills, { id: 'inv30', number: '30', date: '2026-06-30', total: L(1180000) }], pay);
    assert.equal(withNew.received.get('inv30'), L(15840));
    assert.equal(withNew.totalAdvance, 0);
  });

  it('deleting or shrinking an earlier payment shifts later ones onto the older bills', () => {
    const later = { id: 'r2', date: '2026-06-09', amount: L(1191960) };
    // r1 deleted: r2 now starts on #152.
    const gone = allocateFifo(bills, [later]);
    assert.deepEqual(parts(gone, 'r2'), [
      ['inv152', 1180000],
      ['inv11', 11960],
    ]);
    // r1 edited down to ₹11,00,000.
    const smaller = allocateFifo(bills, [{ ...first, amount: L(1100000) }, later]);
    assert.deepEqual(parts(smaller, 'r2'), [
      ['inv152', 80000],
      ['inv11', 1111960],
    ]);
  });

  it('orders same-day bills by number and same-day payments by creation', () => {
    const r = allocateFifo(
      [
        { id: 'b10', number: 'INV-010', date: '2026-01-01', total: 100 },
        { id: 'b9', number: 'INV-009', date: '2026-01-01', total: 100 },
      ],
      [
        { id: 'p2', date: '2026-02-01', createdAt: '2026-02-01T10:00:00Z', amount: 100 },
        { id: 'p1', date: '2026-02-01', createdAt: '2026-02-01T09:00:00Z', amount: 100 },
      ],
    );
    assert.deepEqual(parts(r, 'p1'), [['b9', 1]]);
    assert.deepEqual(parts(r, 'p2'), [['b10', 1]]);
  });

  it('vendor bills work the same way (purchase invoices in paise)', () => {
    const r = allocateFifo(
      [
        { id: 'pi2', number: 'MO-PI-2026-0002', date: '2026-12-04', total: L(2596.5) },
        { id: 'pi1', number: 'MO-PI-2026-0001', date: '2026-11-04', total: L(1000) },
      ],
      [{ id: 'pay', date: '2026-12-06', amount: L(2000) }],
    );
    assert.deepEqual(parts(r, 'pay'), [
      ['pi1', 1000],
      ['pi2', 1000],
    ]);
  });

  it('previewFifo spreads a new amount over remaining balances', () => {
    const p = previewFifo(
      [
        { id: 'inv11', number: '11', date: '2026-05-22', total: L(1180000), balance: L(1180000) },
        { id: 'inv152', number: '152', date: '2026-05-02', total: L(1180000), balance: L(10000) },
        { id: 'inv13', number: '13', date: '2026-05-28', total: L(24160), balance: L(24160) },
      ],
      L(1191960),
    );
    assert.deepEqual(
      p.parts.map((a) => [a.billId, a.amount / 100]),
      [
        ['inv152', 10000],
        ['inv11', 1180000],
        ['inv13', 1960],
      ],
    );
    assert.equal(p.advance, 0);
  });
});
