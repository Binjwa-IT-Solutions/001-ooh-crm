/**
 * A party's payment terms → how many days after the invoice date payment is due.
 *
 * Terms are "Net 30" / "Net 45", or Manual free text typed on the party ("60 days",
 * "Net 90", "15"). Text with no day count ("50% advance, 50% after campaign") gives
 * null: the invoice then keeps its default due date.
 */
export function paymentTermsDays(terms?: string | null): number | null {
  const t = (terms ?? '').trim();
  if (!t) return null;
  const m =
    /\bnet\s*-?\s*(\d{1,3})\b/i.exec(t) ?? // "Net 30", "net-60"
    /\b(\d{1,3})\s*(?:days?|d)\b/i.exec(t) ?? // "60 days", "45d"
    /^(\d{1,3})$/.exec(t); // "30"
  if (!m) return null;
  const days = Number(m[1]);
  return days >= 0 && days <= 365 ? days : null;
}

/** "2026-12-15" + 30 → "2027-01-14" (calendar days; '' if the date is not valid). */
export function addDaysToDate(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (!isoDate || isNaN(d.getTime())) return '';
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
