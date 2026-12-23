'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { FileText, Trash2, Upload, ExternalLink } from 'lucide-react';

import { ApiError, toErrorMessage } from '@/shared/api/errors';
import { openProtectedFile } from '@/shared/api/open-file';
import { useAuth } from '@/shared/auth/auth-context';
import { Alert, Button, Card, Field, SelectField, TextAreaField, DatePicker } from '@/shared/ui';

import { employeesApi } from '../api';
import { useManagerOptions, useTeamLeadOptions } from '../hooks/use-employees';
import { USER_ASSIGNABLE_ROLES, ROLE_LABELS, departmentForRole } from '@/modules/users/types';

import {
  EMPLOYEE_STATUSES,
  EMPLOYMENT_TYPES,
  MIN_PROBATION_MONTHS,
  MIN_INTERNSHIP_MONTHS,
  MAX_INTERNSHIP_MONTHS,
  type Department,
  type Employee,
  type EmployeeDocument,
  type EmployeeFormValues,
  type EmploymentType,
} from '../types';
import { paiseToRupeeInput, toDateInput } from '../format';

/**
 * REFERENCE MODULE — a create/edit form.
 *
 * One component serves both, driven by whether `employee` was passed. Worth
 * copying: field-level errors come from the server's `details` array, so the
 * form and the API never disagree about what is valid.
 */

const EMPTY: EmployeeFormValues = {
  fullName: '',
  workEmail: '',
  personalEmail: '',
  mobile: '',
  personalMobile: '',
  dateOfBirth: '',
  department: '',
  designation: '',
  employmentType: 'Full-time',
  dateOfJoining: '',
  dateOfExit: '',
  reportingManagerId: '',
  workLocation: '',
  status: 'Active',
  panNumber: '',
  aadhaarNumber: '',
  bankAccountNumber: '',
  ifsc: '',
  annualCtcRupees: '',
  emergencyContactName: '',
  emergencyContactRelationship: '',
  emergencyContactMobile: '',
  address: '',
  onProbation: false,
  probationMonths: String(MIN_PROBATION_MONTHS),
  onInternship: false,
  internshipMonths: '6',
  createLogin: true,
  loginRole: 'employee',
  loginPassword: '',
  loginConfirmPassword: '',
};

function fromEmployee(employee: Employee): EmployeeFormValues {
  return {
    fullName: employee.fullName,
    workEmail: employee.workEmail,
    personalEmail: employee.personalEmail ?? '',
    mobile: employee.mobile,
    personalMobile: employee.personalMobile ?? '',
    dateOfBirth: toDateInput(employee.dateOfBirth),
    department: (employee.department as Department) || '',
    designation: employee.designation || '',
    employmentType: (employee.employmentType as EmploymentType) || 'Full-time',
    dateOfJoining: toDateInput(employee.dateOfJoining),
    dateOfExit: toDateInput(employee.dateOfExit),
    reportingManagerId: employee.reportingManager?.id ?? '',
    workLocation: employee.workLocation || '',
    status: employee.status,
    panNumber: employee.panNumber ?? '',
    aadhaarNumber: employee.aadhaarNumber ?? '',
    bankAccountNumber: employee.bankAccountNumber ?? '',
    ifsc: employee.ifsc ?? '',
    annualCtcRupees: paiseToRupeeInput(employee.annualCtc),
    emergencyContactName: employee.emergencyContact?.name ?? '',
    emergencyContactRelationship: employee.emergencyContact?.relationship ?? '',
    emergencyContactMobile: employee.emergencyContact?.mobile ?? '',
    address: employee.address ?? '',
    onProbation: Boolean(employee.onProbation),
    probationMonths: String(employee.probationMonths ?? MIN_PROBATION_MONTHS),
    onInternship: Boolean(employee.onInternship),
    internshipMonths: String(employee.internshipMonths ?? 6),
    // Creating a login is only offered on the create form; on edit this is their current role
    createLogin: false,
    loginRole: employee.login?.role ?? 'employee',
    loginPassword: '',
    loginConfirmPassword: '',
  };
}

/** Joining date + months, as a readable date (preview of the probation / internship end). */
function probationEndPreview(dateOfJoining: string, months: string, minMonths = MIN_PROBATION_MONTHS): string | null {
  const m = Number(months);
  if (!dateOfJoining || !Number.isInteger(m) || m < minMonths) return null;
  const start = new Date(`${dateOfJoining}T00:00:00`);
  if (Number.isNaN(start.getTime())) return null;
  const day = start.getDate();
  const end = new Date(start);
  end.setDate(1);
  end.setMonth(end.getMonth() + m);
  end.setDate(Math.min(day, new Date(end.getFullYear(), end.getMonth() + 1, 0).getDate()));
  return end.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <Card>
      <div className="mb-4">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h2>
        {description && (
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{description}</p>
        )}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </Card>
  );
}

export interface EmployeeFormProps {
  employee?: Employee;
  isSelfCompletion?: boolean;
  onSuccess?: (employee: Employee) => void;
  hideCancel?: boolean;
  submitLabel?: string;
}

const MAX_DOC_BYTES = 10 * 1024 * 1024;
const ALLOWED_DOC_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/jpg'];

/** Why this file can't be uploaded, or null when it's fine. */
function docFileProblem(file: File): string | null {
  if (file.size > MAX_DOC_BYTES) return `"${file.name}" is over the 10 MB limit.`;
  if (!ALLOWED_DOC_TYPES.includes(file.type)) return `"${file.name}" is not a PDF or image (JPG, PNG, WEBP).`;
  return null;
}

/** A document picked on the create form, uploaded right after the employee is saved. */
interface PendingDocument {
  key: string;
  title: string;
  file: File;
}

function formatFileSize(bytes?: number): string {
  if (!bytes) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function EmployeeForm({
  employee,
  isSelfCompletion = false,
  onSuccess,
  hideCancel = false,
  submitLabel,
}: EmployeeFormProps) {
  const router = useRouter();
  const { hasPermission, user } = useAuth();
  const isEdit = Boolean(employee);
  // Probation is set / ended by HR and admin only (the server checks this too)
  const canManageProbation = !isSelfCompletion && (user?.role === 'hr' || user?.role === 'admin' || user?.role === 'manager');
  // Login account can be created together with a new employee by anyone with users.create
  const canCreateLogin = !isEdit && !isSelfCompletion && hasPermission('users.create');
  // On edit, the same form changes their CRM role (needs users.update). Only an admin
  // may grant or remove Administrator, and nobody changes their own role.
  const existingLogin = isEdit && !isSelfCompletion ? employee?.login ?? null : null;
  const isOwnLogin = Boolean(existingLogin && user && existingLogin.userId === user.id);
  const canChangeRole =
    Boolean(existingLogin) &&
    hasPermission('users.update') &&
    !isOwnLogin &&
    (existingLogin?.role !== 'admin' || user?.role === 'admin' || user?.role === 'manager');
  const roleOptions = USER_ASSIGNABLE_ROLES.filter((r) => r !== 'admin' || user?.role === 'admin' || user?.role === 'manager');

  const [values, setValues] = useState<EmployeeFormValues>(
    employee ? fromEmployee(employee) : EMPTY,
  );

  useEffect(() => {
    if (employee) {
      setValues(fromEmployee(employee));
    }
  }, [employee]);

  // The CRM role this person will have — and with it their department
  // (Sales Executive → Sales, Marketing Manager → Marketing, ...). It is never picked
  // by hand: without a login, or with the plain Employee role, there is none.
  const effectiveRole = existingLogin
    ? values.loginRole
    : canCreateLogin && values.createLogin
      ? values.loginRole
      : null;
  const roleDepartment = departmentForRole(effectiveRole);
  useEffect(() => {
    if (roleDepartment && values.department !== roleDepartment) {
      setValues((current) => ({ ...current, department: roleDepartment }));
    }
  }, [roleDepartment, values.department]);

  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  const { options: managers } = useManagerOptions();

  // Team Lead: reports to a Sales Manager and owns a team of executives.
  const isTeamLead = effectiveRole === 'sales_team_lead';
  const teamLeadOptions = useTeamLeadOptions(isTeamLead, employee?.id);
  useEffect(() => {
    // Start the picker from the Team Lead's current team (none for a brand-new one).
    if (isTeamLead && teamLeadOptions && values.teamMemberIds === undefined) {
      const current = teamLeadOptions.executives.filter((e) => e.isMember).map((e) => e.id);
      setValues((v) => ({ ...v, teamMemberIds: current }));
    }
  }, [isTeamLead, teamLeadOptions, values.teamMemberIds]);

  const [documents, setDocuments] = useState<EmployeeDocument[]>(employee?.documents ?? []);
  const [docTitle, setDocTitle] = useState('');
  const [docFile, setDocFile] = useState<File | null>(null);
  const [docError, setDocError] = useState<string | null>(null);
  const [docSuccess, setDocSuccess] = useState<string | null>(null);
  const [isUploadingDoc, setIsUploadingDoc] = useState(false);
  const [deletingDocId, setDeletingDocId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Create form: documents queued now, uploaded once the employee exists.
  const [pendingDocs, setPendingDocs] = useState<PendingDocument[]>([]);
  const canQueueDocs = !isEdit && !isSelfCompletion && hasPermission('employees.manage');

  function handleQueueDocument() {
    if (!docFile) {
      setDocError('Please select a file to add');
      return;
    }
    const problem = docFileProblem(docFile);
    if (problem) {
      setDocError(problem);
      return;
    }
    setDocError(null);
    setPendingDocs((list) => [
      ...list,
      { key: `${Date.now()}-${docFile.name}`, title: docTitle.trim(), file: docFile },
    ]);
    setDocFile(null);
    setDocTitle('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  useEffect(() => {
    if (employee?.documents) {
      setDocuments(employee.documents);
    }
  }, [employee]);

  async function handleUploadDocument(e: React.FormEvent) {
    e.preventDefault();
    if (!employee?.id) return;
    if (!docFile) {
      setDocError('Please select a file to upload');
      return;
    }

    const problem = docFileProblem(docFile);
    if (problem) {
      setDocError(problem);
      return;
    }

    setDocError(null);
    setDocSuccess(null);
    setIsUploadingDoc(true);

    try {
      const updated = await employeesApi.uploadDocument(employee.id, docFile, docTitle.trim() || undefined);
      setDocuments(updated.documents ?? []);
      setDocFile(null);
      setDocTitle('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      setDocSuccess('Document uploaded successfully.');
      setTimeout(() => setDocSuccess(null), 4000);
    } catch (err) {
      setDocError(toErrorMessage(err));
    } finally {
      setIsUploadingDoc(false);
    }
  }

  async function handleDeleteDocument(docId: string) {
    if (!employee?.id) return;
    if (!window.confirm('Are you sure you want to delete this document?')) return;

    setDocError(null);
    setDeletingDocId(docId);
    try {
      const updated = await employeesApi.deleteDocument(employee.id, docId);
      setDocuments(updated.documents ?? []);
    } catch (err) {
      setDocError(toErrorMessage(err));
    } finally {
      setDeletingDocId(null);
    }
  }

  // Same rule as the server: only Admin, HR and Finance may set these.
  const canEditSensitive = hasPermission('employees.sensitive');

  function set<K extends keyof EmployeeFormValues>(key: K, value: EmployeeFormValues[K]) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  /** Client-side checks for the new probation and login fields (the server checks too). */
  function validateExtras(): Record<string, string> {
    const errors: Record<string, string> = {};
    if (canManageProbation && values.onProbation) {
      const m = Number(values.probationMonths);
      if (!Number.isInteger(m) || m < MIN_PROBATION_MONTHS) {
        errors.probationMonths = `Probation must be at least ${MIN_PROBATION_MONTHS} whole months`;
      } else if (m > 24) {
        errors.probationMonths = 'Probation cannot be longer than 24 months';
      }
    }
    if (canManageProbation && values.onInternship) {
      const m = Number(values.internshipMonths);
      if (!Number.isInteger(m) || m < MIN_INTERNSHIP_MONTHS) {
        errors.internshipMonths = 'Enter the internship length in whole months';
      } else if (m > MAX_INTERNSHIP_MONTHS) {
        errors.internshipMonths = `Internship cannot be longer than ${MAX_INTERNSHIP_MONTHS} months`;
      }
      if (values.onProbation) errors.internshipMonths = 'Choose either intern or probation, not both';
    }
    if (isTeamLead && !values.reportingManagerId) {
      errors.reportingManagerId = 'A Team Lead must report to a Sales Manager';
    }
    if (canCreateLogin && values.createLogin) {
      if (!values.loginRole) errors['login.role'] = 'Pick a role';
      if (values.loginPassword.length < 8) errors['login.password'] = 'Password must be at least 8 characters';
      else if (values.loginPassword !== values.loginConfirmPassword) errors.loginConfirmPassword = 'Passwords do not match';
    }
    return errors;
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setFieldErrors({});

    const extraErrors = validateExtras();
    if (Object.keys(extraErrors).length > 0) {
      setFieldErrors(extraErrors);
      setError('Please fix the highlighted fields.');
      return;
    }

    setIsSubmitting(true);

    try {
      let saved: Employee;
      // Probation / login fields are only sent when this user may set them
      const toSend: EmployeeFormValues = {
        ...values,
        onProbation: canManageProbation ? values.onProbation : undefined,
        onInternship: canManageProbation ? values.onInternship : undefined,
        createLogin: canCreateLogin && values.createLogin,
      };
      if (isSelfCompletion) {
        saved = await employeesApi.updateMine(values);
      } else if (employee) {
        const roleChanged =
          canChangeRole && existingLogin && values.loginRole !== existingLogin.role ? values.loginRole : undefined;
        saved = await employeesApi.update(employee.id, toSend, roleChanged);
      } else {
        saved = await employeesApi.create(toSend);

        // Now that the employee exists, upload the documents picked on this form.
        const failed: string[] = [];
        for (const doc of pendingDocs) {
          try {
            await employeesApi.uploadDocument(saved.id, doc.file, doc.title || undefined);
          } catch (err) {
            failed.push(`${doc.title || doc.file.name}: ${toErrorMessage(err)}`);
          }
        }
        if (failed.length > 0) {
          window.alert(
            `${saved.fullName} was created, but ${failed.length} document(s) could not be uploaded:\n\n` +
              `${failed.join('\n')}\n\nYou can upload them again from their profile.`,
          );
        }
      }

      if (onSuccess) {
        onSuccess(saved);
      } else {
        router.push(`/employees/${saved.id}`);
        router.refresh();
      }
    } catch (err) {
      setError(toErrorMessage(err));
      setFieldErrors(err instanceof ApiError ? err.fieldErrors() : {});
      if (!isSelfCompletion) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  const managerOptions = managers
    // Nobody can be their own manager — the server rejects it, so don't offer it.
    .filter((option) => option.id !== employee?.id)
    .map((option) => ({
      value: option.id,
      label: `${option.fullName} · ${option.designation}`,
    }));

  return (
    <form onSubmit={handleSubmit} className="space-y-5" noValidate>
      {error && <Alert tone="error">{error}</Alert>}

      <Section title="Personal details">
        <Field
          label="Full name"
          value={values.fullName}
          error={fieldErrors.fullName}
          onChange={(e) => set('fullName', e.target.value)}
          required
        />
        <Field
          label="Work location"
          placeholder="Mumbai"
          value={values.workLocation}
          error={fieldErrors.workLocation}
          onChange={(e) => set('workLocation', e.target.value)}
          required
        />
        <Field
          label="Office mobile"
          inputMode="numeric"
          placeholder="9876543210"
          value={values.mobile}
          error={fieldErrors.mobile}
          onChange={(e) => set('mobile', e.target.value.replace(/\D/g, '').slice(0, 10))}
          required
        />
        <Field
          label="Personal mobile"
          inputMode="numeric"
          placeholder="9876543210"
          value={values.personalMobile}
          error={fieldErrors.personalMobile}
          onChange={(e) => set('personalMobile', e.target.value.replace(/\D/g, '').slice(0, 10))}
        />
        <Field
          label="Work email"
          type="email"
          value={values.workEmail}
          error={fieldErrors.workEmail}
          onChange={(e) => set('workEmail', e.target.value)}
          required
        />
        <Field
          label="Personal email"
          type="email"
          value={values.personalEmail}
          error={fieldErrors.personalEmail}
          onChange={(e) => set('personalEmail', e.target.value)}
        />
        <DatePicker
          label="Date of birth"
          value={values.dateOfBirth}
          error={fieldErrors.dateOfBirth}
          onChange={(val) => set('dateOfBirth', val)}
          // Local YYYY-MM-DD; a date of birth can't be in the future.
          max={new Date().toLocaleDateString('en-CA')}
        />
      </Section>

      {existingLogin && (
        <Section
          title="Login access"
          description="Their CRM login uses the name and work email above. Status Active / On Notice keeps login on; Inactive / Resigned switches it off and signs them out."
        >
          {canChangeRole ? (
            <SelectField
              label="CRM role"
              options={roleOptions.map((r) => ({ value: r, label: ROLE_LABELS[r] }))}
              value={values.loginRole}
              error={fieldErrors.loginRole}
              hint={
                values.loginRole !== existingLogin.role
                  ? 'Changing the role signs them out so the new permissions apply.'
                  : undefined
              }
              onChange={(e) => set('loginRole', e.target.value)}
            />
          ) : (
            <div className="flex flex-col justify-center rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900">
              <span className="text-slate-500">CRM role</span>
              <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {ROLE_LABELS[existingLogin.role as keyof typeof ROLE_LABELS] ?? existingLogin.role}
              </span>
              {isOwnLogin && <span className="text-slate-500">You cannot change your own role.</span>}
            </div>
          )}
          <div className="flex flex-col justify-center rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900">
            <span className="text-slate-500">Login email</span>
            <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">{values.workEmail}</span>
          </div>
        </Section>
      )}

      {canCreateLogin && (
        <Section
          title="Login access"
          description="Creates their CRM login with the work email above. You can change the role later from this person's profile."
        >
          <div className="sm:col-span-2">
            <label className="flex items-start gap-3 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={values.createLogin}
                onChange={(e) => set('createLogin', e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-[#6E1D1D] cursor-pointer"
              />
              <span className="text-sm font-medium text-slate-800 dark:text-slate-200">
                Give this person a login to the CRM
              </span>
            </label>
          </div>
          {values.createLogin && (
            <>
              <SelectField
                label="Role"
                options={USER_ASSIGNABLE_ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] }))}
                value={values.loginRole}
                error={fieldErrors['login.role']}
                onChange={(e) => set('loginRole', e.target.value)}
                required
              />
              <div className="hidden sm:block" />
              <Field
                label="Password"
                type="password"
                autoComplete="new-password"
                value={values.loginPassword}
                error={fieldErrors['login.password']}
                hint="At least 8 characters. Share it with them securely."
                onChange={(e) => set('loginPassword', e.target.value)}
                required
              />
              <Field
                label="Confirm password"
                type="password"
                autoComplete="new-password"
                value={values.loginConfirmPassword}
                error={fieldErrors.loginConfirmPassword}
                onChange={(e) => set('loginConfirmPassword', e.target.value)}
                required
              />
            </>
          )}
        </Section>
      )}

      <Section
        title="Employment"
        description="Reporting manager drives leave approval and task escalation."
      >
        {/* Department is never picked by hand: it comes from the CRM role. */}
        <div className="space-y-1.5">
          <span className="block text-sm font-medium text-slate-700 dark:text-slate-300">Department</span>
          <div className="flex h-11 items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm dark:border-slate-800 dark:bg-slate-900">
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              {roleDepartment || values.department || '—'}
            </span>
            {effectiveRole && (
              <span className="text-xs text-slate-500">
                from role: {ROLE_LABELS[effectiveRole as keyof typeof ROLE_LABELS] ?? effectiveRole}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {roleDepartment
              ? 'The department follows the CRM role chosen above.'
              : effectiveRole
                ? 'The Employee role has no department — pick a department role above to set one.'
                : 'Set automatically from the CRM role once a login is given.'}
          </p>
        </div>
        <Field
          label="Designation"
          placeholder="Account Executive"
          value={values.designation}
          error={fieldErrors.designation}
          onChange={(e) => set('designation', e.target.value)}
        />
        <SelectField
          label="Employment type"
          options={EMPLOYMENT_TYPES.map((t) => ({ value: t, label: t }))}
          value={values.employmentType}
          error={fieldErrors.employmentType}
          onChange={(e) =>
            set('employmentType', e.target.value as EmployeeFormValues['employmentType'])
          }
        />
        <SelectField
          label="Status"
          options={EMPLOYEE_STATUSES.map((s) => ({ value: s, label: s }))}
          value={values.status}
          error={fieldErrors.status}
          onChange={(e) => set('status', e.target.value as EmployeeFormValues['status'])}
        />
        <DatePicker
          label="Date of joining"
          value={values.dateOfJoining}
          error={fieldErrors.dateOfJoining}
          onChange={(val) => set('dateOfJoining', val)}
          required
        />
        <DatePicker
          label="Date of exit"
          value={values.dateOfExit}
          error={fieldErrors.dateOfExit}
          onChange={(val) => set('dateOfExit', val)}
        />
        <SelectField
          label={isTeamLead ? 'Reports to (Sales Manager)' : 'Reports to'}
          placeholder={isTeamLead ? 'Select a Sales Manager' : 'No reporting manager'}
          options={
            isTeamLead
              ? (teamLeadOptions?.salesManagers ?? []).map((m) => ({
                  value: m.id,
                  label: `${m.fullName} · ${m.designation}`,
                }))
              : managerOptions
          }
          value={values.reportingManagerId}
          error={fieldErrors.reportingManagerId}
          onChange={(e) => set('reportingManagerId', e.target.value)}
          required={isTeamLead}
        />
        {isTeamLead && (
          <div className="sm:col-span-2 space-y-1.5">
            <span className="block text-sm font-medium text-slate-700 dark:text-slate-300">
              Team members
            </span>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Sales Executives who will report to this Team Lead. Only executives with no
              reporting manager are listed; you can also add them later.
            </p>
            <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100 dark:border-slate-800 dark:divide-slate-800">
              {!teamLeadOptions ? (
                <p className="p-3 text-sm text-slate-500">Loading…</p>
              ) : teamLeadOptions.executives.length === 0 ? (
                <p className="p-3 text-sm text-slate-500">No unassigned Sales Executives right now.</p>
              ) : (
                teamLeadOptions.executives.map((exec) => {
                  const checked = values.teamMemberIds?.includes(exec.id) ?? false;
                  return (
                    <label
                      key={exec.id}
                      className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-slate-50 dark:hover:bg-slate-900"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setValues((v) => {
                            const current = v.teamMemberIds ?? [];
                            return {
                              ...v,
                              teamMemberIds: e.target.checked
                                ? [...current, exec.id]
                                : current.filter((id) => id !== exec.id),
                            };
                          })
                        }
                        className="h-4 w-4 rounded border-slate-300 accent-[#6E1D1D]"
                      />
                      <span className="font-medium text-slate-800 dark:text-slate-200">{exec.fullName}</span>
                      <span className="text-xs text-slate-500">
                        {ROLE_LABELS[exec.role as keyof typeof ROLE_LABELS] ?? exec.role}
                      </span>
                    </label>
                  );
                })
              )}
            </div>
            <p className="text-xs text-slate-500">{values.teamMemberIds?.length ?? 0} selected</p>
          </div>
        )}
      </Section>

      {canManageProbation && (
        <Section
          title="Probation"
          description="For new joiners. HR is reminded 7 days before it ends and it shows on the HR dashboard."
        >
          <div className="sm:col-span-2 space-y-3">
            <label className="flex items-start gap-3 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={Boolean(values.onProbation)}
                onChange={(e) => {
                  set('onProbation', e.target.checked);
                  if (e.target.checked) set('onInternship', false);
                }}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-[#6E1D1D] cursor-pointer"
              />
              <span>
                <span className="block text-sm font-medium text-slate-800 dark:text-slate-200">
                  This person is on probation
                </span>
                {isEdit && employee?.onProbation && !values.onProbation && (
                  <span className="block text-xs text-amber-700 mt-0.5">
                    Saving will end their probation now.
                  </span>
                )}
                {isEdit && !employee?.onProbation && employee?.probationEndedAt && (
                  <span className="block text-xs text-emerald-700 mt-0.5">
                    Probation ended on{' '}
                    {new Date(employee.probationEndedAt).toLocaleDateString('en-IN', {
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric',
                    })}
                    .
                  </span>
                )}
              </span>
            </label>

            {values.onProbation && (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field
                  label="Probation period (months)"
                  type="number"
                  inputMode="numeric"
                  min={MIN_PROBATION_MONTHS}
                  max={24}
                  value={values.probationMonths}
                  error={fieldErrors.probationMonths}
                  hint={`Minimum ${MIN_PROBATION_MONTHS} months.`}
                  onChange={(e) => set('probationMonths', e.target.value.replace(/\D/g, '').slice(0, 2))}
                  required
                />
                <div className="flex flex-col justify-center rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900">
                  <span className="text-slate-500">Probation ends on</span>
                  <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {probationEndPreview(values.dateOfJoining, values.probationMonths) ??
                      (values.dateOfJoining ? '—' : 'Set the date of joining first')}
                  </span>
                </div>
              </div>
            )}
          </div>
        </Section>
      )}

      {canManageProbation && (
        <Section
          title="Internship"
          description="Interns get leave like probation (outside the allocated pool). Their salary slips are always marked Needs review: HR enters the amount to pay — no PF, ESI or attendance deductions."
        >
          <div className="sm:col-span-2 space-y-3">
            <label className="flex items-start gap-3 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={Boolean(values.onInternship)}
                onChange={(e) => {
                  set('onInternship', e.target.checked);
                  if (e.target.checked) {
                    set('onProbation', false);
                    set('employmentType', 'Intern' as EmploymentType);
                  }
                }}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-[#6E1D1D] cursor-pointer"
              />
              <span>
                <span className="block text-sm font-medium text-slate-800 dark:text-slate-200">This person is an intern</span>
                {isEdit && employee?.onInternship && !values.onInternship && (
                  <span className="block text-xs text-amber-700 mt-0.5">
                    Saving will end their internship now (they become Full-time).
                  </span>
                )}
                {isEdit && !employee?.onInternship && employee?.internshipEndedAt && (
                  <span className="block text-xs text-emerald-700 mt-0.5">
                    Internship ended on{' '}
                    {new Date(employee.internshipEndedAt).toLocaleDateString('en-IN', {
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric',
                    })}
                    .
                  </span>
                )}
              </span>
            </label>

            {values.onInternship && (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field
                  label="Internship length (months)"
                  type="number"
                  inputMode="numeric"
                  min={MIN_INTERNSHIP_MONTHS}
                  max={MAX_INTERNSHIP_MONTHS}
                  value={values.internshipMonths}
                  error={fieldErrors.internshipMonths}
                  hint="HR is reminded 7 days before it ends."
                  onChange={(e) => set('internshipMonths', e.target.value.replace(/\D/g, '').slice(0, 2))}
                  required
                />
                <div className="flex flex-col justify-center rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900">
                  <span className="text-slate-500">Internship ends on</span>
                  <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {probationEndPreview(values.dateOfJoining, values.internshipMonths, MIN_INTERNSHIP_MONTHS) ??
                      (values.dateOfJoining ? '—' : 'Set the date of joining first')}
                  </span>
                </div>
              </div>
            )}
          </div>
        </Section>
      )}

      {canEditSensitive && (
        <Section
          title="Statutory and payroll"
          description="Visible only to Admin, HR and Finance. The server enforces this too."
        >
          <Field
            label="PAN"
            placeholder="ABCDE1234F"
            maxLength={10}
            value={values.panNumber}
            error={fieldErrors.panNumber}
            onChange={(e) => set('panNumber', e.target.value.toUpperCase())}
          />
          <Field
            label="Aadhaar"
            inputMode="numeric"
            maxLength={12}
            value={values.aadhaarNumber}
            error={fieldErrors.aadhaarNumber}
            onChange={(e) => set('aadhaarNumber', e.target.value.replace(/\D/g, ''))}
          />
          <Field
            label="Bank account number"
            value={values.bankAccountNumber}
            error={fieldErrors.bankAccountNumber}
            onChange={(e) => set('bankAccountNumber', e.target.value)}
          />
          <Field
            label="IFSC"
            placeholder="HDFC0001234"
            maxLength={11}
            value={values.ifsc}
            error={fieldErrors.ifsc}
            onChange={(e) => set('ifsc', e.target.value.toUpperCase())}
          />
          <Field
            label="Annual CTC (₹)"
            inputMode="decimal"
            placeholder="1250000"
            hint="Entered in rupees. Stored as integer paise."
            value={values.annualCtcRupees}
            error={fieldErrors.annualCtc}
            onChange={(e) => set('annualCtcRupees', e.target.value.replace(/[^\d.]/g, ''))}
          />
        </Section>
      )}

      <Section title="Emergency contact and address">
        <Field
          label="Contact name"
          value={values.emergencyContactName}
          onChange={(e) => set('emergencyContactName', e.target.value)}
        />
        <Field
          label="Relationship"
          placeholder="Spouse"
          value={values.emergencyContactRelationship}
          onChange={(e) => set('emergencyContactRelationship', e.target.value)}
        />
        <Field
          label="Contact mobile"
          inputMode="numeric"
          value={values.emergencyContactMobile}
          error={fieldErrors['emergencyContact.mobile']}
          onChange={(e) =>
            set('emergencyContactMobile', e.target.value.replace(/\D/g, '').slice(0, 10))
          }
        />
        <div className="sm:col-span-2">
          <TextAreaField
            label="Address"
            rows={3}
            value={values.address}
            error={fieldErrors.address}
            onChange={(e) => set('address', e.target.value)}
          />
        </div>
      </Section>

      <Section
        title="Documents"
        description="Upload employee documents such as ID proofs, certificates, or contracts. (PDF or image, max 10 MB per file)"
      >
        <div className="sm:col-span-2 space-y-4">
          <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-3.5 dark:border-slate-800 dark:bg-slate-900/50 text-xs text-slate-600 dark:text-slate-400">
            <span className="font-semibold text-slate-800 dark:text-slate-200">Note: </span>
            Supported formats: PDF and images (PNG, JPG, JPEG, WEBP) of less than 10 MB (&lt; 10 MB per file).
          </div>

          {docError && <Alert tone="error">{docError}</Alert>}
          {docSuccess && <Alert tone="success">{docSuccess}</Alert>}

          {documents.length > 0 ? (
            <div className="overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="min-w-full divide-y divide-slate-200 text-left text-xs dark:divide-slate-800">
                <thead className="bg-slate-50 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Document Name</th>
                    <th className="px-4 py-2.5 font-semibold">Size</th>
                    <th className="px-4 py-2.5 font-semibold">Uploaded</th>
                    <th className="px-4 py-2.5 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white dark:divide-slate-800/60 dark:bg-slate-900">
                  {documents.map((doc) => (
                    <tr key={doc.id || doc.fileKey} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-2.5 font-medium text-slate-800 dark:text-slate-200">
                        <div className="flex items-center gap-2">
                          <FileText className="h-4 w-4 text-[#6E1D1D] shrink-0" />
                          <span className="truncate max-w-[220px] sm:max-w-xs">{doc.name}</span>
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400">
                        {formatFileSize(doc.fileSize)}
                      </td>
                      <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400">
                        {doc.uploadedAt ? new Date(doc.uploadedAt).toLocaleDateString() : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="flex items-center justify-end gap-2">
                          {doc.fileUrl && (
                            <button
                              type="button"
                              onClick={() => void openProtectedFile(doc.fileUrl!)}
                              className="inline-flex items-center gap-1 text-[#6E1D1D] hover:underline font-medium cursor-pointer"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                              View
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDeleteDocument(doc.id)}
                            disabled={deletingDocId === doc.id}
                            className="text-rose-600 hover:text-rose-800 p-1 disabled:opacity-50"
                            title="Delete document"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : isEdit ? (
            <p className="text-xs text-slate-500 italic">No documents uploaded yet for this employee.</p>
          ) : null}

          {isEdit && employee?.id ? (
            <div className="rounded-lg border border-dashed border-slate-300 p-4 dark:border-slate-700 bg-white dark:bg-slate-950">
              <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200 mb-2">Upload a new document</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field
                  label="Document Title / Description (optional)"
                  placeholder="e.g. Aadhaar Card, Offer Letter, Degree"
                  value={docTitle}
                  onChange={(e) => setDocTitle(e.target.value)}
                />
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Select File (PDF or Image &lt; 10 MB) <span className="text-red-500">*</span>
                  </label>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,image/png,image/jpeg,image/webp,image/jpg"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) {
                        if (file.size > 10 * 1024 * 1024) {
                          setDocError('File size exceeds the 10 MB limit.');
                          setDocFile(null);
                          if (fileInputRef.current) fileInputRef.current.value = '';
                        } else {
                          setDocError(null);
                          setDocFile(file);
                        }
                      }
                    }}
                    className="block w-full text-xs text-slate-500 file:mr-3 file:py-2 file:px-3 file:rounded-md file:border-0 file:text-xs file:font-semibold file:bg-[#6E1D1D]/10 file:text-[#6E1D1D] hover:file:bg-[#6E1D1D]/20 cursor-pointer"
                  />
                </div>
              </div>
              <div className="mt-3 flex justify-end">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={!docFile || isUploadingDoc}
                  onClick={handleUploadDocument}
                  className="text-xs flex items-center gap-1.5"
                >
                  <Upload className="h-3.5 w-3.5" />
                  {isUploadingDoc ? 'Uploading...' : 'Upload Document'}
                </Button>
              </div>
            </div>
          ) : canQueueDocs ? (
            <div className="space-y-3">
              {pendingDocs.length > 0 && (
                <ul className="divide-y divide-slate-100 overflow-hidden rounded-lg border border-slate-200 bg-white text-xs dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
                  {pendingDocs.map((doc) => (
                    <li key={doc.key} className="flex items-center justify-between gap-3 px-4 py-2.5">
                      <div className="flex min-w-0 items-center gap-2">
                        <FileText className="h-4 w-4 shrink-0 text-[#6E1D1D]" />
                        <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                          {doc.title || doc.file.name}
                        </span>
                        {doc.title && <span className="truncate text-slate-400">{doc.file.name}</span>}
                      </div>
                      <div className="flex shrink-0 items-center gap-3">
                        <span className="text-slate-500">{formatFileSize(doc.file.size)}</span>
                        <button
                          type="button"
                          onClick={() => setPendingDocs((list) => list.filter((d) => d.key !== doc.key))}
                          className="p-1 text-rose-600 hover:text-rose-800"
                          title="Remove"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              <div className="rounded-lg border border-dashed border-slate-300 bg-white p-4 dark:border-slate-700 dark:bg-slate-950">
                <h3 className="mb-2 text-xs font-semibold text-slate-800 dark:text-slate-200">Add a document</h3>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field
                    label="Document Title / Description (optional)"
                    placeholder="e.g. Aadhaar Card, Offer Letter, Degree"
                    value={docTitle}
                    onChange={(e) => setDocTitle(e.target.value)}
                  />
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                      Select File (PDF or Image &lt; 10 MB) <span className="text-red-500">*</span>
                    </label>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".pdf,image/png,image/jpeg,image/webp,image/jpg"
                      onChange={(e) => {
                        const file = e.target.files?.[0] ?? null;
                        const problem = file ? docFileProblem(file) : null;
                        setDocError(problem);
                        setDocFile(problem ? null : file);
                        if (problem && fileInputRef.current) fileInputRef.current.value = '';
                      }}
                      className="block w-full cursor-pointer text-xs text-slate-500 file:mr-3 file:rounded-md file:border-0 file:bg-[#6E1D1D]/10 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-[#6E1D1D] hover:file:bg-[#6E1D1D]/20"
                    />
                  </div>
                </div>
                <div className="mt-3 flex items-center justify-between gap-3">
                  <p className="text-xs text-slate-500">
                    Added documents upload when you click <strong>Create employee</strong>.
                  </p>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={!docFile}
                    onClick={handleQueueDocument}
                    className="flex items-center gap-1.5 text-xs"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Add document
                  </Button>
                </div>
              </div>
            </div>
          ) : !isEdit ? (
            <p className="text-xs text-slate-500">Documents can be uploaded from the employee&apos;s profile once it is saved.</p>
          ) : null}
        </div>
      </Section>

      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="submit"
          isLoading={isSubmitting}
          className="bg-[#6E1D1D] hover:bg-[#882424] text-white"
        >
          {submitLabel || (isSelfCompletion ? 'Complete Profile & Continue' : isEdit ? 'Save changes' : 'Create employee')}
        </Button>
        {!hideCancel && (
          <Button type="button" variant="secondary" onClick={() => router.back()}>
            Cancel
          </Button>
        )}
        {!isEdit && !isSelfCompletion && (
          <p className="w-full text-xs text-slate-500 dark:text-slate-400">
            The employee code is generated by the server on save.
          </p>
        )}
      </div>
    </form>
  );
}
