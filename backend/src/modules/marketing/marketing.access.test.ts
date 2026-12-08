import assert from 'node:assert/strict';
import test from 'node:test';

import { ROLES, ROLE_LABELS, roleHasPermission } from '../../core/rbac/permissions.js';
import { employeeService } from '../employees/employees.service.js';
import { isLegacyMarketingEmployee, marketingVisibleUserIds } from './marketing.access.js';

const ctxFor = (role: string, id = '64b7f9a1c2d3e4f5a6b7c801') =>
  ({ user: { id, role, email: '', name: '', permissions: [] } }) as any;

test('Marketing Manager and Marketing Executive are real roles with labels', () => {
  assert.ok(ROLES.includes('marketing_manager'));
  assert.ok(ROLES.includes('marketing_executive'));
  assert.equal(ROLE_LABELS.marketing_manager, 'Marketing Manager');
  assert.equal(ROLE_LABELS.marketing_executive, 'Marketing Executive');
});

test('marketing permissions by role', () => {
  for (const role of ['admin', 'manager', 'marketing_manager'] as const) {
    assert.ok(roleHasPermission(role, 'marketing.view'), role);
    assert.ok(roleHasPermission(role, 'marketing.manage'), role);
  }
  assert.ok(roleHasPermission('marketing_executive', 'marketing.view'));
  assert.equal(roleHasPermission('marketing_executive', 'marketing.manage'), false);
  for (const role of ['sales_agent', 'sales_manager', 'ops', 'ops_manager', 'finance', 'hr', 'employee'] as const) {
    assert.equal(roleHasPermission(role, 'marketing.view'), false, role);
  }
  // Marketing roles do not get into Sales / Finance.
  assert.equal(roleHasPermission('marketing_manager', 'leads.view'), false);
  assert.equal(roleHasPermission('marketing_manager', 'finance.view'), false);
});

test('legacy marketing staff on the Employee role are recognised', () => {
  assert.ok(isLegacyMarketingEmployee('priya.marketing@x.com', ''));
  assert.ok(isLegacyMarketingEmployee('a@x.com', 'Graphic Designer'));
  assert.ok(isLegacyMarketingEmployee('a@x.com', 'Social Media Executive'));
  assert.equal(isLegacyMarketingEmployee('a@x.com', 'Accountant'), false);
});

test('who sees whose marketing work', async () => {
  const orig = employeeService.getDirectReportUserIds;
  (employeeService as any).getDirectReportUserIds = async () => ['64b7f9a1c2d3e4f5a6b7c802', '64b7f9a1c2d3e4f5a6b7c803'];
  try {
    assert.equal(await marketingVisibleUserIds(ctxFor('admin')), null);
    assert.equal(await marketingVisibleUserIds(ctxFor('manager')), null);
    assert.deepEqual(await marketingVisibleUserIds(ctxFor('marketing_manager')), [
      '64b7f9a1c2d3e4f5a6b7c801',
      '64b7f9a1c2d3e4f5a6b7c802',
      '64b7f9a1c2d3e4f5a6b7c803',
    ]);
    assert.deepEqual(await marketingVisibleUserIds(ctxFor('marketing_executive')), ['64b7f9a1c2d3e4f5a6b7c801']);
  } finally {
    (employeeService as any).getDirectReportUserIds = orig;
  }
});
