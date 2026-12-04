import assert from 'node:assert/strict';
import test from 'node:test';

import { computeSlip, needsReview, summarizeAttendance } from './payroll-calc.js';
import { upsertSalarySchema } from './payroll.validator.js';

// November 2026: 30 days, 5 Sundays (1, 8, 15, 22, 29) → 25 working days without holidays.
const base = {
  year: 2026,
  month: 11,
  today: '2026-12-03',
  holidayDates: new Set<string>(),
  paidLeaveDates: new Set<string>(),
  unpaidLeaveDates: new Set<string>(),
};

const allPresent = () => {
  const recs = [];
  for (let d = 1; d <= 30; d++) {
    const date = `2026-11-${String(d).padStart(2, '0')}`;
    if (new Date(Date.UTC(2026, 10, d)).getUTCDay() !== 0) recs.push({ date, status: 'Present' as const });
  }
  return recs;
};

test('attendance: working days skip Sundays and holidays; missing past days are absent', () => {
  const records = allPresent().filter((r) => r.date !== '2026-11-10' && r.date !== '2026-11-11');
  const s = summarizeAttendance({ ...base, records, holidayDates: new Set(['2026-11-14']) });
  assert.equal(s.workingDays, 24, '25 working days − 1 holiday');
  assert.equal(s.holidays, 1);
  assert.equal(s.absentDays, 2, '10th and 11th have no record');
});

test('attendance: half days and late arrivals are counted with total late minutes', () => {
  const records = allPresent().map((r) => {
    if (r.date === '2026-11-03') return { ...r, status: 'Late' as const, isLate: true, lateMinutes: 25 };
    if (r.date === '2026-11-04') return { ...r, status: 'Half-Day' as const, isLate: true, lateMinutes: 190 };
    return r;
  });
  const s = summarizeAttendance({ ...base, records });
  assert.equal(s.halfDays, 1);
  assert.equal(s.lateDays, 2, 'a late half-day is still a late arrival');
  assert.equal(s.lateMinutes, 215);
  assert.equal(needsReview(s), true);
});

test('attendance: probation leave is unpaid, normal leave is paid, days before joining are not absent', () => {
  const records = allPresent().filter((r) => r.date >= '2026-11-05' && r.date !== '2026-11-20' && r.date !== '2026-11-21');
  const s = summarizeAttendance({
    ...base,
    records,
    joinDate: '2026-11-05',
    paidLeaveDates: new Set(['2026-11-20']),
    unpaidLeaveDates: new Set(['2026-11-21']),
  });
  assert.equal(s.notEmployedDays, 3, '2nd, 3rd, 4th (1st is Sunday)');
  assert.equal(s.paidLeaveDays, 1);
  assert.equal(s.unpaidLeaveDays, 1);
  assert.equal(s.absentDays, 0);
});

test('attendance: in a running month, days not attended yet also count as absent', () => {
  const s = summarizeAttendance({ ...base, month: 12, today: '2026-12-03', records: [] });
  assert.equal(s.absentDays, s.workingDays, 'no attendance at all → every working day is absent');
  assert.equal(s.upcomingDays, s.workingDays - 2, 'all but 1 and 2 Dec are still to come');

  const att = { workingDays: s.workingDays, notEmployedDays: 0, absentDays: s.absentDays, unpaidLeaveDays: 0 };
  const slip = computeSlip({ monthlySalary: 3_000_000, pfEnabled: true, pfPercent: 12, esiEnabled: true, esiPercent: 0.75 }, att);
  assert.equal(slip.netPayable, 0, 'nobody is paid for days they did not come in');
});

test('slip: absent days deducted at per-day rate, then PF and ESI on what is left', () => {
  // ₹50,000 / 25 working days = ₹2,000 a day
  const structure = { monthlySalary: 5_000_000, pfEnabled: true, pfPercent: 12, esiEnabled: true, esiPercent: 0.75 };
  const att = { workingDays: 25, notEmployedDays: 0, absentDays: 2, unpaidLeaveDays: 0 };

  const auto = computeSlip(structure, att);
  assert.equal(auto.perDayRate, 200_000);
  assert.equal(auto.absentDeduction, 400_000, '2 days × ₹2,000');
  assert.equal(auto.earnedSalary, 4_600_000);
  assert.equal(auto.pfAmount, 552_000, '12% of ₹46,000');
  assert.equal(auto.esiAmount, 34_500, '0.75% of ₹46,000');
  assert.equal(auto.netPayable, 4_600_000 - 552_000 - 34_500);

  // HR counts 3 half days and deducts ₹500 for late coming
  const reviewed = computeSlip(structure, att, { halfDaysCounted: 3, lateDaysCounted: 4, lateMinutesCounted: 95, lateDeduction: 50_000 });
  assert.equal(reviewed.halfDayDeduction, 300_000, '3 × half of ₹2,000');
  assert.equal(reviewed.lateDeduction, 50_000);
  assert.equal(reviewed.earnedSalary, 5_000_000 - 400_000 - 300_000 - 50_000);
  assert.equal(reviewed.totalDeductions, 5_000_000 - reviewed.netPayable);
});

test('slip: HR can override absent days and the half-day amount; deductions never exceed the salary', () => {
  const structure = { monthlySalary: 2_500_000, pfEnabled: false, pfPercent: 0, esiEnabled: false, esiPercent: 0 };
  const att = { workingDays: 25, notEmployedDays: 0, absentDays: 5, unpaidLeaveDays: 1 };
  assert.equal(computeSlip(structure, att).absentDaysCounted, 6, 'unpaid leave counts as absent by default');
  assert.equal(computeSlip(structure, att, { absentDaysCounted: 4 }).absentDeduction, 400_000);
  assert.equal(computeSlip(structure, att, { halfDaysCounted: 2, halfDayDeduction: 12_345 }).halfDayDeduction, 12_345);

  const huge = computeSlip(structure, att, { absentDaysCounted: 30, lateDeduction: 9_999_999 });
  assert.equal(huge.netPayable, 0);
  assert.equal(huge.totalDeductions, 2_500_000);
});

test('salary structure: components must add up to the monthly salary; PF needs a percentage', () => {
  const ok = { monthlySalary: 3_000_000, basicSalary: 1_500_000, hra: 600_000, conveyance: 300_000, otherAllowances: 600_000 };
  assert.ok(upsertSalarySchema.safeParse(ok).success);
  assert.equal(upsertSalarySchema.safeParse({ ...ok, hra: 500_000 }).success, false, 'short by ₹1,000');
  assert.equal(upsertSalarySchema.safeParse({ ...ok, pfEnabled: true, pfPercent: 0 }).success, false);
  assert.ok(upsertSalarySchema.safeParse({ ...ok, pfEnabled: true, pfPercent: 12, esiEnabled: true, esiPercent: 0.75 }).success);
});
