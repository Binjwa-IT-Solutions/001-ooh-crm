'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';

import { rangeForPreset, type DatePreset } from '@/modules/sites/components/SiteFilters';
import { Pagination } from '@/shared/ui/pagination';
import { RequireAuth } from '@/shared/auth/require-auth';
import { useAuth } from '@/shared/auth/auth-context';
import { formatPaiseAmount } from '@/modules/finance/utils/formatters';
import {
  ACTIVITY_KINDS,
  FINANCE_ATR_CATEGORIES,
  financeAtrApi,
  type FinanceAtrCategory,
  type FinanceAtrDay,
  type FinanceAtrEntry,
  type ActivityItem,
  type ActivityKind,
  type FinanceAtrResponse,
} from './api';

/** Where to open the document behind a row. */
function docHref(kind: ActivityKind, id: string): string {
  switch (kind) {
    case 'proformaInvoices':
      return `/finance/proforma-invoices/${id}`;
    case 'purchaseInvoices':
    case 'purchaseOrders':
      return `/purchase-orders?id=${id}&step=3`;
    default:
      return `/finance/invoices/${id}`;
  }
}

const listHref = (kind: ActivityKind): string =>
  kind === 'paymentsReceived' ? '/finance/payments-in' : kind === 'paymentsSent' ? '/finance/payments-out' : '/finance/expenses';

const linkCls = 'font-semibold text-[#8B2424] hover:underline';

/** The document number as a link; payments and expenses link to their page, and each bill they paid links to the bill. */
function RefCell({ item }: { item: ActivityItem }) {
  const own = item.docId
    ? docHref(item.kind, item.docId)
    : item.kind === 'paymentsReceived' || item.kind === 'paymentsSent' || item.kind === 'expenses'
      ? listHref(item.kind)
      : '';
  return own ? (
    <Link href={own} className={linkCls}>
      {item.ref || 'Open'}
    </Link>
  ) : (
    <span className="font-semibold text-[#1F2937]">{item.ref || '—'}</span>
  );
}

/** What a payment paid: each bill is a link. */
function NoteCell({ item }: { item: ActivityItem }) {
  if (item.bills.length === 0) return <>{item.note}</>;
  const billHref = (id: string) => (item.kind === 'paymentsSent' ? `/purchase-orders?id=${id}&step=3` : `/finance/invoices/${id}`);
  return (
    <>
      against{' '}
      {item.bills.map((b, i) => (
        <span key={b.id}>
          {i > 0 && ', '}
          <Link href={billHref(b.id)} className={linkCls}>
            {b.number}
          </Link>
        </span>
      ))}
    </>
  );
}

const PRESETS: { value: DatePreset; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'last7', label: 'Last 7 days' },
  { value: 'last30', label: 'Last 30 days' },
  { value: 'thisMonth', label: 'This month' },
  { value: 'lastMonth', label: 'Last month' },
  { value: 'custom', label: 'Custom range' },
];

const CATEGORY_CLASS: Record<FinanceAtrCategory, string> = {
  'Daily update': 'bg-blue-100 text-blue-700',
  'Additional task': 'bg-purple-100 text-purple-700',
  'Other work': 'bg-amber-100 text-amber-700',
};

const input =
  'h-10 w-full rounded-lg border border-[#E8E8EC] bg-white px-3 text-sm text-[#1F2937] focus:border-[#8B2424] focus:outline-none';

const todayYmd = () => rangeForPreset('today').from;

const fmtDay = (ymd: string) =>
  new Date(`${ymd}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });

function Card({ label, value, hint }: { label: string; value: number; hint: string }) {
  return (
    <div className="rounded-xl border border-[#E8E8EC] bg-white p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-[#667085]">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-[#1F2937]">{value}</p>
      <p className="mt-0.5 text-xs font-mono text-[#667085]">{hint}</p>
    </div>
  );
}

interface FormState {
  id: string | null;
  date: string;
  category: FinanceAtrCategory;
  title: string;
  details: string;
}

const blank = (): FormState => ({ id: null, date: todayYmd(), category: 'Daily update', title: '', details: '' });

export default function FinanceAtrPage() {
  const { user } = useAuth();
  const isAdminLike = user?.role === 'admin' || user?.role === 'manager';

  const [preset, setPreset] = useState<DatePreset>('thisMonth');
  const [range, setRange] = useState(() => rangeForPreset('thisMonth'));
  const [personId, setPersonId] = useState('');
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const [data, setData] = useState<FinanceAtrResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const [saving, setSaving] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await financeAtrApi.list({ from: range.from, to: range.to, userId: personId || undefined }));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the ATR');
    } finally {
      setLoading(false);
    }
  }, [range.from, range.to, personId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  useEffect(() => {
    if (isAdminLike) financeAtrApi.people().then((r) => setPeople(r.people)).catch(() => undefined);
  }, [isAdminLike]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    if (!form.title.trim()) return setError('Enter what you did');
    setSaving(true);
    try {
      const body = {
        date: form.date,
        category: form.category,
        title: form.title.trim(),
        details: form.details.trim(),
      };
      if (form.id) await financeAtrApi.update(form.id, body);
      else await financeAtrApi.create(body);
      setForm(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the entry');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (entry: FinanceAtrEntry) => {
    if (!confirm(`Delete "${entry.title}"?`)) return;
    try {
      await financeAtrApi.remove(entry.id);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete the entry');
    }
  };

  const edit = (entry: FinanceAtrEntry) =>
    setForm({ id: entry.id, date: entry.date, category: entry.category, title: entry.title, details: entry.details });

  return (
    <RequireAuth permission="finance_atr.self">
      <div className="mx-auto max-w-5xl space-y-5 p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-black tracking-tight text-gray-900">Finance ATR</h1>
            <p className="mt-1 text-xs text-gray-500">
              Daily work record: bills and payments made (counted from the system), plus your remarks and any other work.
              {isAdminLike ? ' You can see everyone’s.' : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setForm(blank())}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#8B2424] px-4 text-sm font-semibold text-white hover:bg-[#6E1D1D]"
          >
            <Plus className="h-4 w-4" /> Add work
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <select
            className={input}
            value={preset}
            onChange={(e) => {
              const p = e.target.value as DatePreset;
              setPreset(p);
              setPage(1);
              if (p !== 'custom') setRange(rangeForPreset(p));
            }}
            aria-label="Date range"
          >
            {PRESETS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
          <input type="date" className={input} value={range.from} max={range.to || undefined} onChange={(e) => { setPreset('custom'); setPage(1); setRange((r) => ({ ...r, from: e.target.value })); }} aria-label="From date" />
          <input type="date" className={input} value={range.to} min={range.from || undefined} onChange={(e) => { setPreset('custom'); setPage(1); setRange((r) => ({ ...r, to: e.target.value })); }} aria-label="To date" />
          {isAdminLike && (
            <select className={input} value={personId} onChange={(e) => {
                setPersonId(e.target.value);
                setPage(1);
              }} aria-label="Person">
              <option value="">Everyone</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
        </div>

        {error && <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-800">{error}</div>}

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {ACTIVITY_KINDS.map((k) => (
            <Card
              key={k.key}
              label={k.label}
              value={data?.totals.activity[k.key].count ?? 0}
              hint={formatPaiseAmount(data?.totals.activity[k.key].amount ?? 0)}
            />
          ))}
          <Card label="Work entries" value={data?.totals.entries ?? 0} hint={`${data?.totals.daysWorked ?? 0} days with work`} />
        </div>

        {loading && !data ? (
          <p className="py-10 text-center text-sm text-gray-400">Loading…</p>
        ) : data && data.days.length === 0 ? (
          <p className="rounded-xl border border-dashed border-[#E8E8EC] py-10 text-center text-sm text-gray-400">
            No work recorded in this period. Use “Add work” to log your day.
          </p>
        ) : (
          <>
            <div className="space-y-3">
              {data?.days.slice((page - 1) * pageSize, page * pageSize).map((d) => (
              <DayCard key={`${d.date}|${d.userId}`} day={d} showName={isAdminLike} mine={d.userId === user?.id} onEdit={edit} onDelete={remove} />
            ))}
            </div>
            {data && (
              <div className="overflow-hidden rounded-xl border border-[#E8E8EC]">
                <Pagination
                  page={page}
                  pageSize={pageSize}
                  total={data.days.length}
                  onPageChange={setPage}
                  onPageSizeChange={(n) => {
                    setPageSize(n);
                    setPage(1);
                  }}
                  disabled={loading}
                />
              </div>
            )}
          </>
        )}
      </div>

      {form && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form onSubmit={save} className="w-full max-w-md space-y-3 rounded-2xl bg-white p-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-gray-900">{form.id ? 'Edit work entry' : 'Add work'}</h3>
              <button type="button" onClick={() => setForm(null)} className="text-gray-400 hover:text-gray-700" title="Close">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-gray-700">Date</label>
                <input type="date" className={input} value={form.date} max={todayYmd()} required onChange={(e) => setForm({ ...form, date: e.target.value })} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-gray-700">Type</label>
                <select className={input} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value as FinanceAtrCategory })}>
                  {FINANCE_ATR_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-gray-700">
                What did you do? <span className="text-red-500">*</span>
              </label>
              <input className={input} value={form.title} maxLength={150} required placeholder="e.g. Reconciled the HDFC statement for December" onChange={(e) => setForm({ ...form, title: e.target.value })} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-gray-700">Details</label>
              <textarea
                rows={3}
                maxLength={2000}
                value={form.details}
                placeholder="Anything more worth recording"
                onChange={(e) => setForm({ ...form, details: e.target.value })}
                className="w-full resize-y rounded-lg border border-[#E8E8EC] px-3 py-2 text-sm focus:border-[#8B2424] focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setForm(null)} className="rounded-lg bg-gray-100 px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-200">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="rounded-lg bg-[#8B2424] px-5 py-2 text-sm font-semibold text-white hover:bg-[#6E1D1D] disabled:opacity-50">
                {saving ? 'Saving…' : form.id ? 'Save changes' : 'Save'}
              </button>
            </div>
          </form>
        </div>
      )}
    </RequireAuth>
  );
}

function DayCard({
  day,
  showName,
  mine,
  onEdit,
  onDelete,
}: {
  day: FinanceAtrDay;
  showName: boolean;
  mine: boolean;
  onEdit: (e: FinanceAtrEntry) => void;
  onDelete: (e: FinanceAtrEntry) => void;
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-[#E8E8EC] bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E8E8EC] bg-gray-50 px-4 py-2.5">
        <p className="text-sm font-semibold text-[#1F2937]">
          {fmtDay(day.date)}
          {showName && <span className="ml-2 font-medium text-[#8B2424]">{day.userName}</span>}
        </p>
      </div>
      <ul className="divide-y divide-[#F0F0F3]">
        {day.items.length > 0 && (
          <li className="px-4 py-3">
            <div className="space-y-3">
              {ACTIVITY_KINDS.filter((k) => day.activity[k.key].count > 0).map((k) => (
                <div key={k.key}>
                  <p className="mb-1 flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-[#667085]">
                    <span>
                      {k.label} × {day.activity[k.key].count}
                    </span>
                    <span className="font-mono normal-case">{formatPaiseAmount(day.activity[k.key].amount)}</span>
                  </p>
                  <div className="overflow-x-auto rounded-lg border border-[#F0F0F3]">
                    <table className="min-w-full text-xs">
                      <tbody className="divide-y divide-[#F0F0F3]">
                        {day.items
                          .filter((i) => i.kind === k.key)
                          .map((i, idx) => (
                            <tr key={`${k.key}-${idx}`}>
                              <td className="whitespace-nowrap px-3 py-1.5 font-mono">
                                <RefCell item={i} />
                              </td>
                              <td className="px-3 py-1.5 text-[#1F2937]">{i.party || '—'}</td>
                              <td className="px-3 py-1.5 text-[#667085]">
                                <NoteCell item={i} />
                              </td>
                              <td className="whitespace-nowrap px-3 py-1.5 text-[#667085]">
                                {i.at ? new Date(i.at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : ''}
                              </td>
                              <td className="whitespace-nowrap px-3 py-1.5 text-right font-mono text-[#1F2937]">{formatPaiseAmount(i.amount)}</td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))}
            </div>
          </li>
        )}
        {day.entries.map((e) => (
          <li key={e.id} className="flex items-start justify-between gap-3 px-4 py-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${CATEGORY_CLASS[e.category]}`}>{e.category}</span>
                <p className="text-sm font-medium text-[#1F2937]">{e.title}</p>
              </div>
              {e.details && <p className="mt-1 whitespace-pre-wrap text-xs text-[#667085]">{e.details}</p>}
            </div>
            {mine && (
              <div className="flex shrink-0 items-center gap-2 text-xs">
                <button type="button" onClick={() => onEdit(e)} className="font-semibold text-[#8B2424] hover:underline">
                  Edit
                </button>
                <button type="button" onClick={() => onDelete(e)} className="text-gray-400 hover:text-red-600" title="Delete">
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
