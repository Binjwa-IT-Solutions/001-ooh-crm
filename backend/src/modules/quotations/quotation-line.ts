/**
 * Pricing of one quotation line.
 *
 * A line has one `rate`: the total price for the whole duration the user typed
 * (it is NOT multiplied by days). Duration (`days`) and size are optional and only
 * describe the booking.
 *
 * Quotations saved before this change have no `rate`; they priced a line as
 * `days × ratePerDay`, and that is still how their base amount is read back.
 */
export interface PricedLine {
  rate?: number | null; // paise, total for the line
  ratePerDay?: number | null; // paise, legacy per-day rate
  days?: number | null;
}

/** Line price before discount, in paise. */
export function lineBaseAmount(line: PricedLine): number {
  if (line.rate !== undefined && line.rate !== null) return Math.round(line.rate);
  return Math.round((line.days || 0) * (line.ratePerDay || 0));
}

/** Text for the duration column: "30 Days", or "—" when no duration was given. */
export function durationLabel(days?: number | null): string {
  return days ? `${days} Day${days === 1 ? '' : 's'}` : '—';
}
