'use client';

import type { ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Clock, ExternalLink, Pencil, Upload, User, X } from 'lucide-react';

import type { MarketingTaskItem, MarketingTaskMedia } from '../types';
import { TaskMediaChips } from './TaskMedia';

function fmtDate(value?: string | null, withTime = false) {
  if (!value) return null;
  const d = new Date(value);
  if (isNaN(d.getTime())) return null;
  return d.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    ...(withTime ? { hour: 'numeric', minute: '2-digit' } : {}),
  });
}

const STATUS_TONE: Record<string, string> = {
  'To Do': 'bg-slate-100 text-slate-700 border-slate-200',
  'In Progress': 'bg-blue-50 text-blue-800 border-blue-200',
  'In Review': 'bg-amber-50 text-amber-800 border-amber-200',
  Done: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  Cancelled: 'bg-rose-50 text-rose-700 border-rose-200',
};

const PRIORITY_TONE: Record<string, string> = {
  Urgent: 'bg-rose-100 text-rose-700 border-rose-200',
  High: 'bg-amber-100 text-amber-700 border-amber-200',
  Medium: 'bg-blue-50 text-blue-700 border-blue-200',
  Low: 'bg-slate-100 text-slate-600 border-slate-200',
};

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{label}</dt>
      <dd className="text-sm text-slate-800 mt-0.5">{children}</dd>
    </div>
  );
}

/** Everything about one marketing task, opened by clicking its card or row. */
export function TaskDetailModal({
  task,
  canEdit,
  canRemoveMedia,
  onClose,
  onEdit,
  onAddMedia,
  onMarkDone,
  onChanged,
}: {
  task: MarketingTaskItem;
  canEdit: boolean;
  canRemoveMedia: (m: MarketingTaskMedia) => boolean;
  onClose: () => void;
  onEdit: () => void;
  onAddMedia: () => void;
  onMarkDone: () => void;
  onChanged: () => void;
}) {
  const isDone = task.status === 'Done';
  const isCancelled = task.status === 'Cancelled';
  const assignedBy =
    task.assignedBy?.name && task.assignedBy.name !== task.assignedTo?.name ? task.assignedBy.name : task.assignedBy ? 'Self' : 'Admin';

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white rounded-2xl max-w-2xl w-full shadow-xl border border-slate-200 max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 p-6 pb-4 border-b border-slate-200">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 mb-2">
              <span className="text-[11px] font-semibold text-[#8B2424] bg-[#F8E6E6] px-2 py-0.5 rounded border border-[#8B2424]/20">
                {task.type}
              </span>
              <span className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${STATUS_TONE[task.status] ?? STATUS_TONE['To Do']}`}>
                {task.status}
              </span>
              <span className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${PRIORITY_TONE[task.priority] ?? PRIORITY_TONE.Low}`}>
                {task.priority} priority
              </span>
              {task.isPastDue && (
                <span className="text-[11px] font-bold text-rose-700 bg-rose-100 px-2 py-0.5 rounded">Overdue</span>
              )}
              {task.staleAlert && (
                <span className="text-[11px] font-bold text-amber-800 bg-amber-200 px-2 py-0.5 rounded inline-flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3" /> Stale
                </span>
              )}
            </div>
            <h3 className="font-bold text-lg text-slate-900 leading-snug break-words">{task.title}</h3>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600 cursor-pointer shrink-0" title="Close">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5 overflow-y-auto">
          <section>
            <h4 className="text-xs font-bold text-slate-700 mb-1">Description / Brief</h4>
            {task.description ? (
              <p className="text-sm text-slate-700 whitespace-pre-line break-words">{task.description}</p>
            ) : (
              <p className="text-sm text-slate-400">No description.</p>
            )}
          </section>

          <dl className="grid grid-cols-2 sm:grid-cols-3 gap-4 p-4 bg-slate-50 rounded-xl border border-slate-100">
            <Field label="Assigned to">
              <span className="inline-flex items-center gap-1 font-semibold">
                <User className="w-3.5 h-3.5 text-slate-400" />
                {task.assignedTo?.name || 'Unassigned'}
              </span>
              {(task.assignedTo?.designation || task.assignedTo?.role) && (
                <span className="block text-[11px] text-slate-500">{task.assignedTo.designation || task.assignedTo.role}</span>
              )}
            </Field>
            <Field label="Assigned by">{assignedBy}</Field>
            <Field label="Due date">
              {task.dueDate ? (
                <span className={`inline-flex items-center gap-1 ${task.isPastDue ? 'text-rose-600 font-bold' : ''}`}>
                  <Clock className="w-3.5 h-3.5" />
                  {fmtDate(task.dueDate)}
                </span>
              ) : (
                <span className="text-slate-400">Not set</span>
              )}
            </Field>
            <Field label="Created">{fmtDate(task.createdAt, true) ?? '—'}</Field>
            <Field label="Last updated">{fmtDate(task.updatedAt, true) ?? '—'}</Field>
            {isDone && <Field label="Completed">{fmtDate(task.completedAt, true) ?? '—'}</Field>}
            {(task.estimatedHours ?? 0) > 0 && <Field label="Estimated hours">{task.estimatedHours}</Field>}
            {(task.actualHours ?? 0) > 0 && <Field label="Hours worked">{task.actualHours}</Field>}
            {(task.carryForwardCount ?? 0) > 0 && <Field label="Carried forward">{task.carryForwardCount}×</Field>}
          </dl>

          {(task.isContent || task.platform || task.postUrl) && (
            <section>
              <h4 className="text-xs font-bold text-slate-700 mb-2">Content deliverable</h4>
              <dl className="grid grid-cols-2 gap-4">
                <Field label="Platform">{task.platform || 'General'}</Field>
                <Field label="City / Market">{task.city || 'All markets'}</Field>
              </dl>
            </section>
          )}

          {task.postUrl && (
            <section>
              <h4 className="text-xs font-bold text-slate-700 mb-1">Live post / Drive link</h4>
              <a
                href={task.postUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-sm text-[#8B2424] hover:underline inline-flex items-center gap-1 font-semibold break-all"
              >
                <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                {task.postUrl}
              </a>
            </section>
          )}

          <section>
            <div className="flex items-center justify-between mb-2">
              <h4 className="text-xs font-bold text-slate-700">
                Media {(task.media?.length ?? 0) > 0 && <span className="text-slate-400 font-semibold">({task.media!.length})</span>}
              </h4>
              {!isCancelled && (
                <button
                  type="button"
                  onClick={onAddMedia}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#8B2424] hover:underline cursor-pointer"
                >
                  <Upload className="w-3 h-3" /> Add media
                </button>
              )}
            </div>
            {(task.media?.length ?? 0) > 0 ? (
              <TaskMediaChips media={task.media} taskId={task._id} canRemove={canRemoveMedia} onRemoved={onChanged} />
            ) : (
              <p className="text-sm text-slate-400">No media uploaded yet.</p>
            )}
          </section>

          {task.completionNote && (
            <section>
              <h4 className="text-xs font-bold text-slate-700 mb-1">Completion note</h4>
              <p className="text-sm text-slate-700 whitespace-pre-line break-words bg-emerald-50/60 border border-emerald-100 rounded-lg px-3 py-2">
                {task.completionNote}
              </p>
            </section>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 flex flex-wrap justify-end gap-2">
          {canEdit && (
            <button
              type="button"
              onClick={onEdit}
              className="px-4 py-2 border border-slate-300 text-slate-700 rounded-lg text-xs font-semibold hover:bg-slate-50 transition cursor-pointer inline-flex items-center gap-1.5"
            >
              <Pencil className="w-3.5 h-3.5" /> Edit task
            </button>
          )}
          {!isDone && !isCancelled && (
            <button
              type="button"
              onClick={onMarkDone}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold transition cursor-pointer inline-flex items-center gap-1.5"
            >
              <CheckCircle2 className="w-3.5 h-3.5" /> Mark Done
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-[#8B2424] hover:bg-[#721c1c] text-white rounded-lg text-xs font-semibold transition cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
