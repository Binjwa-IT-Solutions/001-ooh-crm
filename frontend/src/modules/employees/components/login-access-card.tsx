'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { Lock as KeyRound, ShieldCheck } from 'lucide-react';

import { ApiError, toErrorMessage } from '@/shared/api/errors';
import { useAuth } from '@/shared/auth/auth-context';
import { Alert, Button, Card, Field, SelectField } from '@/shared/ui';
import { USER_ASSIGNABLE_ROLES, ROLE_LABELS } from '@/modules/users/types';

import { employeesApi } from '../api';
import type { Employee } from '../types';

function roleLabel(role: string): string {
  return ROLE_LABELS[role as keyof typeof ROLE_LABELS] ?? role;
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 py-2 sm:flex-row sm:gap-4 sm:py-1.5">
      <dt className="w-56 shrink-0 text-xs text-slate-500 dark:text-slate-400">{label}</dt>
      <dd className="text-sm text-slate-900 dark:text-slate-100">{children}</dd>
    </div>
  );
}

/**
 * The person's CRM login, shown on their employee profile. Name, email, status and
 * role are all edited through "Edit Profile"; password, MFA and sessions live on the
 * security page. People without a login can be given one here.
 */
export function LoginAccessCard({
  employee,
  onChange,
}: {
  employee: Employee;
  onChange: (employee: Employee) => void;
}) {
  const { hasPermission, user } = useAuth();
  const canGrant = hasPermission('users.create');
  const canSecurity = hasPermission('users.update');
  const login = employee.login ?? null;

  const [open, setOpen] = useState(false);
  const [role, setRole] = useState('employee');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const roleOptions = USER_ASSIGNABLE_ROLES.filter((r) => r !== 'admin' || user?.role === 'admin' || user?.role === 'manager');

  async function handleGrant(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    if (password.length < 8) {
      setFieldErrors({ password: 'At least 8 characters' });
      return;
    }
    if (password !== confirm) {
      setFieldErrors({ confirm: 'Passwords do not match' });
      return;
    }
    setSaving(true);
    try {
      onChange(await employeesApi.grantLogin(employee.id, role, password));
      setOpen(false);
      setPassword('');
      setConfirm('');
    } catch (err) {
      setError(toErrorMessage(err));
      setFieldErrors(err instanceof ApiError ? err.fieldErrors() : {});
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
          <KeyRound className="h-4 w-4 text-[#6E1D1D]" />
          Login access
        </h2>
        {login && canSecurity && (
          <Link
            href={`/users/${login.userId}`}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#6E1D1D] hover:underline"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            Password, MFA &amp; sessions
          </Link>
        )}
      </div>

      {login ? (
        <dl className="divide-y divide-slate-100 dark:divide-slate-800">
          <Row label="CRM role">{roleLabel(login.role)}</Row>
          <Row label="Login email">{login.email}</Row>
          <Row label="Can sign in">
            {login.status === 'Active' ? (
              <span className="text-emerald-700">Yes</span>
            ) : (
              <span className="text-rose-700">No — login switched off</span>
            )}
          </Row>
          <Row label="Last sign-in">
            {login.lastLoginAt ? new Date(login.lastLoginAt).toLocaleString('en-IN') : 'Never'}
          </Row>
          <Row label="Two-factor (MFA)">{login.mfaEnabled ? 'On' : 'Off'}</Row>
          <p className="pt-2 text-xs text-slate-500">
            Change the role, name, email or status with <span className="font-medium">Edit Profile</span> — the
            login updates with it.
          </p>
        </dl>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-slate-500">
            {employee.fullName.split(' ')[0]} has no CRM login. This is an HR record only.
          </p>
          {canGrant && !open && (
            <Button variant="secondary" onClick={() => setOpen(true)}>
              Give login access
            </Button>
          )}
          {canGrant && open && (
            <form onSubmit={handleGrant} className="space-y-3" noValidate>
              {error && <Alert tone="error">{error}</Alert>}
              <p className="text-xs text-slate-500">
                They will sign in with <span className="font-medium">{employee.workEmail}</span>.
              </p>
              <div className="grid gap-3 sm:grid-cols-3">
                <SelectField
                  label="Role"
                  options={roleOptions.map((r) => ({ value: r, label: ROLE_LABELS[r] }))}
                  value={role}
                  error={fieldErrors.role}
                  onChange={(e) => setRole(e.target.value)}
                  required
                />
                <Field
                  label="Password"
                  type="password"
                  autoComplete="new-password"
                  value={password}
                  error={fieldErrors.password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
                <Field
                  label="Confirm password"
                  type="password"
                  autoComplete="new-password"
                  value={confirm}
                  error={fieldErrors.confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  required
                />
              </div>
              <div className="flex gap-2">
                <Button type="submit" isLoading={saving} className="bg-[#6E1D1D] hover:bg-[#882424] text-white">
                  Create login
                </Button>
                <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
                  Cancel
                </Button>
              </div>
            </form>
          )}
        </div>
      )}
    </Card>
  );
}
