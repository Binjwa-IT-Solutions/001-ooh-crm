import assert from 'node:assert/strict';
import test, { before, after } from 'node:test';

import { connectDatabase, disconnectDatabase, assertTestDatabase } from '../../core/db/connect.js';
import type { RequestContext } from '../../core/context.js';
import { AuthUser } from '../../core/auth/auth-model.js';
import { AuthService } from '../../core/auth/auth-service.js';
import { Employee } from './employees.model.js';
import { employeeService } from './employees.service.js';
import { workTransferService } from './work-transfer.service.js';
import { Lead } from '../leads/leads.model.js';

const EMAIL_RE = /@work-transfer\.test$/i;
const COMPANY_PREFIX = 'WT-TEST ';

const hrCtx: RequestContext = {
  user: {
    id: '507f1f77bcf86cd799439097',
    email: 'hr@work-transfer.test',
    name: 'HR Tester',
    role: 'hr',
    permissions: ['employees.view', 'employees.manage'],
  },
};

async function cleanup() {
  await Lead.deleteMany({ companyName: { $regex: `^${COMPANY_PREFIX}` } });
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

async function makePerson(name: string, email: string) {
  const user = await AuthService.registerUser({
    name,
    email,
    passwordPlain: 'Password123!',
    role: 'sales_agent',
    status: 'Active',
  });
  const emp = await Employee.findOne({ userId: user.id });
  assert.ok(emp);
  return { userId: String(user.id), empId: String(emp._id) };
}

test('leaver work moves to the successor; delete is blocked until it does', async () => {
  const leaver = await makePerson('WT Leaver', 'leaver@work-transfer.test');
  const successor = await makePerson('WT Successor', 'successor@work-transfer.test');

  const base = { contactPerson: 'X', mobile: '9876543210', source: 'JustDial' as const };
  const open = await Lead.create({
    ...base,
    companyName: `${COMPANY_PREFIX}Open`,
    status: 'Contacted',
    assignedTo: leaver.userId,
    claimedBy: leaver.userId,
  });
  const won = await Lead.create({
    ...base,
    companyName: `${COMPANY_PREFIX}Won`,
    status: 'Won',
    assignedTo: leaver.userId,
  });

  const summary = await workTransferService.summary(leaver.empId, hrCtx);
  assert.equal(summary.openLeads, 1);
  assert.equal(summary.closedLeads, 1);

  // Deactivate, then delete is refused while work is still held
  await employeeService.deactivate(leaver.empId, hrCtx);
  await assert.rejects(employeeService.softDelete(leaver.empId, hrCtx), /Transfer work/);

  // Cannot hand work to an inactive person (the leaver themself is inactive now)
  await assert.rejects(
    workTransferService.transfer(successor.empId, { toEmployeeId: leaver.empId }, hrCtx),
    /not active/,
  );

  // Only Admin / GM / the same department may receive the work: HR is refused and not offered
  const hrPerson = await AuthService.registerUser({
    name: 'WT HR Person',
    email: 'hrperson@work-transfer.test',
    passwordPlain: 'Password123!',
    role: 'hr',
    status: 'Active',
  });
  const hrEmp = await Employee.findOne({ userId: hrPerson.id });
  assert.ok(hrEmp);
  const targets = await workTransferService.targets(leaver.empId, hrCtx);
  assert.ok(targets.some((t) => t.id === successor.empId), 'same-department executive offered');
  assert.ok(!targets.some((t) => t.id === String(hrEmp._id)), 'HR not offered for Sales work');
  await assert.rejects(
    workTransferService.transfer(leaver.empId, { toEmployeeId: String(hrEmp._id) }, hrCtx),
    /can only go to Admin, the General Manager/,
  );

  const result = await workTransferService.transfer(leaver.empId, { toEmployeeId: successor.empId }, hrCtx);
  assert.equal(result.leads, 1);

  const movedOpen = await Lead.findById(open._id);
  assert.equal(String(movedOpen?.assignedTo), successor.userId);
  assert.equal(String(movedOpen?.claimedBy), successor.userId);
  assert.match(movedOpen?.statusHistory.at(-1)?.reason ?? '', /transferred from WT Leaver to WT Successor/);
  assert.equal(movedOpen?.transfer?.fromName, 'WT Leaver');
  assert.equal(String(movedOpen?.transfer?.toUserId), successor.userId);
  assert.equal(movedOpen?.transfer?.byName, 'HR Tester');

  // Closed leads stay with the leaver unless asked (keeps sales credit)
  assert.equal(String((await Lead.findById(won._id))?.assignedTo), leaver.userId);

  // Now the delete goes through
  await employeeService.softDelete(leaver.empId, hrCtx);
  assert.ok((await Employee.findById(leaver.empId))?.deletedAt);
});
