import type { DocumentBank } from './company-profile';

/** Any document's own bank fields, in their various spellings. */
export interface OwnBankDetails {
  bankName?: string;
  accountHolderName?: string;
  accountName?: string;
  accountNumber?: string;
  ifsc?: string;
  ifscCode?: string;
  branch?: string;
  upiId?: string;
}

/**
 * The bank to print: the admin-set company bank (Settings → Company settings) when
 * there is one, otherwise the document's own bank details. null = nothing to print.
 */
export function resolveDocumentBank(
  companyBank: DocumentBank | null | undefined,
  own?: OwnBankDetails | null,
): DocumentBank | null {
  if (companyBank) return companyBank;
  if (!own?.accountNumber?.trim()) return null;
  return {
    bankName: own.bankName || '',
    accountHolder: own.accountHolderName || own.accountName || '',
    accountNumber: own.accountNumber || '',
    ifsc: own.ifsc || own.ifscCode || '',
    branch: own.branch || '',
    upiId: own.upiId || '',
    upiQrImage: null,
  };
}

/**
 * "Bank details for NEFT / RTGS / UPI" box with the UPI QR on its right — the same
 * block on invoices, proformas and quotations (screen and print).
 */
export function DocumentBankBlock({
  bank,
  title = 'Bank Details for NEFT / RTGS / IMPS / UPI',
  className = '',
}: {
  bank: DocumentBank | null;
  title?: string;
  className?: string;
}) {
  if (!bank) return null;
  const rows: Array<[string, string, boolean]> = (
    [
      ['Bank Name', bank.bankName, false],
      ['A/C Holder', bank.accountHolder, false],
      ['Account No', bank.accountNumber, true],
      ['IFSC Code', bank.ifsc, true],
      ['Branch', bank.branch, false],
      ['UPI ID', bank.upiId, true],
    ] as Array<[string, string, boolean]>
  ).filter(([, v]) => v?.trim());
  if (!rows.length && !bank.upiQrImage) return null;

  return (
    <div
      className={`rounded-lg border border-slate-200/80 bg-slate-50 p-3.5 break-inside-avoid print:bg-white ${className}`}
    >
      <h4 className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-900">{title}</h4>
      <div className="flex items-start justify-between gap-4">
        {rows.length > 0 && (
          <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[11px]">
            {rows.map(([label, value, mono]) => (
              <div key={label} className="contents">
                <span className="text-slate-500">{label}:</span>
                <span className={`text-slate-800 ${mono ? 'font-mono font-semibold' : 'font-semibold'}`}>{value}</span>
              </div>
            ))}
          </div>
        )}
        {bank.upiQrImage && (
          <div className="shrink-0 text-center">
            <img
              src={bank.upiQrImage}
              alt="UPI QR code"
              className="h-24 w-24 rounded border border-slate-200 bg-white object-contain p-1"
            />
            <p className="mt-0.5 text-[9px] font-semibold text-slate-500">Scan to pay (UPI)</p>
          </div>
        )}
      </div>
    </div>
  );
}
