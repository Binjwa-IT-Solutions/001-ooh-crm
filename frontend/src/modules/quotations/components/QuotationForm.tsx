"use client";

import React, { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Plus,
  Trash2,
  CreditCard,
  Building2,
  Calendar,
  Sparkles,
  Clock,
} from "lucide-react";
import { quotationsApi } from "../api";
import { leadsApi } from "@/modules/leads/api";
import { api } from "@/shared/api/client";
import type { Lead } from "@/modules/leads/types";
import { durationLabel, lineBaseAmount, type Quotation } from "../types";
import LeadCombobox from "./LeadCombobox";
import SiteCombobox, { SiteOption } from "./SiteCombobox";
import { readImageFile, useCompanySignature } from "@/shared/document-signature";
import { GST_RATES, gstTotalLabel } from "../tax";
import { SearchSelect } from "@/shared/ui/search-select";
import { INDIAN_STATES, citiesOfState } from "@/shared/india-locations";

interface QuotationLineForm {
  /** "" when the site name was typed by hand. */
  siteId: string;
  /** Site name shown on the quotation — picked label or typed text. */
  description: string;
  /** Optional free-text description of the site (location details, visibility, lighting…). */
  siteDescription: string;
  /** Display size, typed by hand (feet). */
  sizeHeight: string;
  sizeLength: string;
  /** Total rate for the whole duration, in rupees ("" until typed). Not per day. */
  rate: string;
  /** Optional duration in days ("" = not given). */
  days: string;
  hasCustomDates: boolean;
  startDate?: string;
  endDate?: string;
  discountPercent: number;
  taxPercent: number;
}

interface Props {
  initialLeadId?: string;
  initialQuote?: Quotation | null;
  onBack: () => void;
  onSuccess: (quotation: Quotation) => void;
}

/** "20 x 10 ft" (height x length); "" when neither is filled. */
function composeSize(height: string, length: string): string {
  const h = height.trim();
  const l = length.trim();
  if (!h && !l) return "";
  return `${h || "?"} x ${l || "?"} ft`;
}

/** Splits a saved "20 x 10 ft" back into height and length. */
function parseSize(size?: string): { sizeHeight: string; sizeLength: string } {
  const m = (size || "").match(/^\s*(.*?)\s*[x×]\s*(.*?)\s*(?:ft)?\s*$/i);
  if (!m) return { sizeHeight: size?.trim() || "", sizeLength: "" };
  const clean = (v: string) => (v === "?" ? "" : v);
  return { sizeHeight: clean(m[1]), sizeLength: clean(m[2]) };
}

function emptyLine(discountPercent = 0, taxPercent = 18): QuotationLineForm {
  return {
    siteId: "",
    description: "",
    siteDescription: "",
    sizeHeight: "",
    sizeLength: "",
    rate: "",
    days: "",
    hasCustomDates: false,
    startDate: "",
    endDate: "",
    discountPercent,
    taxPercent,
  };
}

export default function QuotationForm({ initialLeadId, initialQuote, onBack, onSuccess }: Props) {
  const router = useRouter();

  const [leads, setLeads] = useState<Lead[]>([]);
  const [sites, setSites] = useState<SiteOption[]>([]);
  const [selectedLeadId, setSelectedLeadId] = useState<string>(initialLeadId || "");
  const [clientName, setClientName] = useState<string>("");
  const [clientContactPerson, setClientContactPerson] = useState<string>("");
  const [clientEmail, setClientEmail] = useState<string>("");
  const [clientPhone, setClientPhone] = useState<string>("");
  const [clientGstin, setClientGstin] = useState<string>("");
  const [clientAddress, setClientAddress] = useState<string>("");
  const [clientCity, setClientCity] = useState<string>("");
  const [clientState, setClientState] = useState<string>("");
  const [isInterState, setIsInterState] = useState<boolean>(false);
  const [overallDiscount] = useState<number>(0);
  const [notes, setNotes] = useState<string>("");
  const [validUntil, setValidUntil] = useState<string>(
    new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  );

  // Bank Details State
  const [showBankDetails, setShowBankDetails] = useState<boolean>(true);
  const [bankName, setBankName] = useState<string>("HDFC Bank");
  const [accountName, setAccountName] = useState<string>("Media Octus Private Limited");
  const [accountNumber, setAccountNumber] = useState<string>("50200012345678");
  const [ifscCode, setIfscCode] = useState<string>("HDFC0001234");
  const [branch, setBranch] = useState<string>("Vijay Nagar Branch, Indore");

  // E-Signature / Authorized Signatory State
  const [showSignature, setShowSignature] = useState<boolean>(true);
  const [signatureImage, setSignatureImage] = useState<string | undefined>(undefined);
  // Empty = use the company default from Settings → Document signature
  const [signatoryName, setSignatoryName] = useState<string>("");
  const [signatoryDesignation, setSignatoryDesignation] = useState<string>("");
  const companySignature = useCompanySignature();
  const signatureInputRef = useRef<HTMLInputElement>(null);
  const [signatureError, setSignatureError] = useState<string | null>(null);

  // Terms & Conditions Dynamic List
  const [termsList, setTermsList] = useState<string[]>([
    "GST applicable as per statutory norms.",
    "For any query please feel free to call or message anytime.",
    "100% Payment in Advance.",
    "Please visit https://www.mediaoctus.com for policies.",
  ]);

  function handleAddCondition() {
    setTermsList((prev) => [...prev, ""]);
  }

  function handleUpdateCondition(index: number, value: string) {
    setTermsList((prev) => prev.map((term, i) => (i === index ? value : term)));
  }

  function handleRemoveCondition(index: number) {
    setTermsList((prev) => prev.filter((_, i) => i !== index));
  }

  const [lineItems, setLineItems] = useState<QuotationLineForm[]>([emptyLine()]);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    leadsApi
      .list({ limit: 100 })
      .then((res) => {
        setLeads(res.data || []);
        if (initialLeadId) {
          const l = res.data.find((item) => item._id === initialLeadId);
          if (l) populateFromLead(l);
        }
      })
      .catch(() => {});

    api
      .get<{ data: SiteOption[] }>("/api/sites?limit=100")
      .then((res) => {
        setSites(res.data || []);
      })
      .catch(() => {});
  }, [initialLeadId]);

  useEffect(() => {
    if (initialQuote) {
      const q = initialQuote;
      const leadIdStr = typeof q.leadId === "object" ? (q.leadId as any)?._id : q.leadId;
      if (leadIdStr) setSelectedLeadId(leadIdStr);
      if (q.clientName) setClientName(q.clientName);
      if (q.clientContactPerson) setClientContactPerson(q.clientContactPerson);
      if (q.clientEmail) setClientEmail(q.clientEmail);
      if (q.clientPhone) setClientPhone(q.clientPhone);
      if (q.clientGstin) setClientGstin(q.clientGstin);
      if (q.clientAddress) setClientAddress(q.clientAddress);
      if (q.clientCity) setClientCity(q.clientCity);
      if (q.clientState) setClientState(q.clientState);
      if (q.isInterState !== undefined) setIsInterState(Boolean(q.isInterState));
      if (q.notes) setNotes(q.notes);
      if (q.validUntil) {
        setValidUntil(new Date(q.validUntil).toISOString().slice(0, 10));
      }
      if (q.bankDetails) {
        setShowBankDetails(true);
        if (q.bankDetails.bankName) setBankName(q.bankDetails.bankName);
        if (q.bankDetails.accountName) setAccountName(q.bankDetails.accountName);
        if (q.bankDetails.accountNumber) setAccountNumber(q.bankDetails.accountNumber);
        if (q.bankDetails.ifscCode) setIfscCode(q.bankDetails.ifscCode);
        if (q.bankDetails.branch) setBranch(q.bankDetails.branch);
      }
      setShowSignature(!q.hideSignature);
      if (q.signatureImage || q.signatoryName) {
        if (q.signatureImage) setSignatureImage(q.signatureImage);
        if (q.signatoryName) setSignatoryName(q.signatoryName);
        if (q.signatoryDesignation) setSignatoryDesignation(q.signatoryDesignation);
      }
      if (q.terms && q.terms.length > 0) {
        setTermsList(q.terms);
      }
      if (q.sites && q.sites.length > 0) {
        setLineItems(
          q.sites.map((item) => {
            const siteObj: any = item.siteId && typeof item.siteId === "object" ? item.siteId : null;
            return {
              siteId: siteObj?._id || (typeof item.siteId === "string" ? item.siteId : ""),
              description: item.description || siteObj?.location || siteObj?.name || "",
              siteDescription: item.siteDescription || "",
              ...parseSize(item.size),
              // Old per-day quotes open with their total (days × rate/day) as the rate.
              rate: String(lineBaseAmount(item) / 100),
              days: item.days ? String(item.days) : "",
              hasCustomDates: Boolean(item.startDate && item.endDate),
              startDate: item.startDate ? new Date(item.startDate).toISOString().slice(0, 10) : "",
              endDate: item.endDate ? new Date(item.endDate).toISOString().slice(0, 10) : "",
              discountPercent: item.discountPercent || 0,
              taxPercent: item.taxPercent !== undefined ? item.taxPercent : 18,
            };
          })
        );
      }
    }
  }, [initialQuote]);

  function populateFromLead(lead: Lead) {
    const leadAny = lead as any;
    setSelectedLeadId(lead._id || "");
    setClientName(lead.companyName || "");
    setClientContactPerson(lead.contactPerson || leadAny.name || "");
    setClientEmail(lead.email || "");
    setClientPhone(lead.mobile || "");
    setClientAddress(lead.companyAddress || lead.companyLocation || "");
    setClientCity(lead.city || "");
    if (leadAny.state) {
      setClientState(leadAny.state);
      setIsInterState(leadAny.state.toLowerCase() !== "madhya pradesh" && leadAny.state.toLowerCase() !== "mp");
    }
  }

  function handleLeadChange(id: string) {
    setSelectedLeadId(id);
    const lead = leads.find((l) => l._id === id);
    if (lead) populateFromLead(lead);
  }

  function handleAddLineItem() {
    // A new site starts with the GST rate of the last one.
    setLineItems((prev) => [
      ...prev,
      emptyLine(overallDiscount, prev[prev.length - 1]?.taxPercent ?? 18),
    ]);
  }

  /** Typed into the site box: the text is the site name and no site is linked. */
  function handleSiteTyped(index: number, text: string) {
    setLineItems((prev) =>
      prev.map((line, i) => (i === index ? { ...line, siteId: "", description: text } : line))
    );
  }

  /** Picked a site from the inventory: link it and pre-fill name, size and rate. */
  function handleSitePicked(index: number, found: SiteOption) {
    setLineItems((prev) =>
      prev.map((line, i) => {
        if (i !== index) return line;
        const code = found.atrNo || found.siteCode || found.code || "SITE";
        const loc = found.location || found.name || "Media Site";
        const city = found.city || "Indore";
        const type = found.mediaType || found.type || "Hoarding";
        const height = found.sizeHeight ?? found.height;
        const width = found.sizeWidth ?? found.width;
        const next: QuotationLineForm = {
          ...line,
          siteId: found._id,
          description: `${code} - ${loc} (${type}, ${city})`,
          // Keep a size already typed; otherwise take the site's own.
          sizeHeight: line.sizeHeight || (height ? String(height) : ""),
          sizeLength: line.sizeLength || (width ? String(width) : ""),
        };
        // The site master holds a per-day rate; the quote's rate is a total for the
        // duration, so it is only pre-filled when the duration is known.
        const perDay = found.ratePerDay || (found.baseCostPerDay ? found.baseCostPerDay / 100 : 0);
        const days = Number(line.days);
        if (!line.rate && perDay && days > 0) next.rate = String(perDay * days);
        return next;
      })
    );
  }

  function handleRemoveLineItem(index: number) {
    setLineItems((prev) => prev.filter((_, i) => i !== index));
  }

  function handleLineItemChange(index: number, field: keyof QuotationLineForm, val: any) {
    setLineItems((prev) => {
      const copy = [...prev];
      copy[index] = { ...copy[index], [field]: val };

      // Auto update days when custom dates change
      if ((field === "startDate" || field === "endDate") && copy[index].hasCustomDates) {
        const s = new Date(field === "startDate" ? val : copy[index].startDate || "");
        const e = new Date(field === "endDate" ? val : copy[index].endDate || "");
        if (!isNaN(s.getTime()) && !isNaN(e.getTime()) && e >= s) {
          copy[index].days = String(Math.max(1, Math.ceil((e.getTime() - s.getTime()) / (1000 * 60 * 60 * 24)) + 1));
        }
      }

      return copy;
    });
  }

  // Calculate Totals based on days (no forced dates)
  const computedLines = lineItems.map((item) => {
    const typedDays = Math.floor(Number(item.days));
    let days: number | null = typedDays >= 1 ? typedDays : null;
    if (item.hasCustomDates && item.startDate && item.endDate) {
      const s = new Date(item.startDate);
      const e = new Date(item.endDate);
      if (!isNaN(s.getTime()) && !isNaN(e.getTime()) && e >= s) {
        days = Math.max(1, Math.ceil((e.getTime() - s.getTime()) / (1000 * 60 * 60 * 24)) + 1);
      }
    }
    // The rate is the total for the duration — it is not multiplied by days.
    const baseAmt = Math.max(0, Number(item.rate) || 0);
    const disc = baseAmt * ((item.discountPercent || 0) / 100);
    const taxableAmt = baseAmt - disc;
    // GST is per line, at the rate chosen on that line (as the server computes it).
    const taxAmt = taxableAmt * ((item.taxPercent ?? 18) / 100);
    return { days, baseAmt, disc, taxableAmt, taxAmt };
  });

  const grossTotal = computedLines.reduce((acc, curr) => acc + curr.baseAmt, 0);
  const totalDiscount = computedLines.reduce((acc, curr) => acc + curr.disc, 0);
  const subtotal = computedLines.reduce((acc, curr) => acc + curr.taxableAmt, 0);
  const taxAmount = computedLines.reduce((acc, curr) => acc + curr.taxAmt, 0);
  const total = subtotal + taxAmount;
  const gstLabel = gstTotalLabel(lineItems.map((l) => l.taxPercent));

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!selectedLeadId) {
      setError("Please select a Lead to create this proposal.");
      return;
    }

    if (lineItems.length === 0 || lineItems.some((l) => !l.siteId && !l.description.trim())) {
      setError("Each site line needs a Media Site — pick one from the list or type its name.");
      return;
    }

    const noRate = lineItems.findIndex((l) => l.rate.trim() === "" || Number(l.rate) < 0 || isNaN(Number(l.rate)));
    if (noRate !== -1) {
      setError(`Enter the rate for Site #${noRate + 1} — the total price for its duration.`);
      return;
    }

    try {
      setLoading(true);
      const payload: any = {
        leadId: selectedLeadId,
        clientName,
        clientContactPerson,
        clientEmail,
        clientPhone,
        clientGstin,
        clientAddress,
        clientCity,
        clientState,
        isInterState,
        notes,
        terms: termsList.filter((t) => t.trim().length > 0),
        bankDetails: showBankDetails
          ? {
              bankName,
              accountName,
              accountNumber,
              ifscCode,
              branch,
            }
          : undefined,
        // Blank fields fall back to the company signature on the server
        hideSignature: !showSignature,
        signatureImage: showSignature ? signatureImage ?? "" : "",
        signatoryName: showSignature ? signatoryName.trim() : "",
        signatoryDesignation: showSignature ? signatoryDesignation.trim() : "",
        validUntil,
        sites: lineItems.map((item, idx) => {
          const computed = computedLines[idx] || { days: null };
          return {
            // No siteId = a site typed in by hand; its name travels in description.
            siteId: item.siteId || undefined,
            description: item.description.trim(),
            siteDescription: item.siteDescription.trim(),
            size: composeSize(item.sizeHeight, item.sizeLength),
            rate: Number(item.rate || 0),
            days: computed.days ?? null,
            discountPercent: Number(item.discountPercent || 0),
            taxPercent: Number(item.taxPercent ?? 18),
            // Start and End dates are optional (sent only if specifically specified)
            startDate: item.hasCustomDates && item.startDate ? new Date(item.startDate).toISOString() : undefined,
            endDate: item.hasCustomDates && item.endDate ? new Date(item.endDate).toISOString() : undefined,
          };
        }),
      };

      let result: Quotation;
      if (initialQuote) {
        const quoteId = initialQuote._id || initialQuote.id;
        result = await quotationsApi.update(quoteId, payload);
      } else {
        result = await quotationsApi.create(payload);
      }
      onSuccess(result);
    } catch (err: any) {
      setError(err?.message || "Failed to save quotation. Please verify input fields.");
    } finally {
      setLoading(false);
    }
  }

  const isEditing = Boolean(initialQuote);

  return (
    <form onSubmit={handleSubmit} className="space-y-6 pb-12">
      {/* Top Bar */}
      <div className="flex items-center justify-between rounded-2xl border border-gray-200 bg-white p-3.5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 dark:border-slate-800 dark:bg-slate-900 dark:text-gray-300 dark:hover:bg-slate-800 transition cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>{isEditing ? "Cancel & Return" : "Back to Quotes"}</span>
        </button>

        {isEditing && (
          <div className="hidden sm:flex items-center gap-2">
            <span className="rounded-full bg-amber-50 border border-amber-200 px-3 py-1 text-xs font-bold text-amber-800 dark:bg-amber-950/40 dark:border-amber-700 dark:text-amber-300 font-mono">
              Editing: {initialQuote?.quoteNumber}
            </span>
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#8B2424] px-5 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-[#721c1c] disabled:opacity-50 transition cursor-pointer"
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span>{loading ? (isEditing ? "Saving Changes..." : "Generating Quote...") : (isEditing ? "Save Changes" : "Generate Proposal (Next)")}</span>
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs font-bold text-[#8B2424]">
          {error}
        </div>
      )}

      {/* Section 1: Client & Lead Selection */}
      <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-4">
        <h3 className="text-sm font-bold text-gray-900 dark:text-white flex items-center gap-2">
          <Building2 className="h-4 w-4 text-[#8B2424]" />
          <span>1. Client &amp; Lead Information</span>
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-1">
              Select Lead / Company *
            </label>
            <LeadCombobox
              leads={leads}
              selectedLeadId={selectedLeadId}
              onSelect={handleLeadChange}
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-1">
              Client / Company Name
            </label>
            <input
              type="text"
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
              placeholder="Company name"
              className="w-full rounded-xl border border-gray-200 px-3 py-2 text-xs text-gray-900 outline-none focus:border-[#8B2424] dark:border-slate-800 dark:bg-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-1">
              Contact Person
            </label>
            <input
              type="text"
              value={clientContactPerson}
              onChange={(e) => setClientContactPerson(e.target.value)}
              placeholder="Contact Person"
              className="w-full rounded-xl border border-gray-200 px-3 py-2 text-xs text-gray-900 outline-none focus:border-[#8B2424] dark:border-slate-800 dark:bg-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-1">
              Mobile Number
            </label>
            <input
              type="text"
              value={clientPhone}
              onChange={(e) => setClientPhone(e.target.value)}
              placeholder="10-digit Mobile"
              className="w-full rounded-xl border border-gray-200 px-3 py-2 text-xs text-gray-900 outline-none focus:border-[#8B2424] dark:border-slate-800 dark:bg-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-1">
              Client Email
            </label>
            <input
              type="email"
              value={clientEmail}
              onChange={(e) => setClientEmail(e.target.value)}
              placeholder="client@example.com"
              className="w-full rounded-xl border border-gray-200 px-3 py-2 text-xs text-gray-900 outline-none focus:border-[#8B2424] dark:border-slate-800 dark:bg-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-1">
              Client GSTIN
            </label>
            <input
              type="text"
              value={clientGstin}
              onChange={(e) => setClientGstin(e.target.value)}
              placeholder="GST Number"
              className="w-full rounded-xl border border-gray-200 px-3 py-2 text-xs text-gray-900 outline-none focus:border-[#8B2424] dark:border-slate-800 dark:bg-slate-900 dark:text-white"
            />
          </div>

          {/* Client billing address — printed on the quote details and the PDF */}
          <div className="sm:col-span-2 lg:col-span-3">
            <label
              htmlFor="quote-client-address"
              className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-1"
            >
              Client Address
            </label>
            <textarea
              id="quote-client-address"
              value={clientAddress}
              onChange={(e) => setClientAddress(e.target.value)}
              placeholder="Building / street, area, landmark, PIN code"
              rows={2}
              maxLength={500}
              className="w-full resize-y rounded-xl border border-gray-200 px-3 py-2 text-xs text-gray-900 outline-none focus:border-[#8B2424] dark:border-slate-800 dark:bg-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label htmlFor="quote-client-state" className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-1">
              State
            </label>
            <SearchSelect
              id="quote-client-state"
              value={clientState}
              options={INDIAN_STATES}
              placeholder="Search state…"
              className="w-full rounded-xl border border-gray-200 px-3 py-2 text-xs text-gray-900 outline-none focus:border-[#8B2424] dark:border-slate-800 dark:bg-slate-900 dark:text-white"
              onChange={(state) => {
                setClientState(state);
                // A city from another state no longer fits.
                if (clientCity && !citiesOfState(state).some((c) => c.toLowerCase() === clientCity.toLowerCase())) {
                  setClientCity("");
                }
                // Office is in Madhya Pradesh: any other state is an inter-state (IGST) supply.
                if (state) setIsInterState(state.toLowerCase() !== "madhya pradesh");
              }}
            />
          </div>

          <div>
            <label htmlFor="quote-client-city" className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-1">
              City
            </label>
            <SearchSelect
              id="quote-client-city"
              value={clientCity}
              options={citiesOfState(clientState)}
              allowCustom
              placeholder={clientState ? "Search or type city…" : "Type city…"}
              className="w-full rounded-xl border border-gray-200 px-3 py-2 text-xs text-gray-900 outline-none focus:border-[#8B2424] dark:border-slate-800 dark:bg-slate-900 dark:text-white"
              onChange={setClientCity}
            />
          </div>
        </div>
      </div>

      {/* Section 2: Media Sites & Duration (Days Primary, Dates Optional) */}
      <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-gray-900 dark:text-white flex items-center gap-2">
              <Calendar className="h-4 w-4 text-[#8B2424]" />
              <span>2. Media Sites &amp; Campaign Duration</span>
            </h3>
            <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
              Set campaign duration in days. Calendar execution dates are finalized when the proposal is accepted.
            </p>
          </div>

          <button
            type="button"
            onClick={handleAddLineItem}
            className="inline-flex items-center gap-1 rounded-xl bg-rose-50 px-3 py-1.5 text-xs font-bold text-[#8B2424] hover:bg-rose-100 dark:bg-rose-950/40 dark:text-rose-300 transition cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Site</span>
          </button>
        </div>

        <div className="space-y-4">
          {lineItems.map((item, index) => {
            const lineComputed = computedLines[index];

            return (
              <div
                key={index}
                className="rounded-xl border border-gray-200/90 p-3 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xs space-y-2.5 transition hover:border-gray-300 dark:hover:border-slate-700"
              >
                {/* Header row with Site badge, summary & custom date toggle */}
                <div className="flex items-center justify-between gap-2 border-b border-gray-100 dark:border-slate-800/80 pb-2">
                  <div className="flex items-center gap-2 truncate">
                    <span className="rounded-md bg-rose-50 px-2 py-0.5 text-[11px] font-bold text-[#8B2424] dark:bg-rose-950/40 dark:text-rose-300 shrink-0">
                      Site #{index + 1}
                    </span>
                    {item.description.trim() && (
                      <span className="text-[11px] font-medium text-gray-500 dark:text-gray-400 truncate max-w-xs sm:max-w-md">
                        {item.description}
                      </span>
                    )}
                    {item.description.trim() && !item.siteId && (
                      <span className="shrink-0 rounded bg-amber-50 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
                        Typed
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer text-[11px] text-gray-500 hover:text-gray-700 dark:text-gray-400 select-none">
                      <input
                        type="checkbox"
                        checked={item.hasCustomDates}
                        onChange={(e) => handleLineItemChange(index, "hasCustomDates", e.target.checked)}
                        className="rounded border-gray-300 text-[#8B2424] focus:ring-[#8B2424]"
                      />
                      <span>Specify Dates</span>
                    </label>

                    {lineItems.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveLineItem(index)}
                        className="p-1 text-gray-400 hover:text-rose-600 transition cursor-pointer"
                        title="Remove Site"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Row 1: site + size */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 text-xs">
                  {/* Site: type a name or pick from the inventory */}
                  <div className="sm:col-span-2 lg:col-span-8">
                    <label className="block text-[10px] font-bold text-gray-400 uppercase mb-1">
                      Choose Hoarding / Media Site *
                    </label>
                    <SiteCombobox
                      sites={sites}
                      value={item.description}
                      selectedSiteId={item.siteId}
                      onType={(text) => handleSiteTyped(index, text)}
                      onPick={(site) => handleSitePicked(index, site)}
                    />
                  </div>

                  {/* Size (height x length), typed by hand */}
                  <div className="sm:col-span-2 lg:col-span-4">
                    <label className="block text-[10px] font-bold text-gray-400 uppercase mb-1">
                      Size (Height × Length, ft) <span className="normal-case font-medium">(optional)</span>
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={item.sizeHeight}
                        onChange={(e) => handleLineItemChange(index, "sizeHeight", e.target.value)}
                        placeholder="Height"
                        maxLength={20}
                        aria-label="Height (ft)"
                        className="h-9 w-full min-w-0 rounded-lg border border-gray-200 bg-white px-2.5 text-xs font-bold text-gray-900 outline-none placeholder:font-normal placeholder:text-gray-400 focus:border-[#8B2424] dark:border-slate-800 dark:bg-slate-900 dark:text-white"
                      />
                      <span className="shrink-0 text-gray-400">×</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={item.sizeLength}
                        onChange={(e) => handleLineItemChange(index, "sizeLength", e.target.value)}
                        placeholder="Length"
                        maxLength={20}
                        aria-label="Length (ft)"
                        className="h-9 w-full min-w-0 rounded-lg border border-gray-200 bg-white px-2.5 text-xs font-bold text-gray-900 outline-none placeholder:font-normal placeholder:text-gray-400 focus:border-[#8B2424] dark:border-slate-800 dark:bg-slate-900 dark:text-white"
                      />
                      <span className="shrink-0 text-[10px] font-semibold text-gray-400">ft</span>
                    </div>
                  </div>
                </div>

                {/* Row 2: duration, rate, discount, tax */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
                  {/* Duration in Days (Primary Input) */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-[10px] font-bold text-gray-400 uppercase">
                        Duration (days) <span className="normal-case font-medium">(optional)</span>
                      </label>
                      <div className="flex gap-0.5">
                        {[15, 30, 60].map((d) => (
                          <button
                            key={d}
                            type="button"
                            onClick={() => handleLineItemChange(index, "days", item.days === String(d) ? "" : String(d))}
                            className={`rounded px-1 text-[9px] font-bold transition cursor-pointer ${
                              item.days === String(d)
                                ? "bg-[#8B2424] text-white"
                                : "bg-gray-100 text-gray-500 hover:bg-gray-200 dark:bg-slate-800 dark:text-gray-300"
                            }`}
                          >
                            {d}d
                          </button>
                        ))}
                      </div>
                    </div>
                    <input
                      type="number"
                      min={1}
                      step={1}
                      value={item.days}
                      placeholder="e.g. 30"
                      onChange={(e) => handleLineItemChange(index, "days", e.target.value)}
                      className="h-9 w-full rounded-lg border border-gray-200 bg-white px-2.5 text-xs font-bold text-gray-900 outline-none focus:border-[#8B2424] dark:border-slate-800 dark:bg-slate-900 dark:text-white"
                    />
                  </div>

                  {/* Rate: total for the whole duration (not per day) */}
                  <div>
                    <label
                      className="block text-[10px] font-bold text-gray-400 uppercase mb-1"
                      title="Total price for this site for the whole duration — not multiplied by days"
                    >
                      Rate (₹) * <span className="normal-case font-medium">total for duration</span>
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={item.rate}
                      placeholder="e.g. 50000"
                      onChange={(e) => handleLineItemChange(index, "rate", e.target.value)}
                      className="h-9 w-full rounded-lg border border-gray-200 bg-white px-2.5 text-xs font-bold text-gray-900 outline-none focus:border-[#8B2424] dark:border-slate-800 dark:bg-slate-900 dark:text-white"
                    />
                  </div>

                  {/* Discount (%) */}
                  <div>
                    <label className="block text-[10px] font-bold text-gray-400 uppercase mb-1">
                      Discount (%)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={item.discountPercent || 0}
                      onChange={(e) =>
                        handleLineItemChange(
                          index,
                          "discountPercent",
                          Math.min(100, Math.max(0, Number(e.target.value)))
                        )
                      }
                      className="h-9 w-full rounded-lg border border-gray-200 bg-white px-2.5 text-xs font-bold text-gray-900 outline-none focus:border-[#8B2424] dark:border-slate-800 dark:bg-slate-900 dark:text-white"
                    />
                  </div>

                  {/* Tax (% GST) */}
                  <div>
                    <label className="block text-[10px] font-bold text-gray-400 uppercase mb-1">
                      Tax (% GST)
                    </label>
                    <select
                      value={String(item.taxPercent ?? 18)}
                      onChange={(e) => handleLineItemChange(index, "taxPercent", Number(e.target.value))}
                      className="h-9 w-full rounded-lg border border-gray-200 bg-white pl-2.5 pr-8 py-0 text-xs leading-9 font-bold text-gray-900 outline-none focus:border-[#8B2424] dark:border-slate-800 dark:bg-slate-900 dark:text-white"
                    >
                      {GST_RATES.map((rate) => (
                        <option key={rate} value={String(rate)}>
                          {rate === 0 ? "0% (Exempt)" : `${rate}% GST`}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Optional site description */}
                <div className="text-xs">
                  <label className="block text-[10px] font-bold text-gray-400 uppercase mb-1">
                    Site Description <span className="normal-case font-medium">(optional)</span>
                  </label>
                  <textarea
                    rows={2}
                    maxLength={1000}
                    value={item.siteDescription}
                    onChange={(e) => handleLineItemChange(index, "siteDescription", e.target.value)}
                    placeholder="Describe the site, e.g. facing main road, near Vijay Nagar square, front-lit, high traffic visibility"
                    className="w-full resize-y rounded-lg border border-gray-200 bg-white px-2.5 py-2 text-xs text-gray-900 outline-none placeholder:text-gray-400 focus:border-[#8B2424] dark:border-slate-800 dark:bg-slate-900 dark:text-white"
                  />
                </div>

                {/* Optional Calendar Dates (Expandable Drawer) */}
                {item.hasCustomDates && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-2.5 rounded-lg bg-gray-50/70 border border-gray-200/80 dark:bg-slate-950/60 dark:border-slate-800">
                    <div>
                      <label className="block text-[10px] font-bold text-gray-400 uppercase mb-1">
                        Estimated Start Date
                      </label>
                      <input
                        type="date"
                        value={item.startDate || ""}
                        onChange={(e) => handleLineItemChange(index, "startDate", e.target.value)}
                        className="h-8 w-full rounded-md border border-gray-200 px-2 text-xs text-gray-900 outline-none focus:border-[#8B2424] dark:border-slate-800 dark:bg-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-gray-400 uppercase mb-1">
                        Estimated End Date
                      </label>
                      <input
                        type="date"
                        value={item.endDate || ""}
                        onChange={(e) => handleLineItemChange(index, "endDate", e.target.value)}
                        className="h-8 w-full rounded-md border border-gray-200 px-2 text-xs text-gray-900 outline-none focus:border-[#8B2424] dark:border-slate-800 dark:bg-slate-900 dark:text-white"
                      />
                    </div>
                  </div>
                )}

                {/* Compact Financial Indicator */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-1.5 border-t border-gray-100 dark:border-slate-800">
                  <div className="flex flex-wrap items-center gap-2 text-gray-500 text-[11px]">
                    <span>
                      Duration: <strong className="text-gray-800 dark:text-gray-200">{durationLabel(lineComputed.days)}</strong>
                    </span>
                    <span>&bull;</span>
                    <span>
                      Base: <strong className="text-gray-800 dark:text-gray-200">₹{lineComputed.baseAmt.toLocaleString("en-IN")}</strong>
                    </span>
                    {lineComputed.disc > 0 && (
                      <>
                        <span>&bull;</span>
                        <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                          Disc ({item.discountPercent}%): -₹{lineComputed.disc.toLocaleString("en-IN")}
                        </span>
                      </>
                    )}
                    <span>&bull;</span>
                    <span>
                      GST ({item.taxPercent ?? 18}%):{" "}
                      <strong className="text-gray-800 dark:text-gray-200">₹{lineComputed.taxAmt.toLocaleString("en-IN")}</strong>
                    </span>
                  </div>
                  <span className="font-bold text-[#8B2424] dark:text-rose-400 text-xs">
                    Line Total: ₹{lineComputed.taxableAmt.toLocaleString("en-IN")}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {/* Pricing Summary */}
        <div className="flex justify-end pt-3">
          <div className="w-80 space-y-2 rounded-xl bg-gray-50 p-4 border border-gray-200 dark:bg-slate-950 dark:border-slate-800 text-xs">
            <div className="flex justify-between text-gray-600 dark:text-gray-400">
              <span>Gross Total:</span>
              <span className="font-semibold text-gray-900 dark:text-white">
                ₹{grossTotal.toLocaleString("en-IN")}
              </span>
            </div>
            {totalDiscount > 0 && (
              <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                <span>Total Discount:</span>
                <span className="font-semibold">
                  -₹{totalDiscount.toLocaleString("en-IN")}
                </span>
              </div>
            )}
            <div className="flex justify-between text-gray-600 dark:text-gray-400">
              <span>Taxable Subtotal:</span>
              <span className="font-semibold text-gray-900 dark:text-white">
                ₹{subtotal.toLocaleString("en-IN")}
              </span>
            </div>
            <div className="flex justify-between text-gray-600 dark:text-gray-400">
              <span>{gstLabel}:</span>
              <span className="font-semibold text-gray-900 dark:text-white">
                ₹{taxAmount.toLocaleString("en-IN")}
              </span>
            </div>
            <div className="border-t border-gray-200 pt-2 flex justify-between text-sm font-bold text-[#8B2424] dark:text-rose-400">
              <span>Total Quotation:</span>
              <span>₹{total.toLocaleString("en-IN")}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Section 3: Terms & Conditions and Bank Details */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Left: Bank Details Card */}
        <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-4">
          <div className="flex items-center justify-between border-b border-gray-100 pb-3 dark:border-slate-800">
            <div className="flex items-center gap-2 font-bold text-xs uppercase tracking-wider text-gray-800 dark:text-white">
              <CreditCard className="w-4 h-4 text-[#8B2424]" />
              <span>Bank Payment Details</span>
            </div>
            {showBankDetails ? (
              <button
                type="button"
                onClick={() => setShowBankDetails(false)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 hover:text-rose-700 transition cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Remove from Quote</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setShowBankDetails(true)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#8B2424] hover:underline cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>+ Include Bank Details</span>
              </button>
            )}
          </div>

          {showBankDetails ? (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1">
                    Bank Name
                  </label>
                  <input
                    type="text"
                    value={bankName}
                    onChange={(e) => setBankName(e.target.value)}
                    placeholder="e.g. HDFC Bank"
                    className="w-full rounded-xl border border-gray-200 px-3 py-2 text-xs text-gray-900 outline-none focus:border-[#8B2424] dark:border-slate-800 dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1">
                    Beneficiary / Account Name
                  </label>
                  <input
                    type="text"
                    value={accountName}
                    onChange={(e) => setAccountName(e.target.value)}
                    placeholder="Media Octus Pvt Ltd"
                    className="w-full rounded-xl border border-gray-200 px-3 py-2 text-xs text-gray-900 outline-none focus:border-[#8B2424] dark:border-slate-800 dark:bg-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1">
                    Account Number
                  </label>
                  <input
                    type="text"
                    value={accountNumber}
                    onChange={(e) => setAccountNumber(e.target.value)}
                    placeholder="Account Number"
                    className="w-full rounded-xl border border-gray-200 px-3 py-2 text-xs font-mono text-gray-900 outline-none focus:border-[#8B2424] dark:border-slate-800 dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1">
                    IFSC Code
                  </label>
                  <input
                    type="text"
                    value={ifscCode}
                    onChange={(e) => setIfscCode(e.target.value)}
                    placeholder="IFSC Code"
                    className="w-full rounded-xl border border-gray-200 px-3 py-2 text-xs font-mono text-gray-900 outline-none focus:border-[#8B2424] dark:border-slate-800 dark:bg-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1">
                  Branch Location
                </label>
                <input
                  type="text"
                  value={branch}
                  onChange={(e) => setBranch(e.target.value)}
                  placeholder="e.g. Vijay Nagar Branch, Indore"
                  className="w-full rounded-xl border border-gray-200 px-3 py-2 text-xs text-gray-900 outline-none focus:border-[#8B2424] dark:border-slate-800 dark:bg-slate-900 dark:text-white"
                />
              </div>
            </div>
          ) : (
            <div className="py-6 text-center text-xs text-gray-400">
              Bank details hidden from this proposal. Click &quot;+ Include Bank Details&quot; to show them.
            </div>
          )}
        </div>

        {/* Right: Terms & Conditions Card */}
        <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-4">
          <div className="flex items-center justify-between border-b border-gray-100 pb-3 dark:border-slate-800">
            <div className="flex items-center gap-2 font-bold text-xs uppercase tracking-wider text-gray-800 dark:text-white">
              <span>Terms &amp; Conditions</span>
            </div>
            <button
              type="button"
              onClick={handleAddCondition}
              className="inline-flex items-center gap-1 text-xs font-bold text-[#8B2424] hover:underline cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Condition</span>
            </button>
          </div>

          <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
            {termsList.length === 0 ? (
              <div className="py-6 text-center text-xs text-gray-400">
                No terms added. Click &quot;Add Condition&quot; to specify terms.
              </div>
            ) : (
              termsList.map((term, index) => (
                <div key={index} className="flex items-center gap-2">
                  <span className="w-5 text-right text-xs font-semibold text-gray-400 select-none">
                    {index + 1}.
                  </span>
                  <input
                    type="text"
                    value={term}
                    onChange={(e) => handleUpdateCondition(index, e.target.value)}
                    placeholder="Enter condition..."
                    className="flex-1 rounded-xl border border-gray-200 px-3 py-1.5 text-xs text-gray-900 outline-none focus:border-[#8B2424] dark:border-slate-800 dark:bg-slate-900 dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={() => handleRemoveCondition(index)}
                    className="p-1 text-gray-400 hover:text-rose-600 transition cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Section 4: Signatory, Validity & Notes */}
      <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900 space-y-4">
        <h3 className="text-sm font-bold text-gray-900 dark:text-white flex items-center gap-2">
          <span>4. Signatory, Validity &amp; Special Remarks</span>
        </h3>

        {/* Signature */}
        <div className="rounded-xl border border-gray-100 bg-gray-50/60 p-4 dark:border-slate-800 dark:bg-slate-800/40">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <label className="flex items-center gap-2 text-xs font-semibold text-gray-700 dark:text-gray-200 cursor-pointer">
              <input type="checkbox" checked={showSignature} onChange={(e) => setShowSignature(e.target.checked)} />
              Print signature on this quote
            </label>
            {showSignature && (
              <div className="flex items-center gap-2">
                <input
                  ref={signatureInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (!file) return;
                    try {
                      setSignatureError(null);
                      setSignatureImage(await readImageFile(file));
                    } catch (err) {
                      setSignatureError(err instanceof Error ? err.message : "Could not use that file.");
                    }
                  }}
                />
                <button
                  type="button"
                  onClick={() => signatureInputRef.current?.click()}
                  className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-gray-700 hover:border-[#8B2424] hover:text-[#8B2424] dark:border-slate-700 dark:bg-slate-900 dark:text-gray-200"
                >
                  {signatureImage ? "Replace this quote's signature" : "Use a different signature"}
                </button>
                {signatureImage && (
                  <button
                    type="button"
                    onClick={() => setSignatureImage(undefined)}
                    className="text-[11px] font-semibold text-gray-500 hover:text-[#8B2424]"
                  >
                    Use company signature
                  </button>
                )}
              </div>
            )}
          </div>

          {showSignature && (
            <div className="mt-3 flex items-center gap-3">
              <div className="h-14 min-w-[140px] rounded-lg border border-dashed border-gray-300 bg-white px-2 flex items-center justify-center dark:border-slate-700 dark:bg-slate-900">
                {signatureImage || companySignature?.signatureImage ? (
                  <img
                    src={(signatureImage || companySignature?.signatureImage) as string}
                    alt="Signature"
                    className="max-h-12 max-w-[160px] object-contain"
                  />
                ) : (
                  <span className="text-[10px] text-gray-400">No signature uploaded</span>
                )}
              </div>
              <p className="text-[11px] text-gray-500 dark:text-gray-400">
                {signatureImage
                  ? "This quote uses its own signature."
                  : companySignature?.signatureImage
                    ? "Company signature (from Settings → Document signature)."
                    : "No company signature yet — an admin can upload one in Settings → Document signature. The name will still print."}
              </p>
            </div>
          )}
          {signatureError && <p className="mt-2 text-[11px] font-medium text-red-600">{signatureError}</p>}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-1">
              Authorized Signatory Name
            </label>
            <input
              type="text"
              value={signatoryName}
              onChange={(e) => setSignatoryName(e.target.value)}
              disabled={!showSignature}
              placeholder={companySignature?.signatoryName ? `Default: ${companySignature.signatoryName}` : "e.g. Rishabh Jain"}
              className="w-full rounded-xl border border-gray-200 px-3 py-2 text-xs text-gray-900 outline-none focus:border-[#8B2424] dark:border-slate-800 dark:bg-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-1">
              Signatory Designation
            </label>
            <input
              type="text"
              value={signatoryDesignation}
              onChange={(e) => setSignatoryDesignation(e.target.value)}
              disabled={!showSignature}
              placeholder={companySignature?.signatoryDesignation ? `Default: ${companySignature.signatoryDesignation}` : "Authorized Signatory"}
              className="w-full rounded-xl border border-gray-200 px-3 py-2 text-xs text-gray-900 outline-none focus:border-[#8B2424] dark:border-slate-800 dark:bg-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-1">
              Proposal Validity Date
            </label>
            <input
              type="date"
              value={validUntil}
              onChange={(e) => setValidUntil(e.target.value)}
              className="w-full rounded-xl border border-gray-200 px-3 py-2 text-xs text-gray-900 outline-none focus:border-[#8B2424] dark:border-slate-800 dark:bg-slate-900 dark:text-white"
            />
          </div>
        </div>

        <div>
          <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-500 mb-1">
            Internal / Special Remarks
          </label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Any special remarks for client or billing..."
            className="w-full rounded-xl border border-gray-200 px-3 py-2 text-xs text-gray-900 outline-none focus:border-[#8B2424] dark:border-slate-800 dark:bg-slate-900 dark:text-white"
          />
        </div>
      </div>
    </form>
  );
}
