/**
 * Counts salary structures and payroll slips (read-only).
 *   npx tsx src/scripts/count-salary-records.ts
 *
 * Delete ALL payroll slips (salary structures are kept), after writing a JSON backup:
 *   npx tsx src/scripts/count-salary-records.ts --delete-slips <backup-file.json>
 *
 * Clear every employee's Salary History (old versions), keeping the current salary structure:
 *   npx tsx src/scripts/count-salary-records.ts --clear-history <backup-file.json>
 */
import '../core/timezone.js';
import { writeFileSync } from 'node:fs';
import { connectDatabase, disconnectDatabase } from '../core/db/connect.js';
import { SalaryStructure } from '../modules/payroll/salary.model.js';
import { Payroll } from '../modules/payroll/payroll.model.js';

async function main() {
  const delIdx = process.argv.indexOf('--delete-slips');
  const backupFile = delIdx >= 0 ? process.argv[delIdx + 1] : undefined;
  if (delIdx >= 0 && !backupFile) throw new Error('Pass a backup file path after --delete-slips');

  await connectDatabase();
  try {
    const structures = await SalaryStructure.countDocuments({});
    const slips = await Payroll.aggregate([
      { $group: { _id: { y: '$salaryYear', m: '$salaryMonth', s: '$status' }, n: { $sum: 1 } } },
      { $sort: { '_id.y': 1, '_id.m': 1 } },
    ]);
    console.log(`Salary structures (SalaryStructure): ${structures}`);
    console.log(`Payroll slips (Payroll): ${slips.reduce((a, b) => a + b.n, 0)}`);
    for (const g of slips) console.log(`  ${g._id.y}-${String(g._id.m).padStart(2, '0')} ${g._id.s}: ${g.n}`);

    const histIdx = process.argv.indexOf('--clear-history');
    const historyBackup = histIdx >= 0 ? process.argv[histIdx + 1] : undefined;
    if (histIdx >= 0 && !historyBackup) throw new Error('Pass a backup file path after --clear-history');
    if (historyBackup) {
      const withHistory = await SalaryStructure.find({ 'history.0': { $exists: true } })
        .select('employeeId history')
        .lean();
      writeFileSync(historyBackup, JSON.stringify(withHistory, null, 2));
      const entries = withHistory.reduce((a, s) => a + (s.history?.length ?? 0), 0);
      console.log(`Backed up ${entries} history entr(ies) from ${withHistory.length} structure(s) to ${historyBackup}`);
      const { modifiedCount } = await SalaryStructure.updateMany(
        { _id: { $in: withHistory.map((s) => s._id) } },
        { $set: { history: [] } },
      );
      console.log(`Cleared history on ${modifiedCount} structure(s). Current salaries kept: ${await SalaryStructure.countDocuments({})}`);
    }

    if (backupFile) {
      const all = await Payroll.find({}).lean();
      writeFileSync(backupFile, JSON.stringify(all, null, 2));
      console.log(`Backed up ${all.length} slip(s) to ${backupFile}`);
      const { deletedCount } = await Payroll.deleteMany({ _id: { $in: all.map((p) => p._id) } });
      console.log(`Deleted ${deletedCount} slip(s). Remaining: ${await Payroll.countDocuments({})}`);
    }
  } finally {
    await disconnectDatabase();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
