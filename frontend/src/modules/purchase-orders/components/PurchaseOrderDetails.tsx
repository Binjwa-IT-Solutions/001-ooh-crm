"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Download,
  FileText,
  Pencil,
  PlusCircle,
  Printer,
  Share2,
  Trash2,
  XCircle,
} from "lucide-react";

import { Modal } from "@/shared/ui";
import { toErrorMessage } from "@/shared/api/errors";
import { poBreakdown, signedRupees } from "../totals";
import { useAuth } from "@/shared/auth/auth-context";
import { taxLabel } from "@/modules/finance/tax";

import {
  convertToPurchaseInvoice,
  deletePurchaseOrderPayment,
  getPurchaseOrderPayments,
  recordPurchaseOrderPayment,
} from "../api";
import {
  isPurchaseInvoice,
  purchaseDocNumber,
  type ConvertToPurchaseInvoiceInput,
  type POPayment,
  type POPaymentMethod,
  type PurchaseOrder,
} from "../types";
import { formatDate, getCampaignName, getVendorName } from "../format";

interface Props {
  order: PurchaseOrder;
  onBack: () => void;
  onEdit: () => void;
  onIssue: () => void;
  onCancel?: () => void;
  /** Open the printable document; print=true starts printing straight away. */
  onDocument: (print?: boolean) => void;
  onOrderUpdated?: (order: PurchaseOrder) => void;
}

const METHODS: Array<{ value: POPaymentMethod; label: string }> = [
  { value: "bank_transfer", label: "Bank Transfer (NEFT / RTGS / IMPS)" },
  { value: "upi", label: "UPI" },
  { value: "cheque", label: "Cheque" },
  { value: "credit_card", label: "Credit Card" },
  { value: "cash", label: "Cash" },
];
const methodLabel = (m: string) => METHODS.find((x) => x.value === m)?.label.split(" (")[0] || m;

const rupees = (n: number) => `₹${(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const today = () => new Date().toISOString().slice(0, 10);

/**
 * Purchase Order view — laid out like the Sales Invoice view: header with actions
 * (Record Payment, Mark as Paid, PDF, Print, Share, Edit, Issue, Cancel), the PO,
 * then payment tracking. Payments are Vendor Payments linked to the PO.
 */
export default function PurchaseOrderDetails({
  order,
  onBack,
  onEdit,
  onIssue,
  onCancel,
  onDocument,
  onOrderUpdated,
}: Props) {
  const { hasPermission } = useAuth();
  const isPI = isPurchaseInvoice(order);
  // Purchase Orders: purchase_orders.manage (e.g. the Operations Manager) or Finance.
  // Purchase Invoices, PO → PI conversion and vendor payments: Finance only.
  const isFinance = hasPermission("finance.manage");
  const canManage = isPI ? isFinance : hasPermission("purchase_orders.manage") || isFinance;
  const canConvert = isFinance;
  const canPay = hasPermission("finance.create_payment_out");
  const canDeletePayment = hasPermission("finance.delete_payment");
  const canSeeInvoices = hasPermission("finance.view_payments");
  const docNumber = purchaseDocNumber(order) || order.pricingId || "";
  const [convertOpen, setConvertOpen] = useState(false);

  const [payments, setPayments] = useState<POPayment[]>([]);
  const [paymentsLoading, setPaymentsLoading] = useState(true);
  const [paymentsError, setPaymentsError] = useState<string | null>(null);
  const [payOpen, setPayOpen] = useState<null | "record" | "full">(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const loadPayments = useCallback(async () => {
    setPaymentsLoading(true);
    setPaymentsError(null);
    try {
      const res = await getPurchaseOrderPayments(order._id);
      setPayments(Array.isArray(res?.data) ? res.data : []);
    } catch (err) {
      setPaymentsError(toErrorMessage(err));
    } finally {
      setPaymentsLoading(false);
    }
  }, [order._id]);

  useEffect(() => {
    void loadPayments();
  }, [loadPayments]);

  /* ------------------------------------------------------------- Amounts */

  // Full price calculation (same as the form): Qty × Rate, discount, taxable, tax, Round Off.
  const breakdown = poBreakdown(order);
  const lines = breakdown.lines;
  const subtotal = breakdown.taxable;
  const totalTax = breakdown.totalTax;
  const totalAmount = breakdown.total;
  const taxRows = breakdown.taxRows;

  const paid = payments.length || !paymentsLoading ? payments.reduce((s, p) => s + p.amount, 0) : order.paidAmount || 0;
  const balance = Math.max(0, Math.round((totalAmount - paid) * 100) / 100);
  const paymentStatus: "Pending" | "Partial" | "Paid" =
    paid <= 0 ? "Pending" : balance <= 0.005 ? "Paid" : "Partial";
  const paidPct = totalAmount > 0 ? Math.min(100, Math.round((paid / totalAmount) * 100)) : 0;

  const payable = order.status === "Issued" || order.status === "Accepted";
  // Like a proforma: payments go on the Purchase Invoice, not the PO. Older POs that
  // already have payments still show them.
  const showPayments = isPI || payments.length > 0 || (order.paidAmount ?? 0) > 0;

  /* ------------------------------------------------------------- Display */

  const vendorName = getVendorName(order.vendorId, order.vendorName);
  const campaignName = getCampaignName(order.campaignId, order.campaignName);
  const vendorAddress = order.vendorAddress || (typeof order.vendorId === "object" && order.vendorId?.address) || "";
  const vendorGstin = order.vendorGstin || (typeof order.vendorId === "object" && order.vendorId?.gstin) || "";
  const createdByName = order.createdBy && typeof order.createdBy === "object" ? order.createdBy.name : "";
  const terms = order.termsAndConditions?.length ? order.termsAndConditions : [];

  const statusCls =
    order.status === "Draft"
      ? "bg-gray-100 text-gray-700"
      : order.status === "Cancelled"
        ? "bg-red-50 text-red-700"
        : order.status === "Accepted"
          ? "bg-emerald-50 text-emerald-700"
          : "bg-blue-50 text-blue-700";
  const payCls =
    paymentStatus === "Paid"
      ? "bg-emerald-50 text-emerald-700"
      : paymentStatus === "Partial"
        ? "bg-amber-50 text-amber-700"
        : "bg-gray-100 text-gray-600";

  const handleShare = () => {
    navigator.clipboard.writeText(window.location.href).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  const afterPaymentChange = (updated: PurchaseOrder, list: POPayment[], message: string) => {
    setPayments(list);
    onOrderUpdated?.(updated);
    setNotice(message);
  };

  const removePayment = async (p: POPayment) => {
    if (!window.confirm(`Remove the payment of ${rupees(p.amount)} on ${formatDate(p.paidAt)}? It is also removed from Vendor Payments.`)) {
      return;
    }
    try {
      const res = await deletePurchaseOrderPayment(order._id, p._id);
      afterPaymentChange(res.data.order, res.data.payments, "Payment removed.");
    } catch (err) {
      setPaymentsError(toErrorMessage(err));
    }
  };

  const btn =
    "inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 shadow-xs hover:bg-slate-50 transition";

  return (
    <div className="space-y-6">
      {/* Header — like the Sales Invoice view */}
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-5 lg:flex-row lg:items-start lg:justify-between print:hidden">
        <div className="flex items-start gap-3">
          <button
            type="button"
            onClick={onBack}
            title={isPI ? "Back to purchase invoices" : "Back to purchase orders"}
            className="mt-0.5 rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold text-slate-900">{docNumber}</h1>
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${statusCls}`}>{order.status}</span>
              {showPayments && order.status !== "Draft" && order.status !== "Cancelled" && (
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${payCls}`}>
                  {paymentStatus === "Pending" ? "Unpaid" : paymentStatus === "Partial" ? "Partially paid" : "Paid"}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              {isPI
                ? order.convertedAt
                  ? `Purchase Invoice · converted from ${order.poNumber}`
                  : "Purchase Invoice"
                : "Purchase Order"}
              {createdByName ? ` · Created by ${createdByName}` : ""}
              {order.createdAt ? ` on ${formatDate(order.createdAt)}` : ""}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isPI && payable && canPay && balance > 0 && (
            <>
              <button
                type="button"
                onClick={() => {
                  setNotice(null);
                  setPayOpen("record");
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-sm font-bold text-white shadow-sm hover:bg-emerald-700 transition"
              >
                <PlusCircle className="h-4 w-4" />
                Record Payment
              </button>
              <button
                type="button"
                onClick={() => {
                  setNotice(null);
                  setPayOpen("full");
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-100 transition"
              >
                <CheckCircle2 className="h-4 w-4" />
                Mark as Paid
              </button>
            </>
          )}
          {!isPI && payable && canConvert && (
            <button
              type="button"
              onClick={() => {
                setNotice(null);
                setConvertOpen(true);
              }}
              title="Turn this PO into a Purchase Invoice once the vendor bills you"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#A8333B] px-3.5 py-2 text-sm font-bold text-white shadow-sm hover:bg-[#8B2424] transition"
            >
              <FileText className="h-4 w-4" />
              Convert to Purchase Invoice
            </button>
          )}
          {order.status === "Draft" && canManage && (
            <button
              type="button"
              onClick={onIssue}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#A8333B] px-3.5 py-2 text-sm font-bold text-white shadow-sm hover:bg-[#8B2424] transition"
            >
              <CheckCircle2 className="h-4 w-4" />
              {isPI ? "Issue Invoice" : "Issue PO"}
            </button>
          )}
          <button type="button" onClick={() => onDocument(false)} className={btn}>
            <Download className="h-4 w-4 text-slate-500" />
            PDF
          </button>
          <button type="button" onClick={() => onDocument(true)} className={btn}>
            <Printer className="h-4 w-4 text-slate-500" />
            Print
          </button>
          <button type="button" onClick={handleShare} className={btn}>
            {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Share2 className="h-4 w-4 text-slate-500" />}
            {copied ? "Copied!" : "Share"}
          </button>
          {order.status === "Draft" && canManage && (
            <button type="button" onClick={onEdit} className={btn}>
              <Pencil className="h-4 w-4 text-slate-500" />
              Edit
            </button>
          )}
          {order.status !== "Cancelled" && canManage && onCancel && paid <= 0 && (
            <button
              type="button"
              onClick={onCancel}
              title="Cancel purchase order"
              className="inline-flex items-center rounded-lg border border-red-200 bg-white p-2 text-red-600 hover:bg-red-50 transition"
            >
              <XCircle className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {notice && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800">
          <span>{notice}</span>
          {isPI && canSeeInvoices && notice.startsWith("Converted") && (
            <Link
              href="/finance/invoices?tab=purchase_invoices"
              className="inline-flex items-center gap-1 text-xs font-bold text-emerald-900 underline"
            >
              Open Purchase Invoices <ArrowRight className="h-3 w-3" />
            </Link>
          )}
        </div>
      )}
      {!isPI && payable && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
          When the vendor sends their bill, use <span className="font-semibold">Convert to Purchase Invoice</span>, then
          record payments on the Purchase Invoice.
        </div>
      )}
      {order.status === "Draft" && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
          This purchase order is a <span className="font-semibold">draft</span>. Issue it to the vendor before
          recording payments.
        </div>
      )}

      {/* Payment summary */}
      {showPayments && order.status !== "Draft" && order.status !== "Cancelled" && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {(
            [
              [isPI ? "Invoice Total" : "PO Total", rupees(totalAmount), "text-slate-900"],
              ["Paid to Vendor", rupees(paid), "text-emerald-700"],
              ["Balance Due", rupees(balance), balance > 0 ? "text-amber-700" : "text-emerald-700"],
            ] as const
          ).map(([label, value, cls]) => (
            <div key={label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{label}</p>
              <p className={`mt-1 text-xl font-bold ${cls}`}>{value}</p>
              {label === "Paid to Vendor" && (
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full rounded-full bg-emerald-500" style={{ width: `${paidPct}%` }} />
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Bill From / Ship From / PO details */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Bill From</p>
          <h2 className="mt-2 text-base font-bold text-slate-900">{order.companyName || "Media Octus"}</h2>
          <p className="mt-1 text-xs text-slate-600 leading-relaxed whitespace-pre-line">{order.companyAddress || "—"}</p>
          <div className="mt-2 space-y-0.5 text-xs text-slate-500">
            {order.companyGstin && (
              <p>
                <span className="font-semibold text-slate-700">GSTIN :</span> {order.companyGstin}
              </p>
            )}
            {order.companyPan && (
              <p>
                <span className="font-semibold text-slate-700">PAN :</span> {order.companyPan}
              </p>
            )}
            {order.companyEmail && (
              <p>
                <span className="font-semibold text-slate-700">Email :</span> {order.companyEmail}
              </p>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Ship From</p>
          <h2 className="mt-2 text-base font-bold text-slate-900">{vendorName}</h2>
          <p className="mt-1 text-xs text-slate-600 leading-relaxed">
            {vendorAddress || <span className="italic text-slate-400">No address specified</span>}
          </p>
          <div className="mt-2 space-y-0.5 text-xs text-slate-500">
            {vendorGstin && (
              <p>
                <span className="font-semibold text-slate-700">GSTIN :</span> {vendorGstin}
              </p>
            )}
            {order.placeOfSupply && (
              <p>
                <span className="font-semibold text-slate-700">Place of Supply :</span> {order.placeOfSupply}
              </p>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
            {isPI ? "Invoice Details" : "PO Details"}
          </p>
          <dl className="mt-3 space-y-2 text-xs">
            {(isPI
              ? [
                  ["Invoice Number", docNumber],
                  ["Invoice Date", formatDate(order.purchaseInvoiceDate || order.convertedAt)],
                  ["Vendor Invoice No.", order.vendorInvoiceNumber || "—"],
                  ...(order.convertedAt
                    ? [["From PO", `${order.poNumber} · ${formatDate(order.poDate || order.createdAt)}`]]
                    : []),
                  ["Campaign", campaignName],
                  ["Vendor", vendorName],
                ]
              : [
                  ["PO Number", order.poNumber || order.pricingId || ""],
                  ["PO Date", formatDate(order.poDate || order.createdAt)],
                  ["Campaign", campaignName],
                  ["Vendor", vendorName],
                ]
            ).map(([label, value]) => (
              <div key={label} className="flex items-center justify-between gap-3">
                <dt className="font-medium text-slate-500">{label}</dt>
                <dd className="text-right font-semibold text-slate-900">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>

      {/* Items */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="border-b border-slate-100 p-5">
          <h2 className="text-base font-bold text-slate-900">Items / Media Services</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="w-14 px-5 py-3 text-center">S.No.</th>
                <th className="min-w-[200px] px-5 py-3">Item / Service</th>
                <th className="px-5 py-3">HSN/SAC</th>
                <th className="px-5 py-3 text-right">Qty</th>
                <th className="px-5 py-3 text-right">Rate (₹)</th>
                <th className="px-5 py-3 text-right">Discount (₹)</th>
                <th className="px-5 py-3">Tax</th>
                <th className="px-5 py-3 text-right">Amount (₹)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {lines.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-5 py-8 text-center text-sm text-slate-400">
                    No items on this {isPI ? "purchase invoice" : "purchase order"}.
                  </td>
                </tr>
              ) : (
                lines.map((l, idx) => (
                  <tr key={idx}>
                    <td className="px-5 py-3.5 text-center font-bold text-slate-500">{idx + 1}</td>
                    <td className="px-5 py-3.5">
                      <div className="font-bold text-slate-900">
                        {l.it.item || l.it.service || l.it.spaceType || "Media Service"}
                      </div>
                      {(l.it.description || l.it.city) && (
                        <div className="whitespace-pre-line text-xs text-slate-500">{l.it.description || l.it.city}</div>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-xs text-slate-600">{l.it.hsn || "—"}</td>
                    <td className="px-5 py-3.5 text-right text-xs font-semibold text-slate-800">{l.qty}</td>
                    <td className="px-5 py-3.5 text-right text-xs font-semibold text-slate-800">
                      {rupees(l.rate)}
                      {l.qty > 1 && (
                        <div className="text-[10px] font-normal text-slate-400">
                          × {l.qty} = {rupees(l.gross)}
                        </div>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-right text-xs text-slate-600">{l.disc ? rupees(l.disc) : "—"}</td>
                    <td className="px-5 py-3.5 text-xs font-semibold text-slate-800">
                      {l.taxPct ? taxLabel(l.taxPct, l.taxType) : "—"}
                    </td>
                    <td className="px-5 py-3.5 text-right font-bold text-slate-900">
                      {rupees(l.taxable)}
                      {l.tax > 0 && <div className="text-[10px] font-normal text-slate-400">+ tax {rupees(l.tax)}</div>}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="grid grid-cols-1 gap-6 border-t border-slate-200 p-6 md:grid-cols-2">
          <div>
            {terms.length > 0 && (
              <>
                <h3 className="text-xs font-bold text-slate-900">Terms &amp; Conditions</h3>
                <ol className="mt-1.5 list-inside list-decimal space-y-1 rounded-xl border border-slate-100 bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">
                  {terms.map((term, i) => (
                    <li key={i}>{term}</li>
                  ))}
                </ol>
              </>
            )}
          </div>
          <div className="flex flex-col items-end justify-end">
            <div className="w-full max-w-xs space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span className="font-medium">Sub Total (Qty × Rate)</span>
                <span className="font-semibold text-slate-900">{rupees(breakdown.gross)}</span>
              </div>
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span className="font-medium">Discount (−)</span>
                <span className="font-semibold text-slate-900">
                  {breakdown.discount > 0 ? `−${rupees(breakdown.discount)}` : rupees(0)}
                </span>
              </div>
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span className="font-medium">Taxable Amount</span>
                <span className="font-semibold text-slate-900">{rupees(subtotal)}</span>
              </div>
              {taxRows.map((t) => (
                <div key={t.label} className="flex items-center justify-between pl-3 text-xs text-slate-500">
                  <span>{t.label}</span>
                  <span>{rupees(t.amount)}</span>
                </div>
              ))}
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span className="font-medium">Total Tax (+)</span>
                <span className="font-semibold text-slate-900">{rupees(totalTax)}</span>
              </div>
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span className="font-medium">Round Off (±)</span>
                <span className="font-semibold text-slate-900">{signedRupees(breakdown.roundOff)}</span>
              </div>
              <div className="flex items-center justify-between border-t border-slate-200 pt-2">
                <span className="text-sm font-bold text-slate-900">Total Amount</span>
                <span className="text-base font-bold text-[#A8333B]">{rupees(totalAmount)}</span>
              </div>
              {showPayments && order.status !== "Draft" && order.status !== "Cancelled" && (
                <>
                  <div className="flex items-center justify-between text-xs text-emerald-700">
                    <span className="font-medium">Paid</span>
                    <span className="font-semibold">{rupees(paid)}</span>
                  </div>
                  <div className="flex items-center justify-between text-xs text-amber-700">
                    <span className="font-medium">Balance</span>
                    <span className="font-bold">{rupees(balance)}</span>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Payment tracking */}
      {showPayments && order.status !== "Draft" && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="flex items-center justify-between border-b border-slate-100 p-5">
            <div>
              <h2 className="text-base font-bold text-slate-900">Payment History</h2>
              <p className="text-xs text-slate-500">Payments to the vendor; they also appear under Vendor Payments.</p>
            </div>
          </div>
          {paymentsError && (
            <div className="border-b border-red-100 bg-red-50 px-5 py-2 text-xs font-semibold text-red-700">
              {paymentsError}
            </div>
          )}
          {paymentsLoading ? (
            <p className="px-5 py-6 text-center text-xs text-slate-400">Loading payments…</p>
          ) : payments.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-slate-400">No payments recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50/80 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-5 py-2.5">Date</th>
                    <th className="px-5 py-2.5 text-right">Amount</th>
                    <th className="px-5 py-2.5">Method</th>
                    <th className="px-5 py-2.5">Reference / UTR</th>
                    <th className="px-5 py-2.5">Vendor Invoice</th>
                    <th className="px-5 py-2.5">Recorded by</th>
                    <th className="w-12 px-5 py-2.5" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {payments.map((p) => (
                    <tr key={p._id}>
                      <td className="px-5 py-3 text-xs text-slate-700">{formatDate(p.paidAt)}</td>
                      <td className="px-5 py-3 text-right font-bold text-emerald-700">
                        {rupees(p.amount)}
                        {p.paymentTotal && Math.abs(p.paymentTotal - p.amount) > 0.004 ? (
                          <span className="block text-[10px] font-normal text-slate-500">of a {rupees(p.paymentTotal)} payment</span>
                        ) : null}
                      </td>
                      <td className="px-5 py-3 text-xs text-slate-700">{methodLabel(p.method)}</td>
                      <td className="px-5 py-3 font-mono text-xs text-slate-600">{p.transactionId || "—"}</td>
                      <td className="px-5 py-3 text-xs text-slate-600">{p.vendorInvoice || "—"}</td>
                      <td className="px-5 py-3 text-xs text-slate-600">
                        {p.recordedByName || "—"}
                        {p.reconciled && (
                          <span className="ml-1.5 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                            Reconciled
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-center">
                        {canDeletePayment && !p.reconciled && (
                          <button
                            type="button"
                            onClick={() => removePayment(p)}
                            title="Remove payment"
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <RecordPaymentModal
        open={payOpen !== null}
        fullBalance={payOpen === "full"}
        balance={balance}
        poNumber={docNumber}
        onClose={() => setPayOpen(null)}
        onSubmit={async (input) => {
          const res = await recordPurchaseOrderPayment(order._id, input);
          afterPaymentChange(
            res.data.order,
            res.data.payments,
            res.data.order.paymentStatus === "Paid"
              ? `Payment of ${rupees(input.amount)} recorded (applied oldest bill first) — ${docNumber} is fully paid.`
              : `Payment of ${rupees(input.amount)} recorded — applied to the vendor's oldest bills first.`,
          );
          setPayOpen(null);
        }}
      />

      <ConvertToPurchaseInvoiceModal
        open={convertOpen}
        poNumber={order.poNumber}
        onClose={() => setConvertOpen(false)}
        onSubmit={async (input) => {
          const res = await convertToPurchaseInvoice(order._id, input);
          onOrderUpdated?.(res.data);
          setConvertOpen(false);
          setNotice(`Converted to Purchase Invoice ${res.data.purchaseInvoiceNumber || ""}.`.replace(" .", "."));
        }}
      />
    </div>
  );
}

/** Like "Convert to Tax Invoice" on a proforma; asks for the vendor's bill number and date. */
function ConvertToPurchaseInvoiceModal({
  open,
  poNumber,
  onClose,
  onSubmit,
}: {
  open: boolean;
  poNumber: string;
  onClose: () => void;
  onSubmit: (input: ConvertToPurchaseInvoiceInput) => Promise<void>;
}) {
  const [vendorInvoiceNumber, setVendorInvoiceNumber] = useState("");
  const [invoiceDate, setInvoiceDate] = useState(today());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setVendorInvoiceNumber("");
    setInvoiceDate(today());
    setError(null);
  }, [open]);

  const submit = async () => {
    if (!invoiceDate) return setError("Enter the invoice date.");
    setSaving(true);
    setError(null);
    try {
      await onSubmit({ vendorInvoiceNumber: vendorInvoiceNumber.trim(), invoiceDate });
    } catch (err) {
      setError(toErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const input =
    "h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 outline-none focus:border-[#A8333B]";

  return (
    <Modal open={open} onClose={onClose} title={`Convert ${poNumber} to Purchase Invoice`}>
      <div className="space-y-4">
        <p className="rounded-xl bg-slate-50 px-4 py-3 text-xs leading-relaxed text-slate-600">
          The purchase order becomes a Purchase Invoice with a new MO-PI number. It moves from Purchase Orders to
          Purchase Invoices; its items and any payments stay with it. This can&apos;t be undone.
        </p>
        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">{error}</div>
        )}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-600">Vendor invoice no.</span>
            <input
              value={vendorInvoiceNumber}
              onChange={(e) => setVendorInvoiceNumber(e.target.value)}
              placeholder="As on the vendor's bill"
              maxLength={60}
              className={input}
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-600">Invoice date *</span>
            <input type="date" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} className={input} />
          </label>
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={submit}
            className="rounded-lg bg-[#A8333B] px-4 py-2 text-sm font-bold text-white hover:bg-[#8B2424] disabled:opacity-50"
          >
            {saving ? "Converting…" : "Convert to Purchase Invoice"}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function RecordPaymentModal({
  open,
  fullBalance,
  balance,
  poNumber,
  onClose,
  onSubmit,
}: {
  open: boolean;
  fullBalance: boolean;
  balance: number;
  poNumber: string;
  onClose: () => void;
  onSubmit: (input: {
    amount: number;
    paidAt: string;
    method: POPaymentMethod;
    transactionId?: string;
    vendorInvoice?: string;
    notes?: string;
  }) => Promise<void>;
}) {
  const [amount, setAmount] = useState("");
  const [paidAt, setPaidAt] = useState(today());
  const [method, setMethod] = useState<POPaymentMethod>("bank_transfer");
  const [transactionId, setTransactionId] = useState("");
  const [vendorInvoice, setVendorInvoice] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setAmount(fullBalance ? String(balance) : "");
    setPaidAt(today());
    setMethod("bank_transfer");
    setTransactionId("");
    setVendorInvoice("");
    setNotes("");
    setError(null);
  }, [open, fullBalance, balance]);

  const value = Number(amount);
  const remaining = useMemo(() => Math.max(0, Math.round((balance - (value || 0)) * 100) / 100), [balance, value]);

  const submit = async () => {
    if (!(value > 0)) return setError("Enter the amount paid.");
    if (!paidAt) return setError("Enter the payment date.");
    if (method !== "cash" && !transactionId.trim()) {
      return setError("Enter the transaction / UTR / cheque number.");
    }
    setSaving(true);
    setError(null);
    try {
      await onSubmit({
        amount: Math.round(value * 100) / 100,
        paidAt,
        method,
        transactionId: method === "cash" ? "" : transactionId.trim(),
        vendorInvoice: vendorInvoice.trim(),
        notes: notes.trim(),
      });
    } catch (err) {
      setError(toErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const input =
    "h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 outline-none focus:border-[#A8333B]";

  return (
    <Modal open={open} onClose={onClose} title={fullBalance ? `Mark ${poNumber} as Paid` : `Record Payment — ${poNumber}`}>
      <div className="space-y-4">
        <div className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-600">
          Balance due: <span className="font-bold text-slate-900">{rupees(balance)}</span>
          <p className="mt-1 text-[11px] text-slate-500">
            Payments are applied to the vendor&apos;s purchase invoices oldest first, so an older unpaid bill is cleared before this one.
          </p>
        </div>
        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">{error}</div>
        )}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-600">Amount (₹) *</span>
            <input
              type="number"
              min="0"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className={input}
            />
            {value > 0 && (
              <span className="mt-1 block text-[11px] text-slate-500">
                {value > balance + 0.005
                  ? `${rupees(Math.round((value - balance) * 100) / 100)} more than this bill: it goes to the vendor's other bills, or is kept as an advance`
                  : remaining > 0
                  ? `${rupees(remaining)} will still be due`
                  : "Clears the full balance"}
              </span>
            )}
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-600">Payment date *</span>
            <input type="date" value={paidAt} max={today()} onChange={(e) => setPaidAt(e.target.value)} className={input} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-600">Method *</span>
            <select value={method} onChange={(e) => setMethod(e.target.value as POPaymentMethod)} className={input}>
              {METHODS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>
          {method !== "cash" && (
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-slate-600">
                {method === "cheque" ? "Cheque number *" : "Transaction / UTR number *"}
              </span>
              <input value={transactionId} onChange={(e) => setTransactionId(e.target.value)} className={`${input} font-mono`} />
            </label>
          )}
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-slate-600">Vendor invoice no.</span>
            <input value={vendorInvoice} onChange={(e) => setVendorInvoice(e.target.value)} className={input} />
          </label>
          <label className="block sm:col-span-2">
            <span className="mb-1 block text-xs font-semibold text-slate-600">Notes</span>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800 outline-none focus:border-[#A8333B]"
            />
          </label>
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={submit}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            {saving ? "Saving…" : fullBalance ? "Mark as Paid" : "Record Payment"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
