import { Router } from 'express';

import { requireAuth } from '../../core/auth/auth-middleware.js';
import { asyncHandler } from '../../core/http/asyncHandler.js';
import { requirePermission } from '../../core/rbac/index.js';
import { uploadSingle } from '../../core/files/index.js';
import { EmployeesController } from './employees.controller.js';
import { PayrollController } from '../payroll/payroll.controller.js';

/**
 * REFERENCE MODULE — routes.
 *
 * Every route declares a permission. No exceptions, including read-only ones.
 * Note the ordering: literal paths (`/me`, `/manager-options`) are registered
 * before `/:id`, otherwise Express matches "me" as an id.
 */
const router = Router();

router.use(requireAuth);

router.get('/me', requirePermission('employees.self'), asyncHandler(EmployeesController.me));
router.patch('/me', requirePermission('employees.self'), asyncHandler(EmployeesController.updateMine));

router.get(
  '/manager-options',
  requirePermission('employees.view'),
  asyncHandler(EmployeesController.managerOptions),
);

router.get(
  '/team-lead-options',
  requirePermission('employees.view'),
  asyncHandler(EmployeesController.teamLeadOptions),
);

router.get(
  '/teams',
  requirePermission('employees.view'),
  asyncHandler(EmployeesController.teams),
);

router.post(
  '/teams',
  requirePermission('employees.view'),
  asyncHandler(EmployeesController.createTeam),
);

router.post(
  '/teams/reassign',
  requirePermission('employees.view'),
  asyncHandler(EmployeesController.reassignTeamMember),
);

router.patch(
  '/teams/name',
  requirePermission('employees.view'),
  asyncHandler(EmployeesController.updateTeamName),
);

router.post(
  '/teams/members',
  requirePermission('employees.view'),
  asyncHandler(EmployeesController.assignTeamMember),
);

router.delete(
  '/teams/members/:id',
  requirePermission('employees.view'),
  asyncHandler(EmployeesController.removeTeamMember),
);

router.patch(
  '/teams/:id',
  requirePermission('employees.view'),
  asyncHandler(EmployeesController.updateTeam),
);

router.delete(
  '/teams/:id',
  requirePermission('employees.view'),
  asyncHandler(EmployeesController.deleteTeam),
);

router.post(
  '/teams/:id/members',
  requirePermission('employees.view'),
  asyncHandler(EmployeesController.addMemberToTeam),
);

router.delete(
  '/teams/:id/members/:employeeId',
  requirePermission('employees.view'),
  asyncHandler(EmployeesController.removeMemberFromTeam),
);

router.get(
  '/:id/crm-summary',
  requirePermission('employees.view'),
  asyncHandler(EmployeesController.memberCrmSummary),
);

router.get('/', requirePermission('employees.view'), asyncHandler(EmployeesController.list));

// The trash. Registered before `/:id` so "deleted" is not read as an id.
router.get(
  '/deleted',
  requirePermission('employees.manage'),
  asyncHandler(EmployeesController.listDeleted),
);

router.post('/', requirePermission('employees.manage'), asyncHandler(EmployeesController.create));

router.get('/:id', requirePermission('employees.view'), asyncHandler(EmployeesController.getById));

router.get(
  '/:id/reports',
  requirePermission('employees.view'),
  asyncHandler(EmployeesController.directReports),
);

router.patch(
  '/:id',
  requirePermission('employees.manage'),
  asyncHandler(EmployeesController.update),
);

router.post(
  '/:id/end-probation',
  requirePermission('employees.manage'),
  asyncHandler(EmployeesController.endProbation),
);

router.post(
  '/:id/end-internship',
  requirePermission('employees.manage'),
  asyncHandler(EmployeesController.endInternship),
);

router.post(
  '/:id/login',
  requirePermission('employees.manage'),
  requirePermission('users.create'),
  asyncHandler(EmployeesController.grantLogin),
);

router.get(
  '/:id/salary',
  requirePermission('salary.view'),
  asyncHandler(PayrollController.getEmployeeSalary),
);

router.post(
  '/:id/salary',
  requirePermission('salary.create'),
  asyncHandler(PayrollController.upsertEmployeeSalary),
);

router.patch(
  '/:id/salary',
  requirePermission('salary.update'),
  asyncHandler(PayrollController.upsertEmployeeSalary),
);

router.get(
  '/:id/salary/history',
  requirePermission('salary.view'),
  asyncHandler(PayrollController.getSalaryHistory),
);

router.post(
  '/:id/deactivate',
  requirePermission('employees.manage'),
  asyncHandler(EmployeesController.deactivate),
);

router.get(
  '/:id/work-summary',
  requirePermission('employees.manage'),
  asyncHandler(EmployeesController.workSummary),
);

router.get(
  '/:id/transfer-targets',
  requirePermission('employees.manage'),
  asyncHandler(EmployeesController.transferTargets),
);

router.post(
  '/:id/transfer-work',
  requirePermission('employees.manage'),
  asyncHandler(EmployeesController.transferWork),
);

router.post(
  '/:id/activate',
  requirePermission('employees.manage'),
  asyncHandler(EmployeesController.activate),
);

// Delete = move a deactivated employee to the trash (restorable for a while).
router.delete(
  '/:id',
  requirePermission('employees.manage'),
  asyncHandler(EmployeesController.remove),
);

router.post(
  '/:id/restore',
  requirePermission('employees.manage'),
  asyncHandler(EmployeesController.restore),
);

router.post(
  '/:id/documents',
  requirePermission('employees.manage'),
  uploadSingle('file', [
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/jpg',
  ]),
  asyncHandler(EmployeesController.uploadDocument),
);

router.delete(
  '/:id/documents/:docId',
  requirePermission('employees.manage'),
  asyncHandler(EmployeesController.deleteDocument),
);

export default router;

