'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Clock, X } from 'lucide-react';

import { useAuth, JUST_SIGNED_IN_KEY } from '@/shared/auth/auth-context';
import { cx } from '@/shared/ui';
import { useMyAttendance } from '../hooks/use-attendance';
import type { Attendance } from '../types';
import { AttendanceWidget } from './attendance-widget';

/**
 * Full-screen popups render on <body>: this button lives inside the sticky header, whose
 * z-index would otherwise trap them below the sidebar.
 */
function toBody(node: ReactNode) {
  return typeof document === 'undefined' ? null : createPortal(node, document.body);
}

/** Minutes after shift start that still count as on time (backend default shift grace). */

/** "10:00" → "10:15" */
function addMinutesHHMM(hhmm: string, add: number) {
  const [h, m] = hhmm.split(':').map(Number);
  const total = h * 60 + (m || 0) + add;
  return `${String(Math.floor(total / 60) % 24).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/** "45 min" / "2h 05m" */
function lateLabel(mins: number) {
  if (mins < 60) return `${mins} min`;
  return `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, '0')}m`;
}

/** "10:00" → "10:00 AM" */
function shiftClock(hhmm?: string) {
  if (!hhmm) return '';
  const [h, m] = hhmm.split(':').map(Number);
  if (Number.isNaN(h)) return hhmm;
  const d = new Date();
  d.setHours(h, m || 0, 0, 0);
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

/**
 * Always-visible punch button in the top bar.
 *
 *   Not checked in  → "Check in"            (pulsing, brand colour)
 *   Working         → "Check out · 6h 24m"  (green dot)
 *   Done for today  → "Done · 8h 10m"
 *   On leave        → "On leave"
 *
 * Clicking it opens the full punch panel (check in/out, breaks) as a dropdown.
 * Right after sign-in — and once a day — if the user hasn't checked in yet,
 * the same panel opens on its own as a reminder.
 */

const REMINDER_DAY_KEY = 'mo.checkInReminderShown';

function localDay(d = new Date()) {
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

function hoursLabel(ms: number) {
  const mins = Math.max(0, Math.floor(ms / 60000));
  return `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, '0')}m`;
}

function readStorage(storage: 'local' | 'session', key: string): string | null {
  try {
    return (storage === 'local' ? window.localStorage : window.sessionStorage).getItem(key);
  } catch {
    return null;
  }
}

export function AttendanceNavButton() {
  const { user, hasPermission } = useAuth();
  const canPunch = hasPermission('attendance.self');

  const { data, isLoading, mutate } = useMyAttendance();
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  // Late check-in alert, shown right after a late check-in
  const [lateNotice, setLateNotice] = useState<Attendance | null>(null);
  const handleCheckedIn = (record: Attendance) => {
    if (record.isLate || record.status === 'Late' || record.status === 'Half-Day') {
      setOpen(false);
      setLateNotice(record);
    }
  };
  const wrapperRef = useRef<HTMLDivElement>(null);

  // Should the reminder pop up once data arrives? (fresh sign-in, or first visit today)
  const [reminderPending, setReminderPending] = useState(() => {
    if (typeof window === 'undefined') return false;
    const userKey = `${REMINDER_DAY_KEY}.${user?.id ?? 'anon'}`;
    return readStorage('session', JUST_SIGNED_IN_KEY) === '1' || readStorage('local', userKey) !== localDay();
  });

  const todayRecord = useMemo(() => {
    const today = new Date();
    return (data ?? []).find((r) => {
      const d = new Date(r.date);
      return (
        d.getFullYear() === today.getFullYear() && d.getMonth() === today.getMonth() && d.getDate() === today.getDate()
      );
    });
  }, [data]);

  const state: 'loading' | 'in' | 'working' | 'done' | 'leave' = isLoading
    ? 'loading'
    : todayRecord?.status === 'Leave'
      ? 'leave'
      : todayRecord?.checkOutTime
        ? 'done'
        : todayRecord?.checkInTime
          ? 'working'
          : 'in';

  // Keep the "6h 24m" label fresh while working
  useEffect(() => {
    if (state !== 'working') return;
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, [state]);

  // Close the dropdown on outside click / Escape
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const isSunday = new Date().getDay() === 0;
  const showReminder = reminderPending && state === 'in' && !isSunday && !open;

  const dismissReminder = () => {
    setReminderPending(false);
    try {
      window.sessionStorage.removeItem(JUST_SIGNED_IN_KEY);
      window.localStorage.setItem(`${REMINDER_DAY_KEY}.${user?.id ?? 'anon'}`, localDay());
    } catch {
      /* ignore */
    }
  };

  if (!canPunch || !user) return null;

  const worked =
    todayRecord?.checkInTime != null
      ? todayRecord.checkOutTime
        ? new Date(todayRecord.checkOutTime).getTime() - new Date(todayRecord.checkInTime).getTime()
        : now - new Date(todayRecord.checkInTime).getTime()
      : 0;

  const button = {
    loading: { label: '…', sub: null, tone: 'border-[#E6E8EC] text-slate-400 bg-white', dot: null },
    in: {
      label: 'Check in',
      sub: null,
      tone: 'border-[#6E1D1D] bg-[#6E1D1D] text-white hover:bg-[#5a1717]',
      dot: 'bg-white animate-pulse',
    },
    working: {
      label: 'Check out',
      sub: hoursLabel(worked),
      tone: 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100',
      dot: 'bg-emerald-500 animate-pulse',
    },
    done: {
      label: 'Done',
      sub: todayRecord?.actualHours != null ? hoursLabel(todayRecord.actualHours * 3_600_000) : hoursLabel(worked),
      tone: 'border-[#E6E8EC] bg-white text-slate-600 hover:bg-slate-50',
      dot: 'bg-slate-400',
    },
    leave: { label: 'On leave', sub: null, tone: 'border-blue-200 bg-blue-50 text-blue-700', dot: 'bg-blue-400' },
  }[state];

  const firstName = user.name?.split(' ')[0] ?? '';
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  return (
    <>
      <div ref={wrapperRef} className="relative">
        <button
          type="button"
          onClick={() => {
            if (state === 'loading') return;
            setOpen((o) => !o);
            if (reminderPending) dismissReminder();
          }}
          aria-expanded={open}
          title={state === 'in' ? "You haven't checked in today" : 'Attendance'}
          className={cx(
            'h-10 inline-flex items-center gap-2 rounded-full border px-3.5 text-sm font-semibold shadow-sm transition-colors cursor-pointer whitespace-nowrap',
            button.tone
          )}
        >
          {button.dot ? <span className={cx('h-2 w-2 rounded-full', button.dot)} /> : <Clock className="h-4 w-4" />}
          <span className="hidden sm:inline">{button.label}</span>
          {button.sub && <span className="hidden md:inline font-medium opacity-75">· {button.sub}</span>}
          <span className="sm:hidden">
            <Clock className="h-4 w-4" />
          </span>
        </button>

        {open && (
          <div className="absolute right-0 top-12 z-50 w-[min(92vw,380px)] animate-in fade-in zoom-in-95 duration-150 shadow-2xl rounded-xl">
            {/* No overflow clipping here — the break-type dropdown must be able to overlay outside the panel */}
            <AttendanceWidget onChange={() => void mutate()} onCheckedIn={handleCheckedIn} className="overflow-visible" />
          </div>
        )}
      </div>

      {/* Reminder right after sign-in */}
      {showReminder && toBody(
        <div
          className="fixed inset-0 z-[60] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200"
          onClick={dismissReminder}
        >
          <div
            role="dialog"
            aria-label="Check in reminder"
            className="w-full max-w-sm animate-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-white rounded-t-2xl px-6 pt-5 pb-3 flex items-start justify-between gap-3 border-b border-slate-100">
              <div>
                <p className="text-base font-bold text-slate-900">
                  {greeting}
                  {firstName ? `, ${firstName}` : ''}! 👋
                </p>
                <p className="text-sm text-slate-600 mt-0.5">You haven&apos;t checked in yet today.</p>
              </div>
              <button
                type="button"
                aria-label="Remind me later"
                onClick={dismissReminder}
                className="p-1 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <AttendanceWidget
              className="!rounded-t-none !shadow-none"
              onChange={() => {
                void mutate();
                dismissReminder();
              }}
              onCheckedIn={handleCheckedIn}
            />
            <button
              type="button"
              onClick={dismissReminder}
              className="mt-3 w-full text-center text-sm font-semibold text-white/90 hover:text-white cursor-pointer"
            >
              Remind me later — the Check in button stays in the top bar
            </button>
          </div>
        </div>,
      )}

      {/* Late check-in alert */}
      {lateNotice && (() => {
        const halfDay = lateNotice.status === 'Half-Day';
        const mins = lateNotice.lateMinutes ?? 0;
        const inAt = lateNotice.checkInTime
          ? new Date(lateNotice.checkInTime).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
          : '';
        const startHHMM = lateNotice.shiftDetails?.startTime;
        const shiftStart = shiftClock(startHHMM);
        // The grace HR set for this department, as saved with the check-in.
        const grace = lateNotice.shiftDetails?.graceMinutes;
        const lateFrom = startHHMM && grace != null ? shiftClock(addMinutesHHMM(startHHMM, grace)) : '';
        return toBody(
          <div
            className="fixed inset-0 z-[70] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200"
            onClick={() => setLateNotice(null)}
          >
            <div
              role="alertdialog"
              aria-label="Late check-in"
              className="w-full max-w-sm bg-white rounded-2xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200"
              onClick={(e) => e.stopPropagation()}
            >
              <div className={cx('px-6 pt-6 pb-4 text-center', halfDay ? 'bg-rose-50' : 'bg-amber-50')}>
                <div
                  className={cx(
                    'mx-auto h-12 w-12 rounded-full flex items-center justify-center',
                    halfDay ? 'bg-rose-100 text-rose-600' : 'bg-amber-100 text-amber-600'
                  )}
                >
                  <AlertTriangle className="h-6 w-6" />
                </div>
                <p className="mt-3 text-lg font-bold text-slate-900">
                  {halfDay ? 'Half day marked' : "You're late today"}
                </p>
                {mins > 0 && (
                  <p className={cx('mt-1 text-3xl font-extrabold', halfDay ? 'text-rose-700' : 'text-amber-700')}>
                    {lateLabel(mins)} late
                  </p>
                )}
              </div>
              <div className="px-6 py-4 space-y-2 text-sm text-slate-600">
                <p>
                  You checked in at <span className="font-semibold text-slate-900">{inAt}</span>
                  {shiftStart ? (
                    <>
                      {' '}— your shift starts at <span className="font-semibold text-slate-900">{shiftStart}</span>
                      {lateFrom ? (
                        <>
                          , and late time is counted from <span className="font-semibold text-slate-900">{lateFrom}</span>{' '}
                          (after the {grace}-minute grace period).
                        </>
                      ) : (
                        '.'
                      )}
                    </>
                  ) : (
                    '.'
                  )}
                </p>
                {halfDay && (
                  <p className="text-rose-700 bg-rose-50 border border-rose-100 rounded-lg px-3 py-2 text-xs font-medium">
                    Check-ins after 11:59 AM count as a half day, so today is marked as Half-Day.
                  </p>
                )}
                <p className="text-xs text-slate-500">Your late time for this month is shown on your dashboard.</p>
              </div>
              <div className="px-6 pb-5">
                <button
                  type="button"
                  autoFocus
                  onClick={() => setLateNotice(null)}
                  className="w-full h-10 rounded-xl bg-[#6E1D1D] hover:bg-[#5a1717] text-white text-sm font-semibold cursor-pointer"
                >
                  OK, got it
                </button>
              </div>
            </div>
          </div>,
        );
      })()}
    </>
  );
}
