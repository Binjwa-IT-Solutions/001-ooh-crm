import type { Model } from 'mongoose';

/** Shared by the Payments lists (client payments, vendor payments, expenses). */

/** Case-insensitive "contains" match for text typed by a user. */
export const containsRegex = (text: string) => new RegExp(text.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');

/** Search text that is an amount in rupees ("53248", "53,248", "₹2,596.50") → paise, else null. */
export function amountFromSearch(text: string): number | null {
  const t = text.trim();
  if (!/^₹?\s*\d[\d,]*(\.\d{1,2})?$/.test(t)) return null;
  const rupees = Number(t.replace(/[₹,\s]/g, ''));
  return Number.isFinite(rupees) && rupees > 0 ? Math.round(rupees * 100) : null;
}

/** Filter value for the reconciled flag; entries saved without the flag count as pending. */
export const reconciledFilter = (reconciled: boolean) => (reconciled ? true : { $ne: true });

/** Count, sum and reconciled count of every entry that matches, not only the page shown. */
export async function listTotals(model: Model<any>, filter: Record<string, unknown>) {
  const [row] = await model.aggregate<{ total: number; totalAmount: number; reconciledCount: number }>([
    { $match: filter },
    {
      $group: {
        _id: null,
        total: { $sum: 1 },
        totalAmount: { $sum: '$amount' },
        reconciledCount: { $sum: { $cond: [{ $eq: ['$reconciled', true] }, 1, 0] } },
      },
    },
  ]);
  return {
    total: row?.total ?? 0,
    totalAmount: row?.totalAmount ?? 0,
    reconciledCount: row?.reconciledCount ?? 0,
  };
}
