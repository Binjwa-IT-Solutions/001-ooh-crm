/**
 * Invoice tax options and the CGST / SGST / IGST split.
 *
 * GST  (intra-state): the rate is split in half — 5% GST = 2.5% CGST + 2.5% SGST.
 * IGST (inter-state): one tax at the full rate — 18% IGST.
 *
 * Must match the backend's taxBreakdown() in finance/services/invoice.service.ts.
 */

export type InvoiceTaxType = 'GST' | 'IGST';

export interface TaxOption {
  /** Select value, e.g. "GST-5". */
  key: string;
  rate: number;
  type: InvoiceTaxType;
  label: string;
}

const opt = (rate: number, type: InvoiceTaxType): TaxOption => ({
  key: `${type}-${rate}`,
  rate,
  type,
  label: `${rate}% ${type}`,
});

/** Ascending rate within each group. */
export const INVOICE_TAX_OPTIONS: TaxOption[] = [
  opt(0, 'GST'),
  opt(5, 'GST'),
  opt(12, 'GST'),
  opt(18, 'GST'),
  opt(40, 'GST'),
  opt(0, 'IGST'),
  opt(5, 'IGST'),
  opt(12, 'IGST'),
  opt(18, 'IGST'),
  opt(40, 'IGST'),
];

/**
 * Paise between a line's exact base (Qty × the stored rate, which may carry a fraction
 * of a paisa when a full price is split over a quantity) and Qty × the 2-decimal rate
 * people see. E.g. ₹10,000 over 9 sites: shown 9 × ₹1,111.11 = ₹9,999.99 → +1 paisa.
 * Shown openly as "Rate Rounding Adjustment" so the line still checks out by hand.
 */
export function rateRoundingPaise(quantity: number, ratePaise: number): number {
  const qty = Number(quantity) || 0;
  const rate = Math.round((Number(ratePaise) || 0) * 10000) / 10000;
  return Math.round(qty * rate) - Math.round(qty * Math.round(rate));
}

export const taxKey =(rate: number, type: InvoiceTaxType = 'GST') => `${type}-${rate}`;

export function parseTaxKey(key: string): { rate: number; type: InvoiceTaxType } {
  const [type, rate] = key.split('-');
  return { type: type === 'IGST' ? 'IGST' : 'GST', rate: Number(rate) || 0 };
}

export const taxLabel = (rate: number, type: InvoiceTaxType = 'GST') => `${rate}% ${type}`;

const pct = (n: number) => `${Number(n.toFixed(2))}%`;

/** "CGST 2.5% + SGST 2.5%" or "IGST 18%". */
export function taxSplitText(rate: number, type: InvoiceTaxType = 'GST'): string {
  return type === 'IGST' ? `IGST ${pct(rate)}` : `CGST ${pct(rate / 2)} + SGST ${pct(rate / 2)}`;
}

/** One line's tax split into parts (rupees). */
export function splitTax(
  taxAmount: number,
  rate: number,
  type: InvoiceTaxType = 'GST'
): Array<{ label: string; amount: number }> {
  if (type === 'IGST') return [{ label: `IGST ${pct(rate)}`, amount: taxAmount }];
  const half = taxAmount / 2;
  return [
    { label: `CGST ${pct(rate / 2)}`, amount: half },
    { label: `SGST ${pct(rate / 2)}`, amount: half },
  ];
}

/**
 * Summary rows grouped by rate: "CGST @ 2.5%", "SGST @ 2.5%", "IGST @ 18%" …
 * Amounts in the same unit as the input (rupees in the form).
 */
export function taxBreakdown(
  lines: Array<{ rate: number; type?: InvoiceTaxType; tax: number }>
): Array<{ label: string; amount: number }> {
  const sums = new Map<string, { order: number; amount: number }>();
  const add = (label: string, order: number, amount: number) => {
    const cur = sums.get(label);
    if (cur) cur.amount += amount;
    else sums.set(label, { order, amount });
  };
  for (const { rate, type, tax } of lines) {
    if (!(rate > 0) || !(tax > 0)) continue;
    if (type === 'IGST') {
      add(`IGST @ ${pct(rate)}`, 2000 + rate, tax);
    } else {
      add(`CGST @ ${pct(rate / 2)}`, rate * 2, tax / 2);
      add(`SGST @ ${pct(rate / 2)}`, rate * 2 + 1, tax / 2);
    }
  }
  return [...sums.entries()]
    .sort((a, b) => a[1].order - b[1].order)
    .map(([label, v]) => ({ label, amount: v.amount }));
}
