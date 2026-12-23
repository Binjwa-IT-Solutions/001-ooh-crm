/**
 * Role keys match the backend and never change (they're stored on users); only labels do.
 * manager = General Manager, sales_agent = Sales Executive, ops = Operations Executive.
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

export const USER_ASSIGNABLE_ROLES = [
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
export type AssignableRole = (typeof USER_ASSIGNABLE_ROLES)[number];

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

/** Sales side: Sales Executive + Sales Manager. */
export const SALES_ROLES: readonly string[] = ['sales_agent', 'senior_sales_executive', 'sales_team_lead', 'sales_manager'];
/** Sales roles that lead people (Sales Manager + Team Lead). */
export const SALES_LEAD_ROLES: readonly string[] = ['sales_team_lead', 'sales_manager'];
/** Operations side: Operations Executive + Operations Manager. */
export const OPS_ROLES: readonly string[] = ['ops', 'ops_manager'];
/** Marketing side: Marketing Executive + Marketing Manager. */
export const MARKETING_ROLES: readonly string[] = ['marketing_executive', 'marketing_manager'];

/**
 * An employee's Department follows their CRM role (same table as the backend).
 * The plain Employee role has none; the department is never picked by hand.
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

export function departmentForRole(role: string | null | undefined) {
  return (role && ROLE_DEPARTMENTS[role as Role]) || null;
}

export const USER_STATUSES = ['Active', 'Inactive'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  status: UserStatus;
  mfaEnabled: boolean;
  permissions: readonly string[];
  lastLoginAt: string | null;
  createdAt?: string;
  updatedAt?: string;
  reportingManager?: { id: string; fullName: string; designation: string } | null;
  reportingManagerId?: string | null;
  /** Their employee record. That profile is where name, email, status and role are edited. */
  employeeId?: string | null;
}

/** Where to manage this person: their employee profile, or the security page if they have none. */
export function profileHref(user: Pick<User, 'id' | 'employeeId'>): string {
  return user.employeeId ? `/employees/${user.employeeId}` : `/users/${user.id}`;
}

export interface UserFormValues {
  name: string;
  email: string;
  password: string;
  confirmPassword: string;
  role: Role;
  status: UserStatus;
  reportingManagerId?: string;
}

export interface UserListQuery {
  search?: string;
  role?: Role | '';
  status?: UserStatus | '';
  page?: number;
  pageSize?: number;
}

export interface UserListResponse {
  users: User[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface UserDeviceAndSessions {
  device: {
    deviceTag: string | null;
    userAgent: string;
    location: { latitude: number; longitude: number; accuracyMeters: number } | null;
    firstSeenAt: string;
    lastSeenAt: string;
  } | null;
  sessions: Array<{ id: string; userAgent: string; startedAt: string; expiresAt: string }>;
  sessionsRevokedAt: string | null;
}
