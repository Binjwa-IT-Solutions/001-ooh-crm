import type { VendorFormData } from './types';

/**
 * Same rules and wording as the server (vendor.validator.ts), so mistakes are
 * caught before saving. Keys match the server's error paths, so server errors
 * land on the same fields.
 */

export const FIELD_LABELS: Record<string, string> = {
  name: 'Vendor Name',
  vendorType: 'Vendor Type',
  state: 'State',
  citiesServed: 'City',
  'primaryContact.name': 'Person Name',
  'primaryContact.email': 'Person Email',
  'primaryContact.phone': 'Person Phone',
  panNumber: 'PAN Number',
  gstNumber: 'GST Number',
  msmeNumber: 'MSME Number',
  udyamRegistration: 'UDYAM Registration',
  paymentTerms: 'Payment Terms',
  manualPaymentTerms: 'Manual Payment Terms',
  'bankDetails.accountHolder': 'Account Holder',
  'bankDetails.bankName': 'Bank Name',
  'bankDetails.accountNumber': 'Bank Account Number',
  'bankDetails.ifsc': 'IFSC',
  'bankDetails.branch': 'Branch',
  documents: 'Upload Document',
};

/** Example of a correct value, shown under the field. */
export const FIELD_HINTS: Record<string, string> = {
  panNumber: '10 characters, e.g. ABCDE1234F',
  gstNumber: '15 characters, e.g. 23ABCDE1234F1Z5 (state code + PAN + 3 characters)',
  udyamRegistration: 'e.g. UDYAM-MP-23-0012345',
  'bankDetails.ifsc': 'e.g. HDFC0001234',
  'primaryContact.phone': '10-digit mobile, e.g. 9876543210',
};

const GST = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const PAN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const UDYAM = /^UDYAM-[A-Z]{2}-[0-9]{2}-[0-9]{7}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const code = (v: string) => v.trim().toUpperCase().replace(/\s+/g, '');

function phoneDigits(v: string): string {
  return v
    .replace(/[\s\-()]/g, '')
    .replace(/^\+?91(?=\d{10}$)/, '')
    .replace(/^0(?=\d{10}$)/, '');
}

/**
 * The same form is used for vendors and for Finance "parties" (clients).
 * Only the wording of a few fields differs.
 */
export type PartyFormVariant = 'vendor' | 'client';

/** Field labels for the client ("Create party") form. */
export const CLIENT_FIELD_LABELS: Record<string, string> = {
  ...FIELD_LABELS,
  name: 'Client Name',
  vendorType: 'Client Type',
  clientType: 'Client Type',
  permanentAddress: 'Permanent Address',
  billingAddress: 'Billing Address',
};

export function validateVendor(form: VendorFormData, variant: PartyFormVariant = 'vendor'): Record<string, string> {
  const e: Record<string, string> = {};
  const who = variant === 'client' ? 'client' : 'vendor';

  if (!form.name.trim()) e.name = `${who === 'client' ? 'Client' : 'Vendor'} name is required`;
  if (!form.vendorType) e.vendorType = `Pick a ${who} type`;
  if (!form.state.trim()) e.state = `Select the ${who}'s state`;
  if (!form.primaryContact.name.trim()) e['primaryContact.name'] = 'Person name is required';

  const email = form.primaryContact.email.trim();
  if (email && !EMAIL.test(email)) e['primaryContact.email'] = 'Enter a valid email, e.g. name@company.com';

  const phone = form.primaryContact.phone.trim();
  if (phone && !/^[0-9]{10}$/.test(phoneDigits(phone))) {
    e['primaryContact.phone'] = `Enter a 10-digit mobile number — you entered ${phone.replace(/\D/g, '').length} digits`;
  }

  const pan = code(form.panNumber);
  if (pan && !PAN.test(pan)) {
    e.panNumber = `PAN must be 10 characters like ABCDE1234F (5 letters, 4 digits, 1 letter) — you entered ${pan.length}`;
  }

  const gst = code(form.gstNumber);
  if (gst && !GST.test(gst)) {
    e.gstNumber =
      gst.length !== 15
        ? `GST number must be 15 characters — you entered ${gst.length}. Format: 2-digit state code + PAN + 3 characters, e.g. 23ABCDE1234F1Z5`
        : 'GST number format is wrong. It should look like 23ABCDE1234F1Z5 (2 digits, PAN, a digit/letter, Z, a digit/letter)';
  } else if (gst && pan && PAN.test(pan) && gst.slice(2, 12) !== pan) {
    e.gstNumber = `GST number does not match the PAN — characters 3 to 12 of the GSTIN should be ${pan}`;
  }

  const udyam = code(form.udyamRegistration);
  if (udyam && !UDYAM.test(udyam)) e.udyamRegistration = 'Udyam number must look like UDYAM-MP-23-0012345';
  if (form.msmeRegistered && !form.msmeNumber.trim() && !udyam) {
    e.udyamRegistration = 'MSME Registered is ticked — enter the Udyam (or MSME) number, or untick it';
  }

  if (form.paymentTerms === 'Manual' && !form.manualPaymentTerms?.trim()) {
    e.manualPaymentTerms = 'Type the payment terms, e.g. "50% advance, 50% after campaign"';
  }

  const account = form.bankDetails.accountNumber.trim();
  if (account && !/^[0-9]{9,18}$/.test(account)) {
    e['bankDetails.accountNumber'] = 'Account number must be 9–18 digits, numbers only';
  }

  // IFSC: no fixed format (bank codes vary in length), only a sanity limit
  if (code(form.bankDetails.ifsc).length > 30) {
    e['bankDetails.ifsc'] = 'IFSC is too long — keep it under 30 characters';
  }

  return e;
}

/** The request body: codes cleaned up, "Manual" replaced by the typed terms, form-only fields dropped. */
export function toVendorPayload(form: VendorFormData) {
  const { city: _city, manualPaymentTerms, documents: _documents, ...rest } = form;
  void _city;
  void _documents;
  return {
    ...rest,
    name: form.name.trim(),
    state: form.state.trim(),
    gstNumber: code(form.gstNumber),
    panNumber: code(form.panNumber),
    udyamRegistration: code(form.udyamRegistration),
    msmeNumber: form.msmeRegistered ? form.msmeNumber.trim() : '',
    paymentTerms: form.paymentTerms === 'Manual' ? (manualPaymentTerms ?? '').trim() : form.paymentTerms,
    primaryContact: {
      name: form.primaryContact.name.trim(),
      email: form.primaryContact.email.trim(),
      phone: form.primaryContact.phone.trim(),
    },
    bankDetails: {
      ...form.bankDetails,
      accountNumber: form.bankDetails.accountNumber.trim(),
      ifsc: code(form.bankDetails.ifsc),
    },
  };
}
