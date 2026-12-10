'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, use, useEffect, useState, type ReactNode } from 'react';

import { toErrorMessage } from '@/shared/api/errors';
import { openProtectedFile } from '@/shared/api/open-file';
import { useAuth } from '@/shared/auth/auth-context';
import { RequireAuth } from '@/shared/auth/require-auth';
import { AppShell } from '@/shared/layout/app-shell';
import { Alert, Button, Card, Spinner, StatusPill } from '@/shared/ui';

import { employeesApi, type TransferWorkResult } from '@/modules/employees/api';
import { TransferWorkModal } from '@/modules/employees/components/transfer-work-modal';
import { formatDate, formatPaise, initials, tenure } from '@/modules/employees/format';
import type { Employee } from '@/modules/employees/types';
import { LoginAccessCard } from '@/modules/employees/components/login-access-card';
import { EmployeeSalaryTab } from '@/modules/payroll/components/EmployeeSalaryTab';
import { EmployeeLeaveAttendance } from '@/modules/hr/components/employee-leave-attendance';
import { User, Clock, CreditCard, FileText, ExternalLink } from 'lucide-react';

/**
 * REFERENCE MODULE — the detail screen.
 *
 * Note how the sensitive block is rendered: it checks whether the field is
 * present in the response, not just what the current role is. The server has
 * already stripped it, so absence is the source of truth.
 */

function formatFileSize(bytes?: number): string {
  if (!bytes) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 py-2 sm:flex-row sm:gap-4 sm:py-1.5">
      <dt className="w-56 shrink-0 text-xs text-slate-500 dark:text-slate-400">{label}</dt>
      <dd className="text-sm text-slate-900 dark:text-slate-100">{children || '—'}</dd>
    </div>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card>
      <h2 className="mb-2 text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h2>
      <dl className="divide-y divide-slate-100 dark:divide-slate-800">{children}</dl>
    </Card>
  );
}

function EmployeeDetail({ id }: { id: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const tabParam = searchParams.get('tab');
  const { hasPermission, user } = useAuth();
  // Ending probation is HR / admin only (the server checks too)
  const canEndProbation = user?.role === 'hr' || user?.role === 'admin' || user?.role === 'manager';
  const [isEndingProbation, setIsEndingProbation] = useState(false);
  const [isEndingInternship, setIsEndingInternship] = useState(false);

  const [employee, setEmployee] = useState<Employee | null>(null);
  const [reports, setReports] = useState<Employee[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isDeactivating, setIsDeactivating] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isActivating, setIsActivating] = useState(false);
  const [showTransfer, setShowTransfer] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  // Delete (move to trash) is Admin / General Manager / HR only — the server checks too
  const canDelete = user?.role === 'hr' || user?.role === 'admin' || user?.role === 'manager';
  const isSelf = !!user && !!employee?.login?.userId && String(employee.login.userId) === String(user.id);

  const canManage = hasPermission('employees.manage');
  const canViewSalary = hasPermission('salary.view');
  const [activeTab, setActiveTab] = useState<'info' | 'attendance' | 'salary'>('info');

  useEffect(() => {
    if (tabParam === 'salary' && canViewSalary) {
      setActiveTab('salary');
    } else if (tabParam === 'attendance') {
      setActiveTab('attendance');
    } else if (tabParam === 'info') {
      setActiveTab('info');
    }
  }, [tabParam, canViewSalary]);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setIsLoading(true);
      setError(null);

      try {
        // Direct reports are supplementary — a failure there must not blank the page.
        const [record, directReports] = await Promise.all([
          employeesApi.getById(id),
          employeesApi.directReports(id).catch(() => []),
        ]);
        if (cancelled) return;
        setEmployee(record);
        setReports(directReports);
      } catch (err) {
        if (!cancelled) setError(toErrorMessage(err));
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }

    void load();

    return () => {
      cancelled = true;
    };
  }, [id]);

  async function handleDeactivate() {
    if (!employee) return;
    const confirmed = window.confirm(
      `Deactivate ${employee.fullName}? Their login is switched off and they are signed out. ` +
        'They stay in the employee list as Inactive; you can delete them after this.',
    );
    if (!confirmed) return;

    setActionError(null);
    setIsDeactivating(true);

    try {
      await employeesApi.deactivate(employee.id);
      setEmployee(await employeesApi.getById(employee.id));
    } catch (err) {
      setActionError(toErrorMessage(err));
    } finally {
      setIsDeactivating(false);
    }
  }

  async function handleActivate() {
    if (!employee) return;
    const confirmed = window.confirm(
      `Activate ${employee.fullName}? Their status becomes Active and their login is switched back on.`,
    );
    if (!confirmed) return;

    setActionError(null);
    setIsActivating(true);
    try {
      await employeesApi.activate(employee.id);
      setEmployee(await employeesApi.getById(employee.id));
    } catch (err) {
      setActionError(toErrorMessage(err));
    } finally {
      setIsActivating(false);
    }
  }

  async function handleDelete() {
    if (!employee) return;
    const confirmed = window.confirm(
      `Delete ${employee.fullName}?\n\n` +
        'They are removed from the employee list and kept in "Recently deleted" for 14 days, ' +
        'where they can be restored. After that they are deleted permanently, with their login, ' +
        'attendance, leave and salary structure.',
    );
    if (!confirmed) return;

    setActionError(null);
    setIsDeleting(true);
    try {
      await employeesApi.remove(employee.id);
      router.push('/employees?tab=deleted');
      router.refresh();
    } catch (err) {
      const message = toErrorMessage(err);
      setActionError(message);
      setIsDeleting(false);
      // They still hold work: open the hand-over straight away.
      if (/Transfer work/i.test(message)) setShowTransfer(true);
    }
  }

  function handleTransferDone(result: TransferWorkResult) {
    setShowTransfer(false);
    setActionError(null);
    const parts = [
      [result.leads, 'lead'],
      [result.quotations, 'quotation'],
      [result.campaigns, 'campaign'],
      [result.marketingTasks, 'marketing task'],
      [result.marketingLeads, 'marketing lead'],
      [result.directReports, 'direct report'],
    ]
      .filter(([n]) => (n as number) > 0)
      .map(([n, label]) => `${n} ${label}${n === 1 ? '' : 's'}`);
    setNotice(
      parts.length
        ? `Moved ${parts.join(', ')} to ${result.toName}.`
        : `Nothing needed moving to ${result.toName}.`,
    );
    void employeesApi.directReports(id).then(setReports).catch(() => undefined);
  }

  async function handleEndProbation() {
    if (!employee) return;
    const confirmed = window.confirm(
      `End ${employee.fullName}'s probation now? They will be confirmed and notified.`,
    );
    if (!confirmed) return;

    setActionError(null);
    setIsEndingProbation(true);
    try {
      setEmployee(await employeesApi.endProbation(employee.id));
    } catch (err) {
      setActionError(toErrorMessage(err));
    } finally {
      setIsEndingProbation(false);
    }
  }

  async function handleEndInternship() {
    if (!employee) return;
    const confirmed = window.confirm(
      `End ${employee.fullName}'s internship now? They become a Full-time employee (you can change the type in Edit) and are notified. Leave starts being credited from today.`,
    );
    if (!confirmed) return;

    setActionError(null);
    setIsEndingInternship(true);
    try {
      setEmployee(await employeesApi.endInternship(employee.id));
    } catch (err) {
      setActionError(toErrorMessage(err));
    } finally {
      setIsEndingInternship(false);
    }
  }

  if (isLoading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center">
        <Spinner label="Loading employee…" />
      </div>
    );
  }

  if (error || !employee) {
    return (
      <div className="space-y-4">
        <Alert tone="error" title="Could not load this employee">
          {error ?? 'Not found'}
        </Alert>
        <Link href="/employees">
          <Button variant="secondary">Back to employees</Button>
        </Link>
      </div>
    );
  }

  // Absence, not role, is the signal — the server already decided.
  const showsSensitive =
    employee.panNumber !== undefined ||
    employee.aadhaarNumber !== undefined ||
    employee.bankAccountNumber !== undefined ||
    employee.annualCtc !== undefined;

  return (
    <div className="space-y-5">
      <Link
        href="/employees"
        className="text-sm text-slate-500 underline-offset-2 hover:underline dark:text-slate-400"
      >
        ← All employees
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-4">
          <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[#F8E6E6] text-lg font-bold text-[#6E1D1D]">
            {initials(employee.fullName)}
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold tracking-tight text-slate-900">
                {employee.fullName}
              </h1>
              <StatusPill status={employee.status} />
              {employee.isProfileComplete === false && (
                <span className="inline-flex items-center rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800 border border-amber-300">
                  Profile Incomplete
                </span>
              )}
              {employee.onProbation && (
                <span className="inline-flex items-center rounded-full bg-violet-100 px-2.5 py-0.5 text-xs font-semibold text-violet-800 border border-violet-300">
                  On probation
                </span>
              )}
              {employee.onInternship && (
                <span className="inline-flex items-center rounded-full bg-violet-100 px-2.5 py-0.5 text-xs font-semibold text-violet-800 border border-violet-300">
                  Intern
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              {employee.employeeCode} · {employee.designation || 'No designation'} · {employee.department || 'No department'}
            </p>
          </div>
        </div>

        {canManage && (
          <div className="flex gap-2">
            <Link href={`/employees/${employee.id}/edit`}>
              <Button className="bg-[#6E1D1D] hover:bg-[#882424] text-white">
                {employee.isProfileComplete === false ? 'Complete Profile' : 'Edit Profile'}
              </Button>
            </Link>
            {!isSelf && employee.status !== 'Inactive' && (
              <Button variant="secondary" isLoading={isDeactivating} onClick={handleDeactivate}>
                Deactivate
              </Button>
            )}
            {!isSelf && canDelete && (
              <Button variant="secondary" onClick={() => setShowTransfer(true)}>
                Transfer work
              </Button>
            )}
            {employee.status === 'Inactive' && (
              <Button variant="secondary" isLoading={isActivating} onClick={handleActivate}>
                Activate
              </Button>
            )}
            {!isSelf && canDelete && employee.status === 'Inactive' && (
              <Button
                variant="secondary"
                isLoading={isDeleting}
                onClick={handleDelete}
                className="border-rose-300 text-rose-700 hover:bg-rose-50"
              >
                Delete
              </Button>
            )}
          </div>
        )}
      </div>

      {employee.isProfileComplete === false && canManage && (
        <Alert tone="warning" title="Employee Profile Incomplete">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <p className="text-xs text-amber-900">
              This employee account was created without complete HR business details. Please enter their Department, Designation, Joining Date, Employment Type, and Mobile.
            </p>
            <Link href={`/employees/${employee.id}/edit`}>
              <Button className="h-8 text-xs bg-[#6E1D1D] hover:bg-[#882424] text-white shrink-0">
                Complete Profile Now
              </Button>
            </Link>
          </div>
        </Alert>
      )}

      {employee.onProbation && (() => {
        const end = employee.probationEndDate ? new Date(employee.probationEndDate) : null;
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const daysLeft = end ? Math.round((new Date(end).setHours(0, 0, 0, 0) - today.getTime()) / 86_400_000) : null;
        const overdue = daysLeft != null && daysLeft < 0;
        return (
          <div
            className={`flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
              overdue ? 'border-rose-200 bg-rose-50 text-rose-900' : 'border-violet-200 bg-violet-50 text-violet-900'
            }`}
          >
            <p>
              <span className="font-semibold">On probation</span>
              {employee.probationMonths ? ` for ${employee.probationMonths} months` : ''}
              {end ? ` · ends ${formatDate(employee.probationEndDate)}` : ''}
              {daysLeft != null &&
                (overdue
                  ? ` · ${Math.abs(daysLeft)} day${Math.abs(daysLeft) === 1 ? '' : 's'} overdue — review and end it`
                  : daysLeft === 0
                    ? ' · ends today'
                    : ` · ${daysLeft} day${daysLeft === 1 ? '' : 's'} left`)}
            </p>
            {canEndProbation && (
              <Button
                variant="secondary"
                isLoading={isEndingProbation}
                onClick={handleEndProbation}
                className="h-8 text-xs shrink-0"
              >
                End probation
              </Button>
            )}
          </div>
        );
      })()}

      {employee.onInternship && (() => {
        const end = employee.internshipEndDate ? new Date(employee.internshipEndDate) : null;
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const daysLeft = end ? Math.round((new Date(end).setHours(0, 0, 0, 0) - today.getTime()) / 86_400_000) : null;
        const overdue = daysLeft != null && daysLeft < 0;
        return (
          <div
            className={`flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
              overdue ? 'border-rose-200 bg-rose-50 text-rose-900' : 'border-violet-200 bg-violet-50 text-violet-900'
            }`}
          >
            <p>
              <span className="font-semibold">Intern</span>
              {employee.internshipMonths ? ` for ${employee.internshipMonths} months` : ''}
              {end ? ` · ends ${formatDate(employee.internshipEndDate)}` : ''}
              {daysLeft != null &&
                (overdue
                  ? ` · ${Math.abs(daysLeft)} day${Math.abs(daysLeft) === 1 ? '' : 's'} overdue — end or extend it`
                  : daysLeft === 0
                    ? ' · ends today'
                    : ` · ${daysLeft} day${daysLeft === 1 ? '' : 's'} left`)}
              <span className="block text-[11px] opacity-80 mt-0.5">
                Salary slips need HR to enter the amount (no PF / ESI / deductions). Leave is outside the allocated pool.
              </span>
            </p>
            {canEndProbation && (
              <Button
                variant="secondary"
                isLoading={isEndingInternship}
                onClick={handleEndInternship}
                className="h-8 text-xs shrink-0"
              >
                End internship
              </Button>
            )}
          </div>
        );
      })()}

      {canManage && employee.status === 'Inactive' && (
        <Alert tone="warning" title="This employee is deactivated">
          Their login is off. To bring them back, click Activate — their login is switched back on.
          {canDelete &&
            !isSelf &&
            ' To remove them from the team, first use Transfer work to hand their leads and tasks to someone, then Delete — they can be restored for 14 days.'}
        </Alert>
      )}

      {actionError && <Alert tone="error">{actionError}</Alert>}
      {notice && <Alert tone="success">{notice}</Alert>}

      {canDelete && !isSelf && (
        <TransferWorkModal
          open={showTransfer}
          employee={employee}
          onClose={() => setShowTransfer(false)}
          onDone={handleTransferDone}
        />
      )}

      {/* Tabs */}
      <div className="flex border-b border-slate-200 dark:border-slate-800">
        <button
          type="button"
          onClick={() => setActiveTab('info')}
          className={`px-4 py-2.5 font-medium text-sm border-b-2 transition-colors -mb-px flex items-center gap-2 ${
            activeTab === 'info'
              ? 'border-[#6E1D1D] text-[#6E1D1D] font-semibold'
              : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
          }`}
        >
          <User className="h-4 w-4" />
          Basic & Employment
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('attendance')}
          className={`px-4 py-2.5 font-medium text-sm border-b-2 transition-colors -mb-px flex items-center gap-2 ${
            activeTab === 'attendance'
              ? 'border-[#6E1D1D] text-[#6E1D1D] font-semibold'
              : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
          }`}
        >
          <Clock className="h-4 w-4" />
          Attendance & Leave
        </button>

        {canViewSalary && (
          <button
            type="button"
            onClick={() => setActiveTab('salary')}
            className={`px-4 py-2.5 font-medium text-sm border-b-2 transition-colors -mb-px flex items-center gap-2 ${
              activeTab === 'salary'
                ? 'border-[#6E1D1D] text-[#6E1D1D] font-semibold'
                : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
            }`}
          >
            <CreditCard className="h-4 w-4" />
            Salary Details
          </button>
        )}
      </div>

      {activeTab === 'info' && (
        <div className="space-y-5">
          <div className="grid gap-4 lg:grid-cols-2">
            <Panel title="Contact">
              <Row label="Work email">{employee.workEmail}</Row>
              <Row label="Personal email">{employee.personalEmail || '—'}</Row>
              <Row label="Office mobile">{employee.mobile || '—'}</Row>
              <Row label="Personal mobile">{employee.personalMobile || '—'}</Row>
              <Row label="Work location">{employee.workLocation || '—'}</Row>
              <Row label="Date of birth">{formatDate(employee.dateOfBirth)}</Row>
              <Row label="Address">{employee.address || '—'}</Row>
            </Panel>

            <Panel title="Employment">
              <Row label="Department">{employee.department || '—'}</Row>
              <Row label="Designation">{employee.designation || '—'}</Row>
              <Row label="Employment type">{employee.employmentType || '—'}</Row>
              <Row label="Date of joining">{formatDate(employee.dateOfJoining)}</Row>
              <Row label="Tenure">{employee.dateOfJoining ? tenure(employee.dateOfJoining) : '—'}</Row>
              <Row label="Probation">
                {employee.onProbation
                  ? `${employee.probationMonths ?? '—'} months · ends ${formatDate(employee.probationEndDate)}`
                  : employee.probationEndedAt
                    ? `Completed · ended ${formatDate(employee.probationEndedAt)}`
                    : 'Not on probation'}
              </Row>
              {(employee.onInternship || employee.internshipEndedAt) && (
                <Row label="Internship">
                  {employee.onInternship
                    ? `${employee.internshipMonths ?? '—'} months · ends ${formatDate(employee.internshipEndDate)}`
                    : `Completed · ended ${formatDate(employee.internshipEndedAt)}`}
                </Row>
              )}
              <Row label="Date of exit">{formatDate(employee.dateOfExit)}</Row>
              <Row label="Reports to">
                {employee.reportingManager ? (
                  <Link
                    href={`/employees/${employee.reportingManager.id}`}
                    className="underline-offset-2 hover:underline text-[#6E1D1D] font-medium"
                  >
                    {employee.reportingManager.fullName} · {employee.reportingManager.designation || 'Manager'}
                  </Link>
                ) : null}
              </Row>
            </Panel>

            {showsSensitive && (
              <Panel title="Statutory and payroll">
                <Row label="PAN">{employee.panNumber}</Row>
                <Row label="Aadhaar">{employee.aadhaarNumber}</Row>
                <Row label="Bank account">{employee.bankAccountNumber}</Row>
                <Row label="IFSC">{employee.ifsc}</Row>
                <Row label="Annual CTC">
                  <span className="font-mono">{formatPaise(employee.annualCtc)}</span>
                  <span className="ml-2 text-xs text-slate-400">
                    stored as {employee.annualCtc ?? 0} paise
                  </span>
                </Row>
              </Panel>
            )}

            {canManage && <LoginAccessCard employee={employee} onChange={setEmployee} />}

            <Panel title="Emergency contact">
              <Row label="Name">{employee.emergencyContact?.name}</Row>
              <Row label="Relationship">{employee.emergencyContact?.relationship}</Row>
              <Row label="Mobile">{employee.emergencyContact?.mobile}</Row>
            </Panel>

            <Panel title="Documents">
              {employee.documents && employee.documents.length > 0 ? (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {employee.documents.map((doc) => (
                    <div key={doc.id || doc.fileKey} className="flex items-center justify-between py-2 text-sm">
                      <div className="flex items-center gap-2">
                        <FileText className="h-4 w-4 text-[#6E1D1D] shrink-0" />
                        <div>
                          <p className="font-medium text-slate-800 dark:text-slate-200">{doc.name}</p>
                          <p className="text-xs text-slate-400">
                            {formatFileSize(doc.fileSize)} · {doc.uploadedAt ? new Date(doc.uploadedAt).toLocaleDateString() : ''}
                          </p>
                        </div>
                      </div>
                      {doc.fileUrl && (
                        <button
                          type="button"
                          onClick={() => void openProtectedFile(doc.fileUrl!)}
                          className="inline-flex items-center gap-1 text-xs text-[#6E1D1D] hover:underline font-medium cursor-pointer"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          View
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-500 py-1">No documents attached.</p>
              )}
            </Panel>
          </div>

          <Card>
            <h2 className="mb-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
              Direct reports ({reports.length})
            </h2>
            {reports.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Nobody reports to {employee.fullName.split(' ')[0]}.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {reports.map((report) => (
                  <li key={report.id} className="py-2">
                    <Link
                      href={`/employees/${report.id}`}
                      className="flex items-center justify-between gap-3 text-sm"
                    >
                      <span className="text-slate-900 dark:text-slate-100">{report.fullName}</span>
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {report.designation} · {report.employeeCode}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}

      {activeTab === 'attendance' && (
        <EmployeeLeaveAttendance employeeId={employee.id} employeeName={employee.fullName} />
      )}

      {activeTab === 'salary' && canViewSalary && (
        <EmployeeSalaryTab employee={employee} />
      )}
    </div>
  );
}

export default function ViewEmployeePage({ params }: { params: Promise<{ id: string }> }) {
  // Next 16: params is a Promise. In a client component, unwrap it with use().
  const { id } = use(params);

  return (
    <RequireAuth permission="employees.view">
      <Suspense fallback={<div className="flex h-48 items-center justify-center"><Spinner /></div>}>
        <EmployeeDetail id={id} />
      </Suspense>
    </RequireAuth>
  );
}
