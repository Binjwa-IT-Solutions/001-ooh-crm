import { taxBreakdown, type InvoiceTaxType } from "@/modules/finance/tax";
import type { PurchaseOrder, PurchaseOrderLineItem } from "./types";

/**
 * The full price calculation of a Purchase Order / Purchase Invoice, line by line and in
 * total, as on Sales Invoices: Qty × Rate, discount, taxable value, tax per rate
 * (CGST / SGST or IGST), Round Off and the total. All amounts in rupees.
 */

const round2 = (n: number) => Math.round(n * 100) / 100;

export interface PoLineFigures {
  it: PurchaseOrderLineItem;
  qty: number;
  /** Per unit. */
  rate: number;
  /** Qty × Rate. */
  gross: number;
  disc: number;
  /** Gross − discount (the line Amount). */
  taxable: number;
  taxPct: number;
  taxType: InvoiceTaxType;
  tax: number;
}

export function poLineFigures(it: PurchaseOrderLineItem): PoLineFigures {
  const qty = it.qty || 1;
  const rate = it.rate ?? it.ratePerDay ?? (it.negotiatedRatePerDay || 0) * (it.days || 1);
  const gross = round2(rate * qty);
  const disc = it.discount || 0;
  const taxable = it.amount ?? Math.max(0, round2(gross - disc));
  const taxPct = it.tax ?? 0;
  const taxType: InvoiceTaxType = it.taxType === "IGST" ? "IGST" : "GST";
  return { it, qty, rate, gross, disc, taxable, taxPct, taxType, tax: round2((taxable * taxPct) / 100) };
}

export function poBreakdown(order: Pick<PurchaseOrder, "lineItems" | "subtotal" | "gstAmount" | "roundOff" | "totalAmount">) {
  const lines = (order.lineItems ?? []).map(poLineFigures);
  const gross = round2(lines.reduce((s, l) => s + l.gross, 0));
  const discount = round2(lines.reduce((s, l) => s + l.disc, 0));
  const taxable = order.subtotal ?? round2(lines.reduce((s, l) => s + l.taxable, 0));
  const totalTax = order.gstAmount ?? round2(lines.reduce((s, l) => s + l.tax, 0));
  const roundOff = order.roundOff || 0;
  const total = order.totalAmount || round2(taxable + totalTax + roundOff);
  const taxRows = taxBreakdown(lines.map((l) => ({ rate: l.taxPct, type: l.taxType, tax: l.tax })));
  return { lines, gross, discount, taxable, totalTax, taxRows, roundOff, total };
}

/** Round Off that brings an amount to the nearest whole rupee. */
export function autoRoundOff(amount: number): number {
  return round2(Math.round(amount) - amount);
}

/** "+₹0.40" / "−₹0.30" / "₹0.00". */
export function signedRupees(n: number): string {
  const abs = Math.abs(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return n > 0 ? `+₹${abs}` : n < 0 ? `−₹${abs}` : `₹${abs}`;
}
