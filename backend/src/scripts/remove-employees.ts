/**
 * Removes employees by employee code — the same soft delete the app does (record hidden
 * everywhere, status Inactive), plus their login is removed and signed out.
 * Records stay in the database because attendance, payroll and audit history reference them.
 *
 *   npx tsx src/scripts/remove-employees.ts MO-EMP-0003 MO-EMP-0004            dry run
 *   npx tsx src/scripts/remove-employees.ts MO-EMP-0003 MO-EMP-0004 --apply    remove
 */
import '../core/timezone.js';
import { connectDatabase, disconnectDatabase } from '../core/db/connect.js';
import { Employee } from '../modules/employees/employees.model.js';
import { AuthUser } from '../core/auth/auth-model.js';
import { AuthService } from '../core/auth/auth-service.js';

async function main() {
  const apply = process.argv.includes('--apply');
  const codes = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  if (!codes.length) throw new Error('Pass one or more employee codes');

  await connectDatabase();
  try {
    const employees = await Employee.find({ employeeCode: { $in: codes } });
    const found = new Set(employees.map((e) => e.employeeCode));
    for (const c of codes) if (!found.has(c)) console.log(`  ! ${c}: not found`);

    const removingIds = new Set(employees.map((e) => String(e._id)));
    for (const e of employees) {
      const user = e.userId ? await AuthUser.findById(e.userId) : null;
      // People reporting to them who are NOT also being removed
      const reports = await Employee.find({ reportingManagerId: e._id, deletedAt: null }).select('fullName employeeCode');
      const staying = reports.filter((r) => !removingIds.has(String(r._id)));
      console.log(
        `  ${e.employeeCode}  ${e.fullName}  [${e.status}${e.deletedAt ? ', already removed' : ''}]` +
          `  login: ${user ? `${user.email} (${user.role}, ${user.status}${user.deletedAt ? ', removed' : ''})` : 'none'}` +
          (staying.length ? `  ⚠ reports to them: ${staying.map((r) => `${r.fullName} ${r.employeeCode}`).join(', ')}` : ''),
      );

      if (!apply || e.deletedAt) continue;

      // Anyone still reporting to them loses the link (the app would refuse otherwise)
      if (staying.length) {
        await Employee.updateMany({ _id: { $in: staying.map((r) => r._id) } }, { $set: { reportingManagerId: null } });
      }
      e.status = 'Inactive';
      e.deletedAt = new Date();
      await e.save();

      if (user && !user.deletedAt) {
        user.status = 'Inactive';
        user.deletedAt = new Date();
        await user.save();
        await AuthService.logout(undefined, String(user._id));
      }
    }
    console.log(apply ? `Removed ${employees.filter((e) => e.deletedAt).length} employee(s).` : 'Dry run — re-run with --apply.');
  } finally {
    await disconnectDatabase();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
