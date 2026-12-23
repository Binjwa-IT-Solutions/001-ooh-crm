/**
 * REFERENCE MODULE — types.
 *
 * These mirror the DTO the API returns (`employees.service.ts`). Keep them in
 * sync by hand; if a field is missing here it simply won't render, which is a
 * cheaper failure than a runtime crash.
 */

export const DEPARTMENTS = [
  'Sales',
  'Operations',
  'Finance',
  'HR',
  'Marketing',
  'Management',
] as const;

export const EMPLOYMENT_TYPES = ['Full-time', 'Part-time', 'Contract', 'Intern'] as const;

export const EMPLOYEE_STATUSES = ['Active', 'On Notice', 'Inactive', 'Resigned'] as const;

export type Department = (typeof DEPARTMENTS)[number];
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];
export type EmployeeStatus = (typeof EMPLOYEE_STATUSES)[number];

export interface EmployeeDocument {
  id: string;
  name: string;
  fileKey: string;
  fileUrl?: string;
  fileSize?: number;
  mimeType?: string;
  uploadedAt?: string;
}

export interface Employee {
  id: string;
  employeeCode: string;
  fullName: string;
  workEmail: string;
  personalEmail?: string;
  mobile: string;
  personalMobile?: string;
  dateOfBirth: string | null;
  department: Department | string;
  designation: string;
  employmentType: EmploymentType | string;
  dateOfJoining: string | null;
  dateOfExit: string | null;
  reportingManager: { id: string; fullName: string; designation: string } | null;
  teamName?: string;
  workLocation: string;
  status: EmployeeStatus;
  isProfileComplete?: boolean;
  /** New joiner on probation (set by HR / admin). */
  onProbation?: boolean;
  probationMonths?: number | null;
  /** ISO date probation ends (joining date + months). */
  probationEndDate?: string | null;
  /** When probation was ended / confirmed. */
  probationEndedAt?: string | null;
  /** Intern (set by HR / admin / GM): stipend slips, leave outside the pool like probation. */
  onInternship?: boolean;
  internshipMonths?: number | null;
  /** ISO date the internship ends (joining date + months). */
  internshipEndDate?: string | null;
  internshipEndedAt?: string | null;
  emergencyContact?: { name?: string; relationship?: string; mobile?: string };
  address?: string;
  documents?: EmployeeDocument[];
  createdAt: string;
  updatedAt: string;

  /**
   * Present only when the signed-in user holds `employees.sensitive`.
   * The server omits them entirely for everyone else — do not assume they exist.
   */
  panNumber?: string;
  aadhaarNumber?: string;
  bankAccountNumber?: string;
  ifsc?: string;
  /** Integer paise. Use `formatPaise` to display; never do maths on it in rupees. */
  annualCtc?: number;

  /** Their CRM login, if they have one. Name, email and status are kept in step with this record. */
  login?: EmployeeLogin | null;
}

export interface EmployeeLogin {
  userId: string;
  email: string;
  role: string;
  status: 'Active' | 'Inactive' | string;
  lastLoginAt?: string | null;
  mfaEnabled?: boolean;
}

export type LoginFilter = 'all' | 'with' | 'without';

export interface EmployeeListResponse {
  employees: Employee[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface EmployeeListQuery {
  search?: string;
  department?: Department | '';
  status?: EmployeeStatus | '';
  /** with → people who can sign in; without → HR records with no login. */
  login?: LoginFilter;
  page?: number;
  pageSize?: number;
  sortBy?: 'fullName' | 'employeeCode' | 'dateOfJoining' | 'department';
  sortDir?: 'asc' | 'desc';
}

export interface ManagerOption {
  id: string;
  fullName: string;
  designation: string;
  employeeCode: string;
}

/** Pickers for the Team Lead form. */
export interface TeamLeadOptions {
  /** Active Sales Managers — who a Team Lead reports to. */
  salesManagers: ManagerOption[];
  /** Sales / Senior Sales Executives with no manager (+ this Team Lead's current team, `isMember`). */
  executives: Array<ManagerOption & { role: string; isMember: boolean }>;
}

export interface TeamMember extends Employee {
  leadsCount?: { total: number; open: number; qualified: number; won: number };
  tasksCount?: { total: number; pending: number; completed: number; overdue: number };
  activeCampaignsCount?: number;
  attendanceToday?: string;
  leaveBalance?: { available: number; used: number };
}

export interface TeamDto {
  id: string;
  name: string;
  description?: string;
  managerId: string;
  manager?: Employee;
  members: TeamMember[];
  memberCount: number;
  summary?: TeamGroup['summary'];
  createdAt: string;
  updatedAt: string;
}

export interface ManagerTeamsGroup {
  manager: Employee & {
    id: string;
    employeeCode: string;
    fullName: string;
    designation: string;
    department: string;
    workEmail: string;
    teamName?: string;
  };
  teams: TeamDto[];
}

export interface TeamGroup {
  id?: string;
  manager: Employee & {
    id: string;
    employeeCode: string;
    fullName: string;
    designation: string;
    department: string;
    workEmail: string;
    teamName?: string;
  };
  teamName: string;
  description?: string;
  members: TeamMember[];
  summary?: {
    totalMembers: number;
    activeMembers: number;
    totalLeads: number;
    openLeads: number;
    qualifiedLeads: number;
    wonLeads: number;
    quotationsCount: number;
    activeCampaignsCount: number;
    pendingTasksCount: number;
  };
}

export interface TeamHierarchyResponse {
  teams: TeamGroup[];
  managers?: ManagerTeamsGroup[];
  unassigned: Employee[];
}

export interface MemberCrmSummaryResponse {
  employee: Employee;
  leads: {
    total: number;
    byStatus: Record<string, number>;
    recent: Array<{
      id: string;
      companyName: string;
      contactPerson: string;
      mobile: string;
      email?: string;
      status: string;
      city?: string;
      budget?: number;
      campaignDuration?: string;
      createdAt: string;
    }>;
  };
  tasks: {
    total: number;
    pending: number;
    completed: number;
    overdue: number;
    recent: Array<{
      id: string;
      title: string;
      type: string;
      status: string;
      deadline: string;
      campaignName?: string;
    }>;
  };
  attendance: {
    today: string;
    thisMonthPresent: number;
    thisMonthLate: number;
    thisMonthHalfDay: number;
  };
  leave: {
    allocated: number;
    used: number;
    balance: number;
  };
}


/** The shape the form produces. Money is in **rupees** here — the API converts. */
export interface EmployeeFormValues {
  fullName: string;
  workEmail: string;
  personalEmail: string;
  mobile: string;
  personalMobile: string;
  dateOfBirth: string;
  department: Department | '';
  designation: string;
  employmentType: EmploymentType;
  dateOfJoining: string;
  dateOfExit: string;
  reportingManagerId: string;
  /** Team Lead only: employee ids of the executives on their team. Undefined until loaded. */
  teamMemberIds?: string[];
  workLocation: string;
  status: EmployeeStatus;
  panNumber: string;
  aadhaarNumber: string;
  bankAccountNumber: string;
  ifsc: string;
  annualCtcRupees: string;
  emergencyContactName: string;
  emergencyContactRelationship: string;
  emergencyContactMobile: string;
  address: string;
  /** Probation (HR / admin only; undefined = don't send). Months is a string while typing; minimum 3. */
  onProbation?: boolean;
  probationMonths: string;
  /** Internship (HR / admin only; undefined = don't send). */
  onInternship?: boolean;
  internshipMonths: string;
  /** Create form only: also create a login account with this role and password. */
  createLogin: boolean;
  loginRole: string;
  loginPassword: string;
  loginConfirmPassword: string;
}

/** Shortest probation HR can set (matches the server). */
export const MIN_PROBATION_MONTHS = 3;

/** Internship length limits (match the server). */
export const MIN_INTERNSHIP_MONTHS = 1;
export const MAX_INTERNSHIP_MONTHS = 24;
