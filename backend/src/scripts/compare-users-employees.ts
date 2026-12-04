/**
 * READ-ONLY report: which login accounts (Users page) have no employee record,
 * and which employee records (Employees page) have no login account.
 *
 *   npx tsx src/scripts/compare-users-employees.ts
 */
import '../core/timezone.js';
import { connectDatabase, disconnectDatabase } from '../core/db/connect.js';
import { Employee } from '../modules/employees/employees.model.js';
import { AuthUser } from '../core/auth/auth-model.js';

async function main() {
  await connectDatabase();
  try {
    const users = await AuthUser.find({ deletedAt: null }).select('name email role').lean();
    const employees = await Employee.find({ deletedAt: null }).select('fullName workEmail userId status').lean();

    const userIds = new Set(users.map((u) => String(u._id)));
    const linkedUserIds = new Set(employees.filter((e) => e.userId).map((e) => String(e.userId)));
    const empEmails = new Set(employees.map((e) => e.workEmail?.toLowerCase()));

    console.log(`Users (login accounts): ${users.length}`);
    console.log(`Employees (HR records): ${employees.length}\n`);

    console.log('— Login accounts with NO employee record —');
    for (const u of users) {
      if (!linkedUserIds.has(String(u._id))) {
        const sameEmail = empEmails.has(String(u.email).toLowerCase()) ? '  (an employee has the same email but is not linked)' : '';
        console.log(`  ${u.name} <${u.email}> [${u.role}]${sameEmail}`);
      }
    }

    console.log('\n— Employee records with NO login account —');
    for (const e of employees) {
      if (!e.userId || !userIds.has(String(e.userId))) {
        console.log(`  ${e.fullName} <${e.workEmail}> [${e.status}]${e.userId ? '  (linked to a deleted/missing user)' : ''}`);
      }
    }
  } finally {
    await disconnectDatabase();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
