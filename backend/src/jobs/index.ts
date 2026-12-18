import cron, { type ScheduledTask } from 'node-cron';

import { config } from '../config/index.js';
import { withJobLock } from './job-runner.js';
import { escalationJob } from './escalation.job.js';
import { leadSlaReleaseJob } from './lead-sla.job.js';
import { attendanceAutoCloseJob } from './attendance-autoclose.job.js';
import { internshipReminderJob, probationReminderJob } from './probation-reminder.job.js';
import { employeePurgeJob } from './employee-purge.job.js';
import { proofPurgeJob } from './proof-purge.job.js';

import { profitCalculationJob } from './profitCalculation.job.js';
import { ComplianceAuditService } from '../modules/audit/compliance.service.js';

export { withJobLock } from './job-runner.js';
export { attendanceAutoCloseJob } from './attendance-autoclose.job.js';
export { profitCalculationJob } from './profitCalculation.job.js';

/**
 * SCHEDULED JOBS.
 *
 * `startJobs()` is called once from `server.ts`. Register your module's job
 * here — the file itself lives next to this one as `<name>.job.ts`.
 *
 * Jobs the spec calls for, and who owns them:
 *   escalation.job.ts           every 15 minutes   D4
 *   attendance-autoclose.job.ts nightly (23:55)    G2
 *   profitCalculation.job.ts    nightly (23:59)    F3
 *   audit-checks                hourly + manual    H1
 *
 * Wrap the body in `withJobLock` — see job-runner.ts for why that is not
 * optional once the app runs in PM2 cluster mode.
 */

interface JobDefinition {
  name: string;
  /** Standard five-field cron expression. */
  schedule: string;
  /** How long the lock is held if the process dies mid-run. */
  lockTtlSeconds: number;
  run: () => Promise<void | any>;
  description: string;
}

const JOBS: JobDefinition[] = [
  {
    name: 'escalation',
    schedule: '*/15 * * * *',
    lockTtlSeconds: 15 * 60,
    description: 'D4 — escalate overdue tasks',
    run: escalationJob,
  },
  {
    name: 'lead-sla-unclaim',
    schedule: '*/10 * * * *',
    lockTtlSeconds: 5 * 60,
    description: 'Auto-release claimed leads with breached 24h SLA and no action back to Unclaimed pool',
    run: leadSlaReleaseJob,
  },
  {
    name: 'attendance-autoclose',
    // 23:55 daily. Auto-closes forgotten check-outs at end of day and flags for HR review.
    schedule: '55 23 * * *',
    lockTtlSeconds: 10 * 60,
    description: 'G2 — end-of-day auto-close forgotten check-outs',
    run: attendanceAutoCloseJob,
  },
  {
    name: 'probation-reminder',
    // 09:30 daily. Tells HR when someone's probation ends within 7 days (once per end date).
    schedule: '30 9 * * *',
    lockTtlSeconds: 5 * 60,
    description: 'Notify HR about probation periods ending soon',
    run: probationReminderJob,
  },
  {
    name: 'internship-reminder',
    // 09:35 daily. Tells HR when someone's internship ends within 7 days (once per end date).
    schedule: '35 9 * * *',
    lockTtlSeconds: 5 * 60,
    description: 'Notify HR about internships ending soon',
    run: internshipReminderJob,
  },
  {
    name: 'employee-purge',
    // 02:30 daily. Permanently removes deleted employees past their trash retention.
    schedule: '30 2 * * *',
    lockTtlSeconds: 10 * 60,
    description: 'Permanently delete employees whose trash retention has expired',
    run: employeePurgeJob,
  },
  {
    name: 'proof-purge',
    // 02:45 daily. Deletes proofs (and their image files) 14 days after they were deleted.
    schedule: '45 2 * * *',
    lockTtlSeconds: 15 * 60,
    description: 'Permanently delete proofs / Campaign POW records deleted over 14 days ago, with their files',
    run: proofPurgeJob,
  },
  {
    name: 'profit-calculation',
    // 23:59 daily. Calculates nightly profit rollups and daily trend snapshots.
    schedule: '59 23 * * *',
    lockTtlSeconds: 15 * 60,
    description: 'F3 — nightly profit & margin rollup calculation',
    run: profitCalculationJob,
  },
  {
    name: 'audit-checks',
    // Hourly. Re-runs the 6 campaign compliance checks so Audit and Exceptions stay current.
    schedule: '5 * * * *',
    lockTtlSeconds: 30 * 60,
    description: 'H1 — campaign compliance checks (feeds Exceptions → Failed Compliance Checks)',
    run: () => ComplianceAuditService.runAllCampaigns(),
  },
  {
    name: 'heartbeat',
    // 03:00 daily. Proves the scheduler is alive without doing any work.
    schedule: '0 3 * * *',
    lockTtlSeconds: 60,
    description: 'Scaffolding check — replace with a real job',
    run: async () => {
      console.log('[job:heartbeat] scheduler is running');
    },
  },
];

const running: ScheduledTask[] = [];

export function startJobs(): void {
  if (!config.jobs.enabled) {
    console.log('[jobs] disabled (set JOBS_ENABLED=true to run scheduled jobs)');
    return;
  }

  for (const job of JOBS) {
    if (!cron.validate(job.schedule)) {
      console.error(`[jobs] "${job.name}" has an invalid cron expression: ${job.schedule}`);
      continue;
    }

    const task = cron.schedule(
      job.schedule,
      () => {
        void withJobLock(job.name, job.lockTtlSeconds, job.run);
      },
      { timezone: config.jobs.timezone },
    );

    running.push(task);
    console.log(`[jobs] scheduled "${job.name}" (${job.schedule}) — ${job.description}`);
  }
}

export function stopJobs(): void {
  for (const task of running) task.stop();
  running.length = 0;
}

/**
 * Runs one job immediately, ignoring its schedule but respecting its lock.
 * Useful for the "run now" button H1 needs, and for testing your job without
 * waiting for the cron to fire.
 */
export async function runJobNow(name: string): Promise<boolean> {
  const job = JOBS.find((candidate) => candidate.name === name);
  if (!job) throw new Error(`No job registered under the name "${name}"`);

  return withJobLock(job.name, job.lockTtlSeconds, job.run);
}

export function listJobs(): Array<Pick<JobDefinition, 'name' | 'schedule' | 'description'>> {
  return JOBS.map(({ name, schedule, description }) => ({ name, schedule, description }));
}
