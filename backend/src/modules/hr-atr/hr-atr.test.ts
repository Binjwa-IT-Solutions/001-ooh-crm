import assert from 'node:assert/strict';
import test from 'node:test';
import { Types } from 'mongoose';

import { buildDays, istDay, type HrAtrInterview } from './hr-atr.service.js';
import { createHrAtrSchema } from './hr-atr.validator.js';
import type { IHrAtrEntry } from './hr-atr.model.js';

const u1 = new Types.ObjectId();
const u2 = new Types.ObjectId();
const entry = (userId: Types.ObjectId, date: string, calls: number, title: string): IHrAtrEntry =>
  ({ _id: new Types.ObjectId(), userId, date, category: 'Daily update', title, details: '', callsMade: calls, createdAt: new Date() }) as unknown as IHrAtrEntry;
const iv = (name: string): HrAtrInterview => ({
  candidateId: 'c1',
  candidateName: name,
  position: 'Sales Executive',
  round: 'Round 1',
  status: 'Interviewed',
  at: new Date().toISOString(),
});

test('calls add up across a person’s entries for the day; interviews are counted from the Interviews page', () => {
  const days = buildDays(
    [entry(u1, '2026-12-20', 12, 'Screening calls'), entry(u1, '2026-12-20', 8, 'Follow-ups')],
    [
      { userId: String(u1), date: '2026-12-20', item: iv('A') },
      { userId: String(u1), date: '2026-12-20', item: iv('B') },
    ],
    () => 'HR One',
  );
  assert.equal(days.length, 1);
  assert.equal(days[0].callsMade, 20);
  assert.equal(days[0].interviewsConducted, 2);
  assert.equal(days[0].entries.length, 2);
});

test('a day with only interviews (no manual entry) still shows, and people stay separate', () => {
  const days = buildDays(
    [entry(u2, '2026-12-21', 5, 'Calls')],
    [{ userId: String(u1), date: '2026-12-21', item: iv('C') }, { userId: String(u1), date: '2026-12-19', item: iv('D') }],
    (id) => (id === String(u1) ? 'HR One' : 'HR Two'),
  );
  assert.deepEqual(days.map((d) => `${d.date}|${d.userName}`), ['2026-12-21|HR One', '2026-12-21|HR Two', '2026-12-19|HR One']);
  assert.equal(days[0].callsMade, 0);
  assert.equal(days[0].interviewsConducted, 1);
});

test('an entry needs a date and a title; calls default to 0', () => {
  assert.throws(() => createHrAtrSchema.parse({ date: '20-12-2026', title: 'x' }));
  assert.throws(() => createHrAtrSchema.parse({ date: '2026-12-20', title: '  ' }));
  const ok = createHrAtrSchema.parse({ date: '2026-12-20', title: 'Prepared offer letters' });
  assert.equal(ok.callsMade, 0);
  assert.equal(ok.category, 'Daily update');
});

test('istDay formats a moment as YYYY-MM-DD', () => {
  assert.match(istDay(new Date()), /^\d{4}-\d{2}-\d{2}$/);
});
