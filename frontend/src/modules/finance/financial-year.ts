/**
 * Indian financial year: 1 April to 31 March. Named by its start year:
 * 2026 = "FY 2026-27" = 01 Apr 2026 – 31 Mar 2027.
 * Used by Reports → Tax and Reports → Ledger.
 */

export function fyRange(startYear: number): { from: string; to: string } {
  return { from: `${startYear}-04-01`, to: `${startYear + 1}-03-31` };
}

/** The FY today falls in: Jan–Mar belong to the FY that began the April before. */
export function currentFyStart(today: Date = new Date()): number {
  return today.getMonth() >= 3 ? today.getFullYear() : today.getFullYear() - 1;
}

/** 2026 → "FY 2026-27". */
export const fyName = (startYear: number) => `FY ${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`;

/** 2026 → "FY 2026-27 (1 Apr 2026 – 31 Mar 2027)". */
export const fyLongName = (startYear: number) => `${fyName(startYear)} (1 Apr ${startYear} – 31 Mar ${startYear + 1})`;

/** This FY and the ones before it, newest first. */
export const recentFys = (count = 6) => Array.from({ length: count }, (_, i) => currentFyStart() - i);

/** The FY a from–to range is exactly, or null. */
export function fyOfRange(from?: string, to?: string): number | null {
  if (!from || !to) return null;
  const y = Number(from.slice(0, 4));
  const r = fyRange(y);
  return r.from === from && r.to === to ? y : null;
}
