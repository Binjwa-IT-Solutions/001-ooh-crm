'use client';

import { useEffect, useState } from 'react';
import { Check, Clock } from 'lucide-react';

import { shiftConfigsApi, type ShiftConfig } from '@/modules/hr/api';
import { DEPARTMENTS } from '@/modules/employees/types';

const DEFAULT_SHIFT: Omit<ShiftConfig, 'department'> = {
  startTime: '09:30',
  endTime: '18:30',
  graceMinutes: 15,
  halfDayThresholdHours: 4,
};

/** "09:30" + 15 → "09:45" */
function addMinutes(hhmm: string, minutes: number): string {
  const [h, m] = hhmm.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return '--:--';
  const total = (h * 60 + m + (Number(minutes) || 0)) % (24 * 60);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

function to12h(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return hhmm;
  const suffix = h >= 12 ? 'PM' : 'AM';
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${suffix}`;
}

/** HR / Admin: shift start, end, late grace period and half-day threshold per department. */
export function ShiftSettingsView() {
  const [rows, setRows] = useState<ShiftConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    shiftConfigsApi
      .list()
      .then((configs) => {
        if (!active) return;
        const byDept = new Map((configs || []).map((c) => [c.department, c]));
        // Every department gets a row, even if it has no saved config yet.
        const merged = [
          ...DEPARTMENTS.map((d) => byDept.get(d) ?? { department: d, ...DEFAULT_SHIFT }),
          ...(configs || []).filter((c) => !(DEPARTMENTS as readonly string[]).includes(c.department)),
        ];
        setRows(merged);
      })
      .catch((err) => active && setLoadError(err?.message || 'Failed to load shift settings.'))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return <div className="py-16 text-center text-sm text-slate-500">Loading shift settings…</div>;
  }
  if (loadError) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-700">{loadError}</div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-amber-200 bg-amber-50 px-5 py-4 text-xs text-amber-800">
        <p className="font-semibold text-sm">How late marking works</p>
        <p className="mt-1">
          An employee is marked <b>Late</b> when they check in after <b>shift start + grace minutes</b> (India time).
          If they work fewer than the <b>half-day hours</b>, the day is marked <b>Half-Day</b>. Changes apply to
          check-ins from now on; past days are not recalculated.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {rows.map((row) => (
          <ShiftCard
            key={row.department}
            initial={row}
            onSaved={(saved) => setRows((cur) => cur.map((r) => (r.department === saved.department ? saved : r)))}
          />
        ))}
      </div>
    </div>
  );
}

function ShiftCard({ initial, onSaved }: { initial: ShiftConfig; onSaved: (c: ShiftConfig) => void }) {
  const [form, setForm] = useState<ShiftConfig>(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const dirty =
    form.startTime !== initial.startTime ||
    form.endTime !== initial.endTime ||
    Number(form.graceMinutes) !== Number(initial.graceMinutes) ||
    Number(form.halfDayThresholdHours) !== Number(initial.halfDayThresholdHours);

  const update = (patch: Partial<ShiftConfig>) => {
    setForm((f) => ({ ...f, ...patch }));
    setSaved(false);
    setError(null);
  };

  const save = async () => {
    if (form.endTime <= form.startTime) {
      setError('End time must be after start time.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const result = await shiftConfigsApi.update({
        department: form.department,
        startTime: form.startTime,
        endTime: form.endTime,
        graceMinutes: Number(form.graceMinutes),
        halfDayThresholdHours: Number(form.halfDayThresholdHours),
      });
      onSaved(result);
      setForm(result);
      setSaved(true);
    } catch (err: any) {
      setError(err?.message || 'Failed to save. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const inputClass =
    'h-9 w-full px-2.5 rounded-lg border border-slate-200 bg-white text-xs outline-none focus:border-[#6E1D1D]';

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4 shadow-xs">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#FFF8F8] text-[#6E1D1D]">
            <Clock className="h-4 w-4" />
          </span>
          <p className="font-bold text-slate-800 text-sm">{form.department}</p>
        </div>
        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600">
          Late after {to12h(addMinutes(form.startTime, form.graceMinutes))}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-3 text-xs">
        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Shift start</span>
          <input type="time" value={form.startTime} onChange={(e) => update({ startTime: e.target.value })} className={inputClass} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Shift end</span>
          <input type="time" value={form.endTime} onChange={(e) => update({ endTime: e.target.value })} className={inputClass} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Grace (minutes)</span>
          <input
            type="number"
            min={0}
            max={180}
            value={form.graceMinutes}
            onChange={(e) => update({ graceMinutes: Number(e.target.value) })}
            className={inputClass}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Half-day below (hours)</span>
          <input
            type="number"
            min={1}
            max={12}
            step={0.5}
            value={form.halfDayThresholdHours}
            onChange={(e) => update({ halfDayThresholdHours: Number(e.target.value) })}
            className={inputClass}
          />
        </label>
      </div>

      {error && <p className="text-xs font-medium text-rose-700">{error}</p>}
      {saved && !dirty && <p className="text-xs font-medium text-emerald-700">Saved.</p>}

      <button
        type="button"
        onClick={save}
        disabled={saving || !dirty}
        className="flex w-full h-9 items-center justify-center gap-2 rounded-lg bg-[#6E1D1D] hover:bg-[#5a1717] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
      >
        <Check className="h-3.5 w-3.5" />
        {saving ? 'Saving…' : 'Save'}
      </button>
    </div>
  );
}
