import assert from 'node:assert/strict';
import test, { before, after } from 'node:test';

import { connectDatabase, disconnectDatabase, assertTestDatabase } from '../../core/db/connect.js';
import type { RequestContext } from '../../core/context.js';
import { AuthUser } from '../../core/auth/auth-model.js';
import { AuthService } from '../../core/auth/auth-service.js';
import { Employee } from './employees.model.js';
import { employeeService } from './employees.service.js';

const adminCtx: RequestContext = {
  user: {
    id: '507f1f77bcf86cd799439001',
    email: 'admin.tl@mediaoctus.test',
    name: 'Admin Tester',
    role: 'admin',
    permissions: ['employees.view', 'employees.manage', 'users.create', 'users.view', 'users.update'],
  },
};

const cleanup = async () => {
  await AuthUser.deleteMany({ email: { $regex: /^tl\..*@mediaoctus\.test$/i } });
  await Employee.deleteMany({ workEmail: { $regex: /^tl\..*@mediaoctus\.test$/i } });
};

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

async function person(key: string, role: 'sales_manager' | 'sales_agent' | 'senior_sales_executive' | 'finance') {
  const email = `tl.${key}@mediaoctus.test`;
  await AuthService.registerUser({ name: key, email, passwordPlain: 'Password123!', role, notifyHr: false });
  const emp = await Employee.findOne({ workEmail: email });
  assert.ok(emp, `employee for ${key}`);
  return emp!;
}

const newLead = (key: string, managerId?: string, teamMemberIds?: string[]) =>
  employeeService.create(
    {
      fullName: key,
      workEmail: `tl.${key}@mediaoctus.test`,
      mobile: '9876543210',
      dateOfJoining: new Date(),
      employmentType: 'Full-time',
      status: 'Active',
      reportingManagerId: managerId,
      teamMemberIds,
      login: { role: 'sales_team_lead', password: 'Password123!' },
    } as never,
    adminCtx,
  );

test('Team Lead: manager required + must be a Sales Manager; team is set on create and edit', async () => {
  const manager = await person('mgr', 'sales_manager');
  const finance = await person('fin', 'finance');
  const exec1 = await person('exec1', 'sales_agent');
  const exec2 = await person('exec2', 'senior_sales_executive');
  const exec3 = await person('exec3', 'sales_agent');

  // No manager / wrong manager → rejected
  await assert.rejects(() => newLead('lead0'), /Sales Manager/);
  await assert.rejects(() => newLead('lead0', String(finance._id)), /Sales Manager/);
  // Non-executive on the team → rejected
  await assert.rejects(() => newLead('lead0', String(manager._id), [String(finance._id)]), /not a Sales Executive/);

  // Create with two executives
  const lead = await newLead('lead1', String(manager._id), [String(exec1._id), String(exec2._id)]);
  const leadUser = await AuthUser.findOne({ email: 'tl.lead1@mediaoctus.test' });
  assert.equal((await Employee.findById(exec1._id))!.reportingManagerId?.toString(), lead.id);
  assert.equal((await Employee.findById(exec2._id))!.reportingManagerId?.toString(), lead.id);

  // Options: unassigned exec3 is offered, assigned ones only for this lead (isMember)
  const forLead = await employeeService.listTeamLeadOptions(adminCtx, lead.id);
  assert.ok(forLead.salesManagers.some((m) => m.id === String(manager._id)));
  assert.deepEqual(
    forLead.executives.filter((e) => e.isMember).map((e) => e.id).sort(),
    [String(exec1._id), String(exec2._id)].sort(),
  );
  assert.ok(forLead.executives.some((e) => e.id === String(exec3._id) && !e.isMember));

  // Someone already on another team can't be taken
  await assert.rejects(
    () => newLead('lead2', String(manager._id), [String(exec1._id)]),
    /already reports to someone else/,
  );

  // Sales Manager sees the lead AND the lead's team
  const teamIds = await employeeService.getSalesTeamUserIds(String((await AuthUser.findOne({ email: 'tl.mgr@mediaoctus.test' }))!._id), 'sales_manager');
  assert.ok(teamIds.includes(String(leadUser!._id)));
  assert.ok(teamIds.includes(String((await Employee.findById(exec1._id))!.userId)));

  // Edit: swap exec2 out, exec3 in
  await employeeService.update(lead.id, { teamMemberIds: [String(exec1._id), String(exec3._id)] } as never, adminCtx);
  assert.equal((await Employee.findById(exec2._id))!.reportingManagerId, null);
  assert.equal((await Employee.findById(exec3._id))!.reportingManagerId?.toString(), lead.id);

  // Can't stop being a Team Lead while the team exists
  await assert.rejects(() => employeeService.update(lead.id, { loginRole: 'sales_agent' } as never, adminCtx), /Reassign them first/);
});
