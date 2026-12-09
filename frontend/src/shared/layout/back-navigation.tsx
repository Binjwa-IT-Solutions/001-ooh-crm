'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';

/**
 * "Back" for the whole app: the Back button on detail pages and the Esc key.
 *
 * Goes to the previous page when the user got here inside the app; when the page
 * was opened directly (new tab, pasted link) there is nothing to go back to, so it
 * goes up one level instead (/leads/123 → /leads), or to the dashboard.
 */

// Pages visited in this tab since the app loaded (client-side navigations).
let pagesVisited = 0;

export function parentPath(pathname: string): string {
  const parts = pathname.split('/').filter(Boolean);
  if (parts.length <= 1) return '/dashboard';
  return '/' + parts.slice(0, -1).join('/');
}

export function useGoBack() {
  const router = useRouter();
  const pathname = usePathname();
  return (fallback?: string) => {
    if (pagesVisited > 1 && typeof window !== 'undefined' && window.history.length > 1) {
      router.back();
    } else {
      router.push(fallback ?? parentPath(pathname));
    }
  };
}

/** True while something is open on top of the page (modal, dialog, drawer). */
function overlayIsOpen(): boolean {
  return Boolean(
    document.querySelector('[role="dialog"], [aria-modal="true"], .fixed.inset-0'),
  );
}

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

/**
 * Mount once (in the app shell). Counts in-app navigations and makes Esc go back.
 * Esc is left alone while a pop-up is open (it closes that instead), while typing
 * in a field (it just leaves the field), or when another handler already used it.
 */
export function EscapeToGoBack() {
  const pathname = usePathname();
  const goBack = useGoBack();

  useEffect(() => {
    pagesVisited += 1;
  }, [pathname]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.repeat) return;
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (isTyping(e.target)) {
        (e.target as HTMLElement).blur();
        return;
      }
      if (overlayIsOpen()) return;
      if (pathname === '/dashboard') return;
      goBack();
    };
    // Bubble phase, after component handlers had their chance to preventDefault.
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pathname, goBack]);

  return null;
}

/** Back button for page headers (top-right of detail pages). */
export function BackButton({ fallback, className }: { fallback?: string; className?: string }) {
  const goBack = useGoBack();
  return (
    <button
      type="button"
      onClick={() => goBack(fallback)}
      title="Back (Esc)"
      className={
        'inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 shadow-xs transition hover:border-[#8B2424] hover:bg-[#F9DADA]/40 hover:text-[#8B2424] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 ' +
        (className ?? '')
      }
    >
      <ArrowLeft className="h-4 w-4" />
      <span>Back</span>
      <kbd className="ml-0.5 hidden rounded border border-slate-200 bg-slate-50 px-1 text-[10px] font-medium text-slate-400 sm:inline dark:border-slate-700 dark:bg-slate-900">
        Esc
      </kbd>
    </button>
  );
}
