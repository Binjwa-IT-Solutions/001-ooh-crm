/**
 * Sets the office timing for ALL departments (default 10:00–18:00, 15 min grace).
 * New installs get this automatically; existing databases need this once
 * (or HR can change it per department under Attendance → Shift Timings).
 *
 *   npx tsx src/scripts/set-office-timing.ts                  10:00–18:00, grace 15
 *   npx tsx src/scripts/set-office-timing.ts 09:30 18:30 10   custom start end grace
 */
import '../core/timezone.js';
import { connectDatabase, disconnectDatabase } from '../core/db/connect.js';
import { DEPARTMENTS } from '../modules/employees/employees.model.js';
import ShiftConfig from '../modules/HR/models/shift-config.model.js';

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

async function main() {
  const [startTime = '10:00', endTime = '18:00', graceArg = '15'] = process.argv.slice(2);
  const graceMinutes = Number(graceArg);
  if (!HHMM.test(startTime) || !HHMM.test(endTime) || endTime <= startTime || !(graceMinutes >= 0)) {
    throw new Error('Usage: set-office-timing.ts [HH:mm start] [HH:mm end] [grace minutes]');
  }

  await connectDatabase();
  try {
    for (const department of DEPARTMENTS) {
      await ShiftConfig.findOneAndUpdate(
        { department },
        { department, startTime, endTime, graceMinutes },
        { upsert: true },
      );
      console.log(`  ${department}: ${startTime}–${endTime}, grace ${graceMinutes} min`);
    }
    console.log('Done. Applies to check-ins from now on; past days are not recalculated.');
  } finally {
    await disconnectDatabase();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
