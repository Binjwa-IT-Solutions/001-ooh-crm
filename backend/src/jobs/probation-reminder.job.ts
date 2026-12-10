import { AuthUser } from '../core/auth/auth-model.js';
import { notifyMany } from '../core/notifications/index.js';
import { Employee } from '../modules/employees/employees.model.js';

/** Remind HR this many days before a probation period ends. */
export const PROBATION_REMINDER_DAYS_BEFORE = 7;

/**
 * PROBATION REMINDER JOB
 *
 * Runs every morning. For each employee still on probation whose end date is
 * within PROBATION_REMINDER_DAYS_BEFORE days (or already passed), notifies HR
 * — or admins when there is no HR user — once per end date. Changing the
 * end date (months or joining date) re-arms the reminder. Safe to re-run.
 */
export async function probationReminderJob(): Promise<{ reminded: number }> {
  try {
    const now = new Date();
    const windowEnd = new Date(now);
    windowEnd.setDate(windowEnd.getDate() + PROBATION_REMINDER_DAYS_BEFORE);
    windowEnd.setHours(23, 59, 59, 999);

    const due = await Employee.find({
      onProbation: true,
      probationEndDate: { $ne: null, $lte: windowEnd },
      probationReminderSentAt: null,
      deletedAt: null,
    });
    if (due.length === 0) return { reminded: 0 };

    let recipients = await AuthUser.find({ role: 'hr', status: 'Active', deletedAt: null }).select('_id');
    if (recipients.length === 0) {
      recipients = await AuthUser.find({ role: 'admin', status: 'Active', deletedAt: null }).select('_id');
    }
    if (recipients.length === 0) return { reminded: 0 };

    let reminded = 0;
    for (const employee of due) {
      // Claim first so two instances can't both send it
      const claimed = await Employee.updateOne(
        { _id: employee._id, probationReminderSentAt: null },
        { $set: { probationReminderSentAt: new Date() } },
      );
      if (claimed.modifiedCount === 0) continue;

      const end = employee.probationEndDate!;
      const endLabel = end.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
      const days = Math.ceil((end.getTime() - now.getTime()) / 86_400_000);
      const when = days > 1 ? `in ${days} days (${endLabel})` : days === 1 ? `tomorrow (${endLabel})` : days === 0 ? `today (${endLabel})` : `on ${endLabel} — it is overdue`;

      await notifyMany(
        recipients.map((u) => u._id),
        {
          type: 'employees.probation_ending',
          title: 'Probation ending soon',
          body: `${employee.fullName}'s probation ends ${when}. Review them and end probation, or extend it.`,
          link: `/employees/${String(employee._id)}`,
        },
      );
      reminded++;
    }

    console.log(`[job:probation-reminder] reminded HR about ${reminded} employee(s).`);
    return { reminded };
  } catch (error) {
    console.error('[job:probation-reminder] failed:', error);
    return { reminded: 0 };
  }
}

/**
 * INTERNSHIP REMINDER — same rules as probation: tell HR (or admins) once,
 * PROBATION_REMINDER_DAYS_BEFORE days before an internship ends.
 */
export async function internshipReminderJob(): Promise<{ reminded: number }> {
  try {
    const now = new Date();
    const windowEnd = new Date(now);
    windowEnd.setDate(windowEnd.getDate() + PROBATION_REMINDER_DAYS_BEFORE);
    windowEnd.setHours(23, 59, 59, 999);

    const due = await Employee.find({
      onInternship: true,
      internshipEndDate: { $ne: null, $lte: windowEnd },
      internshipReminderSentAt: null,
      deletedAt: null,
    });
    if (due.length === 0) return { reminded: 0 };

    let recipients = await AuthUser.find({ role: 'hr', status: 'Active', deletedAt: null }).select('_id');
    if (recipients.length === 0) {
      recipients = await AuthUser.find({ role: 'admin', status: 'Active', deletedAt: null }).select('_id');
    }
    if (recipients.length === 0) return { reminded: 0 };

    let reminded = 0;
    for (const employee of due) {
      const claimed = await Employee.updateOne(
        { _id: employee._id, internshipReminderSentAt: null },
        { $set: { internshipReminderSentAt: new Date() } },
      );
      if (claimed.modifiedCount === 0) continue;

      const end = employee.internshipEndDate!;
      const endLabel = end.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
      const days = Math.ceil((end.getTime() - now.getTime()) / 86_400_000);
      const when = days > 1 ? `in ${days} days (${endLabel})` : days === 1 ? `tomorrow (${endLabel})` : days === 0 ? `today (${endLabel})` : `on ${endLabel} — it is overdue`;

      await notifyMany(
        recipients.map((u) => u._id),
        {
          type: 'employees.internship_ending',
          title: 'Internship ending soon',
          body: `${employee.fullName}'s internship ends ${when}. End the internship or extend it.`,
          link: `/employees/${String(employee._id)}`,
        },
      );
      reminded++;
    }

    console.log(`[job:internship-reminder] reminded HR about ${reminded} intern(s).`);
    return { reminded };
  } catch (error) {
    console.error('[job:internship-reminder] failed:', error);
    return { reminded: 0 };
  }
}
