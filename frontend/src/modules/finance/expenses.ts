import { api } from '@/shared/api/client';

/**
 * Payments → Expenses: company expenses that aren't vendor payments.
 * Each expense is an itemised bill (item, qty, unit, rate, GST %). Money in paise.
 */

export const EXPENSE_CATEGORIES = [
  { value: 'rent', label: 'Office Rent' },
  { value: 'utilities', label: 'Electricity / Water Bill' },
  { value: 'internet_phone', label: 'Internet & Phone' },
  { value: 'it_equipment', label: 'Computers & Electronics' },
  { value: 'furniture_fixtures', label: 'Furniture & Fixtures' },
  { value: 'office_supplies', label: 'Office Supplies' },
  { value: 'printing_stationery', label: 'Printing & Stationery' },
  { value: 'pantry_housekeeping', label: 'Pantry & Housekeeping' },
  { value: 'travel', label: 'Travel & Conveyance' },
  { value: 'food_refreshments', label: 'Food & Refreshments' },
  { value: 'courier_postage', label: 'Courier & Postage' },
  { value: 'repairs_maintenance', label: 'Repairs & Maintenance' },
  { value: 'software_subscriptions', label: 'Software & Subscriptions' },
  { value: 'marketing', label: 'Marketing & Ads' },
  { value: 'professional_fees', label: 'Professional Fees (CA, Legal)' },
  { value: 'insurance', label: 'Insurance' },
  // Stored key stays 'staff_welfare' so older entries keep their category.
  { value: 'staff_welfare', label: 'Refreshment Expenses' },
  { value: 'bank_charges', label: 'Bank Charges' },
  { value: 'taxes_fees', label: 'Taxes & Govt. Fees' },
  { value: 'other', label: 'Other' },
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number]['value'];
export type ExpenseMethod = 'bank_transfer' | 'upi' | 'cheque' | 'credit_card' | 'cash';

export const EXPENSE_METHODS: Array<{ value: ExpenseMethod; label: string }> = [
  { value: 'bank_transfer', label: 'Bank Transfer (NEFT/RTGS)' },
  { value: 'upi', label: 'UPI / QR Code' },
  { value: 'cheque', label: 'Cheque' },
  { value: 'credit_card', label: 'Credit Card' },
  { value: 'cash', label: 'Cash' },
];

/** GST = intra-state (CGST + SGST); IGST = inter-state. Choices come from INVOICE_TAX_OPTIONS (tax.ts). */
export type ExpenseGstType = 'GST' | 'IGST';
/** Common units: offered as suggestions, but any unit can be typed. */
export const EXPENSE_UNITS = [
  'pcs', 'nos', 'box', 'pack', 'set', 'pair', 'dozen', 'kg', 'g', 'ltr', 'ml', 'can', 'bottle',
  'ream', 'page', 'm', 'sq ft', 'hour', 'day', 'month', 'year', 'trip', 'km', 'service', 'license', 'user',
];

/** Item-name suggestions per category. Anything else can be typed by hand. */
export const EXPENSE_ITEM_SUGGESTIONS: Partial<Record<ExpenseCategory, Array<{ name: string; unit: string; gst?: number }>>> = {
  rent: [
    { name: 'Office rent', unit: 'month' },
    { name: 'Maintenance charges', unit: 'month', gst: 18 },
    { name: 'Parking charges', unit: 'month' },
    { name: 'Security deposit', unit: 'nos' },
  ],
  utilities: [
    { name: 'Electricity bill', unit: 'month' },
    { name: 'Water bill', unit: 'month' },
    { name: 'Generator / DG charges', unit: 'month' },
  ],
  internet_phone: [
    { name: 'Broadband internet', unit: 'month', gst: 18 },
    { name: 'Mobile recharge / postpaid', unit: 'month', gst: 18 },
    { name: 'Landline bill', unit: 'month', gst: 18 },
  ],
  it_equipment: [
    { name: 'Laptop', unit: 'pcs', gst: 18 },
    { name: 'Desktop computer', unit: 'pcs', gst: 18 },
    { name: 'Monitor', unit: 'pcs', gst: 18 },
    { name: 'Keyboard & mouse', unit: 'set', gst: 18 },
    { name: 'Printer', unit: 'pcs', gst: 18 },
    { name: 'Printer cartridge / toner', unit: 'pcs', gst: 18 },
    { name: 'Wi-Fi router', unit: 'pcs', gst: 18 },
    { name: 'UPS / inverter', unit: 'pcs', gst: 18 },
    { name: 'Hard disk / pen drive', unit: 'pcs', gst: 18 },
    { name: 'Mobile phone', unit: 'pcs', gst: 18 },
    { name: 'Projector', unit: 'pcs', gst: 18 },
    { name: 'CCTV camera', unit: 'pcs', gst: 18 },
  ],
  furniture_fixtures: [
    { name: 'Office chair', unit: 'pcs', gst: 18 },
    { name: 'Office desk / table', unit: 'pcs', gst: 18 },
    { name: 'Cupboard / storage', unit: 'pcs', gst: 18 },
    { name: 'Air conditioner', unit: 'pcs', gst: 18 },
    { name: 'Fan', unit: 'pcs', gst: 18 },
    { name: 'Water purifier / dispenser', unit: 'pcs', gst: 18 },
    { name: 'Whiteboard', unit: 'pcs', gst: 18 },
  ],
  office_supplies: [
    { name: 'Extension board', unit: 'pcs', gst: 18 },
    { name: 'Batteries', unit: 'pack', gst: 18 },
    { name: 'Files & folders', unit: 'pcs', gst: 12 },
    { name: 'Stapler & pins', unit: 'set', gst: 18 },
  ],
  printing_stationery: [
    { name: 'A4 paper', unit: 'ream', gst: 12 },
    { name: 'Pens', unit: 'box', gst: 18 },
    { name: 'Notebooks / registers', unit: 'pcs', gst: 12 },
    { name: 'Visiting cards', unit: 'box', gst: 18 },
    { name: 'Letterheads / envelopes', unit: 'pack', gst: 18 },
    { name: 'Printing / photocopy', unit: 'page', gst: 18 },
  ],
  pantry_housekeeping: [
    { name: 'Drinking water can (20L)', unit: 'can' },
    { name: 'Water bottles', unit: 'bottle', gst: 18 },
    { name: 'Tea / coffee', unit: 'pack', gst: 5 },
    { name: 'Sugar / milk', unit: 'kg', gst: 5 },
    { name: 'Biscuits & snacks', unit: 'pack', gst: 18 },
    { name: 'Disposable cups & plates', unit: 'pack', gst: 18 },
    { name: 'Cleaning supplies', unit: 'pcs', gst: 18 },
    { name: 'Tissue / toilet rolls', unit: 'pack', gst: 18 },
    { name: 'Housekeeping staff', unit: 'month', gst: 18 },
  ],
  travel: [
    { name: 'Cab / auto fare', unit: 'trip', gst: 5 },
    { name: 'Fuel', unit: 'ltr' },
    { name: 'Train ticket', unit: 'nos', gst: 5 },
    { name: 'Flight ticket', unit: 'nos', gst: 5 },
    { name: 'Hotel stay', unit: 'day', gst: 12 },
    { name: 'Toll / parking', unit: 'nos' },
  ],
  food_refreshments: [
    { name: 'Team lunch', unit: 'nos', gst: 5 },
    { name: 'Client meeting refreshments', unit: 'nos', gst: 5 },
    { name: 'Snacks', unit: 'pack', gst: 5 },
  ],
  courier_postage: [
    { name: 'Courier charges', unit: 'nos', gst: 18 },
    { name: 'Speed post', unit: 'nos' },
  ],
  repairs_maintenance: [
    { name: 'AC service', unit: 'service', gst: 18 },
    { name: 'Laptop / computer repair', unit: 'service', gst: 18 },
    { name: 'Electrician / plumber', unit: 'service' },
    { name: 'Painting / civil work', unit: 'service', gst: 18 },
  ],
  software_subscriptions: [
    { name: 'Google Workspace', unit: 'user', gst: 18 },
    { name: 'Microsoft 365', unit: 'user', gst: 18 },
    { name: 'Domain / hosting', unit: 'year', gst: 18 },
    { name: 'Antivirus', unit: 'license', gst: 18 },
    { name: 'Design / editing software', unit: 'license', gst: 18 },
  ],
  marketing: [
    { name: 'Social media ads', unit: 'nos', gst: 18 },
    { name: 'Brochures / flyers printing', unit: 'nos', gst: 18 },
    { name: 'Event / exhibition stall', unit: 'nos', gst: 18 },
  ],
  professional_fees: [
    { name: 'CA / accounting fees', unit: 'month', gst: 18 },
    { name: 'Legal fees', unit: 'service', gst: 18 },
    { name: 'Consultant fees', unit: 'service', gst: 18 },
  ],
  insurance: [
    { name: 'Office insurance', unit: 'year', gst: 18 },
    { name: 'Health insurance (staff)', unit: 'year', gst: 18 },
  ],
  staff_welfare: [
    { name: 'Tea / coffee for staff', unit: 'pack', gst: 5 },
    { name: 'Snacks & biscuits', unit: 'pack', gst: 18 },
    { name: 'Staff lunch / dinner', unit: 'nos', gst: 5 },
    { name: 'Sweets / mithai', unit: 'kg', gst: 5 },
    { name: 'Cold drinks / juices', unit: 'bottle', gst: 40 },
    { name: 'Birthday / festival celebration', unit: 'nos', gst: 18 },
    { name: 'Team outing', unit: 'nos', gst: 18 },
  ],
  bank_charges: [
    { name: 'Bank charges', unit: 'nos', gst: 18 },
    { name: 'Cheque book charges', unit: 'nos', gst: 18 },
  ],
  taxes_fees: [
    { name: 'Professional tax', unit: 'nos' },
    { name: 'Trade licence / renewal', unit: 'year' },
    { name: 'ROC / government filing fee', unit: 'nos' },
  ],
};

/** Categories whose purchases usually last for years ("Keep as company asset" is pre-ticked). */
export const ASSET_CATEGORIES: ExpenseCategory[] = ['it_equipment', 'furniture_fixtures'];

export const expenseCategoryLabel = (c: string) => EXPENSE_CATEGORIES.find((x) => x.value === c)?.label || c;

/**
 * What to store for what the user picked or typed in the Category box: the preset
 * key when it matches a preset label (any case), otherwise the typed text itself.
 */
export function expenseCategoryValue(labelOrText: string): string {
  const t = labelOrText.trim();
  return EXPENSE_CATEGORIES.find((x) => x.label.toLowerCase() === t.toLowerCase() || x.value === t)?.value ?? t;
}

/** True for one of the preset categories (false for a typed-in one). */
export const isPresetCategory = (c: string): c is ExpenseCategory => EXPENSE_CATEGORIES.some((x) => x.value === c);

export interface ExpenseItem {
  name: string;
  quantity: number;
  unit: string;
  /** Paise per unit. */
  rate: number;
  gstRate: number;
  gstType: ExpenseGstType;
  taxableAmount: number;
  taxAmount: number;
  total: number;
}

export interface ExpenseBillFile {
  key: string;
  name: string;
  size: number;
  contentType: string;
  url: string;
}

/** What the server accepts as a bill. */
export const BILL_ACCEPT = 'application/pdf,image/jpeg,image/png,image/webp';
export const MAX_BILL_FILES = 5;

export interface Expense {
  id: string;
  title: string;
  /** A preset key (EXPENSE_CATEGORIES) or a category typed in by hand. */
  category: string;
  paidTo: string;
  vendorGstin: string;
  billNumber: string;
  billDate: string | null;
  items: ExpenseItem[];
  ratesIncludeGst: boolean;
  subtotal: number;
  taxAmount: number;
  otherCharges: number;
  discount: number;
  amount: number;
  isAsset: boolean;
  paidAt: string;
  method: ExpenseMethod;
  transactionId: string;
  notes: string;
  recordedByName: string;
  /** Optional scans / photos of the bill. */
  billFiles: ExpenseBillFile[];
  recordedAt: string;
  reconciled: boolean;
  reconciledAt: string | null;
  reconciledByName: string;
}

export interface ExpenseItemInput {
  name: string;
  quantity: number;
  unit: string;
  /** Paise per unit. */
  rate: number;
  gstRate: number;
  gstType: ExpenseGstType;
}

export interface CreateExpenseInput {
  title?: string;
  /** A preset key or typed text. */
  category: string;
  paidTo?: string;
  vendorGstin?: string;
  billNumber?: string;
  billDate?: string;
  items: ExpenseItemInput[];
  ratesIncludeGst: boolean;
  /** Paise. */
  otherCharges: number;
  /** Paise. */
  discount: number;
  isAsset: boolean;
  /** yyyy-mm-dd */
  paidAt: string;
  method: ExpenseMethod;
  transactionId?: string;
  notes?: string;
}

/** Same maths as the server (computeExpenseTotals), for the live preview. Paise in, paise out. */
export function computeExpenseTotals(input: Pick<CreateExpenseInput, 'items' | 'ratesIncludeGst' | 'otherCharges' | 'discount'>) {
  const lines = input.items.map((it) => {
    const gross = Math.round((it.quantity || 0) * (it.rate || 0));
    const g = it.gstRate || 0;
    const taxable = input.ratesIncludeGst ? Math.round((gross * 100) / (100 + g)) : gross;
    const tax = input.ratesIncludeGst ? gross - taxable : Math.round((gross * g) / 100);
    return { taxable, tax, total: taxable + tax };
  });
  const subtotal = lines.reduce((s, l) => s + l.taxable, 0);
  const taxAmount = lines.reduce((s, l) => s + l.tax, 0);
  const amount = subtotal + taxAmount + (input.otherCharges || 0) - (input.discount || 0);
  return { lines, subtotal, taxAmount, amount };
}

export interface ExpenseList {
  expenses: Expense[];
  total: number;
  /** Sum of every matching expense, not only this page (paise). */
  totalAmount: number;
  /** Of every matching expense, how many are reconciled. */
  reconciledCount: number;
  /** Every category in use, on any page. */
  categories: string[];
  page: number;
  pageSize: number;
  totalPages: number;
}

export const expensesApi = {
  list(
    params: {
      page?: number;
      limit?: number;
      search?: string;
      category?: string;
      method?: string;
      reconciled?: boolean;
      /** Payment date range (ISO date-times, both ends included). */
      fromDate?: string;
      toDate?: string;
    } = {},
  ) {
    const qs = new URLSearchParams();
    if (params.page) qs.set('page', String(params.page));
    if (params.limit) qs.set('limit', String(params.limit));
    if (params.search) qs.set('search', params.search);
    if (params.category) qs.set('category', params.category);
    if (params.method) qs.set('method', params.method);
    if (params.reconciled !== undefined) qs.set('reconciled', String(params.reconciled));
    if (params.fromDate) qs.set('fromDate', params.fromDate);
    if (params.toDate) qs.set('toDate', params.toDate);
    const q = qs.toString();
    return api.get<ExpenseList>(`/api/finance/expenses${q ? `?${q}` : ''}`);
  },
  create(data: CreateExpenseInput) {
    return api.post<{ message: string; expense: Expense }>('/api/finance/expenses', data);
  },
  /** Sends the whole bill again; the server works out every total. */
  update(id: string, data: CreateExpenseInput) {
    return api.patch<{ message: string; expense: Expense }>(`/api/finance/expenses/${id}`, data);
  },
  reconcile(id: string) {
    return api.patch<{ message: string; expense: Expense }>(`/api/finance/expenses/${id}/reconcile`, {});
  },
  remove(id: string) {
    return api.delete<{ success: boolean; message: string }>(`/api/finance/expenses/${id}`);
  },
  /** Attach the bill photo / PDF (optional). */
  uploadBill(id: string, files: File[]) {
    const form = new FormData();
    for (const f of files) form.append('files', f);
    return api.post<{ message: string; expense: Expense }>(`/api/finance/expenses/${id}/bill`, form);
  },
  removeBill(id: string, key: string) {
    return api.delete<{ message: string; expense: Expense }>(`/api/finance/expenses/${id}/bill?key=${encodeURIComponent(key)}`);
  },
};
