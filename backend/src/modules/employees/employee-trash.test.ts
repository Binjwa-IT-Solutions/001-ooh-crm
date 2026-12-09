import assert from 'node:assert/strict';
import test, { before, after } from 'node:test';

import { connectDatabase, disconnectDatabase, assertTestDatabase } from '../../core/db/connect.js';
import type { RequestContext } from '../../core/context.js';
import { AuthUser } from '../../core/auth/auth-model.js';
import { AuthService } from '../../core/auth/auth-service.js';
import { Employee } from './employees.model.js';
import { EMPLOYEE_TRASH_RETENTION_DAYS, employeeService } from './employees.service.js';

const EMAIL_RE = /@trash-flow\.test$/i;

const hrCtx: RequestContext = {
  user: {
    id: '507f1f77bcf86cd799439099',
    email: 'hr@trash-flow.test',
    name: 'HR Tester',
    role: 'hr',
    permissions: ['employees.view', 'employees.manage'],
  },
};

const salesCtx: RequestContext = {
  user: { ...hrCtx.user, id: '507f1f77bcf86cd799439098', role: 'sales_agent', permissions: [] },
};

async function cleanup() {
  await AuthUser.deleteMany({ email: { $regex: EMAIL_RE } });
  await Employee.deleteMany({ workEmail: { $regex: EMAIL_RE } });
}

before(async () => {
  await connectDatabase({ isTestConnection: true });
  assertTestDatabase();
  await cleanup();
});

after(async () => {
  assertTestDatabase();
  await cleanup();
  await disconnectDatabase();
});

test('deactivate → delete → restore → delete → purge', async () => {
  const user = await AuthService.registerUser({
    name: 'Trash Flow Person',
    email: 'person@trash-flow.test',
    passwordPlain: 'Password123!',
    role: 'sales_agent',
    status: 'Active',
  });
  const emp = await Employee.findOne({ userId: user.id });
  assert.ok(emp);
  const id = String(emp._id);

  // An active employee cannot be deleted
  await assert.rejects(employeeService.softDelete(id, hrCtx), /Deactivate this employee first/);

  // Deactivate keeps them visible in the list, Inactive, login off
  await employeeService.deactivate(id, hrCtx);
  let doc = await Employee.findById(id);
  assert.equal(doc?.status, 'Inactive');
  assert.equal(doc?.deletedAt ?? null, null, 'deactivate must not hide the employee');
  assert.equal((await AuthUser.findById(user.id))?.status, 'Inactive');

  // Only admin / GM / HR may delete
  await assert.rejects(employeeService.softDelete(id, salesCtx), /Only Admin, HR or the General Manager/);

  // Delete → trash with a purge date
  const { purgeAt } = await employeeService.softDelete(id, hrCtx);
  const expectedMs = EMPLOYEE_TRASH_RETENTION_DAYS * 86_400_000;
  assert.ok(Math.abs(purgeAt.getTime() - Date.now() - expectedMs) < 60_000);
  doc = await Employee.findById(id);
  assert.ok(doc?.deletedAt, 'deleted employee is hidden');
  const trash = await employeeService.listDeleted(hrCtx);
  const row = trash.find((r) => r.id === id);
  assert.ok(row, 'deleted employee shows in the trash');
  assert.equal(row.daysLeft, EMPLOYEE_TRASH_RETENTION_DAYS);

  // The purge job leaves it alone before the retention ends
  await employeeService.purgeExpiredDeleted(new Date());
  assert.ok(await Employee.exists({ _id: id }));

  // Restore → back in the list but still Inactive (activation is manual)
  await employeeService.restore(id, hrCtx);
  doc = await Employee.findById(id);
  assert.equal(doc?.deletedAt ?? null, null);
  assert.equal(doc?.purgeAt ?? null, null);
  assert.equal(doc?.status, 'Inactive');
  assert.equal((await AuthUser.findById(user.id))?.status, 'Inactive');

  // Manual activation brings status and login back
  await employeeService.activate(id, hrCtx);
  assert.equal((await Employee.findById(id))?.status, 'Active');
  assert.equal((await AuthUser.findById(user.id))?.status, 'Active');

  // Deactivate + delete again and run the purge after the retention window
  await employeeService.deactivate(id, hrCtx);
  await employeeService.softDelete(id, hrCtx);
  const later = new Date(Date.now() + expectedMs + 86_400_000);
  const purged = await employeeService.purgeExpiredDeleted(later);
  assert.ok(purged >= 1);
  assert.equal(await Employee.exists({ _id: id }), null, 'employee permanently removed');
  assert.equal(await AuthUser.exists({ _id: user.id }), null, 'login permanently removed');
  await assert.rejects(employeeService.restore(id, hrCtx), /not found/);
});
