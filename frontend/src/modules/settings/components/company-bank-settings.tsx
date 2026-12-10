'use client';

import { useEffect, useRef, useState } from 'react';
import { Landmark, QrCode, Trash2, Upload } from 'lucide-react';

import { toErrorMessage } from '@/shared/api/errors';
import { companyBankApi, type CompanyBank } from '@/shared/company-profile';
import { readImageFile } from '@/shared/document-signature';
import { Alert, Button, Card, Spinner } from '@/shared/ui';

type BankForm = Omit<CompanyBank, 'updatedByName' | 'updatedAt'>;

const EMPTY: BankForm = {
  bankName: '',
  accountHolder: '',
  accountNumber: '',
  ifsc: '',
  branch: '',
  upiId: '',
  upiQrImage: null,
};

const FIELDS: Array<{
  key: Exclude<keyof BankForm, 'upiQrImage'>;
  label: string;
  placeholder: string;
  mono?: boolean;
  upper?: boolean;
  digits?: boolean;
  wide?: boolean;
}> = [
  { key: 'bankName', label: 'Bank name', placeholder: 'e.g. HDFC Bank' },
  { key: 'accountHolder', label: 'Account holder name', placeholder: 'e.g. Media Octus Pvt. Ltd.' },
  { key: 'accountNumber', label: 'Account number', placeholder: 'e.g. 50200012345678', mono: true, digits: true },
  { key: 'ifsc', label: 'IFSC code', placeholder: 'e.g. HDFC0001234', mono: true, upper: true },
  { key: 'branch', label: 'Branch', placeholder: 'e.g. Vijay Nagar, Indore' },
  { key: 'upiId', label: 'UPI ID', placeholder: 'e.g. mediaoctus@hdfcbank', mono: true },
];

const pick = (b: CompanyBank): BankForm => ({
  bankName: b.bankName ?? '',
  accountHolder: b.accountHolder ?? '',
  accountNumber: b.accountNumber ?? '',
  ifsc: b.ifsc ?? '',
  branch: b.branch ?? '',
  upiId: b.upiId ?? '',
  upiQrImage: b.upiQrImage ?? null,
});

/**
 * Company settings → Bank details & UPI QR code (Admin only).
 * The company's own account and the UPI QR clients scan to pay.
 */
export function CompanyBankSettings() {
  const [saved, setSaved] = useState<CompanyBank | null>(null);
  const [form, setForm] = useState<BankForm>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = (b: CompanyBank) => {
    setSaved(b);
    setForm(pick(b));
  };

  useEffect(() => {
    companyBankApi
      .get()
      .then(load)
      .catch((err) => setError(toErrorMessage(err)));
  }, []);

  if (!saved && !error) {
    return (
      <div className="flex justify-center py-10">
        <Spinner />
      </div>
    );
  }

  const dirty = JSON.stringify(saved ? pick(saved) : EMPTY) !== JSON.stringify(form);

  const save = async () => {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      load(
        await companyBankApi.update({
          ...form,
          bankName: form.bankName.trim(),
          accountHolder: form.accountHolder.trim(),
          accountNumber: form.accountNumber.trim(),
          ifsc: form.ifsc.trim(),
          branch: form.branch.trim(),
          upiId: form.upiId.trim(),
        }),
      );
      setNotice('Bank details and UPI QR saved.');
    } catch (err) {
      setError(toErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section id="bank" className="space-y-4 scroll-mt-24">
      <div>
        <h2 className="text-lg font-semibold text-slate-800">Bank details &amp; UPI QR code</h2>
        <p className="text-sm text-slate-500">
          The company&apos;s own bank account and the UPI QR code clients scan to pay. Only admins can change this;
          Finance can see it.
        </p>
      </div>

      {error && <Alert tone="error">{error}</Alert>}
      {notice && <Alert tone="success">{notice}</Alert>}

      <div className="grid gap-6 lg:grid-cols-5">
        {/* Bank account */}
        <Card className="p-5 lg:col-span-3">
          <div className="flex items-start gap-4">
            <div className="w-10 h-10 rounded-xl bg-[#F8E6E6] text-[#6E1D1D] flex items-center justify-center shrink-0">
              <Landmark className="h-5 w-5" />
            </div>
            <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-3">
              {FIELDS.map((f) => (
                <label key={f.key} className="block">
                  <span className="block text-xs font-semibold text-slate-600 mb-1">{f.label}</span>
                  <input
                    value={form[f.key]}
                    inputMode={f.digits ? 'numeric' : undefined}
                    onChange={(e) => {
                      let v = e.target.value;
                      if (f.upper) v = v.toUpperCase();
                      if (f.digits) v = v.replace(/\D/g, '');
                      setForm((prev) => ({ ...prev, [f.key]: v }));
                    }}
                    placeholder={f.placeholder}
                    className={`w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-800 ${
                      f.mono ? 'font-mono' : ''
                    }`}
                  />
                </label>
              ))}
            </div>
          </div>
        </Card>

        {/* UPI QR */}
        <Card className="p-5 lg:col-span-2">
          <div className="flex items-center gap-2 mb-1">
            <QrCode className="h-4 w-4 text-[#8B2424]" />
            <p className="text-sm font-semibold text-slate-700">UPI QR code</p>
          </div>
          <p className="text-xs text-slate-500 mb-3">
            Download the QR from your bank / UPI app and upload it here (PNG, JPG or WebP, up to 300 KB).
          </p>
          <div className="flex items-center gap-4">
            <div className="h-40 w-40 rounded-xl border border-dashed border-slate-300 bg-white flex items-center justify-center overflow-hidden">
              {form.upiQrImage ? (
                <img src={form.upiQrImage} alt="UPI QR code" className="max-h-full max-w-full object-contain" />
              ) : (
                <span className="text-xs text-slate-400 text-center px-2">No QR uploaded</span>
              )}
            </div>
            <div className="flex flex-col gap-2">
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  try {
                    setError(null);
                    const dataUrl = await readImageFile(file);
                    setForm((prev) => ({ ...prev, upiQrImage: dataUrl }));
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'Could not use that file.');
                  }
                }}
              />
              <Button variant="secondary" className="!h-9 !text-xs" onClick={() => fileRef.current?.click()}>
                <Upload className="h-3.5 w-3.5 mr-1.5" />
                {form.upiQrImage ? 'Replace' : 'Upload QR'}
              </Button>
              {form.upiQrImage && (
                <Button
                  variant="ghost"
                  className="!h-9 !text-xs text-red-600 hover:bg-red-50"
                  onClick={() => setForm((prev) => ({ ...prev, upiQrImage: null }))}
                >
                  <Trash2 className="h-3.5 w-3.5 mr-1.5" />
                  Remove
                </Button>
              )}
            </div>
          </div>
          {form.upiId && <p className="mt-3 text-xs text-slate-500 font-mono">UPI: {form.upiId}</p>}
        </Card>
      </div>

      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-slate-400">
          {saved?.updatedAt
            ? `Last changed ${new Date(saved.updatedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}${
                saved.updatedByName ? ` by ${saved.updatedByName}` : ''
              }`
            : 'Not saved yet'}
        </p>
        <Button onClick={save} isLoading={saving} disabled={!dirty}>
          Save bank details
        </Button>
      </div>
    </section>
  );
}
