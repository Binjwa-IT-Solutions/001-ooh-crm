'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

import { toErrorMessage } from '@/shared/api/errors';
import { Alert, Button, Card, EmptyState, Spinner, cx } from '@/shared/ui';

import { employeesApi, type DeletedEmployee } from '../api';
import { formatDate } from '../format';

/**
 * The employee trash. Deleted (previously deactivated) employees wait here for
 * the retention window and can be restored; after that the daily purge job
 * removes them permanently. Restored employees come back Inactive — activating
 * them is a separate, manual step on their profile.
 */
export function DeletedEmployeesView() {
  const router = useRouter();
  const [items, setItems] = useState<DeletedEmployee[] | null>(null);
  const [retentionDays, setRetentionDays] = useState(14);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await employeesApi.listDeleted();
      setItems(res.items);
      setRetentionDays(res.retentionDays);
    } catch (err) {
      setError(toErrorMessage(err));
      setItems([]);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleRestore(item: DeletedEmployee) {
    const ok = window.confirm(
      `Restore ${item.fullName} to the employee list?\n\n` +
        'They come back as Inactive with their login off. To let them work again, ' +
        'open their profile and click Activate.',
    );
    if (!ok) return;
    setRestoringId(item.id);
    setError(null);
    try {
      await employeesApi.restore(item.id);
      setNotice(`${item.fullName} was restored as Inactive. Activate them from their profile when ready.`);
      await load();
    } catch (err) {
      setError(toErrorMessage(err));
    } finally {
      setRestoringId(null);
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-500">
        Deleted employees stay here for {retentionDays} days and can be restored. After that they are
        deleted permanently, with their login, attendance, leave and salary structure.
      </p>

      {notice && (
        <Alert tone="success">
          <span>{notice}</span>
        </Alert>
      )}
      {error && <Alert tone="error">{error}</Alert>}

      {items === null ? (
        <Card className="border border-[#E6E8EC]">
          <div className="flex justify-center py-10">
            <Spinner label="Loading deleted employees…" />
          </div>
        </Card>
      ) : items.length === 0 ? (
        <EmptyState
          title="Nothing in Recently deleted"
          description="To remove someone from the team, deactivate them first, then use Delete on their profile."
        />
      ) : (
        <Card className="overflow-x-auto p-0 border border-[#E6E8EC]">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#E6E8EC] bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3 font-medium">Employee</th>
                <th className="px-4 py-3 font-medium">Department</th>
                <th className="px-4 py-3 font-medium">Deleted</th>
                <th className="px-4 py-3 font-medium">Permanently deleted</th>
                <th className="px-4 py-3 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((item) => (
                <tr key={item.id}>
                  <td className="px-4 py-3">
                    <span className="block font-medium text-slate-900">{item.fullName}</span>
                    <span className="block text-xs text-slate-500">
                      {item.employeeCode}
                      {item.designation ? ` · ${item.designation}` : ''}
                      {item.workEmail ? ` · ${item.workEmail}` : ''}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-slate-600">{item.department || '—'}</td>
                  <td className="px-4 py-3 text-slate-600">
                    {formatDate(item.deletedAt ?? undefined)}
                    {item.deletedByName && (
                      <span className="block text-xs text-slate-400">by {item.deletedByName}</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={cx(
                        'inline-flex items-center rounded px-1.5 py-0.5 text-[11px] font-semibold border',
                        item.daysLeft <= 2
                          ? 'bg-rose-50 text-rose-700 border-rose-200'
                          : 'bg-amber-50 text-amber-700 border-amber-200',
                      )}
                      title={item.purgeAt ? `On ${formatDate(item.purgeAt)}` : undefined}
                    >
                      {item.daysLeft <= 0
                        ? 'Today'
                        : `in ${item.daysLeft} day${item.daysLeft === 1 ? '' : 's'}`}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Button
                      variant="secondary"
                      className="h-8 px-3 text-xs"
                      isLoading={restoringId === item.id}
                      onClick={() => void handleRestore(item)}
                    >
                      Restore
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {notice && (
        <div>
          <Button variant="secondary" className="h-9 px-3" onClick={() => router.push('/employees')}>
            Go to the employee list
          </Button>
        </div>
      )}
    </div>
  );
}
