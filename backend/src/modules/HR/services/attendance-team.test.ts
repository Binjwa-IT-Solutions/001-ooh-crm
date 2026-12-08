import assert from 'node:assert/strict';
import test from 'node:test';

import { DEPARTMENT_MANAGER_ROLES, roleHasPermission } from '../../../core/rbac/permissions.js';
import { isDepartmentManager } from './attendance.service.js';

const ctxFor = (role: string) => ({ user: { id: 'x', role, email: '', name: '', permissions: [] } }) as any;

test('department managers see team attendance, but no salary, payroll or HR reports', () => {
  for (const role of DEPARTMENT_MANAGER_ROLES) {
    assert.ok(roleHasPermission(role, 'attendance.view_team'), role);
    for (const p of ['reports.view', 'salary.view', 'payroll.view', 'employees.view', 'employees.sensitive'] as const) {
      assert.equal(roleHasPermission(role, p), false, `${role} must not have ${p}`);
    }
  }
});

test('executives do not get team attendance', () => {
  for (const role of ['sales_agent', 'ops', 'marketing_executive', 'employee'] as const) {
    assert.equal(roleHasPermission(role, 'attendance.view_team'), false, role);
  }
});

test('only the three department managers are scoped to their department', () => {
  for (const role of ['sales_manager', 'ops_manager', 'marketing_manager']) assert.ok(isDepartmentManager(ctxFor(role)));
  for (const role of ['admin', 'manager', 'hr', 'finance', 'sales_agent']) assert.equal(isDepartmentManager(ctxFor(role)), false);
});
