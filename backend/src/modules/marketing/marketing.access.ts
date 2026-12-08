import type { NextFunction, Request, Response } from 'express';
import { Types } from 'mongoose';

import { AuthUser } from '../../core/auth/auth-model.js';
import { ForbiddenError, UnauthorizedError } from '../../core/errors/index.js';
import { roleHasPermission } from '../../core/rbac/permissions.js';
import type { RequestContext } from '../../core/context.js';
import { employeeService } from '../employees/employees.service.js';

/**
 * Before the Marketing roles existed, marketing staff had the plain "employee" role
 * and were recognised by email or designation. They keep Hub access (as executives)
 * until an admin moves them to Marketing Executive / Marketing Manager.
 */
export function isLegacyMarketingEmployee(email?: string | null, designation?: string | null): boolean {
  const e = (email || '').toLowerCase();
  const d = (designation || '').toLowerCase();
  return e.includes('marketing') || /marketing|designer|editor|content|creative|reel|video|social|media/.test(d);
}

async function hasLegacyMarketingAccess(ctx: RequestContext): Promise<boolean> {
  if (ctx.user.role !== 'employee' || !Types.ObjectId.isValid(ctx.user.id)) return false;
  const user = await AuthUser.findById(ctx.user.id).select('email designation').lean();
  return Boolean(user && isLegacyMarketingEmployee(user.email, (user as any).designation));
}

/** Route guard: may use the Marketing Hub (own daily logs and tasks). */
export async function requireMarketingAccess(req: Request, _res: Response, next: NextFunction) {
  try {
    const ctx = req.ctx;
    if (!ctx) throw new UnauthorizedError();
    if (roleHasPermission(ctx.user.role, 'marketing.view') || (await hasLegacyMarketingAccess(ctx))) {
      next();
      return;
    }
    throw new ForbiddenError('The Marketing Hub is for the Marketing team');
  } catch (err) {
    next(err);
  }
}

/**
 * Whose marketing work this user may see:
 * - null = everyone (admin, General Manager)
 * - Marketing Manager = themselves + their direct reports
 * - anyone else = only themselves
 */
export async function marketingVisibleUserIds(ctx: RequestContext): Promise<string[] | null> {
  const { id, role } = ctx.user;
  if (role === 'admin' || role === 'manager') return null;
  if (role === 'marketing_manager') {
    return [id, ...(await employeeService.getDirectReportUserIds(id))];
  }
  return [id];
}
