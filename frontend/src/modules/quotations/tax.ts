/** GST rates offered per site line on a quotation. */
export const GST_RATES = [18, 12, 5, 0] as const;

/**
 * The GST rate to print in a totals line: the shared rate when every line uses the
 * same one, otherwise null (mixed rates, so a single % would be wrong).
 */
export function commonGstRate(
  lineRates: Array<number | undefined | null>,
  fallback = 18,
): number | null {
  const rates = lineRates.map((r) => (r === undefined || r === null ? fallback : Number(r)));
  if (rates.length === 0) return fallback;
  return rates.every((r) => r === rates[0]) ? rates[0] : null;
}

/** "GST (5%)" or "GST (mixed rates)". */
export function gstTotalLabel(lineRates: Array<number | undefined | null>, fallback = 18): string {
  const rate = commonGstRate(lineRates, fallback);
  return rate === null ? "GST (mixed rates)" : `GST (${rate}%)`;
}

/** "IGST (5%)" / "CGST 2.5% + SGST 2.5%", or without a rate when lines differ. */
export function gstBillingLabel(
  isInterState: boolean | undefined,
  lineRates: Array<number | undefined | null>,
  fallback = 18,
): string {
  const rate = commonGstRate(lineRates, fallback);
  if (isInterState) return rate === null ? "IGST (per line)" : `IGST (${rate}%)`;
  return rate === null ? "CGST + SGST (per line)" : `CGST ${rate / 2}% + SGST ${rate / 2}%`;
}
