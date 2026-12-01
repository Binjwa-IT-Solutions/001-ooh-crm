/**
 * One-time fix after switching the API to IST (core/timezone.ts).
 *
 * Before: a server running in UTC stored each attendance "day" as 00:00 UTC
 * (05:30 IST). Now a day is 00:00 IST (18:30 UTC the previous evening).
 * Lookups like "today's record" match the date exactly, so old rows are not
 * found — people who checked in before the deploy can't check out.
 *
 * This moves every attendance row's `date` to 00:00 IST of the same calendar
 * day. Rows already on 00:00 IST are left alone. If an employee already has a
 * row on the target day (they checked in again after the deploy), the two are
 * reported and NOT changed — HR should review those.
 *
 * Dry run (default):  node dist/scripts/fix-attendance-day-boundary.js
 * Apply:              node dist/scripts/fix-attendance-day-boundary.js --apply
 * (or with tsx:       npx tsx src/scripts/fix-attendance-day-boundary.ts [--apply])
 */
import '../core/timezone.js';
import { connectDatabase, disconnectDatabase } from '../core/db/connect.js';
import Attendance from '../modules/HR/models/attendance.model.js';

function startOfDay(d: Date): Date {
  const c = new Date(d);
  c.setHours(0, 0, 0, 0);
  return c;
}

async function main() {
  const apply = process.argv.includes('--apply');
  if (process.env.TZ !== 'Asia/Kolkata') {
    console.warn(`Warning: running with TZ=${process.env.TZ}. Expected Asia/Kolkata.`);
  }
  await connectDatabase();

  try {
    const rows = await Attendance.find({}).select('_id employeeId date checkInTime').lean();
    let alreadyOk = 0;
    let moved = 0;
    const conflicts: string[] = [];

    for (const row of rows) {
      const target = startOfDay(new Date(row.date));
      if (target.getTime() === new Date(row.date).getTime()) {
        alreadyOk++;
        continue;
      }

      const clash = await Attendance.findOne({
        employeeId: row.employeeId,
        date: target,
        _id: { $ne: row._id },
      })
        .select('_id checkInTime')
        .lean();

      if (clash) {
        conflicts.push(
          `employee ${row.employeeId} on ${target.toDateString()}: old row ${row._id} ` +
            `(in ${row.checkInTime ? new Date(row.checkInTime).toLocaleTimeString('en-IN') : '—'}) ` +
            `and new row ${clash._id} (in ${clash.checkInTime ? new Date(clash.checkInTime).toLocaleTimeString('en-IN') : '—'})`,
        );
        continue;
      }

      if (apply) await Attendance.updateOne({ _id: row._id }, { $set: { date: target } });
      moved++;
    }

    console.log(`Rows checked: ${rows.length}`);
    console.log(`Already on IST midnight: ${alreadyOk}`);
    console.log(`${apply ? 'Moved' : 'Would move'} to IST midnight: ${moved}`);
    if (conflicts.length) {
      console.log(`\nConflicts (${conflicts.length}) — NOT changed, review in Attendance Metrics:`);
      for (const c of conflicts) console.log(`  ${c}`);
    }
    if (!apply) console.log('\nDry run only. Re-run with --apply to save.');
  } finally {
    await disconnectDatabase();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
