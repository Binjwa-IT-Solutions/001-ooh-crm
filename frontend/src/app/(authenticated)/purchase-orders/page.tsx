"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

import PurchaseOrderForm from "@/modules/purchase-orders/components/PurchaseOrderForm";
import PurchaseOrderDetails from "@/modules/purchase-orders/components/PurchaseOrderDetails";
import PurchaseOrderDocument from "@/modules/purchase-orders/components/PurchaseOrderDocument";
import {
  cancelPurchaseOrder,
  getPurchaseOrder,
  issuePurchaseOrder,
  updatePurchaseOrder,
} from "@/modules/purchase-orders/api";
import { useAuth } from "@/shared/auth/auth-context";
import {
  isPurchaseInvoice,
  type PurchaseOrder,
  type PurchaseOrderFormData,
} from "@/modules/purchase-orders/types";

/**
 * The Purchase Orders list now lives in Finance → Invoices (Purchase Orders /
 * Purchase Invoices tabs). This route only opens ONE order by id — the Invoices
 * page links here for View, Edit and Download PDF. Without an id it sends the
 * user to the Invoices tab.
 */
const PO_LIST_HREF = "/finance/invoices?tab=purchase_orders";
const PI_LIST_HREF = "/finance/invoices?tab=purchase_invoices";

type Step = 2 | 3 | 4; // 2 = edit, 3 = details, 4 = document (PDF)

function PurchaseOrderContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { hasPermission } = useAuth();
  const canManage = hasPermission("purchase_orders.manage") || hasPermission("finance.manage");
  // A Purchase Invoice is edited by Finance only.
  const canEditOrder = (order: PurchaseOrder) =>
    canManage && (!isPurchaseInvoice(order) || hasPermission("finance.manage"));

  const id = searchParams.get("id") || "";

  const [order, setOrder] = useState<PurchaseOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [saving, setSaving] = useState(false);
  const [step, setStep] = useState<Step>(3);
  const [printOnOpen, setPrintOnOpen] = useState(false);

  // No id: the list is on the Invoices page now.
  useEffect(() => {
    if (!id) router.replace(PO_LIST_HREF);
  }, [id, router]);

  useEffect(() => {
    const stepNum = Number(searchParams.get("step"));
    if (stepNum === 2) setStep(2);
    else if (stepNum === 4) {
      setStep(4);
      // "Download PDF" from the Invoices page: open the document and start the print dialog.
      if (searchParams.get("print") === "1") setPrintOnOpen(true);
    } else setStep(3);
  }, [searchParams]);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    setLoading(true);
    setLoadError("");
    getPurchaseOrder(id)
      .then((res) => {
        if (!cancelled) setOrder(res.data || null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : "Failed to load purchase order");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  const backToList = () => {
    router.push(order && isPurchaseInvoice(order) ? PI_LIST_HREF : PO_LIST_HREF);
  };

  async function handleIssue(current: PurchaseOrder) {
    if (!window.confirm(`Are you sure you want to issue ${current.poNumber}? Once issued, it cannot be edited.`)) return;
    try {
      const res = await issuePurchaseOrder(current._id);
      if (res?.data) setOrder(res.data);
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : "Failed to issue purchase order");
    }
  }

  async function handleCancel(current: PurchaseOrder) {
    if (!window.confirm(`Are you sure you want to cancel ${current.poNumber}?`)) return;
    try {
      const res = await cancelPurchaseOrder(current._id);
      if (res?.data) setOrder(res.data);
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : "Failed to cancel purchase order");
    }
  }

  async function handleFormSubmit(
    data: PurchaseOrderFormData,
    issueImmediately?: boolean,
  ): Promise<PurchaseOrder | boolean | null> {
    if (!order) return null;
    setSaving(true);
    try {
      let saved = (await updatePurchaseOrder(order._id, data)).data;
      if (issueImmediately && saved?.status === "Draft") {
        try {
          const issued = await issuePurchaseOrder(saved._id);
          if (issued?.data) saved = issued.data;
        } catch (issueErr) {
          console.error("Failed to issue purchase order:", issueErr);
        }
      }
      return saved;
    } catch (err: unknown) {
      console.error("Failed to save purchase order:", err);
      alert(err instanceof Error ? err.message : "Failed to save purchase order");
      return null;
    } finally {
      setSaving(false);
    }
  }

  if (!id || loading) return <Loading />;

  if (loadError || !order) {
    return (
      <div className="rounded-2xl border border-gray-200 bg-white p-12 text-center">
        <p className="text-sm font-semibold text-gray-700">{loadError || "Purchase order not found."}</p>
        <Link href={PO_LIST_HREF} className="mt-3 inline-block text-xs font-bold text-[#A8333B] hover:underline">
          Go to Invoices → Purchase Orders
        </Link>
      </div>
    );
  }

  return (
    <>
      {step === 2 &&
        (canEditOrder(order) ? (
          <PurchaseOrderForm
            order={order}
            saving={saving}
            onBack={() => setStep(3)}
            onSubmit={handleFormSubmit}
            onSuccess={(saved) => {
              setOrder(saved);
              setStep(3);
            }}
          />
        ) : (
          <div className="rounded-2xl border border-gray-200 bg-white p-12 text-center">
            <p className="text-sm font-semibold text-gray-700">
              Read-Only Access: You do not have permission to edit this purchase order.
            </p>
            <button
              type="button"
              onClick={() => setStep(3)}
              className="mt-3 px-4 py-2 text-xs font-bold text-[#A8333B] hover:underline"
            >
              Back to the purchase order
            </button>
          </div>
        ))}

      {step === 3 && (
        <PurchaseOrderDetails
          key={order._id}
          order={order}
          onBack={backToList}
          onEdit={() => setStep(2)}
          onIssue={() => handleIssue(order)}
          onCancel={() => handleCancel(order)}
          onDocument={(print) => {
            setPrintOnOpen(Boolean(print));
            setStep(4);
          }}
          onOrderUpdated={(updated) => setOrder(updated)}
        />
      )}

      {step === 4 && (
        <PurchaseOrderDocument
          order={order}
          autoPrint={printOnOpen}
          onBack={() => {
            setPrintOnOpen(false);
            setStep(3);
          }}
        />
      )}
    </>
  );
}

export default function PurchaseOrderPage() {
  return (
    <main className="min-h-screen bg-gray-50/50 p-4 md:p-6 pb-16 print:p-0 print:m-0 print:bg-white print:min-h-0">
      <div className="mx-auto max-w-7xl space-y-6 print:max-w-none print:w-full print:space-y-0 print:m-0 print:p-0">
        <Suspense fallback={<Loading />}>
          <PurchaseOrderContent />
        </Suspense>
      </div>
    </main>
  );
}

function Loading() {
  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-16 text-center shadow-xs">
      <div className="mx-auto h-8 w-8 animate-spin rounded-full border-4 border-[#F9DADA] border-t-[#A8333B]" />
      <p className="mt-4 text-xs font-semibold text-gray-500">Loading purchase order...</p>
    </div>
  );
}
