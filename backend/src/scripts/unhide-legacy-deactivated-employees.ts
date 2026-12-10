/**
 * One-time repair: bring back employees hidden by the OLD "Deactivate" button.
 *
 * Before 2026-12-09, Deactivate on an employee profile set `deletedAt` (which
 * hides the record everywhere) as well as status Inactive. Now Deactivate keeps
 * the employee in the list as Inactive, and only Delete hides them — always with
 * a `purgeAt` date, so they show in "Recently deleted". Records hidden the old
 * way have `deletedAt` but no `purgeAt`: they appear neither in Employees nor in
 * Recently deleted, which is why Users shows more people than Employees.
 *
 * This puts them back in the Employees list as Inactive (login stays off). From
 * there they can be activated, or deleted with the new 14-day trash.
 *
 *   npx tsx src/scripts/unhide-legacy-deactivated-employees.ts            # dry run: lists only
 *   npx tsx src/scripts/unhide-legacy-deactivated-employees.ts --apply    # makes the change
 *
 * Safe to re-run. Skips a record when a visible employee already exists for the
 * same login or work email (it was re-created), and reports it instead.
 */
import '../core/timezone.js';
import { config } from '../config/index.js';
import { connectDatabase, disconnectDatabase } from '../core/db/connect.js';
import { AuthUser } from '../core/auth/auth-model.js';
import { Employee } from '../modules/employees/employees.model.js';

function describeTarget(uri: string): string {
  const match = uri.match(/^mongodb(?:\+srv)?:\/\/(?:[^@/]+@)?([^/?]+)\/?([^?]*)/);
  return match ? `${match[1]} / ${match[2] || '(default db)'}` : '(unparseable MONGO_URI)';
}

async function main() {
  const apply = process.argv.includes('--apply');
  console.log(`\nTarget database: ${describeTarget(config.mongoUri)}`);
  console.log(apply ? 'Mode: APPLY (records will be changed)\n' : 'Mode: dry run (nothing is changed; add --apply)\n');

  await connectDatabase();
  try {
    const legacy = await Employee.find({ deletedAt: { $ne: null }, purgeAt: null });
    if (!legacy.length) {
      console.log('  Nothing to repair: no employee was hidden by the old Deactivate.');
      return;
    }

    let restored = 0;
    let skipped = 0;
    for (const emp of legacy) {
      const user = emp.userId ? await AuthUser.findById(emp.userId).select('name status deletedAt') : null;
      const loginNote = !emp.userId
        ? 'no login'
        : !user
          ? 'login missing'
          : user.deletedAt
            ? 'login deleted'
            : `login ${user.status}`;

      const duplicate = await Employee.findOne({
        _id: { $ne: emp._id },
        deletedAt: null,
        $or: [...(emp.userId ? [{ userId: emp.userId }] : []), { workEmail: emp.workEmail }],
      }).select('fullName employeeCode');

      const label = `${emp.employeeCode}  ${emp.fullName.padEnd(28)} hidden ${emp.deletedAt?.toISOString().slice(0, 10)}  (${loginNote})`;
      if (duplicate) {
        skipped++;
        console.log(`  skip     ${label} — a visible record already exists: ${duplicate.employeeCode} ${duplicate.fullName}`);
        continue;
      }

      if (apply) {
        emp.deletedAt = null;
        emp.deletedBy = null;
        emp.purgeAt = null;
        emp.status = 'Inactive';
        await emp.save();
      }
      restored++;
      console.log(`  ${apply ? 'restored' : 'would restore'}  ${label} → back in Employees as Inactive`);
    }

    console.log(
      `\n  ${apply ? 'Restored' : 'Would restore'} ${restored}, skipped ${skipped}.` +
        (apply ? '' : '  Run again with --apply to make the change.'),
    );
  } finally {
    await disconnectDatabase();
  }
  console.log('');
}

main().catch((err) => {
  console.error('[unhide-legacy-deactivated-employees] failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
