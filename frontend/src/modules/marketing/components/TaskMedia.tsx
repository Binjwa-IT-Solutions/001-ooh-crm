'use client';

import { useRef, useState } from 'react';
import { CheckCircle2, File as FileIcon, Trash2, Upload, X } from 'lucide-react';

import { openProtectedFile, resolveFileUrl } from '@/shared/api/open-file';
import { marketingApi } from '../api';
import type { MarketingTaskItem, MarketingTaskMedia } from '../types';

/** Matches the backend's MARKETING_MEDIA_MIME_TYPES and MARKETING_MEDIA_MAX_BYTES. */
const MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'video/mp4',
  'video/quicktime',
  'video/webm',
  'video/x-matroska',
  'video/x-msvideo',
  'video/3gpp',
  'application/pdf',
];
/** Browsers sometimes report no type for videos (e.g. .mkv) — fall back to the extension. */
const EXT_TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  avi: 'video/x-msvideo',
  '3gp': 'video/3gpp',
  pdf: 'application/pdf',
};
const ACCEPT = [...MIME_TYPES, ...Object.keys(EXT_TYPES).map((e) => `.${e}`)].join(',');
const MAX_MB = 100;
const MAX_FILES = 10;

/** The file with a type the server accepts, or null when it isn't supported. */
function normalise(f: File): File | null {
  if (MIME_TYPES.includes(f.type)) return f;
  const ext = f.name.split('.').pop()?.toLowerCase() ?? '';
  const type = EXT_TYPES[ext];
  return type ? new File([f], f.name, { type, lastModified: f.lastModified }) : null;
}

function fmtSize(bytes: number) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function kindIcon(contentType: string) {
  if (contentType.startsWith('image/')) return '🖼️';
  if (contentType.startsWith('video/')) return '🎬';
  return '📄';
}

/** The files attached to a task, each opening in a new tab. */
export function TaskMediaChips({
  media,
  canRemove,
  onRemoved,
  taskId,
}: {
  media?: MarketingTaskMedia[];
  taskId: string;
  canRemove?: (m: MarketingTaskMedia) => boolean;
  onRemoved?: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  if (!media?.length) return null;

  const remove = async (m: MarketingTaskMedia) => {
    if (!window.confirm(`Remove "${m.name}" from this task?`)) return;
    try {
      setBusy(m._id);
      await marketingApi.removeTaskMedia(taskId, m._id);
      onRemoved?.();
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Could not remove the file');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-wrap gap-1">
      {media.map((m) => (
        <span
          key={m._id}
          className="inline-flex items-center gap-1 max-w-full text-[10px] font-semibold bg-slate-50 border border-slate-200 rounded px-1.5 py-0.5 text-slate-700"
        >
          <button
            type="button"
            onClick={() => void openProtectedFile(resolveFileUrl(m.url))}
            className="truncate max-w-[140px] hover:text-[#8B2424] hover:underline cursor-pointer"
            title={`${m.name} · ${fmtSize(m.size)}`}
          >
            {kindIcon(m.contentType)} {m.name}
          </button>
          {canRemove?.(m) && (
            <button
              type="button"
              disabled={busy === m._id}
              onClick={() => void remove(m)}
              className="text-slate-400 hover:text-rose-600 cursor-pointer disabled:opacity-50"
              title="Remove file"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </span>
      ))}
    </div>
  );
}

/**
 * Mark a task Done, optionally attaching the finished work (images, videos, PDFs)
 * and a live post / Drive link. In "attach" mode it only adds files to a task.
 */
export function CompleteTaskModal({
  task,
  mode,
  onClose,
  onSaved,
}: {
  task: MarketingTaskItem;
  mode: 'complete' | 'attach';
  onClose: () => void;
  onSaved: () => void;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const [link, setLink] = useState(task.postUrl ?? '');
  const [note, setNote] = useState(task.completionNote ?? '');
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const addFiles = (list: FileList | null) => {
    if (!list) return;
    const raw = Array.from(list);
    const bad = raw.find((f) => !normalise(f));
    if (bad) {
      setError(`"${bad.name}" isn't a supported file. Use images (JPG, PNG, WEBP, GIF), videos (MP4, MOV, WEBM, MKV, AVI, 3GP) or PDF.`);
      return;
    }
    const picked = raw.map((f) => normalise(f)!);
    const big = picked.find((f) => f.size > MAX_MB * 1024 * 1024);
    if (big) {
      setError(`"${big.name}" is larger than ${MAX_MB} MB. For bigger videos, upload to Drive and paste the link below.`);
      return;
    }
    setError(null);
    setFiles((prev) => {
      const next = [...prev, ...picked];
      if (next.length > MAX_FILES) setError(`Up to ${MAX_FILES} files at a time — the rest were left out.`);
      return next.slice(0, MAX_FILES);
    });
  };

  const save = async () => {
    const noteChanged = note.trim() !== (task.completionNote ?? '');
    if (mode === 'attach' && files.length === 0 && link.trim() === (task.postUrl ?? '') && !noteChanged) {
      setError('Choose a file, add a link or write a note first.');
      return;
    }
    const trimmed = link.trim();
    if (trimmed && !/^https?:\/\/\S+\.\S+/i.test(trimmed)) {
      setError('Enter the full link, starting with https:// (e.g. https://instagram.com/reel/...).');
      return;
    }
    try {
      setSaving(true);
      setError(null);
      // One file per request: videos are large and the server holds each upload in memory.
      // Files already sent are dropped from the list, so a retry only sends what's left.
      for (let i = 0; i < files.length; i++) {
        setProgress(files.length > 1 ? `Uploading ${i + 1} of ${files.length}…` : 'Uploading…');
        await marketingApi.uploadTaskMedia(task._id, [files[i]]);
        setFiles((prev) => prev.slice(1));
      }
      setProgress('Saving…');
      const changes: { postUrl?: string; completionNote?: string } = {};
      if (trimmed !== (task.postUrl ?? '')) changes.postUrl = trimmed;
      if (noteChanged) changes.completionNote = note.trim();
      if (Object.keys(changes).length) await marketingApi.updateTask(task._id, changes);
      if (mode === 'complete') await marketingApi.updateTaskStatus(task._id, 'Done');
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save. Please try again.');
    } finally {
      setSaving(false);
      setProgress(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl border border-slate-200 max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-200">
          <div>
            <h3 className="font-bold text-base text-slate-900 flex items-center gap-2">
              {mode === 'complete' ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-600" />
              ) : (
                <Upload className="w-5 h-5 text-[#8B2424]" />
              )}
              {mode === 'complete' ? 'Mark task as Done' : 'Add media to task'}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5 line-clamp-2">{task.title}</p>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600 cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-semibold text-slate-700">Upload media</label>
              {mode === 'complete' && <span className="text-[10px] font-semibold text-slate-400 uppercase">Optional</span>}
            </div>
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                addFiles(e.dataTransfer.files);
              }}
              className="w-full border-2 border-dashed border-slate-300 hover:border-[#8B2424] rounded-xl py-5 px-3 text-center transition cursor-pointer"
            >
              <Upload className="w-5 h-5 text-slate-400 mx-auto mb-1" />
              <span className="block text-xs font-semibold text-slate-700">Click or drop files here</span>
              <span className="block text-[11px] text-slate-400 mt-0.5">
                Images, videos (MP4, MOV, WEBM, MKV, AVI) or PDF · up to {MAX_MB} MB each · max {MAX_FILES}
              </span>
            </button>
            <input
              ref={inputRef}
              type="file"
              multiple
              accept={ACCEPT}
              className="hidden"
              onChange={(e) => {
                addFiles(e.target.files);
                e.target.value = '';
              }}
            />
            {files.length > 0 && (
              <ul className="mt-2 space-y-1">
                {files.map((f, i) => (
                  <li
                    key={`${f.name}-${i}`}
                    className="flex items-center justify-between gap-2 text-xs bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5"
                  >
                    <span className="flex items-center gap-1.5 min-w-0">
                      <FileIcon className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="truncate font-medium text-slate-800">{f.name}</span>
                      <span className="text-slate-400 shrink-0">{fmtSize(f.size)}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setFiles((prev) => prev.filter((_, j) => j !== i))}
                      className="text-slate-400 hover:text-rose-600 cursor-pointer"
                      title="Remove"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-semibold text-slate-700">Live post or Drive link</label>
              <span className="text-[10px] font-semibold text-slate-400 uppercase">Optional</span>
            </div>
            <input
              type="url"
              placeholder="https://instagram.com/reel/... or https://drive.google.com/..."
              value={link}
              onChange={(e) => setLink(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#8B2424]"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-semibold text-slate-700">Note</label>
              <span className="text-[10px] font-semibold text-slate-400 uppercase">Optional</span>
            </div>
            <textarea
              rows={3}
              maxLength={2000}
              placeholder="What was delivered, where it's posted, anything the manager should know…"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#8B2424]"
            />
          </div>

          {error && <p className="text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">{error}</p>}
        </div>

        <div className="pt-4 mt-4 border-t border-slate-200 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 border border-slate-300 text-slate-700 rounded-lg text-xs font-semibold hover:bg-slate-50 transition cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void save()}
            className={`px-4 py-2 text-white rounded-lg text-xs font-semibold transition cursor-pointer disabled:opacity-60 ${
              mode === 'complete' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-[#8B2424] hover:bg-[#721c1c]'
            }`}
          >
            {saving
              ? (progress ?? 'Saving…')
              : mode === 'complete'
                ? files.length
                  ? `Upload & mark Done`
                  : 'Mark Done'
                : 'Save'}
          </button>
        </div>
      </div>
    </div>
  );
}
