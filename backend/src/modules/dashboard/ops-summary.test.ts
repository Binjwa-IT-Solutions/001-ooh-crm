// @ts-ignore
import assert from 'node:assert/strict';
// @ts-ignore
import { describe, it } from 'node:test';
import { buildOpsSummary, istBounds } from './ops-summary.service.js';

describe('Ops Manager summary cards', () => {
  it('totals sales (paise) and purchases (rupees) with and without GST, and profit', () => {
    const s = buildOpsSummary(
      '2026-12-01',
      '2026-12-31',
      [
        { totalAmount: 118000000, taxAmount: 18000000 }, // ₹11,80,000 incl. ₹1,80,000 GST
        { totalAmount: 2416000, taxAmount: 368542 },
      ],
      [{ totalAmount: 53100, gstAmount: 8100 }], // ₹53,100 incl. ₹8,100 GST
    );
    assert.deepEqual(s.sales, { withGst: 120416000, gst: 18368542, withoutGst: 102047458, count: 2 });
    assert.deepEqual(s.purchase, { withGst: 5310000, gst: 810000, withoutGst: 4500000, count: 1 });
    assert.deepEqual(s.profit, { withGst: 115106000, withoutGst: 97547458 });
  });

  it('uses whole India-time days and rejects bad periods', () => {
    const { start, end } = istBounds('2026-04-01', '2027-03-31');
    assert.equal(start.toISOString(), '2026-03-31T18:30:00.000Z');
    assert.equal(end.toISOString(), '2027-03-31T18:29:59.999Z');
    assert.throws(() => istBounds('2026-05-01', '2026-04-01'), /after/);
    assert.throws(() => istBounds('01-04-2026', '2026-04-30'), /YYYY-MM-DD/);
  });
});
