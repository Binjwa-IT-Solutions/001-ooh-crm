import Attendance from '../modules/HR/models/attendance.model.js';
import ShiftConfig from '../modules/HR/models/shift-config.model.js';
import { Employee } from '../modules/employees/employees.model.js';
import { applyCheckOutTotals, DEFAULT_SHIFT } from '../modules/HR/services/attendance.service.js';

/** Auto check-out is stamped between shift end + 10 min and shift end + 15 min. */
const AUTO_CLOSE_MIN_OFFSET_MIN = 10;
const AUTO_CLOSE_SPREAD_MIN = 5;

/**
 * ATTENDANCE AUTO-CLOSE JOB — G2
 *
 * Runs nightly (end-of-day at 23:55) to auto-close forgotten check-outs.
 * - Identifies records with a check-in but no check-out.
 * - Resolves the employee's department shift configuration.
 * - Sets checkOutTime 10–15 min after the shift end time and calculates totalHours.
 * - Flags the record as `autoClosed: true` and `flaggedForReview: true` for HR review.
 * - Safe to run idempotently.
 */
export async function attendanceAutoCloseJob(
  options: { pastDaysOnly?: boolean; dryRun?: boolean } = {},
): Promise<{ closedCount: number }> {
  try {
    console.log('[job:attendance-autoclose] starting nightly forgotten check-outs run...');

    // Nightly run: everything up to the end of today. pastDaysOnly (manual runs): before today,
    // so people still at work today are not checked out.
    const cutoff = new Date();
    if (options.pastDaysOnly) cutoff.setHours(0, 0, 0, 0);
    else cutoff.setHours(23, 59, 59, 999);

    // Find all attendance records with check-in but no check-out up to the cutoff
    const unclosedRecords = await Attendance.find({
      checkInTime: { $ne: null },
      checkOutTime: null,
      date: options.pastDaysOnly ? { $lt: cutoff } : { $lte: cutoff },
      deletedAt: null,
    });

    let closedCount = 0;

    for (const record of unclosedRecords) {
      const employee = await Employee.findById(record.employeeId);
      const shiftConfig = employee?.department
        ? await ShiftConfig.findOne({ department: employee.department })
        : null;

      const [endH, endM] = (shiftConfig?.endTime || DEFAULT_SHIFT.endTime).split(':').map(Number);
      // Stamp a time 10–15 min after shift end (e.g. 18:10–18:15), not exactly on the hour
      const offsetSeconds = AUTO_CLOSE_MIN_OFFSET_MIN * 60 + Math.floor(Math.random() * (AUTO_CLOSE_SPREAD_MIN * 60 + 1));
      const checkOutTime = new Date(record.date);
      checkOutTime.setHours(endH, endM, 0, 0);
      checkOutTime.setTime(checkOutTime.getTime() + offsetSeconds * 1000);

      // If check-in happened after or at shift end, default to 8 hours after check-in
      const inTime = new Date(record.checkInTime!).getTime();
      let outTime = checkOutTime.getTime();
      if (outTime <= inTime) {
        outTime = inTime + 8 * 60 * 60 * 1000;
        checkOutTime.setTime(outTime);
      }

      const threshold = shiftConfig?.halfDayThresholdHours ?? DEFAULT_SHIFT.halfDayThresholdHours;
      // Keep Late and Half-Day (check-in after 11:59) — only a running 'Break' status is reset
      if (record.status === 'Break') record.status = record.isLate ? 'Late' : 'Present';

      record.checkOutTime = checkOutTime;
      // Closes a still-running break, deducts breaks, sets net hours, overtime and Half-Day
      applyCheckOutTotals(record, threshold);
      record.autoClosed = true;
      record.flaggedForReview = true;
      record.reviewNotes = 'Auto-closed at end of day due to missing check-out (flagged for HR review)';
      record.updatedBy = record.employeeId;

      if (options.dryRun) {
        console.log(
          `[job:attendance-autoclose] (dry run) would close ${new Date(record.date).toDateString()} for ${employee?.fullName || record.employeeId}: ` +
            `in ${new Date(record.checkInTime!).toLocaleTimeString()} → out ${checkOutTime.toLocaleTimeString()}`,
        );
        closedCount++;
        continue;
      }
      await record.save();
      closedCount++;
      console.log(`[job:attendance-autoclose] Auto-closed attendance record ${record._id} for ${employee?.fullName || record.employeeId}`);
    }

    console.log(`[job:attendance-autoclose] completed. Closed ${closedCount} forgotten check-out record(s).`);
    return { closedCount };
  } catch (error) {
    console.error('[job:attendance-autoclose] failed:', error);
    return { closedCount: 0 };
  }
}
