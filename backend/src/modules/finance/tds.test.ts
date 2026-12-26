import assert from 'node:assert/strict';
import test from 'node:test';

import { TDS_SECTIONS, solveTds, suggestedTdsRate, suggestedVendorTds, tdsBaseOf, type TdsBill } from './services/tds.service.js';

const rs = (n: number) => Math.round(n * 100); // rupees → paise
const bill = (id: string, day: number, taxable: number, gstPct: number): TdsBill => ({
  id,
  number: id,
  date: new Date(2026, 3, day),
  taxable: rs(taxable),
  total: rs(taxable * (1 + gstPct / 100)),
});
const when = new Date(2026, 5, 1);

test('TDS is on the amount without GST: ₹1,00,000 + 18% GST at 2% = ₹2,000', () => {
  const r = solveTds({ bills: [bill('A', 1, 100000, 18)], others: [], date: when, bank: rs(116000), ratePct: 2 });
  assert.equal(r.tdsAmount, rs(2000));
  assert.equal(r.base, rs(100000));
  assert.equal(r.settled, rs(118000)); // bank + TDS clears the whole bill
  assert.equal(r.advance, 0);
});

test('a smaller payment settles a smaller slice and the TDS follows it', () => {
  // Bank ₹58,000 + TDS settles ₹59,000 of the bill: base 59,000 ÷ 1.18 = 50,000, TDS 2% = 1,000
  const r = solveTds({ bills: [bill('A', 1, 100000, 18)], others: [], date: when, bank: rs(58000), ratePct: 2 });
  assert.equal(r.tdsAmount, rs(1000));
  assert.equal(r.base, rs(50000));
  assert.equal(r.settled, rs(59000));
});

test('a payment over several bills uses each bill’s own GST rate (oldest first)', () => {
  // A: ₹10,000 + 5% = 10,500; B: ₹10,000 + 18% = 11,800. Settling both = 22,300, base 20,000.
  const bills = [bill('A', 1, 10000, 5), bill('B', 2, 10000, 18)];
  const r = solveTds({ bills, others: [], date: when, bank: rs(21900), ratePct: 2 });
  assert.equal(r.tdsAmount, rs(400));
  assert.equal(r.base, rs(20000));
  assert.deepEqual(r.parts.map((p) => p.billId), ['A', 'B']);
});

test('earlier payments of the party fill the oldest bills first', () => {
  const bills = [bill('A', 1, 10000, 18), bill('B', 2, 10000, 18)];
  // An earlier payment already cleared bill A (11,800); this one lands on B.
  const others = [{ id: 'p0', date: new Date(2026, 4, 1), amount: rs(11800) }];
  const r = solveTds({ bills, others, date: when, bank: rs(11600), ratePct: 2 });
  assert.equal(r.tdsAmount, rs(200)); // 2% of B's ₹10,000
  assert.equal(r.settled, rs(11800)); // clears B exactly
  assert.deepEqual(r.parts.map((p) => p.billId), ['B']);
});

test('TDS typed by hand is used as it is', () => {
  const r = solveTds({ bills: [bill('A', 1, 100000, 18)], others: [], date: when, bank: rs(116500), ratePct: 2, manualTds: rs(1500) });
  assert.equal(r.tdsAmount, rs(1500));
  assert.equal(r.settled, rs(118000));
});

test('money beyond every bill is an advance and carries no TDS', () => {
  const r = solveTds({ bills: [], others: [], date: when, bank: rs(11800), ratePct: 10 });
  assert.equal(r.advance, r.settled);
  assert.equal(r.base, 0);
  assert.equal(r.tdsAmount, 0);
  assert.equal(r.tdsAmount, Math.round(r.base * 0.1));
  assert.equal(r.settled, rs(11800) + r.tdsAmount);
});

test('only the part that lands on a bill carries TDS; the extra is advance without TDS', () => {
  // One bill ₹1,000 + 18% = 1,180. Bank 2,000: TDS 2% of 1,000 = 20, bill clears, the rest is advance.
  const r = solveTds({ bills: [bill('A', 1, 1000, 18)], others: [], date: when, bank: rs(2000), ratePct: 2 });
  assert.equal(r.tdsAmount, rs(20));
  assert.equal(r.base, rs(1000));
  assert.equal(r.settled, rs(2020));
  assert.equal(r.advance, rs(2020) - rs(1180));
});

test('no TDS % means no TDS', () => {
  const r = solveTds({ bills: [bill('A', 1, 1000, 18)], others: [], date: when, bank: rs(1180), ratePct: 0 });
  assert.equal(r.tdsAmount, 0);
  assert.equal(r.settled, rs(1180));
});

test('default TDS % follows the client type', () => {
  assert.equal(suggestedTdsRate('Individual'), 1);
  assert.equal(suggestedTdsRate('Sole Proprietorship'), 1);
  assert.equal(suggestedTdsRate('Partnership Firm'), 2);
  assert.equal(suggestedTdsRate('LLP'), 2);
  assert.equal(suggestedTdsRate('Private Limited Company'), 2);
  assert.equal(suggestedTdsRate('Others'), null);
  assert.equal(suggestedTdsRate(undefined), null);
});

test('vendor TDS: 194C at 1% for individuals / proprietors, 2% for firms and companies', () => {
  assert.deepEqual(suggestedVendorTds('Individual'), { section: '194C', rate: 1 });
  assert.deepEqual(suggestedVendorTds('Sole Proprietorship'), { section: '194C', rate: 1 });
  assert.deepEqual(suggestedVendorTds('Private Limited Company'), { section: '194C', rate: 2 });
  assert.deepEqual(suggestedVendorTds(null), { section: '194C', rate: 2 });
  assert.ok(TDS_SECTIONS.some((x) => x.section === '194J' && x.rate === 10));
});
