import { employeeService } from '../modules/employees/employees.service.js';

/**
 * EMPLOYEE PURGE JOB
 *
 * Runs daily. Permanently removes employees that were deleted (moved to the
 * trash) and whose retention window (EMPLOYEE_TRASH_RETENTION_DAYS) has passed.
 * Until then they can be restored from Employees → Recently deleted.
 * Safe to re-run: only records with purgeAt in the past are touched.
 */
export async function employeePurgeJob(): Promise<{ purged: number }> {
  try {
    const purged = await employeeService.purgeExpiredDeleted();
    if (purged > 0) console.log(`[job:employee-purge] permanently removed ${purged} employee(s).`);
    return { purged };
  } catch (error) {
    console.error('[job:employee-purge] failed:', error);
    return { purged: 0 };
  }
}
