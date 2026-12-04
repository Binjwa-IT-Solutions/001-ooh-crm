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
 *   manager     → "General Manager"   (sees all data)
 *   sales_agent → "Sales Executive"
 *   ops         → "Operations Executive"
 * Department managers (sales_manager / ops_manager) see themselves + their direct reports
 * (employees whose Reporting Manager is them). Elsewhere they behave like their executives.
 */
export const ROLES = [
  'admin',
  'manager',
  'sales_manager',
  'ops_manager',
  'sales_agent',
  'ops',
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
  ops_manager: 'Operations Manager',
  sales_agent: 'Sales Executive',
  ops: 'Operations Executive',
  finance: 'Finance',
  hr: 'HR',
  employee: 'Employee',
};

/** Sales side (Sales Executive / Sales Manager) — their ATRs go in the "Sales ATRs" tab. */
export const SALES_ROLES: readonly Role[] = ['sales_agent', 'sales_manager'];
/** Operations side — their ATRs go in the "Operations ATRs" tab. */
export const OPS_ROLES: readonly Role[] = ['ops', 'ops_manager'];
/** Department managers: see their own + direct reports' work. */
export const DEPARTMENT_MANAGER_ROLES: readonly Role[] = ['sales_manager', 'ops_manager'];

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

  // Track F — Finance
  'finance.view',
  'finance.manage',
  'finance.bank_details',
  'finance.create_payment_in',
  'finance.create_payment_out',
  'finance.view_payments',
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
  'purchase_orders.view',
  'purchase_orders.manage',
  'campaigns.view',
  'campaigns.manage',
  'tasks.view',
  'tasks.manage',
  'proofs.view',
  'proofs.upload',
];

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  // Admin gets everything. Keep this as the only wildcard in the system.
  admin: PERMISSIONS,

  manager: [
    ...BASE,
    'users.view',
    'leads.view',
    'leads.create',
    'leads.update',
    'leads.assign',
    'leads.log_call',
    'quotations.view',
    'quotations.create',
    'quotations.update',
    'sites.view',
    'sites.performance',
    'bookings.view',
    'vendors.view',
    'purchase_orders.view',
    'campaigns.view',
    'campaigns.manage',
    'tasks.view',
    'tasks.manage',
    'proofs.view',
    'proofs.approve',
    'finance.view',
    'finance.view_reports',
    'finance.view_leadership_reports',
    'employees.view',
    'attendance.view_team',
    'leave.manage',
    'reports.view',
    'candidates.view',
    'candidates.manage',
  ],

  // Sales Executive
  sales_agent: SALES_EXECUTIVE,

  // Sales Manager: a Sales Executive who also sees their direct reports' Sales ATRs
  // (scoped in leads/sales-atr.service.ts by role, no extra permission needed)
  sales_manager: SALES_EXECUTIVE,

  // Operations Executive
  ops: OPS_EXECUTIVE,

  // Operations Manager: an Operations Executive who also sees their team's ATRs + performance
  ops_manager: [...OPS_EXECUTIVE, 'sites.performance'],

  finance: [
    ...BASE,
    'quotations.view',
    'quotations.create',
    'quotations.update',
    'purchase_orders.view',
    'purchase_orders.manage',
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
    'employees.view',
    'employees.sensitive',
    'audit.view',
    'salary.view',
    'payroll.view',
    'payroll.create',
    'payroll.process',
    'payroll.payslip',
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
