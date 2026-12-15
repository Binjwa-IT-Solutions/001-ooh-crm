'use client';

import { useMemo, useRef, useState } from 'react';
import { ExternalLink, FileText, Upload as Paperclip } from 'lucide-react';

import { ApiError, toErrorMessage } from '@/shared/api/errors';
import { openProtectedFile } from '@/shared/api/open-file';
import { INDIAN_STATES, citiesOfState } from '@/shared/india-locations';

import {
  VENDOR_DOCUMENT_TYPES,
  VENDOR_TYPES,
  type PendingVendorFile,
  type Vendor,
  type VendorDocument,
  type VendorDocumentType,
  type VendorFormData,
} from '../types';
import { getEmptyVendorForm, vendorToForm } from '../format';
import {
  CLIENT_FIELD_LABELS,
  FIELD_HINTS,
  FIELD_LABELS,
  validateVendor,
  type PartyFormVariant,
} from '../validation';
import { MultiSearchSelect, SearchSelect } from '@/shared/ui/search-select';

/** What the form hands to the page when saving. */
export interface VendorFormExtras {
  files: PendingVendorFile[];
  removedDocumentIds: string[];
  /** Client ("Create party") form only. */
  address?: ClientAddress;
}

/** A client's addresses: the permanent (GST) one, and where invoices are billed. */
export interface ClientAddress {
  permanentAddress: string;
  /** Ticked: billing address = the permanent (GST) address. */
  billingSameAsPermanent: boolean;
  billingAddress: string;
}

interface Props {
  vendor: Vendor | null;
  saving?: boolean;
  loading?: boolean;
  onClose: () => void;
  /** Throw (e.g. an ApiError) to keep the form open and show the errors. */
  onSubmit: (data: VendorFormData, extras: VendorFormExtras) => Promise<boolean | void>;
  /**
   * "client" turns this into the Finance "Create Party Name" form: same fields,
   * but Client Name / Client Type wording. Default "vendor".
   */
  variant?: PartyFormVariant;
}

const ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx';
const MAX_FILE_MB = 15;
const ACCEPTED_EXT = /\.(pdf|jpe?g|png|webp|docx?|xlsx?)$/i;

/** Best guess at a document's type from its file name; the user can change it. */
function guessType(name: string): VendorDocumentType {
  const n = name.toLowerCase();
  if (n.includes('gst')) return 'GST Certificate';
  if (n.includes('udyam')) return 'UDYAM Registration';
  if (n.includes('msme')) return 'MSME Certificate';
  if (n.includes('pan')) return 'PAN';
  if (n.includes('cheque') || n.includes('bank') || n.includes('passbook')) return 'Bank Proof';
  if (n.includes('licen')) return 'Business License';
  return 'Other';
}

function fileSize(bytes: number): string {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

const fieldId = (key: string) => `vendor-field-${key.replace(/\./g, '-')}`;

export default function VendorForm({
  vendor,
  saving,
  loading,
  onClose,
  onSubmit,
  variant = 'vendor',
}: Props) {
  const isSubmitting = saving ?? loading ?? false;
  const isClient = variant === 'client';
  const labels = isClient ? CLIENT_FIELD_LABELS : FIELD_LABELS;
  const title = isClient ? 'Create Party' : vendor ? 'Edit Vendor' : 'Add Vendor';
  const subtitle = isClient
    ? 'Add a client you bill — it is saved for future invoices'
    : vendor
      ? 'Update vendor information'
      : 'Manage vendor information';
  const submitLabel = isClient ? 'Create Party' : vendor ? 'Update Vendor' : 'Create Vendor';

  const [form, setForm] = useState<VendorFormData>(() =>
    vendor ? vendorToForm(vendor) : getEmptyVendorForm(),
  );
  const [existingDocs, setExistingDocs] = useState<VendorDocument[]>(() => vendor?.documents ?? []);
  const [removedDocumentIds, setRemovedDocumentIds] = useState<string[]>([]);
  const [files, setFiles] = useState<PendingVendorFile[]>([]);
  const [fileNotice, setFileNotice] = useState<string | null>(null);
  const [typingCity, setTypingCity] = useState('');
  const [address, setAddress] = useState<ClientAddress>({
    permanentAddress: '',
    billingSameAsPermanent: true,
    billingAddress: '',
  });

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const topRef = useRef<HTMLDivElement>(null);

  // Re-seed when a different vendor is opened in the same modal instance.
  const [seededFor, setSeededFor] = useState<Vendor | null>(vendor);
  if (seededFor !== vendor) {
    setSeededFor(vendor);
    setForm(vendor ? vendorToForm(vendor) : getEmptyVendorForm());
    setExistingDocs(vendor?.documents ?? []);
    setRemovedDocumentIds([]);
    setFiles([]);
    setErrors({});
    setFormError(null);
  }

  const cityOptions = useMemo(() => citiesOfState(form.state), [form.state]);

  function update<K extends keyof VendorFormData>(key: K, value: VendorFormData[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  /** Clear a field's error as soon as the user edits it. */
  function clearError(key: string) {
    setErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  function setField<K extends keyof VendorFormData>(key: K, value: VendorFormData[K]) {
    update(key, value);
    clearError(key as string);
  }

  function setNested(group: 'primaryContact' | 'bankDetails', key: string, value: string) {
    setForm((prev) => ({ ...prev, [group]: { ...prev[group], [key]: value } }));
    clearError(`${group}.${key}`);
  }

  function showErrors(next: Record<string, string>, message: string) {
    setErrors(next);
    setFormError(message);
    // Bring the first wrong field into view.
    const first = Object.keys(next)[0];
    const el = first ? document.getElementById(fieldId(first)) : null;
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      (el as HTMLInputElement).focus?.({ preventScroll: true });
    } else {
      topRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }

  function addFiles(list: FileList | null) {
    if (!list?.length) return;
    const accepted: PendingVendorFile[] = [];
    const rejected: string[] = [];
    for (const file of Array.from(list)) {
      if (!ACCEPTED_EXT.test(file.name)) rejected.push(`${file.name} (type not allowed)`);
      else if (file.size > MAX_FILE_MB * 1024 * 1024)
        rejected.push(`${file.name} (over ${MAX_FILE_MB} MB)`);
      else if (files.some((f) => f.file.name === file.name && f.file.size === file.size)) continue;
      else accepted.push({ file, type: guessType(file.name) });
    }
    setFiles((prev) => [...prev, ...accepted]);
    setFileNotice(
      rejected.length
        ? `Not added: ${rejected.join(', ')}. Allowed: PDF, JPG, PNG, WEBP, Word, Excel up to ${MAX_FILE_MB} MB.`
        : null,
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    // A city typed but not yet added with Enter still counts.
    let citiesServed = form.citiesServed;
    const typed = typingCity.trim();
    if (typed && !citiesServed.some((c) => c.toLowerCase() === typed.toLowerCase())) {
      citiesServed = [...citiesServed, typed];
    }
    const data: VendorFormData = { ...form, citiesServed, documents: existingDocs };

    const clientErrors = validateVendor(data, variant);
    if (isClient) {
      if (!address.permanentAddress.trim()) {
        clientErrors.permanentAddress =
          "Enter the client's permanent address (as on their GST registration)";
      }
    }
    if (Object.keys(clientErrors).length > 0) {
      showErrors(clientErrors, 'Please correct the highlighted fields.');
      return;
    }

    try {
      const ok = await onSubmit(data, {
        files,
        removedDocumentIds,
        address: isClient
          ? {
              permanentAddress: address.permanentAddress.trim(),
              // Billing is chosen on the invoice ("Same as permanent address" or a new one).
              billingSameAsPermanent: true,
              billingAddress: address.permanentAddress.trim(),
            }
          : undefined,
      });
      if (ok !== false) onClose();
    } catch (err) {
      const fieldErrors: Record<string, string> =
        err instanceof ApiError ? { ...err.fieldErrors() } : {};
      // The party API calls the type field "clientType"; it is the same input here.
      if (fieldErrors.clientType) {
        fieldErrors.vendorType = fieldErrors.clientType;
        delete fieldErrors.clientType;
      }
      // Server paths like "primaryContact.email" match our field keys directly.
      if (Object.keys(fieldErrors).length > 0) {
        showErrors(
          fieldErrors,
          'The server rejected some fields — see the messages below each one.',
        );
      } else {
        setErrors({});
        setFormError(toErrorMessage(err));
        topRef.current?.scrollIntoView({ behavior: 'smooth' });
      }
    }
  }

  const errorList = Object.entries(errors);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-[22px] bg-white shadow-2xl">
        {/* HEADER */}
        <div className="flex shrink-0 items-start justify-between border-b border-[#E8EAF0] px-7 py-5">
          <div>
            <h2 className="text-[22px] font-bold leading-7 text-[#172033]">{title}</h2>
            <p className="mt-1 text-[15px] text-[#667085]">{subtitle}</p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="mt-1 text-[26px] font-bold leading-none text-[#667085] transition hover:text-[#172033]"
          >
            ×
          </button>
        </div>

        {/* FORM */}
        <form onSubmit={handleSubmit} className="min-h-0 flex-1 overflow-y-auto" noValidate>
          <div ref={topRef} />
          {formError && (
            <div
              role="alert"
              className="mx-7 mt-6 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
            >
              <p className="font-semibold">{formError}</p>
              {errorList.length > 0 && (
                <ul className="mt-2 list-disc space-y-1 pl-5">
                  {errorList.map(([key, message]) => (
                    <li key={key}>
                      <button
                        type="button"
                        className="text-left underline-offset-2 hover:underline"
                        onClick={() => document.getElementById(fieldId(key))?.focus()}
                      >
                        <span className="font-semibold">{labels[key] ?? key}:</span> {message}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 gap-x-6 gap-y-5 px-7 py-7 md:grid-cols-2">
            <Input
              field="name"
              label={isClient ? 'Client Name *' : 'Vendor Name *'}
              value={form.name}
              placeholder={isClient ? 'Enter client name' : 'Enter vendor name'}
              error={errors.name}
              onChange={(v) => setField('name', v)}
            />

            <Select
              label={isClient ? 'Client Type *' : 'Vendor Type *'}
              value={form.vendorType}
              options={[...VENDOR_TYPES]}
              placeholder={isClient ? 'Select client type' : 'Select vendor type'}
              error={errors.vendorType}
              onChange={(v) => setField('vendorType', v as VendorFormData['vendorType'])}
            />

            <Select
              label="Registration Status"
              value={form.registrationStatus}
              options={['Registered', 'Unregistered', 'Pending']}
              onChange={(v) =>
                setField('registrationStatus', v as VendorFormData['registrationStatus'])
              }
            />

            {/* STATE — searchable list of all states / UTs */}
            <Labeled
              field="state"
              label="State *"
              error={errors.state}
              hint="Type to search, then pick from the list"
            >
              <SearchSelect
                id={fieldId('state')}
                value={form.state}
                options={INDIAN_STATES}
                placeholder="Search state"
                error={errors.state}
                onChange={(v) => setField('state', v)}
              />
            </Labeled>

            {/* CITY — cities of the chosen state, or type your own */}
            <Labeled
              field="citiesServed"
              label="City"
              error={errors.citiesServed}
              hint={
                form.state
                  ? 'Pick one or more, or type a city not in the list and press Enter'
                  : 'Choose a state first to see its cities (you can still type one)'
              }
            >
              <MultiSearchSelect
                id={fieldId('citiesServed')}
                values={form.citiesServed}
                options={cityOptions}
                placeholder={form.state ? `Search cities in ${form.state}` : 'Type a city'}
                error={errors.citiesServed}
                disabledHint="Choose a state first, or type a city and press Enter"
                onChange={(v) => setField('citiesServed', v)}
                onTypingChange={setTypingCity}
              />
            </Labeled>

            {/* ADDRESSES — client (party) only */}
            {isClient && (
              <div className="space-y-4 md:col-span-2">
                <Labeled
                  field="permanentAddress"
                  label="Permanent Address (as per GST) *"
                  error={errors.permanentAddress}
                  hint="The client's registered address — the invoice can use it as the Billing Address"
                >
                  <textarea
                    id={fieldId('permanentAddress')}
                    rows={2}
                    maxLength={500}
                    value={address.permanentAddress}
                    placeholder="Building, street, area, city, state, PIN"
                    aria-invalid={Boolean(errors.permanentAddress)}
                    onChange={(e) => {
                      setAddress((a) => ({ ...a, permanentAddress: e.target.value }));
                      clearError('permanentAddress');
                    }}
                    className={`w-full resize-y rounded-xl border px-3 py-2.5 text-sm outline-none focus:border-[#8B2424] ${
                      errors.permanentAddress ? 'border-red-500 bg-red-50/40' : 'border-[#D0D5DD]'
                    }`}
                  />
                </Labeled>
              </div>
            )}

            <Input
              field="primaryContact.name"
              label="Person Name *"
              value={form.primaryContact.name}
              placeholder="Enter person name"
              error={errors['primaryContact.name']}
              onChange={(v) => setNested('primaryContact', 'name', v)}
            />

            <Input
              field="primaryContact.email"
              label="Person Email"
              type="email"
              value={form.primaryContact.email}
              placeholder="name@company.com"
              error={errors['primaryContact.email']}
              onChange={(v) => setNested('primaryContact', 'email', v)}
            />

            <Input
              field="primaryContact.phone"
              label="Person Phone"
              inputMode="tel"
              value={form.primaryContact.phone}
              placeholder="9876543210"
              error={errors['primaryContact.phone']}
              onChange={(v) =>
                setNested('primaryContact', 'phone', v.replace(/[^\d+\s-]/g, '').slice(0, 16))
              }
            />

            <Input
              field="panNumber"
              label="PAN Number"
              value={form.panNumber}
              placeholder="ABCDE1234F"
              maxLength={10}
              error={errors.panNumber}
              onChange={(v) => setField('panNumber', v.toUpperCase().replace(/\s/g, ''))}
            />

            {/* MSME REGISTERED */}
            <div>
              <label className="mb-1.5 block text-sm font-semibold text-[#344054]">
                MSME Registered
              </label>
              <label className="flex min-h-[42px] items-center gap-3 rounded-xl border border-[#D0D5DD] px-3 py-2.5 text-sm text-[#344054]">
                <input
                  type="checkbox"
                  checked={form.msmeRegistered}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setField('msmeRegistered', checked);
                    clearError('udyamRegistration');
                    if (!checked) update('msmeNumber', '');
                  }}
                  className="h-4 w-4 accent-[#8B2424]"
                />
                MSME Registered
              </label>
            </div>

            {form.msmeRegistered && (
              <Input
                field="msmeNumber"
                label="MSME Number"
                value={form.msmeNumber}
                placeholder="Old Udyog Aadhaar / MSME number"
                error={errors.msmeNumber}
                onChange={(v) => {
                  setField('msmeNumber', v);
                  clearError('udyamRegistration');
                }}
              />
            )}

            <Input
              field="gstNumber"
              label="GST Number"
              value={form.gstNumber}
              placeholder="23ABCDE1234F1Z5"
              maxLength={15}
              error={errors.gstNumber}
              onChange={(v) => setField('gstNumber', v.toUpperCase().replace(/\s/g, ''))}
            />

            <Input
              field="udyamRegistration"
              label="UDYAM Registration"
              value={form.udyamRegistration}
              placeholder="UDYAM-MP-23-0012345"
              maxLength={19}
              error={errors.udyamRegistration}
              onChange={(v) => setField('udyamRegistration', v.toUpperCase().replace(/\s/g, ''))}
            />

            {/* PAYMENT TERMS */}
            <Labeled
              field="paymentTerms"
              label="Payment Terms"
              error={errors.paymentTerms}
              hint={
                isClient
                  ? 'How many days after our invoice this client pays us'
                  : 'How many days after their invoice we pay this vendor'
              }
            >
              <select
                id={fieldId('paymentTerms')}
                value={form.paymentTerms}
                onChange={(e) => {
                  setField('paymentTerms', e.target.value as VendorFormData['paymentTerms']);
                  if (e.target.value !== 'Manual') update('manualPaymentTerms', '');
                  clearError('manualPaymentTerms');
                }}
                className="w-full rounded-xl border border-[#D0D5DD] bg-white px-3 py-2.5 text-sm outline-none focus:border-[#8B2424]"
              >
                <option value="Net 30">Net 30 — pay within 30 days of invoice</option>
                <option value="Net 45">Net 45 — pay within 45 days of invoice</option>
                <option value="Manual">Manual — type custom terms</option>
              </select>
            </Labeled>

            {form.paymentTerms === 'Manual' && (
              <Input
                field="manualPaymentTerms"
                label="Manual Payment Terms *"
                value={form.manualPaymentTerms || ''}
                placeholder={
                  isClient
                    ? 'e.g. 60 days (sets the invoice due date), or 50% advance, 50% after campaign'
                    : 'e.g. 50% advance, 50% after campaign'
                }
                error={errors.manualPaymentTerms}
                onChange={(v) => {
                  update('manualPaymentTerms', v);
                  clearError('manualPaymentTerms');
                }}
              />
            )}

            <Input
              field="bankDetails.accountHolder"
              label="Account Holder"
              value={form.bankDetails.accountHolder}
              placeholder="Name as per bank"
              error={errors['bankDetails.accountHolder']}
              onChange={(v) => setNested('bankDetails', 'accountHolder', v)}
            />

            <Input
              field="bankDetails.bankName"
              label="Bank Name"
              value={form.bankDetails.bankName}
              placeholder="Enter bank name"
              error={errors['bankDetails.bankName']}
              onChange={(v) => setNested('bankDetails', 'bankName', v)}
            />

            <Input
              field="bankDetails.accountNumber"
              label="Bank Account Number"
              inputMode="numeric"
              value={form.bankDetails.accountNumber}
              placeholder="9–18 digits"
              maxLength={18}
              error={errors['bankDetails.accountNumber']}
              onChange={(v) => setNested('bankDetails', 'accountNumber', v.replace(/\D/g, ''))}
            />

            <Input
              field="bankDetails.ifsc"
              label="IFSC"
              value={form.bankDetails.ifsc}
              placeholder="HDFC0001234"
              maxLength={30}
              error={errors['bankDetails.ifsc']}
              onChange={(v) => setNested('bankDetails', 'ifsc', v.toUpperCase().replace(/\s/g, ''))}
            />

            <Input
              field="bankDetails.branch"
              label="Branch"
              value={form.bankDetails.branch}
              placeholder="Enter branch"
              error={errors['bankDetails.branch']}
              onChange={(v) => setNested('bankDetails', 'branch', v)}
            />

            <Select
              label="Status"
              value={form.status}
              options={['Active', 'Inactive', 'Blacklist']}
              onChange={(v) => setField('status', v as VendorFormData['status'])}
            />

            {/* DOCUMENTS — several files at once */}
            <div className="md:col-span-2">
              <label className="mb-1.5 block text-sm font-semibold text-[#344054]">
                Upload Documents
              </label>

              <label
                htmlFor={fieldId('documents')}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  addFiles(e.dataTransfer.files);
                }}
                className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-[#D0D5DD] bg-[#FAFAFB] px-4 py-5 text-center text-sm text-[#667085] hover:border-[#8B2424]/50"
              >
                <Paperclip className="h-5 w-5 text-[#8B2424]" />
                <span>
                  <span className="font-semibold text-[#8B2424]">Choose files</span> or drag them
                  here — you can select several at once
                </span>
                <span className="text-xs">
                  PDF, JPG, PNG, WEBP, Word or Excel · up to {MAX_FILE_MB} MB each
                </span>
              </label>
              <input
                id={fieldId('documents')}
                type="file"
                multiple
                accept={ACCEPT}
                onChange={(e) => {
                  addFiles(e.target.files);
                  e.currentTarget.value = '';
                }}
                className="sr-only"
              />

              {fileNotice && <p className="mt-2 text-xs text-amber-700">{fileNotice}</p>}
              {errors.documents && <p className="mt-2 text-xs text-red-600">{errors.documents}</p>}

              {(existingDocs.length > 0 || files.length > 0) && (
                <div className="mt-3 space-y-2">
                  {existingDocs.map((doc, index) => (
                    <div
                      key={doc._id ?? `${doc.name}-${index}`}
                      className="flex items-center justify-between gap-3 rounded-xl border border-[#E8EAF0] bg-white p-3"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <FileText className="h-4 w-4 shrink-0 text-[#8B2424]" />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-[#344054]">
                            {doc.name}
                          </p>
                          <p className="text-xs text-[#667085]">{doc.type} · uploaded</p>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-3">
                        {doc.url && (
                          <button
                            type="button"
                            onClick={() => void openProtectedFile(doc.url!)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[#8B2424] hover:underline"
                          >
                            <ExternalLink className="h-3.5 w-3.5" /> View
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setExistingDocs((prev) => prev.filter((_, i) => i !== index));
                            if (doc._id) setRemovedDocumentIds((prev) => [...prev, doc._id!]);
                          }}
                          className="text-sm font-semibold text-red-600 hover:text-red-700"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ))}

                  {files.map((item, index) => (
                    <div
                      key={`${item.file.name}-${item.file.size}-${index}`}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-[#8B2424]/30 bg-[#FDF7F7] p-3"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <FileText className="h-4 w-4 shrink-0 text-[#8B2424]" />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-[#344054]">
                            {item.file.name}
                          </p>
                          <p className="text-xs text-[#667085]">
                            {fileSize(item.file.size)} · uploads when you save
                          </p>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-3">
                        <select
                          aria-label={`Document type for ${item.file.name}`}
                          value={item.type}
                          onChange={(e) =>
                            setFiles((prev) =>
                              prev.map((f, i) =>
                                i === index
                                  ? { ...f, type: e.target.value as VendorDocumentType }
                                  : f,
                              ),
                            )
                          }
                          className="rounded-lg border border-[#D0D5DD] bg-white px-2 py-1.5 text-xs outline-none focus:border-[#8B2424]"
                        >
                          {VENDOR_DOCUMENT_TYPES.map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => setFiles((prev) => prev.filter((_, i) => i !== index))}
                          className="text-sm font-semibold text-red-600 hover:text-red-700"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* FOOTER */}
          <div className="sticky bottom-0 flex shrink-0 justify-end gap-3 border-t border-[#E8EAF0] bg-white px-7 py-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-[12px] border border-[#D0D5DD] bg-white px-5 py-3 text-sm font-semibold text-[#344054] transition hover:bg-[#F9FAFB]"
            >
              Cancel
            </button>

            <button
              type="submit"
              disabled={isSubmitting}
              className="rounded-[12px] bg-[#8B2424] px-5 py-3 text-sm font-bold text-white transition hover:bg-[#A8383B] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting ? (files.length ? 'Saving & uploading...' : 'Saving...') : submitLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/* =========================
   FIELD WRAPPER (label, error, hint)
========================= */

function Labeled({
  field,
  label,
  error,
  hint,
  children,
}: {
  field: string;
  label: string;
  error?: string;
  hint?: string;
  children: React.ReactNode;
}) {
  const shownHint = hint ?? FIELD_HINTS[field];
  return (
    <div>
      <label htmlFor={fieldId(field)} className="mb-1.5 block text-sm font-semibold text-[#344054]">
        {label}
      </label>
      {children}
      {error ? (
        <p className="mt-1 text-xs font-medium text-red-600">{error}</p>
      ) : shownHint ? (
        <p className="mt-1 text-xs text-[#98A2B3]">{shownHint}</p>
      ) : null}
    </div>
  );
}

/* =========================
   INPUT
========================= */

function Input({
  field,
  label,
  value,
  placeholder,
  error,
  type = 'text',
  inputMode,
  maxLength,
  onChange,
}: {
  field: string;
  label: string;
  value: string;
  placeholder: string;
  error?: string;
  type?: string;
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode'];
  maxLength?: number;
  onChange: (value: string) => void;
}) {
  return (
    <Labeled field={field} label={label} error={error}>
      <input
        id={fieldId(field)}
        type={type}
        inputMode={inputMode}
        maxLength={maxLength}
        value={value}
        placeholder={placeholder}
        aria-invalid={Boolean(error)}
        onChange={(e) => onChange(e.target.value)}
        className={`w-full rounded-xl border px-3 py-2.5 text-sm outline-none focus:border-[#8B2424] ${
          error ? 'border-red-500 bg-red-50/40' : 'border-[#D0D5DD]'
        }`}
      />
    </Labeled>
  );
}

/* =========================
   SELECT
========================= */

function Select({
  label,
  value,
  options,
  onChange,
  placeholder,
  error,
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
  /** Shown (and not pickable) while nothing is chosen. */
  placeholder?: string;
  error?: string;
}) {
  return (
    <div>
      <label className="mb-1.5 block text-sm font-semibold text-[#344054]">{label}</label>

      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`w-full rounded-xl border bg-white px-3 py-2.5 text-sm outline-none focus:border-[#8B2424] ${
          error ? 'border-red-400' : 'border-[#D0D5DD]'
        }`}
      >
        {placeholder && (
          <option value="" disabled>
            {placeholder}
          </option>
        )}
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  );
}
