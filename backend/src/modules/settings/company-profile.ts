import { Router } from 'express';
import mongoose, { Schema, Types } from 'mongoose';
import { z } from 'zod';

import { COMPANY } from '../../config/company.js';
import { auditService } from '../../core/audit/index.js';
import { requireAuth } from '../../core/auth/auth-middleware.js';
import type { RequestContext } from '../../core/context.js';
import { asyncHandler } from '../../core/http/asyncHandler.js';
import type { PdfBrand } from '../../core/pdf/index.js';
import { requirePermission, requireRole } from '../../core/rbac/index.js';

/**
 * COMPANY OFFICES — the address printed on documents.
 *
 *   GET /api/settings/company   any signed-in user (documents need it to render)
 *   PUT /api/settings/company   Admin only — replaces the whole office list
 *
 * Several offices can be stored; the one marked default is printed on
 * quotations, invoices, purchase orders and payslips. Until an admin saves
 * something, the address in config/company.ts is used.
 */

interface IOffice {
  _id: Types.ObjectId;
  label: string;
  /** Multi-line; each line is printed on its own row. */
  address: string;
  isDefault: boolean;
}

/** Company identity printed on documents ("Bill From" on purchase orders). Admin-set. */
export interface CompanyDetails {
  legalName: string;
  email: string;
  phone: string;
  gstin: string;
  pan: string;
  website: string;
}

const EMPTY_DETAILS: CompanyDetails = { legalName: '', email: '', phone: '', gstin: '', pan: '', website: '' };

/** The company's own bank account + UPI QR (printed for clients to pay). Admin-set. */
export interface CompanyBank {
  bankName: string;
  accountHolder: string;
  accountNumber: string;
  ifsc: string;
  branch: string;
  upiId: string;
  /** UPI QR code image as a data URL (PNG/JPEG/WebP), or null. */
  upiQrImage: string | null;
}

const EMPTY_BANK: CompanyBank = {
  bankName: '',
  accountHolder: '',
  accountNumber: '',
  ifsc: '',
  branch: '',
  upiId: '',
  upiQrImage: null,
};

interface ICompanyProfile {
  key: 'default';
  offices: IOffice[];
  details?: Partial<CompanyDetails>;
  bank?: Partial<CompanyBank>;
  bankUpdatedByName?: string;
  bankUpdatedAt?: Date;
  updatedByName?: string;
  updatedAt?: Date;
}

const officeSchema = new Schema<IOffice>({
  label: { type: String, required: true, trim: true },
  address: { type: String, required: true, trim: true },
  isDefault: { type: Boolean, default: false },
});

const schema = new Schema<ICompanyProfile>(
  {
    key: { type: String, enum: ['default'], default: 'default', unique: true },
    offices: { type: [officeSchema], default: [] },
    details: {
      legalName: { type: String, trim: true, default: '' },
      email: { type: String, trim: true, default: '' },
      phone: { type: String, trim: true, default: '' },
      gstin: { type: String, trim: true, uppercase: true, default: '' },
      pan: { type: String, trim: true, uppercase: true, default: '' },
      website: { type: String, trim: true, default: '' },
    },
    bank: {
      bankName: { type: String, trim: true, default: '' },
      accountHolder: { type: String, trim: true, default: '' },
      accountNumber: { type: String, trim: true, default: '' },
      ifsc: { type: String, trim: true, uppercase: true, default: '' },
      branch: { type: String, trim: true, default: '' },
      upiId: { type: String, trim: true, default: '' },
      upiQrImage: { type: String, default: null },
    },
    bankUpdatedByName: { type: String, trim: true },
    bankUpdatedAt: { type: Date },
    updatedByName: { type: String, trim: true },
  },
  { timestamps: true },
);

export const CompanyProfile =
  (mongoose.models.CompanyProfile as mongoose.Model<ICompanyProfile>) ??
  mongoose.model<ICompanyProfile>('CompanyProfile', schema);

export interface OfficeDto {
  id: string;
  label: string;
  address: string;
  addressLines: string[];
  isDefault: boolean;
}

export interface CompanyProfileDto {
  name: string;
  offices: OfficeDto[];
  /** The office printed on documents. */
  defaultOffice: OfficeDto;
  /** false until an admin has saved offices (built-in address in use). */
  configured: boolean;
  /** Email, GSTIN, PAN… set by admin; empty strings until saved. */
  details: CompanyDetails;
  updatedByName: string | null;
  updatedAt: string | null;
}

const toLines = (address: string) =>
  address
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

const BUILT_IN: OfficeDto = {
  id: 'built-in',
  label: 'Head Office',
  address: COMPANY.addressLines.join('\n'),
  addressLines: [...COMPANY.addressLines],
  isDefault: true,
};

async function loadProfileDoc() {
  // Documents must never fail over this setting: no DB connection or a read error → built-in address.
  if (mongoose.connection.readyState !== 1) return null;
  try {
    return await CompanyProfile.findOne({ key: 'default' }).lean();
  } catch (err) {
    console.error('[company-profile] could not read offices, using built-in address', err);
    return null;
  }
}

export async function getCompanyProfile(): Promise<CompanyProfileDto> {
  const doc = await loadProfileDoc();
  const offices: OfficeDto[] = (doc?.offices ?? []).map((o) => ({
    id: String(o._id),
    label: o.label,
    address: o.address,
    addressLines: toLines(o.address),
    isDefault: o.isDefault,
  }));
  const defaultOffice = offices.find((o) => o.isDefault) ?? offices[0] ?? BUILT_IN;
  return {
    name: COMPANY.name,
    offices: offices.length ? offices : [BUILT_IN],
    defaultOffice,
    configured: offices.length > 0,
    details: { ...EMPTY_DETAILS, ...(doc?.details ?? {}) },
    updatedByName: doc?.updatedByName ?? null,
    updatedAt: doc?.updatedAt ? new Date(doc.updatedAt).toISOString() : null,
  };
}

/** Letterhead for server-generated PDFs, using the default office. */
export async function getCompanyBrand(): Promise<PdfBrand> {
  const { defaultOffice, details } = await getCompanyProfile();
  return {
    companyName: COMPANY.name,
    addressLines: defaultOffice.addressLines,
    email: details.email || 'hello@mediaoctus.com',
  };
}

const detailsSchema = z.object({
  legalName: z.string().trim().max(120).default(''),
  email: z.union([z.literal(''), z.string().trim().email('Enter a valid email')]).default(''),
  phone: z.string().trim().max(30).default(''),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .refine((v) => !v || /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(v), 'Enter a valid 15-character GSTIN')
    .default(''),
  pan: z
    .string()
    .trim()
    .toUpperCase()
    .refine((v) => !v || /^[A-Z]{5}[0-9]{4}[A-Z]$/.test(v), 'Enter a valid 10-character PAN')
    .default(''),
  website: z.string().trim().max(120).default(''),
});

/** Admin: company email, GSTIN, PAN… (used as "Bill From" on purchase orders). */
export async function updateCompanyDetails(input: unknown, ctx: RequestContext): Promise<CompanyProfileDto> {
  const details = detailsSchema.parse(input);
  const before = await getCompanyProfile();
  await CompanyProfile.updateOne(
    { key: 'default' },
    { $set: { details, updatedByName: ctx.user.name }, $setOnInsert: { key: 'default' } },
    { upsert: true },
  );
  const after = await getCompanyProfile();

  void auditService.record({
    action: 'update',
    entity: 'CompanyProfile',
    entityId: 'default',
    actorEmail: ctx.user.email,
    changes: (Object.keys(details) as (keyof CompanyDetails)[])
      .filter((k) => before.details[k] !== after.details[k])
      .map((k) => ({ field: `details.${k}`, from: before.details[k], to: after.details[k] })),
  });

  return after;
}

const updateSchema = z.object({
  offices: z
    .array(
      z.object({
        label: z.string().trim().min(2, 'Give each office a name, e.g. "Head Office – Indore"').max(60),
        address: z.string().trim().min(10, 'Enter the full address').max(400),
        isDefault: z.boolean().default(false),
      }),
    )
    .min(1, 'Keep at least one office')
    .max(10, 'Up to 10 offices'),
});

export async function updateCompanyProfile(input: unknown, ctx: RequestContext): Promise<CompanyProfileDto> {
  const { offices } = updateSchema.parse(input);

  // Exactly one default: the first one marked, or the first office.
  const firstDefault = offices.findIndex((o) => o.isDefault);
  const normalized = offices.map((o, i) => ({ ...o, isDefault: i === (firstDefault === -1 ? 0 : firstDefault) }));

  const before = await getCompanyProfile();
  await CompanyProfile.updateOne(
    { key: 'default' },
    { $set: { offices: normalized, updatedByName: ctx.user.name }, $setOnInsert: { key: 'default' } },
    { upsert: true },
  );
  const after = await getCompanyProfile();

  void auditService.record({
    action: 'update',
    entity: 'CompanyProfile',
    entityId: 'default',
    actorEmail: ctx.user.email,
    changes: [
      { field: 'defaultOffice', from: before.defaultOffice.address, to: after.defaultOffice.address },
      { field: 'offices', from: before.offices.length, to: after.offices.length },
    ],
  });

  return after;
}

/* ------------------------------------------------------------------ Bank & UPI QR */

export interface CompanyBankDto extends CompanyBank {
  updatedByName: string | null;
  updatedAt: string | null;
}

/** Company bank account + UPI QR. Read needs finance.bank_details (Finance, Admin, GM). */
export async function getCompanyBank(): Promise<CompanyBankDto> {
  const doc = await loadProfileDoc();
  return {
    ...EMPTY_BANK,
    ...(doc?.bank ?? {}),
    upiQrImage: doc?.bank?.upiQrImage ?? null,
    updatedByName: doc?.bankUpdatedByName ?? null,
    updatedAt: doc?.bankUpdatedAt ? new Date(doc.bankUpdatedAt).toISOString() : null,
  };
}

/**
 * The bank details + UPI QR printed on invoices, proformas and quotations: the
 * admin-set company account, or null when admin hasn't set one (documents then
 * fall back to their own bank details, if any).
 */
export async function getDocumentBank(): Promise<CompanyBank | null> {
  const b = await getCompanyBank();
  if (!b.accountNumber && !b.upiId && !b.upiQrImage) return null;
  return {
    bankName: b.bankName,
    accountHolder: b.accountHolder,
    accountNumber: b.accountNumber,
    ifsc: b.ifsc,
    branch: b.branch,
    upiId: b.upiId,
    upiQrImage: b.upiQrImage,
  };
}

const MAX_QR_BYTES = 300 * 1024;

const qrDataUrl = z
  .string()
  .regex(/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/, 'Upload the QR code as a PNG, JPG or WebP image')
  .refine(
    (v) => Math.floor(((v.length - v.indexOf(',') - 1) * 3) / 4) <= MAX_QR_BYTES,
    'QR image must be 300 KB or smaller',
  );

const bankSchema = z.object({
  bankName: z.string().trim().max(120).default(''),
  accountHolder: z.string().trim().max(120).default(''),
  accountNumber: z
    .string()
    .trim()
    .refine((v) => !v || /^[0-9]{6,20}$/.test(v), 'Account number must be 6–20 digits')
    .default(''),
  ifsc: z
    .string()
    .trim()
    .toUpperCase()
    .refine((v) => !v || /^[A-Z]{4}0[A-Z0-9]{6}$/.test(v), 'Enter a valid 11-character IFSC')
    .default(''),
  branch: z.string().trim().max(120).default(''),
  upiId: z
    .string()
    .trim()
    .refine((v) => !v || /^[A-Za-z0-9._-]{2,256}@[A-Za-z]{2,64}$/.test(v), 'Enter a valid UPI ID, e.g. name@bank')
    .default(''),
  /** null removes the QR; omit to keep it unchanged */
  upiQrImage: qrDataUrl.nullable().optional(),
});

export async function updateCompanyBank(input: unknown, ctx: RequestContext): Promise<CompanyBankDto> {
  const data = bankSchema.parse(input);
  const before = await getCompanyBank();

  const set: Record<string, unknown> = {
    'bank.bankName': data.bankName,
    'bank.accountHolder': data.accountHolder,
    'bank.accountNumber': data.accountNumber,
    'bank.ifsc': data.ifsc,
    'bank.branch': data.branch,
    'bank.upiId': data.upiId,
    bankUpdatedByName: ctx.user.name,
    bankUpdatedAt: new Date(),
  };
  if (data.upiQrImage !== undefined) set['bank.upiQrImage'] = data.upiQrImage;

  await CompanyProfile.updateOne({ key: 'default' }, { $set: set, $setOnInsert: { key: 'default' } }, { upsert: true });
  const after = await getCompanyBank();

  // Account numbers are masked in the audit trail.
  const mask = (v: string) => (v ? `••••${v.slice(-4)}` : '');
  void auditService.record({
    action: 'update',
    entity: 'CompanyProfile',
    entityId: 'default',
    actorEmail: ctx.user.email,
    changes: [
      ...(['bankName', 'accountHolder', 'ifsc', 'branch', 'upiId'] as const)
        .filter((k) => before[k] !== after[k])
        .map((k) => ({ field: `bank.${k}`, from: before[k], to: after[k] })),
      ...(before.accountNumber !== after.accountNumber
        ? [{ field: 'bank.accountNumber', from: mask(before.accountNumber), to: mask(after.accountNumber) }]
        : []),
      ...(before.upiQrImage !== after.upiQrImage
        ? [{ field: 'bank.upiQrImage', from: null, to: after.upiQrImage ? '[QR uploaded]' : '[removed]' }]
        : []),
    ],
  });

  return after;
}

export const companyProfileRoutes = Router();
companyProfileRoutes.use(requireAuth);
companyProfileRoutes.get(
  '/',
  asyncHandler(async (_req, res) => {
    res.json({ company: await getCompanyProfile() });
  }),
);
companyProfileRoutes.put(
  '/',
  requireRole(['admin']),
  asyncHandler(async (req, res) => {
    res.json({ company: await updateCompanyProfile(req.body, req.ctx!) });
  }),
);
companyProfileRoutes.put(
  '/details',
  requireRole(['admin']),
  asyncHandler(async (req, res) => {
    res.json({ company: await updateCompanyDetails(req.body, req.ctx!) });
  }),
);
// What documents print (any signed-in user — quotations / invoices show it to clients anyway).
companyProfileRoutes.get(
  '/document-bank',
  asyncHandler(async (_req, res) => {
    res.json({ bank: await getDocumentBank() });
  }),
);
companyProfileRoutes.get(
  '/bank',
  requirePermission('finance.bank_details'),
  asyncHandler(async (_req, res) => {
    res.json({ bank: await getCompanyBank() });
  }),
);
companyProfileRoutes.put(
  '/bank',
  requireRole(['admin']),
  asyncHandler(async (req, res) => {
    res.json({ bank: await updateCompanyBank(req.body, req.ctx!) });
  }),
);
