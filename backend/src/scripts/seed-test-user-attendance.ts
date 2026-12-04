/**
 * Adds attendance for ONE test employee ("Tarun Singh (test)") on fixed days,
 * so the attendance screens can be checked with known data.
 *
 *   npx tsx src/scripts/seed-test-user-attendance.ts            dry run — shows what it would do
 *   npx tsx src/scripts/seed-test-user-attendance.ts --apply    writes the rows
 *   npx tsx src/scripts/seed-test-user-attendance.ts --remove   deletes only the rows this script added
 *
 * Never overwrites a day that already has a real record. Rows are tagged
 * deviceInfo = "test-seed:tarun" so --remove can take them back out.
 */
import '../core/timezone.js'; // must be first: pins TZ to Asia/Kolkata
import { connectDatabase, disconnectDatabase } from '../core/db/connect.js';
import { Employee } from '../modules/employees/employees.model.js';
import Attendance from '../modules/HR/models/attendance.model.js';
import { applyCheckOutTotals, DEFAULT_SHIFT } from '../modules/HR/services/attendance.service.js';

const TAG = 'test-seed:tarun';
const EMPLOYEE_NAME = 'Tarun Singh (test)';

/** Day (YYYY-MM-DD) → punches (HH:mm, IST). 30 Nov and 1 Dec on time, 2 Dec late. */
const DAYS: Array<{ date: string; in: string; out: string; lunch?: [string, string] }> = [
  { date: '2026-11-30', in: '10:05', out: '18:10', lunch: ['13:30', '14:00'] },
  { date: '2026-12-01', in: '10:12', out: '18:25', lunch: ['13:35', '14:05'] },
  { date: '2026-12-02', in: '10:32', out: '18:40', lunch: ['13:40', '14:10'] },
];

function at(dateIso: string, hhmm: string): Date {
  const [y, m, d] = dateIso.split('-').map(Number);
  const [h, min] = hhmm.split(':').map(Number);
  return new Date(y, m - 1, d, h, min, 0, 0);
}

async function main() {
  const apply = process.argv.includes('--apply');
  const remove = process.argv.includes('--remove');

  await connectDatabase();
  try {
    const employee = await Employee.findOne({ fullName: EMPLOYEE_NAME, deletedAt: null });
    if (!employee) {
      console.log(`No active employee named "${EMPLOYEE_NAME}" — nothing to do.`);
      return;
    }
    console.log(`Employee: ${employee.fullName} (${employee.employeeCode ?? 'no code'}, ${employee.department ?? 'no department'})`);

    if (remove) {
      const { deletedCount } = await Attendance.deleteMany({ employeeId: employee._id, deviceInfo: TAG });
      console.log(`Removed ${deletedCount} row(s) added by this script.`);
      return;
    }

    for (const day of DAYS) {
      const date = at(day.date, '00:00');
      const existing = await Attendance.findOne({ employeeId: employee._id, date });
      if (existing) {
        console.log(`  ${day.date}: already has a record (${existing.status}) — skipped`);
        continue;
      }

      const checkIn = at(day.date, day.in);
      const shiftStart = at(day.date, DEFAULT_SHIFT.startTime);
      const minsPast = Math.round((checkIn.getTime() - shiftStart.getTime()) / 60000);
      const isLate = minsPast > DEFAULT_SHIFT.graceMinutes;

      const record = new Attendance({
        employeeId: employee._id,
        date,
        checkInTime: checkIn,
        checkOutTime: at(day.date, day.out),
        workType: 'Office',
        deviceInfo: TAG,
        status: isLate ? 'Late' : 'Present',
        isLate,
        lateMinutes: isLate ? minsPast : 0,
        shiftDetails: {
          name: employee.department ? `${employee.department} Shift` : 'General Shift',
          startTime: DEFAULT_SHIFT.startTime,
          endTime: DEFAULT_SHIFT.endTime,
          requiredHours: 8,
        },
        breaks: day.lunch
          ? [
              {
                type: 'Lunch',
                startTime: at(day.date, day.lunch[0]),
                endTime: at(day.date, day.lunch[1]),
                durationMinutes: Math.round((at(day.date, day.lunch[1]).getTime() - at(day.date, day.lunch[0]).getTime()) / 60000),
              },
            ]
          : [],
        createdBy: employee._id,
      });
      applyCheckOutTotals(record, DEFAULT_SHIFT.halfDayThresholdHours);

      const summary = `in ${day.in}, out ${day.out}, ${record.status}${isLate ? ` (${minsPast} min late)` : ''}, worked ${record.actualHours}h`;
      if (apply) {
        await record.save();
        console.log(`  ${day.date}: added — ${summary}`);
      } else {
        console.log(`  ${day.date}: would add — ${summary}`);
      }
    }

    if (!apply) console.log('\nDry run only. Re-run with --apply to write these rows.');
  } finally {
    await disconnectDatabase();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
