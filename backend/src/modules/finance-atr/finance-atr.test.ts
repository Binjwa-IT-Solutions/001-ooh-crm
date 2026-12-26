import assert from 'node:assert/strict';
import test from 'node:test';
import { Types } from 'mongoose';

import { buildDays, sumActivity, type ActivityRow } from './finance-atr.service.js';
import { createFinanceAtrSchema } from './finance-atr.validator.js';
import type { IFinanceAtrEntry } from './finance-atr.model.js';

const u1 = new Types.ObjectId();
const u2 = new Types.ObjectId();
const entry = (userId: Types.ObjectId, date: string, title: string): IFinanceAtrEntry =>
  ({ _id: new Types.ObjectId(), userId, date, category: 'Daily update', title, details: '', createdAt: new Date() }) as unknown as IFinanceAtrEntry;
const act = (userId: Types.ObjectId, date: string, kind: ActivityRow['kind'], amount: number): ActivityRow => ({
  userId: String(userId),
  date,
  kind,
  amount,
});

test('counts and ₹ add up per person per day, by kind', () => {
  const days = buildDays(
    [entry(u1, '2026-12-22', 'Bank reconciliation')],
    [
      act(u1, '2026-12-22', 'salesInvoices', 118000),
      act(u1, '2026-12-22', 'salesInvoices', 59000),
      act(u1, '2026-12-22', 'paymentsReceived', 100000),
      act(u1, '2026-12-22', 'purchaseOrders', 50000),
    ],
    () => 'Fin One',
  );
  assert.equal(days.length, 1);
  assert.deepEqual(days[0].activity.salesInvoices, { count: 2, amount: 177000 });
  assert.deepEqual(days[0].activity.paymentsReceived, { count: 1, amount: 100000 });
  assert.equal(days[0].activity.paymentsSent.count, 0);
  assert.equal(days[0].entries.length, 1);
});

test('a day with only system activity still shows; people and days stay separate, newest first', () => {
  const days = buildDays(
    [entry(u2, '2026-12-21', 'Vendor calls')],
    [act(u1, '2026-12-21', 'paymentsSent', 5000), act(u1, '2026-12-19', 'expenses', 900)],
    (id) => (id === String(u1) ? 'Fin One' : 'Fin Two'),
  );
  assert.deepEqual(days.map((d) => `${d.date}|${d.userName}`), ['2026-12-21|Fin One', '2026-12-21|Fin Two', '2026-12-19|Fin One']);
  const total = sumActivity(days);
  assert.deepEqual(total.paymentsSent, { count: 1, amount: 5000 });
  assert.deepEqual(total.expenses, { count: 1, amount: 900 });
});

test('an entry needs a date and a title', () => {
  assert.throws(() => createFinanceAtrSchema.parse({ date: '22-12-2026', title: 'x' }));
  assert.throws(() => createFinanceAtrSchema.parse({ date: '2026-12-22', title: ' ' }));
  const ok = createFinanceAtrSchema.parse({ date: '2026-12-22', title: 'Filed GST' });
  assert.equal(ok.category, 'Daily update');
});
