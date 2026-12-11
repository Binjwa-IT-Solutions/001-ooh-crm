'use client';

import { Field, FieldWrapper } from '@/shared/ui';
import { SearchSelect } from '@/shared/ui/search-select';
import { INDIAN_STATES } from '@/shared/india-locations';
import { VENDOR_TYPES, type VendorFormData } from '@/modules/vendors/types';
import { getEmptyVendorForm } from '@/modules/vendors/format';
import { validateVendor } from '@/modules/vendors/validation';
import type { Lead } from '../types';

/**
 * A lead's business / billing profile: the same fields and checks as Finance
 * "Create Party" (client type, registration, state, PAN, GST, MSME / Udyam,
 * payment terms, bank). Used by Create Lead and Edit Lead, so a lead carries
 * everything an invoice needs.
 */

export interface LeadBusinessProfile {
  clientType: string;
  registrationStatus: '' | 'Registered' | 'Unregistered' | 'Pending';
  state: string;
  gstNumber: string;
  panNumber: string;
  msmeRegistered: boolean;
  msmeNumber: string;
  udyamRegistration: string;
  /** '' = not set. */
  paymentTerms: '' | 'Net 30' | 'Net 45' | 'Manual';
  manualPaymentTerms: string;
  bankDetails: { accountHolder: string; bankName: string; accountNumber: string; ifsc: string; branch: string };
}

export const emptyBusinessProfile = (): LeadBusinessProfile => ({
  clientType: '',
  registrationStatus: '',
  state: '',
  gstNumber: '',
  panNumber: '',
  msmeRegistered: false,
  msmeNumber: '',
  udyamRegistration: '',
  paymentTerms: '',
  manualPaymentTerms: '',
  bankDetails: { accountHolder: '', bankName: '', accountNumber: '', ifsc: '', branch: '' },
});

export function businessProfileFromLead(lead: Partial<Lead> | null | undefined): LeadBusinessProfile {
  const p = emptyBusinessProfile();
  if (!lead) return p;
  const terms = lead.paymentTerms?.trim() || '';
  return {
    clientType: lead.clientType || '',
    registrationStatus: lead.registrationStatus || '',
    state: lead.state || '',
    gstNumber: lead.gstNumber || '',
    panNumber: lead.panNumber || '',
    msmeRegistered: Boolean(lead.msmeRegistered),
    msmeNumber: lead.msmeNumber || '',
    udyamRegistration: lead.udyamRegistration || '',
    paymentTerms: !terms ? '' : terms === 'Net 30' || terms === 'Net 45' ? terms : 'Manual',
    manualPaymentTerms: terms && terms !== 'Net 30' && terms !== 'Net 45' ? terms : '',
    bankDetails: {
      accountHolder: lead.bankDetails?.accountHolder || '',
      bankName: lead.bankDetails?.bankName || '',
      accountNumber: lead.bankDetails?.accountNumber || '',
      ifsc: lead.bankDetails?.ifsc || '',
      branch: lead.bankDetails?.branch || '',
    },
  };
}

const PROFILE_ERROR_KEYS = [
  'panNumber',
  'gstNumber',
  'udyamRegistration',
  'manualPaymentTerms',
  'bankDetails.accountNumber',
  'bankDetails.ifsc',
];

/** Same format rules as Create Party (PAN / GST / Udyam / bank / GST-PAN match), errors keyed by field. */
export function validateBusinessProfile(p: LeadBusinessProfile): Record<string, string> {
  const asParty: VendorFormData = {
    ...getEmptyVendorForm(),
    // Fields a lead checks elsewhere: filled so validateVendor doesn't flag them here.
    name: 'lead',
    vendorType: 'Individual',
    state: p.state || '-',
    primaryContact: { name: 'lead', email: '', phone: '' },
    panNumber: p.panNumber,
    gstNumber: p.gstNumber,
    msmeRegistered: p.msmeRegistered,
    msmeNumber: p.msmeNumber,
    udyamRegistration: p.udyamRegistration,
    paymentTerms: p.paymentTerms === '' ? 'Net 30' : p.paymentTerms,
    manualPaymentTerms: p.manualPaymentTerms,
    bankDetails: { ...p.bankDetails },
  };
  const all = validateVendor(asParty, 'client');
  return Object.fromEntries(Object.entries(all).filter(([k]) => PROFILE_ERROR_KEYS.includes(k)));
}

const code = (v: string) => v.toUpperCase().replace(/\s+/g, '');

/**
 * Request fields. `forUpdate` sends blanks as '' so a cleared field is cleared
 * on the server; on create, blanks are left out.
 */
export function businessProfilePayload(p: LeadBusinessProfile, forUpdate = false) {
  const text = (v: string) => (forUpdate ? v.trim() : v.trim() || undefined);
  const bank = {
    accountHolder: p.bankDetails.accountHolder.trim(),
    bankName: p.bankDetails.bankName.trim(),
    accountNumber: p.bankDetails.accountNumber.trim(),
    ifsc: code(p.bankDetails.ifsc),
    branch: p.bankDetails.branch.trim(),
  };
  const hasBank = Object.values(bank).some(Boolean);
  const terms = p.paymentTerms === 'Manual' ? p.manualPaymentTerms.trim() : p.paymentTerms;
  return {
    clientType: text(p.clientType),
    registrationStatus: p.registrationStatus || undefined,
    state: text(p.state),
    gstNumber: text(code(p.gstNumber)),
    panNumber: text(code(p.panNumber)),
    msmeRegistered: p.msmeRegistered,
    msmeNumber: p.msmeRegistered ? text(p.msmeNumber) : forUpdate ? '' : undefined,
    udyamRegistration: text(code(p.udyamRegistration)),
    paymentTerms: text(terms),
    bankDetails: hasBank || forUpdate ? bank : undefined,
  };
}

const selectCls =
  'h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 outline-none focus:border-primary dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100';

export function LeadBusinessFields({
  value,
  onChange,
  errors = {},
}: {
  value: LeadBusinessProfile;
  onChange: (next: LeadBusinessProfile) => void;
  errors?: Record<string, string>;
}) {
  const set = <K extends keyof LeadBusinessProfile>(key: K, v: LeadBusinessProfile[K]) => onChange({ ...value, [key]: v });
  const setBank = (key: keyof LeadBusinessProfile['bankDetails'], v: string) =>
    onChange({ ...value, bankDetails: { ...value.bankDetails, [key]: v } });

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <FieldWrapper label="Client Type">
          <select value={value.clientType} onChange={(e) => set('clientType', e.target.value)} className={selectCls}>
            <option value="">Select client type</option>
            {VENDOR_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </FieldWrapper>

        <FieldWrapper label="Registration Status">
          <select
            value={value.registrationStatus}
            onChange={(e) => set('registrationStatus', e.target.value as LeadBusinessProfile['registrationStatus'])}
            className={selectCls}
          >
            <option value="">Not known yet</option>
            <option value="Registered">Registered</option>
            <option value="Unregistered">Unregistered</option>
            <option value="Pending">Pending</option>
          </select>
        </FieldWrapper>

        <FieldWrapper label="State" hint="Type to search, then pick from the list">
          <SearchSelect
            value={value.state}
            options={INDIAN_STATES}
            placeholder="Search state"
            onChange={(v) => set('state', v)}
          />
        </FieldWrapper>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Field
          label="PAN Number"
          placeholder="ABCDE1234F"
          maxLength={10}
          value={value.panNumber}
          onChange={(e) => set('panNumber', code(e.target.value))}
          error={errors.panNumber}
        />
        <Field
          label="GST Number"
          placeholder="23ABCDE1234F1Z5"
          maxLength={15}
          value={value.gstNumber}
          onChange={(e) => set('gstNumber', code(e.target.value))}
          error={errors.gstNumber}
          hint="Characters 3–12 must be the PAN"
        />
        <Field
          label="UDYAM Registration"
          placeholder="UDYAM-MP-23-0012345"
          maxLength={19}
          value={value.udyamRegistration}
          onChange={(e) => set('udyamRegistration', code(e.target.value))}
          error={errors.udyamRegistration}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <FieldWrapper label="MSME Registered">
          <label className="flex h-11 items-center gap-3 rounded-lg border border-slate-300 px-3 text-sm text-slate-700 dark:border-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={value.msmeRegistered}
              onChange={(e) =>
                onChange({ ...value, msmeRegistered: e.target.checked, msmeNumber: e.target.checked ? value.msmeNumber : '' })
              }
              className="h-4 w-4 accent-[#8B2424]"
            />
            MSME Registered
          </label>
        </FieldWrapper>
        {value.msmeRegistered && (
          <Field
            label="MSME Number"
            placeholder="Old Udyog Aadhaar / MSME number"
            value={value.msmeNumber}
            onChange={(e) => set('msmeNumber', e.target.value)}
          />
        )}
        <FieldWrapper label="Payment Terms" hint="How many days after our invoice this client pays us">
          <select
            value={value.paymentTerms}
            onChange={(e) => {
              const v = e.target.value as LeadBusinessProfile['paymentTerms'];
              onChange({ ...value, paymentTerms: v, manualPaymentTerms: v === 'Manual' ? value.manualPaymentTerms : '' });
            }}
            className={selectCls}
          >
            <option value="">Not decided yet</option>
            <option value="Net 30">Net 30 — pays within 30 days of invoice</option>
            <option value="Net 45">Net 45 — pays within 45 days of invoice</option>
            <option value="Manual">Manual — type custom terms</option>
          </select>
        </FieldWrapper>
        {value.paymentTerms === 'Manual' && (
          <Field
            label="Manual Payment Terms *"
            placeholder="e.g. 50% advance, 50% after campaign"
            value={value.manualPaymentTerms}
            onChange={(e) => set('manualPaymentTerms', e.target.value)}
            error={errors.manualPaymentTerms}
          />
        )}
      </div>

      <div>
        <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">Client Bank Details (optional)</p>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <Field
            label="Account Holder"
            placeholder="Name as per bank"
            value={value.bankDetails.accountHolder}
            onChange={(e) => setBank('accountHolder', e.target.value)}
          />
          <Field
            label="Bank Name"
            placeholder="Enter bank name"
            value={value.bankDetails.bankName}
            onChange={(e) => setBank('bankName', e.target.value)}
          />
          <Field
            label="Bank Account Number"
            placeholder="9–18 digits"
            inputMode="numeric"
            maxLength={18}
            value={value.bankDetails.accountNumber}
            onChange={(e) => setBank('accountNumber', e.target.value.replace(/\D/g, ''))}
            error={errors['bankDetails.accountNumber']}
          />
          <Field
            label="IFSC"
            placeholder="HDFC0001234"
            maxLength={30}
            value={value.bankDetails.ifsc}
            onChange={(e) => setBank('ifsc', code(e.target.value))}
            error={errors['bankDetails.ifsc']}
          />
          <Field
            label="Branch"
            placeholder="Enter branch"
            value={value.bankDetails.branch}
            onChange={(e) => setBank('branch', e.target.value)}
          />
        </div>
      </div>
    </div>
  );
}
