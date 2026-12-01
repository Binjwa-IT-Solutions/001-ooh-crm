/**
 * Demo data to test: Late marking (IST), HR "Edit check-in time", live breaks,
 * overtime, the Metrics breakdown and the Reports calendar.
 *
 *   npx tsx src/scripts/seed-shift-demo.ts           create / refresh demo data
 *   npx tsx src/scripts/seed-shift-demo.ts --reset   remove everything this script created
 *
 * Creates 5 clearly-named "DEMO …" employees (codes DEMO-SHIFT-1..5) with
 * today's attendance plus ~2 weeks of history. Real employees are never touched.
 * Overtime = net hours (breaks deducted) above 8h.
 */
import '../core/timezone.js';
import { config } from '../config/index.js';
import { connectDatabase, disconnectDatabase } from '../core/db/connect.js';
import { Employee } from '../modules/employees/employees.model.js';
import Attendance from '../modules/HR/models/attendance.model.js';
import ShiftConfig from '../modules/HR/models/shift-config.model.js';

const TAG = 'shift-demo-seed';
const CODE_PREFIX = 'DEMO-SHIFT-';
const HISTORY_DAYS = 14;
const REQUIRED_HOURS = 8;

type BreakSpec = { type: 'Lunch' | 'Tea' | 'Other'; start: string; end?: string | 'running' };

type Case = {
  n: number;
  name: string;
  department: string;
  today?: { in: string; out?: string; breaks?: BreakSpec[] };
  whatToTest: string;
};

/** Today's times are relative to the shift (10:00–18:00). Times still in the future are dropped. */
const CASES: Case[] = [
  {
    n: 1, name: 'DEMO On Time', department: 'Sales',
    today: { in: '09:55', breaks: [{ type: 'Lunch', start: '13:30', end: '14:15' }, { type: 'Tea', start: '16:30', end: '16:45' }] },
    whatToTest: 'Present with 2 breaks. Yesterday shows overtime in the calendar.',
  },
  {
    n: 2, name: 'DEMO Late', department: 'Sales',
    today: { in: '10:40', breaks: [{ type: 'Lunch', start: '13:30', end: '14:00' }] },
    whatToTest: 'Late by 40m. HR: edit check-in to 10:05 → Present.',
  },
  {
    n: 3, name: 'DEMO Late Checked Out', department: 'Operations',
    today: { in: '10:20', out: '13:00', breaks: [{ type: 'Tea', start: '11:30', end: '11:45' }] },
    whatToTest: 'Late + Half-Day (left early). HR: edit check-in to 09:30 → hours recalculated.',
  },
  {
    n: 4, name: 'DEMO On Break', department: 'Marketing',
    today: { in: '10:10', breaks: [{ type: 'Lunch', start: '13:00', end: '13:40' }, { type: 'Tea', start: 'now-15', end: 'running' }] },
    whatToTest: 'Inside 15 min grace → Present. Currently ON BREAK (shows live in Metrics).',
  },
  { n: 5, name: 'DEMO Not Arrived', department: 'Finance', whatToTest: 'No check-in. HR "Check in" at 10:30 → Late.' },
];

function startOfDay(d: Date): Date {
  const c = new Date(d);
  c.setHours(0, 0, 0, 0);
  return c;
}

function at(day: Date, hhmm: string): Date {
  if (hhmm.startsWith('now-')) return new Date(Date.now() - Number(hhmm.slice(4)) * 60000);
  const [h, m] = hhmm.split(':').map(Number);
  const d = new Date(day);
  d.setHours(h, m, 0, 0);
  return d;
}

// Deterministic PRNG so re-runs give the same history
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

type Shift = { start: string; end: string; grace: number; halfDay: number };

async function shiftFor(department: string): Promise<Shift> {
  const cfg = await ShiftConfig.findOne({ department });
  return {
    start: cfg?.startTime ?? '10:00',
    end: cfg?.endTime ?? '18:00',
    grace: cfg?.graceMinutes ?? 15,
    halfDay: cfg?.halfDayThresholdHours ?? 4,
  };
}

/** Builds one attendance document the same way the API calculates it. */
function buildDay(
  employeeId: unknown,
  department: string,
  day: Date,
  shift: Shift,
  checkIn: Date,
  checkOut: Date | undefined,
  breaks: Array<{ type: string; startTime: Date; endTime?: Date }>,
) {
  const isLate = checkIn.getTime() > at(day, shift.start).getTime() + shift.grace * 60000;
  const doc: Record<string, unknown> = {
    employeeId,
    date: day,
    workType: 'Office',
    checkInTime: checkIn,
    status: isLate ? 'Late' : 'Present',
    deviceInfo: TAG,
    shiftDetails: { name: `${department} Shift`, startTime: shift.start, endTime: shift.end, requiredHours: REQUIRED_HOURS },
    breaks: breaks.map((b) => ({
      type: b.type,
      startTime: b.startTime,
      endTime: b.endTime,
      durationMinutes: b.endTime ? Math.round((b.endTime.getTime() - b.startTime.getTime()) / 60000) : 0,
    })),
  };
  const breakMinutes = breaks.reduce(
    (acc, b) => acc + (b.endTime ? (b.endTime.getTime() - b.startTime.getTime()) / 60000 : 0),
    0,
  );
  doc.totalBreakMinutes = Math.round(breakMinutes);

  if (checkOut) {
    const total = (checkOut.getTime() - checkIn.getTime()) / 3600000;
    const actual = Math.max(0, total - breakMinutes / 60);
    doc.checkOutTime = checkOut;
    doc.totalHours = Number(total.toFixed(2));
    doc.actualHours = Number(actual.toFixed(2));
    doc.overtimeHours = Number(Math.max(0, actual - REQUIRED_HOURS).toFixed(2));
    if (actual < shift.halfDay) doc.status = 'Half-Day';
  }
  return doc;
}

async function reset() {
  const demos = await Employee.find({ employeeCode: { $regex: `^${CODE_PREFIX}` } }).select('_id');
  const ids = demos.map((e) => e._id);
  const att = await Attendance.deleteMany({ employeeId: { $in: ids } });
  const emp = await Employee.deleteMany({ _id: { $in: ids } });
  console.log(`Removed ${emp.deletedCount} demo employees and ${att.deletedCount} attendance rows.`);
}

async function seed() {
  const today = startOfDay(new Date());
  const now = new Date();

  for (const c of CASES) {
    const code = `${CODE_PREFIX}${c.n}`;
    let employee = await Employee.findOne({ employeeCode: code });
    if (!employee) {
      employee = await Employee.create({
        employeeCode: code,
        fullName: c.name,
        workEmail: `demo.shift${c.n}@demo.invalid`,
        department: c.department,
        status: 'Active',
      } as any);
    } else if (employee.fullName !== c.name) {
      employee.fullName = c.name;
      await employee.save();
    }
    const shift = await shiftFor(c.department);

    // Fresh history + today on every run
    const from = new Date(today);
    from.setDate(from.getDate() - HISTORY_DAYS);
    await Attendance.deleteMany({ employeeId: employee._id, date: { $gte: from } });

    // ---- History (past days, Sundays off) ----
    const rand = rng(c.n * 7919);
    let historyRows = 0;
    for (let i = HISTORY_DAYS; i >= 1; i--) {
      const day = new Date(today);
      day.setDate(day.getDate() - i);
      if (day.getDay() === 0) continue;
      const roll = rand();
      if (c.n === 5 && roll < 0.3) continue; // Finance demo is sometimes absent

      // Guarantee clear examples on yesterday-ish days for employee 1
      const forceOvertime = c.n === 1 && i <= 2;
      const inOffset = forceOvertime ? -5 : Math.round(-10 + rand() * 50); // -10 … +40 min vs shift start
      const checkIn = new Date(at(day, shift.start).getTime() + inOffset * 60000);
      const outOffset = forceOvertime ? 110 : Math.round(-30 + rand() * 120); // -30 … +90 min vs shift end
      const checkOut = new Date(at(day, shift.end).getTime() + outOffset * 60000);
      const lunchStart = at(day, '13:30');
      const lunchMins = 30 + Math.round(rand() * 30);
      const breaks = [{ type: 'Lunch', startTime: lunchStart, endTime: new Date(lunchStart.getTime() + lunchMins * 60000) }];
      if (rand() < 0.6) {
        const teaStart = at(day, '16:30');
        breaks.push({ type: 'Tea', startTime: teaStart, endTime: new Date(teaStart.getTime() + (10 + Math.round(rand() * 10)) * 60000) });
      }
      await Attendance.create(buildDay(employee._id, c.department, day, shift, checkIn, checkOut, breaks));
      historyRows++;
    }

    // ---- Today ----
    if (!c.today) {
      console.log(`  ${c.name} (${c.department}) — ${historyRows} past days; no check-in today. ${c.whatToTest}`);
      continue;
    }
    const checkIn = at(today, c.today.in);
    if (checkIn > now) {
      console.log(`  ${c.name}: today's ${c.today.in} check-in is in the future — only history seeded.`);
      continue;
    }
    const checkOut = c.today.out && at(today, c.today.out) <= now ? at(today, c.today.out) : undefined;
    const breaks = (c.today.breaks || [])
      .map((b) => ({
        type: b.type,
        startTime: at(today, b.start),
        endTime: b.end === 'running' || !b.end ? undefined : at(today, b.end),
      }))
      // keep only breaks that already started, after check-in; a finished break must have ended already
      .filter((b) => b.startTime > checkIn && b.startTime <= now && (!b.endTime || b.endTime <= now))
      .filter((b) => !checkOut || (b.endTime && b.endTime <= checkOut));

    const doc = buildDay(employee._id, c.department, today, shift, checkIn, checkOut, breaks);
    await Attendance.create(doc);
    const running = breaks.some((b) => !b.endTime);
    console.log(
      `  ${c.name} (${c.department}) — ${historyRows} past days; today in ${c.today.in}` +
        `${checkOut ? `, out ${c.today.out}` : ''}, ${breaks.length} break(s)${running ? ' (one running)' : ''} → ${doc.status}. ${c.whatToTest}`,
    );
  }
}

async function main() {
  if (config.isProduction) throw new Error('Refusing to seed demo data with NODE_ENV=production');
  await connectDatabase();
  try {
    if (process.argv.includes('--reset')) await reset();
    else {
      console.log(`Seeding demo attendance for ${startOfDay(new Date()).toDateString()} (TZ=${process.env.TZ})`);
      await seed();
      console.log('\nCheck: Attendance → Attendance Metrics (click a DEMO row) and');
      console.log('       Attendance → Attendance Reports → Monthly Register → click a DEMO employee (calendar).');
      console.log('Remove later with: npx tsx src/scripts/seed-shift-demo.ts --reset');
    }
  } finally {
    await disconnectDatabase();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
