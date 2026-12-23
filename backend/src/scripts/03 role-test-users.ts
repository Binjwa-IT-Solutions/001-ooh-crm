/**
 * Creates (or removes) one test login for every CRM role, each with a complete
 * employee profile, so every role can be tried out end to end.
 *
 *   npm run role-test-users -- create <password>
 *   npm run role-test-users -- remove
 *
 * Accounts are test.<role>@mediaoctus.test, all sharing the given password.
 * Executives report to their department manager and department managers report
 * to the General Manager, so team views have someone in them.
 *
 * Safe to re-run: an existing account is left untouched. `remove` deletes the
 * logins, their sessions, trusted devices, approvals and employee records.
 */
import bcrypt from 'bcryptjs';

import { config } from '../config/index.js';
import { AuthUser } from '../core/auth/auth-model.js';
import { RefreshToken } from '../core/auth/refresh-token-model.js';
import { LoginApproval, TrustedDevice } from '../core/auth/security-models.js';
import { connectDatabase, disconnectDatabase } from '../core/db/connect.js';
import { ROLES, ROLE_LABELS, departmentForRole, type Role } from '../core/rbac/permissions.js';
import { Employee } from '../modules/employees/employees.model.js';
import { employeeService } from '../modules/employees/employees.service.js';

const USAGE =
  'Usage:\n  npm run role-test-users -- create <password>\n  npm run role-test-users -- remove';

const DOMAIN = 'mediaoctus.test';
const emailFor = (role: Role) => `test.${role}@${DOMAIN}`;

/** Who each test user reports to (so manager / team views have data). */
const REPORTS_TO: Partial<Record<Role, Role>> = {
  sales_manager: 'manager',
  ops_manager: 'manager',
  marketing_manager: 'manager',
  finance: 'manager',
  hr: 'manager',
  sales_team_lead: 'sales_manager',
  sales_agent: 'sales_team_lead',
  senior_sales_executive: 'sales_team_lead',
  ops: 'ops_manager',
  marketing_executive: 'marketing_manager',
  employee: 'hr',
};

// Managers first, so their employee records exist before their reports link to them.
const ORDER: Role[] = [
  'admin',
  'manager',
  'sales_manager',
  'sales_team_lead',
  'ops_manager',
  'marketing_manager',
  'finance',
  'hr',
  'sales_agent',
  'senior_sales_executive',
  'ops',
  'marketing_executive',
  'employee',
];

function describeTarget(uri: string): string {
  const match = uri.match(/^mongodb(?:\+srv)?:\/\/(?:[^@/]+@)?([^/?]+)\/?([^?]*)/);
  return match ? `${match[1]} / ${match[2] || '(default db)'}` : '(unparseable MONGO_URI)';
}

async function create(password: string) {
  if (password.length < 8) throw new Error('Password must be at least 8 characters');
  const missing = ROLES.filter((r) => !ORDER.includes(r));
  if (missing.length) throw new Error(`No test user defined for role(s): ${missing.join(', ')}`);

  const passwordHash = await bcrypt.hash(password, 10);
  const employeeIdByRole = new Map<Role, string>();

  for (const [index, role] of ORDER.entries()) {
    const email = emailFor(role);
    const label = ROLE_LABELS[role];
    let user = await AuthUser.findOne({ email });
    const existed = Boolean(user);

    if (!user) {
      user = await AuthUser.create({
        name: `Test ${label}`,
        email,
        passwordHash,
        role,
        status: 'Active',
      });
    }

    const managerRole = REPORTS_TO[role];
    const reportingManagerId = managerRole ? employeeIdByRole.get(managerRole) ?? null : null;

    const employee = await employeeService.ensureEmployeeForUser({
      id: user._id,
      name: user.name,
      email,
      role: user.role,
      status: 'Active',
      designation: label,
      mobile: `98765${String(43210 + index).padStart(5, '0')}`,
      workLocation: 'Head Office',
      reportingManagerId: existed ? undefined : reportingManagerId,
    });
    employeeIdByRole.set(role, String(employee._id));

    if (!existed) {
      // A complete profile, so the "finish your profile" prompt doesn't block testing.
      await Employee.updateOne(
        { _id: employee._id, dateOfJoining: null }, // null also matches a missing field
        { $set: { dateOfJoining: new Date('2026-01-01T00:00:00+05:30') } },
      );
    }

    const dept = departmentForRole(role) ?? '—';
    const boss = managerRole ? `reports to ${ROLE_LABELS[managerRole]}` : '';
    console.log(
      `  ${existed ? 'exists ' : 'created'}  ${email.padEnd(40)} ${label.padEnd(22)} ${dept.padEnd(11)} ${boss}`,
    );
  }
}

async function remove() {
  const users = await AuthUser.find({ email: { $in: ROLES.map(emailFor) } }).select('_id email');
  if (!users.length) {
    console.log('  nothing to remove');
    return;
  }
  const ids = users.map((u) => u._id);
  const [employees, sessions, devices, approvals] = await Promise.all([
    Employee.deleteMany({ userId: { $in: ids } }),
    RefreshToken.deleteMany({ userId: { $in: ids } }),
    TrustedDevice.deleteMany({ userId: { $in: ids } }),
    LoginApproval.deleteMany({ userId: { $in: ids } }),
  ]);
  await AuthUser.deleteMany({ _id: { $in: ids } });
  console.log(
    `  removed ${users.length} logins (+ ${employees.deletedCount} employee records, ` +
      `${sessions.deletedCount} sessions, ${devices.deletedCount} devices, ${approvals.deletedCount} approvals)`,
  );
}

async function main() {
  const [action, password] = process.argv.slice(2);
  if (!['create', 'remove'].includes(action) || (action === 'create' && !password)) {
    console.error(USAGE);
    process.exit(1);
  }

  console.log(`\nTarget database: ${describeTarget(config.mongoUri)}\n`);
  await connectDatabase();
  try {
    if (action === 'create') await create(password);
    else await remove();
  } finally {
    await disconnectDatabase();
  }
  console.log('');
}

main().catch((err) => {
  console.error('[role-test-users] failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
