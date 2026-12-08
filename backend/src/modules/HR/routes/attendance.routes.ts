import { Router } from 'express';
import { requireAuth } from '../../../core/auth/auth-middleware.js';
import { requirePermission } from '../../../core/rbac/index.js';
import * as controller from '../controller/attendance.controller.js';

export const attendanceRoutes = Router();

// Routes for Attendance
attendanceRoutes.use(requireAuth);

attendanceRoutes.post('/check-in', requirePermission('attendance.self'), controller.checkIn);
attendanceRoutes.post('/check-out', requirePermission('attendance.self'), controller.checkOut);
attendanceRoutes.post('/break/start', requirePermission('attendance.self'), controller.startBreak);
attendanceRoutes.post('/break/end', requirePermission('attendance.self'), controller.endBreak);
attendanceRoutes.get('/me', requirePermission('attendance.self'), controller.getMine);
attendanceRoutes.get('/me/summary', requirePermission('attendance.self'), controller.getMineSummary);
attendanceRoutes.get('/team', requirePermission('attendance.view_team'), controller.getTeam);
// Who is on the team screen (department managers: their department only)
attendanceRoutes.get('/team/members', requirePermission('attendance.view_team'), controller.getTeamMembers);

// HR / admin corrections for someone else's attendance (role is re-checked in the service)
attendanceRoutes.post('/employees/:employeeId/check-in', requirePermission('attendance.view_team'), controller.hrCheckIn);
attendanceRoutes.post('/employees/:employeeId/check-out', requirePermission('attendance.view_team'), controller.hrCheckOut);
attendanceRoutes.post('/employees/:employeeId/resume', requirePermission('attendance.view_team'), controller.hrResume);
attendanceRoutes.patch('/employees/:employeeId/check-in-time', requirePermission('attendance.view_team'), controller.hrEditCheckInTime);
attendanceRoutes.patch('/employees/:employeeId/check-out-time', requirePermission('attendance.view_team'), controller.hrEditCheckOutTime);
