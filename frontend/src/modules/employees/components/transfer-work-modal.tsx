'use client';

import { useEffect, useState } from 'react';

import { toErrorMessage } from '@/shared/api/errors';
import { Alert, Button, Modal, SelectField, Spinner } from '@/shared/ui';

import { ROLE_LABELS } from '@/modules/users/types';

import { employeesApi, type TransferTarget, type TransferWorkResult, type WorkSummary } from '../api';
import type { Employee } from '../types';

/**
 * "Transfer work": hand a leaver's open leads, quotations, campaigns, marketing
 * tasks/leads and direct reports to another active employee, so the work is
 * carried on and nothing is left without an owner when they are deleted.
 */
export function TransferWorkModal({
  open,
  employee,
  onClose,
  onDone,
}: {
  open: boolean;
  employee: Employee;
  onClose: () => void;
  onDone: (result: TransferWorkResult) => void;
}) {
  const [summary, setSummary] = useState<WorkSummary | null>(null);
  const [people, setPeople] = useState<TransferTarget[]>([]);
  const [toId, setToId] = useState('');
  const [includeClosed, setIncludeClosed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setError(null);
    setToId('');
    setIncludeClosed(false);
    setIsLoading(true);
    // The server decides who is eligible: Admin, General Manager, or the same department.
    Promise.all([employeesApi.workSummary(employee.id), employeesApi.transferTargets(employee.id)])
      .then(([s, targets]) => {
        if (cancelled) return;
        setSummary(s);
        setPeople(targets);
      })
      .catch((err) => !cancelled && setError(toErrorMessage(err)))
      .finally(() => !cancelled && setIsLoading(false));
    return () => {
      cancelled = true;
    };
  }, [open, employee.id]);

  async function handleTransfer() {
    if (!toId) {
      setError('Choose who the work goes to.');
      return;
    }
    setIsSaving(true);
    setError(null);
    try {
      const result = await employeesApi.transferWork(employee.id, toId, includeClosed);
      onDone(result);
    } catch (err) {
      setError(toErrorMessage(err));
    } finally {
      setIsSaving(false);
    }
  }

  const rows: Array<[string, number]> = summary
    ? [
        ['Open leads', summary.openLeads],
        ['Open quotations (Draft / Sent)', summary.openQuotations],
        ['Active campaigns they manage', summary.activeCampaigns],
        ['Open marketing tasks', summary.openMarketingTasks],
        ['Open marketing leads', summary.openMarketingLeads],
        ['Direct reports', summary.directReports],
      ]
    : [];
  const nothingToMove = summary != null && summary.totalOpen === 0 && summary.closedLeads === 0;

  return (
    <Modal open={open} onClose={onClose} title={`Transfer ${employee.fullName}'s work`}>
      <div className="space-y-4">
        <p className="text-sm text-slate-600">
          Everything below moves to the person you choose, so they can carry the work on. Nothing is deleted, and
          each lead records who it was transferred from.
        </p>

        {isLoading || !summary ? (
          <div className="flex justify-center py-6">
            <Spinner label="Checking their work…" />
          </div>
        ) : (
          <>
            <dl className="divide-y divide-slate-100 rounded-lg border border-slate-200">
              {rows.map(([label, n]) => (
                <div key={label} className="flex items-center justify-between px-3 py-2 text-sm">
                  <dt className="text-slate-600">{label}</dt>
                  <dd className={n > 0 ? 'font-semibold text-slate-900' : 'text-slate-400'}>{n}</dd>
                </div>
              ))}
            </dl>

            {nothingToMove ? (
              <Alert tone="info">{employee.fullName} has no work to transfer.</Alert>
            ) : (
              <>
                <SelectField
                  label="Transfer to"
                  placeholder={people.length ? 'Choose who takes over' : 'No eligible person'}
                  options={people.map((p) => ({
                    value: p.id,
                    label: `${p.fullName} · ${ROLE_LABELS[p.role as keyof typeof ROLE_LABELS] ?? p.role}${
                      p.employeeCode ? ` (${p.employeeCode})` : ''
                    }`,
                  }))}
                  value={toId}
                  onChange={(e) => setToId(e.target.value)}
                  hint={`Only Admin, the General Manager or someone in the ${
                    employee.department || 'same'
                  } department can take over this work.`}
                />
                {people.length === 0 && (
                  <Alert tone="warning">
                    There is no active Admin, General Manager or {employee.department || 'same-department'} employee
                    with a login to take this work.
                  </Alert>
                )}

                {summary.closedLeads > 0 && (
                  <label className="flex items-start gap-2 text-sm text-slate-700">
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      checked={includeClosed}
                      onChange={(e) => setIncludeClosed(e.target.checked)}
                    />
                    <span>
                      Also move their {summary.closedLeads} closed lead{summary.closedLeads === 1 ? '' : 's'} (Won /
                      Lost / Rejected).
                      <span className="block text-xs text-slate-500">
                        Leave this off to keep sales credit for won deals with {employee.fullName}.
                      </span>
                    </span>
                  </label>
                )}
              </>
            )}
          </>
        )}

        {error && <Alert tone="error">{error}</Alert>}

        <div className="flex justify-end gap-2 pt-1">
          <Button variant="secondary" onClick={onClose} disabled={isSaving}>
            {nothingToMove ? 'Close' : 'Cancel'}
          </Button>
          {!nothingToMove && (
            <Button
              className="bg-[#6E1D1D] hover:bg-[#882424] text-white"
              isLoading={isSaving}
              disabled={isLoading || !summary}
              onClick={() => void handleTransfer()}
            >
              Transfer work
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}
