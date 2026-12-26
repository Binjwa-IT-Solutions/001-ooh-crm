/**
 * THE PERMISSION MATRIX — one file, one source of truth.
 *
 * Adding a module?  Add its permission strings to `PERMISSIONS`, then grant them
 * to the roles that need them in `ROLE_PERMISSIONS`. Do not invent ad-hoc role
 * checks inside your controllers — declare the permission on the route instead:
 *
 *   router.get('/', requireAuth, requirePermission('leads.view'), controller.list);
 */

/**
 * Role keys are stored on users, so existing keys never change — only labels do:
 *   manager     → "General Manager"   (same powers as admin in every module)
 *   sales_agent → "Sales Executive"
 *   ops         → "Operations Executive"
 * Department managers (sales_manager / ops_manager / marketing_manager) see themselves +
 * their direct reports
 * (employees whose Reporting Manager is them). Elsewhere they behave like their executives.
 */
export const ROLES = [
  'admin',
  'manager',
  'sales_manager',
  'sales_team_lead',
  'ops_manager',
  'marketing_manager',
  'sales_agent',
  'senior_sales_executive',
  'ops',
  'marketing_executive',
  'finance',
  'hr',
  'employee',
] as const;

export type Role = (typeof ROLES)[number];

/** Human labels for the UI. */
export const ROLE_LABELS: Record<Role, string> = {
  admin: 'Administrator',
  manager: 'General Manager',
  sales_manager: 'Sales Manager',
  sales_team_lead: 'Team Lead',
  ops_manager: 'Operations Manager',
  marketing_manager: 'Marketing Manager',
  sales_agent: 'Sales Executive',
  senior_sales_executive: 'Senior Sales Executive',
  ops: 'Operations Executive',
  marketing_executive: 'Marketing Executive',
  finance: 'Finance',
  hr: 'HR',
  employee: 'Employee',
};

/** Sales side (Sales Executive / Sales Manager) — their ATRs go in the "Sales ATRs" tab. */
export const SALES_ROLES: readonly Role[] = ['sales_agent', 'senior_sales_executive', 'sales_team_lead', 'sales_manager'];
/**
 * Sales roles that lead people: Sales Manager and Team Lead. A Team Lead is a mini Sales
 * Manager who reports to the Sales Manager and sees only their own team; the Sales Manager
 * sees their direct reports plus each Team Lead's team.
 */
export const SALES_LEAD_ROLES: readonly Role[] = ['sales_manager', 'sales_team_lead'];
/** Operations side — their ATRs go in the "Operations ATRs" tab. */
export const OPS_ROLES: readonly Role[] = ['ops', 'ops_manager'];
/** Marketing side: Marketing Executive / Marketing Manager (Marketing Hub). */
export const MARKETING_ROLES: readonly Role[] = ['marketing_executive', 'marketing_manager'];
/**
 * The department a role belongs to — an employee's Department follows their CRM role.
 * `employee` (no department of its own) is not listed: HR picks it by hand.
 */
export const ROLE_DEPARTMENTS: Partial<Record<Role, 'Sales' | 'Operations' | 'Marketing' | 'Finance' | 'HR' | 'Management'>> = {
  admin: 'Management',
  manager: 'Management',
  sales_manager: 'Sales',
  sales_team_lead: 'Sales',
  sales_agent: 'Sales',
  senior_sales_executive: 'Sales',
  ops_manager: 'Operations',
  ops: 'Operations',
  marketing_manager: 'Marketing',
  marketing_executive: 'Marketing',
  finance: 'Finance',
  hr: 'HR',
};

/** Department for this role, or null when it has none (the plain Employee role). */
export function departmentForRole(role: string | null | undefined) {
  return (role && ROLE_DEPARTMENTS[role as Role]) || null;
}

/** Roles with full, admin-level power in every module: Administrator and General Manager. */
export const ADMIN_LIKE_ROLES: readonly Role[] = ['admin', 'manager'];

/** True for the Administrator and the General Manager (same powers everywhere). */
export function isAdminLike(role: string | null | undefined): boolean {
  return !!role && (ADMIN_LIKE_ROLES as readonly string[]).includes(role);
}

/** Department managers: see their own + direct reports' work. */
export const DEPARTMENT_MANAGER_ROLES: readonly Role[] = ['sales_manager', 'sales_team_lead', 'ops_manager', 'marketing_manager'];

/**
 * Every permission the system knows about. Grouped by module so it stays
 * readable as the modules land (Tracks A–H in the developer spec).
 */
export const PERMISSIONS = [
  // Users / auth administration
  'users.view',
  'users.create',
  'users.update',

  // Track A — Leads & CRM
  'leads.view',
  'leads.create',
  'leads.claim',
  'leads.update',
  'leads.assign',
  'leads.log_call',

  // Track B — Proposals & quotations
  'quotations.view',
  'quotations.create',
  'quotations.update',

  // Track C — Inventory, bookings, vendors, POs
  'sites.view',
  'sites.manage',
  // Team performance on the ATR page (ATRs filled / vendors created per person per day)
  'sites.performance',
  'bookings.view',
  'bookings.manage',
  'vendors.view',
  'vendors.manage',
  'purchase_orders.view',
  'purchase_orders.manage',

  // Track D — Campaigns, tasks, escalations
  'campaigns.view',
  'campaigns.manage',
  'tasks.view',
  'tasks.manage',

  // Track E — Proof of display
  'proofs.view',
  'proofs.upload',
  'proofs.approve',
  // Delete proof photos / campaign POW records. Separate from approve so the
  // Operations team can clean up their own uploads without approving proofs.
  'proofs.delete',

  // Track F — Finance
  'finance.view',
  'finance.manage',
  'finance.bank_details',
  'finance.create_payment_in',
  'finance.create_payment_out',
  'finance.view_payments',
  // Create / edit Proforma Invoices only (no Sales Invoices, no converting). Operations Manager.
  'finance.create_proforma',
  'finance.update_payment',
  'finance.delete_payment',
  'finance.reconcile_payment',
  'finance.view_reports',
  'finance.view_leadership_reports',

  // Track G — HR
  'employees.view',
  'employees.manage',
  // Reading your own employee record — everyone has this.
  'employees.self',
  // PAN, Aadhaar, bank details, CTC. Stripped in the service for everyone else.
  'employees.sensitive',
  'attendance.self',
  'attendance.view_team',
  'leave.self',
  'leave.manage',
  'holiday.manage',
  'reports.view',
  'candidates.view',
  'candidates.manage',
  // HR ATR: the HR team's own daily work record (Admin / GM see everyone's).
  'hr_atr.self',
  // Finance ATR: the Finance team's own daily work record (Admin / GM see everyone's).
  'finance_atr.self',

  // Employee Salary & Payroll
  'salary.view',
  'salary.create',
  'salary.update',
  'payroll.view',
  'payroll.create',
  'payroll.process',
  'payroll.payslip',

  // Track H — Audit
  'audit.view',

  // Marketing Hub
  // view: own daily logs and tasks. manage: team logs / tasks, overview, budget, spend, leads.
  'marketing.view',
  'marketing.manage',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

/** Permissions every signed-in user gets, whatever their role. */
const BASE: Permission[] = ['attendance.self', 'leave.self', 'employees.self'];

const SALES_EXECUTIVE: Permission[] = [
  ...BASE,
  'leads.view',
  'leads.create',
  'leads.claim',
  'leads.update',
  'leads.log_call',
  'quotations.view',
  'quotations.create',
  'quotations.update',
  // Sales log their ATRs on leads (Sales ATR page); Operation ATRs are view-only for them
  'sites.view',
  'bookings.view',
  'campaigns.view',
  'tasks.view',
  'proofs.view',
  'finance.view_payments',
  'finance.view_reports',
];

const OPS_EXECUTIVE: Permission[] = [
  ...BASE,
  'sites.view',
  'sites.manage',
  'bookings.view',
  'bookings.manage',
  'vendors.view',
  'vendors.manage',
  // Invoices page (Finance & Analytics) is view-only for the Operations team: Sales /
  // Proforma Invoices (finance.view_payments) and Purchase Orders / Invoices
  // (purchase_orders.view). The Operations "Purchase Orders" page stays hidden in the sidebar.
  'finance.view_payments',
  'purchase_orders.view',
  'campaigns.view',
  'campaigns.manage',
  'tasks.view',
  'tasks.manage',
  'proofs.view',
  'proofs.upload',
  // The Operations team reviews (approves / rejects) and deletes proofs too.
  'proofs.approve',
  'proofs.delete',
];

const MARKETING_EXECUTIVE: Permission[] = [...BASE, 'tasks.view', 'marketing.view'];

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  // Admin and the General Manager get everything. These are the only wildcards in the
  // system; anywhere code needs "admin-level" access, use isAdminLike(role).
  admin: PERMISSIONS,
  manager: PERMISSIONS,

  // Sales Executive
  sales_agent: SALES_EXECUTIVE,

  // Senior Sales Executive: identical to a Sales Executive, only the title differs.
  senior_sales_executive: SALES_EXECUTIVE,

  // Sales Manager: a Sales Executive who also sees their direct reports' Sales ATRs
  // (scoped in leads/sales-atr.service.ts by role, no extra permission needed)
  // and their department's attendance (times / breaks only — no salary or reports).
  sales_manager: [...SALES_EXECUTIVE, 'attendance.view_team'],

  // Team Lead: a mini Sales Manager — same powers, but only for the executives in their own team.
  sales_team_lead: [...SALES_EXECUTIVE, 'attendance.view_team'],

  // Operations Executive
  ops: OPS_EXECUTIVE,

  // Operations Manager: an Operations Executive who also sees their team's ATRs + performance
  // and their department's attendance (times / breaks only).
  // On the Invoices page they can also create Proforma Invoices and Purchase Orders, but not
  // Sales / Purchase Invoices, and they can't convert Proforma → Sales or PO → Purchase Invoice
  // (those need finance.manage; see invoice.controller.ts and purchase-order.routes.ts).
  ops_manager: [
    ...OPS_EXECUTIVE,
    'sites.performance',
    'attendance.view_team',
    'finance.create_proforma',
    'purchase_orders.manage',
  ],

  // Marketing Executive: own daily logs and tasks in the Marketing Hub
  marketing_executive: MARKETING_EXECUTIVE,

  // Marketing Manager: also runs the hub for their direct reports (logs, tasks) and
  // sees the overview, budget, spend and marketing leads
  // Also their department's attendance (times / breaks only).
  marketing_manager: [...MARKETING_EXECUTIVE, 'marketing.manage', 'attendance.view_team'],

  // Finance: only the pages Finance works in — Quotations, My Campaigns, Vendors,
  // the Finance & Analytics pages (revenue, profit, invoices, payments, payroll),
  // plus their own attendance / leave. No Purchase Orders, Employees, Salary
  // Management, Audit or Exceptions (decided 2026-12-09).
  // campaigns.view backs My Campaigns and the invoice / payment campaign pickers;
  // sites.view backs the quotation site picker (the Operation ATR and Operations
  // Campaigns pages are hidden from Finance in the sidebar).
  finance: [
    ...BASE,
    'quotations.view',
    'quotations.create',
    'quotations.update',
    'campaigns.view',
    'vendors.view',
    'sites.view',
    'finance.view',
    'finance.manage',
    // Bank account / IFSC are Finance + Admin only (developer spec, C3).
    'finance.bank_details',
    'finance.create_payment_in',
    'finance.create_payment_out',
    'finance.view_payments',
    'finance.update_payment',
    'finance.delete_payment',
    'finance.reconcile_payment',
    'finance.view_reports',
    'finance.view_leadership_reports',
    'payroll.view',
    'payroll.create',
    'payroll.process',
    'payroll.payslip',
    'finance_atr.self',
  ],

  hr: [
    ...BASE,
    'users.view',
    'users.create',
    'users.update',
    'employees.view',
    'employees.manage',
    'employees.sensitive',
    'attendance.view_team',
    'leave.manage',
    'holiday.manage',
    'reports.view',
    'candidates.view',
    'candidates.manage',
    'hr_atr.self',
    'salary.view',
    'salary.create',
    'salary.update',
    'payroll.view',
    'payroll.create',
    'payroll.process',
    'payroll.payslip',
  ],

  employee: [...BASE, 'tasks.view'],
};

export function permissionsForRole(role: string): readonly Permission[] {
  return ROLE_PERMISSIONS[role as Role] ?? [];
}

export function roleHasPermission(role: string, permission: Permission): boolean {
  return permissionsForRole(role).includes(permission);
}

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}
