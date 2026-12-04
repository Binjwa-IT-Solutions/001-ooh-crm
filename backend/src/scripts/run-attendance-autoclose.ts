/**
 * Runs the attendance auto-close (forgotten check-outs) once, by hand.
 * Only closes records from BEFORE today, so people still at work today are untouched.
 *
 *   npx tsx src/scripts/run-attendance-autoclose.ts           dry run: lists what it would close
 *   npx tsx src/scripts/run-attendance-autoclose.ts --apply   closes them
 */
import '../core/timezone.js';
import { connectDatabase, disconnectDatabase } from '../core/db/connect.js';
import { attendanceAutoCloseJob } from '../jobs/attendance-autoclose.job.js';

async function main() {
  const apply = process.argv.includes('--apply');
  await connectDatabase();
  try {
    const { closedCount } = await attendanceAutoCloseJob({ pastDaysOnly: true, dryRun: !apply });
    console.log(apply ? `Closed ${closedCount} record(s).` : `Dry run: ${closedCount} record(s) would be closed. Re-run with --apply.`);
  } finally {
    await disconnectDatabase();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
