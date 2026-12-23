import assert from 'node:assert/strict';
import test from 'node:test';

import { computeBalance, entitlement, type LeavePolicy, type UsedByMonth } from './leave-balance.js';

const monthly1: LeavePolicy = { quotaPeriod: 'Monthly', quotaDays: 1, carryForward: false, maxCarryForward: 0, carryForwardExpiryMonths: null, maxBalance: 0 };
const yearly12: LeavePolicy = { ...monthly1, quotaPeriod: 'Yearly', quotaDays: 12 };

test('monthly quota accrues one month at a time', () => {
  // 18 Nov → Jan..Nov = 11 months
  const b = computeBalance({ policy: monthly1, year: 2026, asOf: new Date(2026, 10, 18), usedThisYear: 2, usedLastYear: 0 });
  assert.equal(b.accrued, 11);
  assert.equal(b.yearEntitlement, 12);
  assert.equal(b.balance, 9);
});

test('monthly quota starts from the joining month', () => {
  const b = computeBalance({
    policy: { ...monthly1, quotaDays: 1.5 },
    year: 2026,
    asOf: new Date(2026, 10, 18),
    joinedOn: new Date(2026, 7, 20), // August
    usedThisYear: 0,
    usedLastYear: 0,
  });
  assert.equal(b.accrued, 6); // Aug..Nov = 4 months × 1.5
});

test('yearly quota is prorated for mid-year joiners, rounded to half days', () => {
  assert.equal(entitlement(yearly12, 2026, new Date(2026, 6, 1)), 6); // July → 6 of 12 months
  assert.equal(entitlement({ ...yearly12, quotaDays: 15 }, 2026, new Date(2026, 9, 1)), 4); // 15 × 3/12 = 3.75 → 4
  assert.equal(entitlement(yearly12, 2026, new Date(2027, 0, 1)), 0); // joins next year
});

test('carry forward is capped and expires', () => {
  const policy: LeavePolicy = { ...yearly12, carryForward: true, maxCarryForward: 5, carryForwardExpiryMonths: 3 };

  const feb = computeBalance({ policy, year: 2026, asOf: new Date(2026, 1, 10), usedThisYear: 0, usedLastYear: 4 });
  assert.equal(feb.carriedForward, 5); // 12 - 4 = 8, capped at 5
  assert.equal(feb.carriedExpiresOn, '2026-03-31');
  assert.equal(feb.balance, 17);

  // After 31 March only the carried days already used still count
  const may = computeBalance({ policy, year: 2026, asOf: new Date(2026, 4, 1), usedThisYear: 2, usedLastYear: 4 });
  assert.equal(may.carriedExpired, true);
  assert.equal(may.allocated, 14); // 12 + 2 carried days used before 31 March
  assert.equal(may.balance, 12);

  // Leave taken AFTER the expiry can't use the expired carried days
  const late = computeBalance({ policy, year: 2026, asOf: new Date(2026, 10, 18), usedThisYear: 1, usedLastYear: 4, usedBeforeCarryExpiry: 0 });
  assert.equal(late.allocated, 12);
  assert.equal(late.balance, 11);
});

test('unlimited leave has no balance', () => {
  const b = computeBalance({ policy: { ...monthly1, quotaPeriod: 'Unlimited' }, year: 2026, usedThisYear: 7, usedLastYear: 0 });
  assert.equal(b.balance, null);
  assert.equal(b.used, 7);
});


// HR policy: 1.5 days credited every month, balance never above 9.
const paid: LeavePolicy = { quotaPeriod: 'Monthly', quotaDays: 1.5, carryForward: false, maxCarryForward: 0, carryForwardExpiryMonths: null, maxBalance: 9 };
const none = (): number[] => Array(12).fill(0);
const usage = (cur: Record<number, number> = {}, prev: Record<number, number> = {}): UsedByMonth => {
  const u: UsedByMonth = { prev: none(), cur: none() };
  for (const [m, d] of Object.entries(cur)) u.cur[Number(m)] = d;
  for (const [m, d] of Object.entries(prev)) u.prev[Number(m)] = d;
  return u;
};
const joinedLongAgo = new Date(2020, 0, 1);

test('max balance: credit stops at 9 after six months of no leave', () => {
  const june = computeBalance({ policy: paid, year: 2026, asOf: new Date(2026, 5, 15), joinedOn: new Date(2026, 0, 1), usedThisYear: 0, usedLastYear: 0, usedByMonth: usage() });
  assert.equal(june.balance, 9); // 6 × 1.5
  const dec = computeBalance({ policy: paid, year: 2026, asOf: new Date(2026, 11, 15), joinedOn: new Date(2026, 0, 1), usedThisYear: 0, usedLastYear: 0, usedByMonth: usage() });
  assert.equal(dec.balance, 9); // would be 18 without the cap
});

test('max balance: leave taken makes room, later months refill it', () => {
  // Jan..Jun = 9, takes 3 in June -> 6 at end of June, then +1.5 a month Jul..Sep = 10.5 -> capped at 9
  const sep = computeBalance({ policy: paid, year: 2026, asOf: new Date(2026, 8, 10), joinedOn: new Date(2026, 0, 1), usedThisYear: 3, usedLastYear: 0, usedByMonth: usage({ 5: 3 }) });
  assert.equal(sep.balance, 9);
  assert.equal(sep.used, 3);
  const jul = computeBalance({ policy: paid, year: 2026, asOf: new Date(2026, 6, 10), joinedOn: new Date(2026, 0, 1), usedThisYear: 3, usedLastYear: 0, usedByMonth: usage({ 5: 3 }) });
  assert.equal(jul.balance, 7.5); // 9 - 3 + 1.5
});

test('max balance: unused days roll into the new year, but never past 9', () => {
  const jan = computeBalance({ policy: paid, year: 2027, asOf: new Date(2027, 0, 10), joinedOn: new Date(2026, 0, 1), usedThisYear: 0, usedLastYear: 0, usedByMonth: usage() });
  assert.equal(jan.carriedForward, 9);
  assert.equal(jan.balance, 9); // 9 carried + 1.5 credited, clipped to 9
  const used = computeBalance({ policy: paid, year: 2027, asOf: new Date(2027, 0, 10), joinedOn: new Date(2026, 0, 1), usedThisYear: 0, usedLastYear: 6, usedByMonth: usage({}, { 11: 6 }) });
  assert.equal(used.carriedForward, 3); // 9 - 6 used in December, +1.5 credit in Dec first (clipped) => 9 - 6 = 3
  assert.equal(used.balance, 4.5);
});

test('max balance: approved leave for later months already reduces the balance', () => {
  const b = computeBalance({ policy: paid, year: 2026, asOf: new Date(2026, 2, 5), joinedOn: joinedLongAgo, usedThisYear: 2, usedLastYear: 0, usedByMonth: usage({ 8: 2 }) });
  assert.equal(b.balance, 7); // March: capped at 9, then 2 days booked for September
});

test('no max balance keeps the old behaviour', () => {
  const b = computeBalance({ policy: { ...paid, maxBalance: 0 }, year: 2026, asOf: new Date(2026, 11, 15), joinedOn: new Date(2026, 0, 1), usedThisYear: 0, usedLastYear: 0 });
  assert.equal(b.balance, 18);
});
