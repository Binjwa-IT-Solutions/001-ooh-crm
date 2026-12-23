import assert from 'node:assert/strict';
import test from 'node:test';

import { computeBalance } from './leave-balance.js';
import { isProbationLeave, leaveEligibleFrom } from './leave.service.js';

test('leave starting during probation is outside the allocated pool; after it ends is normal', () => {
  const e = { onProbation: true, probationEndDate: new Date(Date.UTC(2027, 0, 1)) };
  assert.equal(isProbationLeave(e, new Date(Date.UTC(2026, 11, 10))), true);
  assert.equal(isProbationLeave(e, new Date(Date.UTC(2027, 0, 1))), false, 'on the end date it counts normally');
  assert.equal(isProbationLeave({ onProbation: true, probationEndDate: null }, new Date()), true);
  assert.equal(isProbationLeave({ onProbation: false }, new Date()), false);
});

/** No leave balance during probation: credit starts when probation ends. */

const monthly = { quotaPeriod: 'Monthly' as const, quotaDays: 1, carryForward: false, maxCarryForward: 0, carryForwardExpiryMonths: null, maxBalance: 0 };
const asOf = new Date(2026, 11, 3); // 3 Dec 2026

test('not on probation: leave counts from the joining date (unchanged)', () => {
  const joined = new Date(2026, 0, 15);
  assert.equal(leaveEligibleFrom({ dateOfJoining: joined }), joined);
});

test('on probation: no balance until probation ends', () => {
  const from = leaveEligibleFrom({
    dateOfJoining: new Date(2026, 9, 1), // joined 1 Oct
    onProbation: true,
    probationEndDate: new Date(2027, 0, 1), // ends 1 Jan 2027
  });
  const b = computeBalance({ policy: monthly, year: 2026, asOf, joinedOn: from, usedThisYear: 0, usedLastYear: 0 });
  assert.equal(b.balance, 0, 'nothing credited in 2026 while on probation');
});

test('on probation with no end date: never credited', () => {
  const from = leaveEligibleFrom({ dateOfJoining: new Date(2026, 0, 1), onProbation: true, probationEndDate: null });
  const b = computeBalance({ policy: monthly, year: 2026, asOf, joinedOn: from, usedThisYear: 0, usedLastYear: 0 });
  assert.equal(b.balance, 0);
});

test('after probation ends: credit starts from the month it ended', () => {
  const from = leaveEligibleFrom({
    dateOfJoining: new Date(2026, 4, 1), // joined May
    onProbation: false,
    probationEndedAt: new Date(2026, 7, 10), // confirmed 10 Aug
  });
  const b = computeBalance({ policy: monthly, year: 2026, asOf, joinedOn: from, usedThisYear: 0, usedLastYear: 0 });
  assert.equal(b.balance, 5, 'Aug–Dec = 5 monthly credits, not May–Dec = 8');
});

/** Interns follow the same leave rules as probation. */

test('intern: leave during the internship is outside the pool; no balance until it ends', () => {
  const e = { onInternship: true, internshipEndDate: new Date(Date.UTC(2027, 2, 1)), dateOfJoining: new Date(2026, 8, 1) };
  assert.equal(isProbationLeave(e, new Date(Date.UTC(2026, 11, 10))), true);
  assert.equal(isProbationLeave(e, new Date(Date.UTC(2027, 2, 1))), false, 'on the end date it counts normally');
  const b = computeBalance({ policy: monthly, year: 2026, asOf, joinedOn: leaveEligibleFrom(e), usedThisYear: 0, usedLastYear: 0 });
  assert.equal(b.balance, 0, 'nothing credited while an intern');
});

test('intern converted: credit starts from the day the internship ended', () => {
  const from = leaveEligibleFrom({
    dateOfJoining: new Date(2026, 1, 1),
    onInternship: false,
    internshipEndedAt: new Date(2026, 8, 5), // ended 5 Sep
  });
  const b = computeBalance({ policy: monthly, year: 2026, asOf, joinedOn: from, usedThisYear: 0, usedLastYear: 0 });
  assert.equal(b.balance, 4, 'Sep–Dec = 4 monthly credits');
});
