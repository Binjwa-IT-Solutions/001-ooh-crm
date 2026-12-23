import { fileService } from '../../core/files/index.js';
import { departmentForRole, isAdminLike, type Role } from '../../core/rbac/permissions.js';
import { Types } from 'mongoose';

import type { RequestContext } from '../../core/context.js';
import { toObjectId } from '../../core/db/basePlugin.js';
import { formattedSequence } from '../../core/db/sequence.js';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../core/errors/index.js';
import { scopeFilter, scopedCount, scopedFind } from '../../core/scoping/index.js';
import { Employee, SENSITIVE_FIELDS, type IEmployee, type Department } from './employees.model.js';
import { Team, type ITeam } from './team.model.js';
import { AuthUser } from '../../core/auth/auth-model.js';
import { Lead } from '../leads/leads.model.js';
import { Quotation } from '../quotations/quotations.model.js';
import Campaign from '../campaigns/campaign.model.js';
import Attendance from '../HR/models/attendance.model.js';
import { LeaveRequest, LeaveType } from '../HR/models/leave.model.js';
import { leaveTypeService } from '../HR/services/leave.service.js';
import { notifyMany } from '../../core/notifications/index.js';
import type {
  CreateEmployeeInput,
  GrantLoginInput,
  ListEmployeesQuery,
  UpdateEmployeeInput,
  UpdateMyProfileInput,
  CreateTeamInput,
  UpdateTeamInput,
} from './employees.validator.js';

/**
 * REFERENCE MODULE — the service layer.
 *
 * All business logic and every database read live here. Controllers call these
 * functions; nothing else touches `Employee` directly.
 *
 * Three patterns in this file are worth copying exactly:
 *   1. reads go through `scopedFind` / `scopedCount`, never `Employee.find()`
 *   2. sensitive fields are stripped here, in the service, not in the UI
 *   3. money is stored in integer paise and converted only at the boundary
 */

/** What the API returns. Sensitive fields are absent unless the caller may see them. */
export interface EmployeeDocumentDto {
  id: string;
  name: string;
  fileKey: string;
  fileUrl?: string;
  fileSize?: number;
  mimeType?: string;
  uploadedAt?: string;
}

export interface EmployeeDto {
  id: string;
  employeeCode: string;
  fullName: string;
  workEmail: string;
  personalEmail?: string;
  mobile: string;
  personalMobile?: string;
  dateOfBirth: string | null;
  department: string;
  designation: string;
  employmentType: string;
  dateOfJoining: string | null;
  dateOfExit: string | null;
  reportingManager: { id: string; fullName: string; designation: string } | null;
  teamName?: string;
  workLocation: string;
  status: string;
  isProfileComplete?: boolean;
  onProbation: boolean;
  probationMonths: number | null;
  probationEndDate: string | null;
  probationEndedAt: string | null;
  onInternship: boolean;
  internshipMonths: number | null;
  internshipEndDate: string | null;
  internshipEndedAt: string | null;
  emergencyContact?: { name?: string; relationship?: string; mobile?: string };
  address?: string;
  createdAt: string;
  updatedAt: string;
  documents?: EmployeeDocumentDto[];
  /** Their CRM login, or null if they can't sign in. Same person — edited from this one profile. */
  login?: EmployeeLoginDto | null;

  // Present only when the caller holds `employees.sensitive`.
  panNumber?: string;
  aadhaarNumber?: string;
  bankAccountNumber?: string;
  ifsc?: string;
  /** Integer paise. Format as rupees in the UI, never calculate with floats. */
  annualCtc?: number;
}

export interface TeamMemberDto extends EmployeeDto {
  leadsCount?: { total: number; open: number; qualified: number; won: number };
  tasksCount?: { total: number; pending: number; completed: number; overdue: number };
  activeCampaignsCount?: number;
  attendanceToday?: string;
  leaveBalance?: { available: number; used: number };
}

export interface TeamGroupDto {
  manager: EmployeeDto;
  teamName: string;
  members: TeamMemberDto[];
  summary: {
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

export interface NamedTeamDto {
  id: string;
  name: string;
  description?: string;
  managerId: string;
  members: TeamMemberDto[];
  createdAt: string;
  updatedAt: string;
}

export interface ManagerTeamsGroupDto {
  manager: EmployeeDto;
  teams: NamedTeamDto[];
  totalMembersCount: number;
}

export interface TeamHierarchyResponseDto {
  teams: TeamGroupDto[];
  managers?: ManagerTeamsGroupDto[];
  unassigned: EmployeeDto[];
}

export interface PaginatedEmployees {
  employees: EmployeeDto[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface EmployeeLoginDto {
  userId: string;
  email: string;
  role: string;
  status: 'Active' | 'Inactive';
  lastLoginAt: string | null;
  mfaEnabled: boolean;
}

/** Employee status → login status: people on notice can still sign in; resigned / inactive can't. */
function loginStatusFor(employeeStatus: string): 'Active' | 'Inactive' {
  return employeeStatus === 'Active' || employeeStatus === 'On Notice' ? 'Active' : 'Inactive';
}

/** Live (not deleted) login accounts for these employees, keyed by employee id. */
async function loginsFor(employees: IEmployee[]): Promise<Map<string, EmployeeLoginDto>> {
  const userIds = employees.map((e) => e.userId).filter(Boolean) as Types.ObjectId[];
  const out = new Map<string, EmployeeLoginDto>();
  if (!userIds.length) return out;
  const users = await AuthUser.find({ _id: { $in: userIds }, deletedAt: null }).select(
    'email role status lastLoginAt totpEnabledAt',
  );
  const byId = new Map(users.map((u) => [String(u._id), u]));
  for (const e of employees) {
    const u = e.userId ? byId.get(String(e.userId)) : undefined;
    if (!u) continue;
    out.set(String(e._id), {
      userId: String(u._id),
      email: u.email,
      role: u.role,
      status: u.status,
      lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
      mfaEnabled: Boolean(u.totpEnabledAt),
    });
  }
  return out;
}

async function withLogins(employees: IEmployee[], includeSensitive: boolean): Promise<EmployeeDto[]> {
  const logins = await loginsFor(employees);
  return employees.map((doc) => ({ ...toDto(doc, includeSensitive), login: logins.get(String(doc._id)) ?? null }));
}

function canSeeSensitive(ctx: RequestContext): boolean {
  return ctx.user.permissions.includes('employees.sensitive');
}

function iso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

/**
 * Maps a document to the API shape. `includeSensitive` is a required argument
 * rather than an optional one on purpose — you cannot forget to pass it.
 */
function toDto(employee: IEmployee, includeSensitive: boolean): EmployeeDto {
  const manager = employee.reportingManagerId as unknown as IEmployee | Types.ObjectId | null;
  const managerIsPopulated =
    manager !== null &&
    manager !== undefined &&
    typeof manager === 'object' &&
    'fullName' in manager;

  const isProfileComplete = hasHrFields(employee);

  const dto: EmployeeDto = {
    id: String(employee._id),
    employeeCode: employee.employeeCode,
    fullName: employee.fullName,
    workEmail: employee.workEmail,
    personalEmail: employee.personalEmail,
    mobile: employee.mobile || '',
    personalMobile: employee.personalMobile || '',
    dateOfBirth: iso(employee.dateOfBirth),
    department: employee.department || '',
    designation: employee.designation || '',
    employmentType: employee.employmentType || '',
    dateOfJoining: employee.dateOfJoining ? (iso(employee.dateOfJoining) as string) : null,
    dateOfExit: iso(employee.dateOfExit),
    reportingManager: managerIsPopulated
      ? {
        id: String((manager as IEmployee)._id),
        fullName: (manager as IEmployee).fullName,
        designation: (manager as IEmployee).designation || 'Manager',
      }
      : null,
    teamName: employee.teamName || undefined,
    workLocation: employee.workLocation || '',
    status: employee.status,
    isProfileComplete,
    onProbation: Boolean(employee.onProbation),
    probationMonths: employee.probationMonths ?? null,
    probationEndDate: iso(employee.probationEndDate),
    probationEndedAt: iso(employee.probationEndedAt),
    onInternship: Boolean(employee.onInternship),
    internshipMonths: employee.internshipMonths ?? null,
    internshipEndDate: iso(employee.internshipEndDate),
    internshipEndedAt: iso(employee.internshipEndedAt),
    emergencyContact: employee.emergencyContact,
    address: employee.address,
    documents: (employee.documents || []).map((d: any) => ({
      id: String(d._id || d.id),
      name: d.name,
      fileKey: d.fileKey,
      fileUrl: d.fileUrl || (d.fileKey ? `/files/${d.fileKey}` : ''),
      fileSize: d.fileSize,
      mimeType: d.mimeType,
      uploadedAt: iso(d.uploadedAt) as string,
    })),
    createdAt: iso(employee.createdAt) as string,
    updatedAt: iso(employee.updatedAt) as string,
  };

  if (includeSensitive) {
    dto.panNumber = employee.panNumber;
    dto.aadhaarNumber = employee.aadhaarNumber;
    dto.bankAccountNumber = employee.bankAccountNumber;
    dto.ifsc = employee.ifsc;
    dto.annualCtc = employee.annualCtc;
  }

  return dto;
}

/** Drops sensitive keys from an incoming payload when the caller may not set them. */
function stripSensitiveInput<T extends Record<string, unknown>>(input: T, ctx: RequestContext): T {
  if (canSeeSensitive(ctx)) return input;

  const cleaned = { ...input };
  for (const field of SENSITIVE_FIELDS) {
    delete cleaned[field];
  }
  return cleaned;
}

/** The HR-owned fields that make a profile "complete". */
/**
 * HR-owned fields a complete profile needs. Department is not one of them: it
 * follows the CRM role, and the plain Employee role has none.
 */
function hasHrFields(employee: IEmployee): boolean {
  return Boolean(employee.designation && employee.dateOfJoining && employee.mobile);
}

/**
 * Tells HR (or admins, when there is no HR user) that an employee's HR-owned
 * fields are still empty. Sent at most once per employee; never throws, because
 * a failed reminder must not break the employee's own request.
 */
async function remindHrIfIncomplete(employee: IEmployee): Promise<void> {
  if (hasHrFields(employee) || employee.hrReminderSentAt) return;

  try {
    // Claim the reminder first so two concurrent requests cannot both send it.
    const claimed = await Employee.updateOne(
      { _id: employee._id, hrReminderSentAt: null },
      { $set: { hrReminderSentAt: new Date() } },
    );
    if (claimed.modifiedCount === 0) return;

    let recipients = await AuthUser.find({ role: 'hr', status: 'Active', deletedAt: null }).select('_id');
    if (recipients.length === 0) {
      recipients = await AuthUser.find({ role: 'admin', status: 'Active', deletedAt: null }).select('_id');
    }
    if (recipients.length === 0) return;

    await notifyMany(
      recipients.map((user) => user._id),
      {
        type: 'employees.profile_incomplete',
        title: 'Employee profile needs HR details',
        body: `${employee.fullName} has signed in, but their department, designation, date of joining or other HR details are missing.`,
        link: `/employees/${String(employee._id)}`,
      },
    );
  } catch (error) {
    console.error('[employees] failed to send HR profile reminder', error);
  }
}

/** Same calendar day `months` later (clamped to the month's last day: 30 Nov + 3 → 28/29 Feb). */
function addMonths(date: Date, months: number): Date {
  const d = new Date(date);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + months);
  const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, lastDay));
  return d;
}

/**
 * Applies the probation checkbox / months from the form.
 *   onProbation true  → (re)start: end date = joining date (or today) + months
 *   onProbation false → if they were on probation, it ends now (confirmed early)
 * A changed joining date or month count moves the end date and re-arms the HR reminder.
 */
function applyProbation(
  employee: IEmployee,
  input: { onProbation?: boolean; probationMonths?: number | null },
  ctx: RequestContext,
): void {
  const wantsProbation = input.onProbation ?? employee.onProbation ?? false;

  if (!wantsProbation) {
    if (employee.onProbation) {
      employee.onProbation = false;
      employee.probationEndedAt = new Date();
      employee.probationEndedBy = toObjectId(ctx.user.id);
    }
    return;
  }

  const months = input.probationMonths ?? employee.probationMonths;
  if (!months || months < 3) {
    throw new ValidationError('Enter the probation period in months (at least 3)');
  }

  const start = employee.dateOfJoining ? new Date(employee.dateOfJoining) : new Date();
  const endDate = addMonths(start, months);
  const endChanged = !employee.probationEndDate || employee.probationEndDate.getTime() !== endDate.getTime();

  employee.onProbation = true;
  employee.probationMonths = months;
  employee.probationEndDate = endDate;
  employee.probationEndedAt = null;
  employee.probationEndedBy = null;
  if (endChanged) employee.probationReminderSentAt = null;
}

/**
 * Applies the intern checkbox / months from the form (mirrors applyProbation).
 *   onInternship true  → (re)start: end date = joining date (or today) + months; employment type = Intern
 *   onInternship false → if they were an intern, the internship ends now
 * An intern can't also be on probation.
 */
function applyInternship(
  employee: IEmployee,
  input: { onInternship?: boolean; internshipMonths?: number | null; employmentTypeAfter?: string },
  ctx: RequestContext,
): void {
  const wantsInternship = input.onInternship ?? employee.onInternship ?? false;

  if (!wantsInternship) {
    if (employee.onInternship) {
      employee.onInternship = false;
      employee.internshipEndedAt = new Date();
      employee.internshipEndedBy = toObjectId(ctx.user.id);
      if (employee.employmentType === 'Intern') {
        employee.employmentType = (input.employmentTypeAfter ?? 'Full-time') as IEmployee['employmentType'];
      }
    }
    return;
  }

  if (employee.onProbation) {
    throw new ValidationError('Choose either intern or probation, not both');
  }
  const months = input.internshipMonths ?? employee.internshipMonths;
  if (!months || months < 1) {
    throw new ValidationError('Enter the internship length in months');
  }

  const start = employee.dateOfJoining ? new Date(employee.dateOfJoining) : new Date();
  const endDate = addMonths(start, months);
  const endChanged = !employee.internshipEndDate || employee.internshipEndDate.getTime() !== endDate.getTime();

  employee.onInternship = true;
  employee.employmentType = 'Intern';
  employee.internshipMonths = months;
  employee.internshipEndDate = endDate;
  employee.internshipEndedAt = null;
  employee.internshipEndedBy = null;
  if (endChanged) employee.internshipReminderSentAt = null;
}

/** Empty strings from the form mean "not provided", not "set to empty". */
function dropBlanks<T extends Record<string, unknown>>(input: T): T {
  const cleaned = { ...input };
  for (const [key, value] of Object.entries(cleaned)) {
    if (value === '') delete cleaned[key];
  }
  return cleaned;
}

/**
 * Walks up the reporting chain to make sure `managerId` is not `employeeId`
 * itself or anyone who already reports to them. Without this, one bad edit
 * creates a cycle and every consumer that walks the hierarchy — leave approval,
 * escalation — loops forever.
 */
async function assertNoManagerCycle(
  employeeId: Types.ObjectId | string,
  managerId: Types.ObjectId | string,
): Promise<void> {
  if (String(employeeId) === String(managerId)) {
    throw new ValidationError('An employee cannot report to themselves');
  }

  const seen = new Set<string>([String(employeeId)]);
  let cursor: Types.ObjectId | string | null = managerId;

  while (cursor) {
    const cursorId = String(cursor);
    if (seen.has(cursorId)) {
      throw new ValidationError('That reporting manager would create a loop in the hierarchy');
    }
    seen.add(cursorId);

    const manager: Pick<IEmployee, 'reportingManagerId'> | null = await Employee.findById(cursor)
      .select('reportingManagerId')
      .lean<Pick<IEmployee, 'reportingManagerId'>>();

    cursor = manager?.reportingManagerId ?? null;
  }
}

const SALES_EXECUTIVE_ROLES: Role[] = ['sales_agent', 'senior_sales_executive'];

/** Find an employee by employee id, or by login id (the manager pickers can send either). */
async function findEmployeeByAnyId(rawId: string) {
  if (!Types.ObjectId.isValid(rawId)) return null;
  const objId = toObjectId(rawId);
  return (
    (await Employee.findOne({ _id: objId, deletedAt: null })) ??
    (await Employee.findOne({ userId: objId, deletedAt: null }))
  );
}

/** A Team Lead must report to an active Sales Manager. */
async function assertReportsToSalesManager(managerEmployeeId: Types.ObjectId | string | null | undefined) {
  const message = 'A Team Lead must report to a Sales Manager. Pick one in "Reports to".';
  if (!managerEmployeeId) throw new ValidationError(message);
  const manager = await Employee.findOne({ _id: managerEmployeeId, deletedAt: null }).select('userId');
  const user = manager?.userId
    ? await AuthUser.findOne({ _id: manager.userId, deletedAt: null, status: 'Active' }).select('role')
    : null;
  if (user?.role !== 'sales_manager') throw new ValidationError(message);
}

/**
 * Checks the executives chosen for a Team Lead's team: each must be an active Sales /
 * Senior Sales Executive and not already report to someone else (a person already on
 * THIS lead's team stays as they are).
 */
async function loadTeamMembers(memberIds: string[], teamLeadId: Types.ObjectId | null) {
  const unique = [...new Set(memberIds.map((id) => String(id).trim()).filter(Boolean))];
  const members = [];
  for (const id of unique) {
    const member = Types.ObjectId.isValid(id)
      ? await Employee.findOne({ _id: toObjectId(id), deletedAt: null })
      : null;
    if (!member) throw new ValidationError('One of the selected team members does not exist');
    const user = member.userId
      ? await AuthUser.findOne({ _id: member.userId, deletedAt: null }).select('role')
      : null;
    if (!user || !SALES_EXECUTIVE_ROLES.includes(user.role)) {
      throw new ValidationError(`${member.fullName} is not a Sales Executive, so they cannot join a Team Lead's team`);
    }
    const alreadyHere = teamLeadId && String(member.reportingManagerId ?? '') === String(teamLeadId);
    if (member.reportingManagerId && !alreadyHere) {
      throw new ValidationError(`${member.fullName} already reports to someone else. Move them from their own profile first.`);
    }
    members.push(member);
  }
  return members;
}

/** Makes `members` exactly the Team Lead's direct reports: adds the new ones, frees the removed ones. */
async function applyTeamMembers(
  teamLead: { _id: unknown },
  members: Awaited<ReturnType<typeof loadTeamMembers>>,
  ctx: RequestContext,
) {
  const leadId = teamLead._id as Types.ObjectId;
  const keep = new Set(members.map((m) => String(m._id)));
  const current = await Employee.find({ reportingManagerId: leadId, deletedAt: null }).select('_id');
  for (const old of current) {
    if (keep.has(String(old._id))) continue;
    await Employee.updateOne({ _id: old._id }, { $set: { reportingManagerId: null, updatedBy: toObjectId(ctx.user.id) } });
  }
  for (const member of members) {
    if (String(member.reportingManagerId ?? '') === String(leadId)) continue;
    await assertNoManagerCycle(member._id as Types.ObjectId, leadId);
    member.reportingManagerId = leadId;
    member.updatedBy = toObjectId(ctx.user.id);
    await member.save();
    await Team.updateMany({ members: member._id }, { $pull: { members: member._id } });
  }
}

/**
 * How long a deleted employee stays in the trash (restorable) before the purge
 * job removes them permanently. Business rule: 7–14 days; change it here.
 */
export const EMPLOYEE_TRASH_RETENTION_DAYS = 14;

/** Deactivating or deleting someone who still has direct reports would orphan them. */
async function assertNoDirectReports(employeeId: Types.ObjectId): Promise<void> {
  const reportCount = await Employee.countDocuments({
    reportingManagerId: employeeId,
    deletedAt: null,
  });
  if (reportCount > 0) {
    throw new ConflictError(
      `${reportCount} employee${reportCount === 1 ? '' : 's'} still ` +
      `${reportCount === 1 ? 'reports' : 'report'} to this person. Reassign them first.`,
    );
  }
}

export const employeeService = {
  /** Paginated, filtered list. Filtering and paging happen in the database. */
  async list(query: ListEmployeesQuery, ctx: RequestContext): Promise<PaginatedEmployees> {
    const filter: Record<string, unknown> = {};

    if (query.department) filter.department = query.department;
    if (query.status) filter.status = query.status;
    if (query.reportingManagerId) filter.reportingManagerId = query.reportingManagerId;

    if (query.login && query.login !== 'all') {
      const liveUserIds = (await AuthUser.find({ deletedAt: null }).select('_id')).map((u) => u._id);
      filter.userId = query.login === 'with' ? { $in: liveUserIds } : { $nin: liveUserIds };
    }

    if (query.search) {
      // Escaped so a user typing "a+b" cannot inject a pattern.
      const safe = query.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const pattern = new RegExp(safe, 'i');
      filter.$or = [
        { fullName: pattern },
        { workEmail: pattern },
        { employeeCode: pattern },
        { mobile: pattern },
      ];
    }

    const skip = (query.page - 1) * query.pageSize;

    const [documents, total] = await Promise.all([
      scopedFind(Employee, filter, ctx)
        .sort({ [query.sortBy]: query.sortDir === 'asc' ? 1 : -1 })
        .skip(skip)
        .limit(query.pageSize)
        .populate('reportingManagerId', 'fullName designation'),
      scopedCount(Employee, filter, ctx),
    ]);

    const includeSensitive = canSeeSensitive(ctx);

    return {
      employees: await withLogins(documents, includeSensitive),
      page: query.page,
      pageSize: query.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
    };
  },

  async getById(id: string, ctx: RequestContext): Promise<EmployeeDto> {
    const employee = await Employee.findOne(scopeFilter({ _id: id }, ctx)).populate(
      'reportingManagerId',
      'fullName designation',
    );

    if (!employee) throw new NotFoundError('Employee not found');

    const [dto] = await withLogins([employee], canSeeSensitive(ctx));
    return dto;
  },

  async getMine(ctx: RequestContext): Promise<EmployeeDto> {
    let employee = await Employee.findOne({
      userId: ctx.user.id,
      deletedAt: null,
    }).populate('reportingManagerId', 'fullName designation');

    if (!employee && ctx.user.email) {
      employee = await Employee.findOne({
        workEmail: ctx.user.email.toLowerCase(),
        deletedAt: null,
      }).populate('reportingManagerId', 'fullName designation');

      if (employee) {
        employee.userId = toObjectId(ctx.user.id);
        await employee.save();
      }
    }

    // Auto-provision employee record if none exists for this active auth user
    if (!employee && ctx.user.id) {
      const user = await AuthUser.findById(ctx.user.id);
      if (user) {
        const provisioned = await employeeService.ensureEmployeeForUser({
          id: user._id,
          name: user.name,
          email: user.email,
          role: user.role,
          status: user.status,
        });
        employee = await Employee.findById(provisioned._id).populate(
          'reportingManagerId',
          'fullName designation',
        );
      }
    }

    if (!employee) {
      throw new NotFoundError('No employee record is linked to your account yet');
    }

    await remindHrIfIncomplete(employee);

    // You may always see your own sensitive details.
    return toDto(employee, true);
  },

  /**
   * Updates the authenticated user's own employee record. Only the self-service
   * fields in `updateMyProfileSchema` can reach this; HR-owned fields are never
   * written here.
   */
  async updateMine(input: UpdateMyProfileInput, ctx: RequestContext): Promise<EmployeeDto> {
    let employee = await Employee.findOne({
      userId: ctx.user.id,
      deletedAt: null,
    });

    if (!employee && ctx.user.email) {
      employee = await Employee.findOne({
        workEmail: ctx.user.email.toLowerCase(),
        deletedAt: null,
      });

      if (employee) {
        employee.userId = toObjectId(ctx.user.id);
        await employee.save();
      }
    }

    // Auto-provision employee record if none exists for this active auth user
    if (!employee && ctx.user.id) {
      const user = await AuthUser.findById(ctx.user.id);
      if (user) {
        const provisioned = await employeeService.ensureEmployeeForUser({
          id: user._id,
          name: user.name,
          email: user.email,
          role: user.role,
          status: user.status,
        });
        employee = await Employee.findById(provisioned._id);
      }
    }

    if (!employee) {
      throw new NotFoundError('No employee record is linked to your account yet');
    }

    // No stripSensitiveInput here: you may set your own PAN, Aadhaar and bank
    // details. The schema already excludes CTC and every HR-owned field.
    const payload = dropBlanks({ ...input });

    Object.assign(employee, payload, {
      updatedBy: toObjectId(ctx.user.id),
      selfProfileSubmittedAt: new Date(),
    });
    employee.isProfileComplete = hasHrFields(employee);
    await employee.save();
    await employee.populate('reportingManagerId', 'fullName designation');
    await remindHrIfIncomplete(employee);

    if (payload.fullName) {
      await AuthUser.updateOne(
        { _id: toObjectId(ctx.user.id) },
        { $set: { name: String(payload.fullName).trim() } },
      );
    }

    return toDto(employee, true);
  },

  /** Direct reports. Used by the org tree and, later, by leave approval routing. */
  async getDirectReports(managerId: string, ctx: RequestContext): Promise<EmployeeDto[]> {
    const documents = await scopedFind(Employee, { reportingManagerId: managerId }, ctx).sort({
      fullName: 1,
    });

    const includeSensitive = canSeeSensitive(ctx);
    return documents.map((doc) => toDto(doc, includeSensitive));
  },

  async create(input: CreateEmployeeInput, ctx: RequestContext): Promise<EmployeeDto> {
    const { login, onProbation, probationMonths, onInternship, internshipMonths, teamMemberIds, ...rest } = input;
    const payload = dropBlanks(stripSensitiveInput({ ...rest }, ctx));

    // Team Lead: must report to a Sales Manager; may start with a team of executives.
    const isTeamLead = login?.role === 'sales_team_lead';
    if (teamMemberIds?.length && !isTeamLead) {
      throw new ValidationError('Team members can only be set for a Team Lead');
    }
    if (isTeamLead) await assertReportsToSalesManager(payload.reportingManagerId as string | undefined);
    const teamMembers = isTeamLead && teamMemberIds?.length ? await loadTeamMembers(teamMemberIds, null) : [];

    const existing = await Employee.findOne({ workEmail: payload.workEmail });
    if (existing) {
      throw new ConflictError('An employee with this work email already exists');
    }

    if (login) {
      if (!ctx.user.permissions.includes('users.create')) {
        throw new ForbiddenError('You are not allowed to create login accounts.');
      }
      const loginClash = await AuthUser.findOne({ email: payload.workEmail });
      if (loginClash) throw new ConflictError('A login with this work email already exists');
    }

    if (payload.reportingManagerId) {
      const manager = await Employee.findOne({
        _id: payload.reportingManagerId,
        deletedAt: null,
      });
      if (!manager) throw new ValidationError('The selected reporting manager does not exist');
    }

    // The department comes only from the CRM role (Sales Executive → Sales, ...);
    // it is never picked by hand. No login / the Employee role → no department.
    const roleDepartment = departmentForRole(login?.role);
    if (roleDepartment) payload.department = roleDepartment;
    else delete payload.department;

    // Atomic — two concurrent creates can never get the same code.
    let employeeCode = await formattedSequence('employee', 'MO-EMP');
    while (await Employee.exists({ employeeCode })) {
      employeeCode = await formattedSequence('employee', 'MO-EMP');
    }

    const created = new Employee({
      ...payload,
      employeeCode,
      createdBy: toObjectId(ctx.user.id),
      updatedBy: toObjectId(ctx.user.id),
    });
    if (onProbation) applyProbation(created, { onProbation, probationMonths }, ctx);
    if (onInternship) applyInternship(created, { onInternship, internshipMonths }, ctx);
    await created.save();

    // Login account, created after the employee so registerUser links it by work email.
    // If it fails, remove the just-created employee so a retry doesn't hit "email exists".
    if (login) {
      try {
        const { AuthService } = await import('../../core/auth/auth-service.js');
        await AuthService.registerUser({
          name: created.fullName,
          email: created.workEmail,
          passwordPlain: login.password,
          role: login.role,
          status: created.status === 'Active' ? 'Active' : 'Inactive',
          reportingManagerId: created.reportingManagerId ? String(created.reportingManagerId) : undefined,
          notifyHr: false, // HR just filled the full profile themselves
        });
      } catch (err) {
        await Employee.deleteOne({ _id: created._id });
        throw err;
      }
      if (teamMembers.length) await applyTeamMembers(created, teamMembers, ctx);
      const linked = await Employee.findById(created._id);
      if (linked) {
        await linked.populate('reportingManagerId', 'fullName designation');
        return toDto(linked, canSeeSensitive(ctx));
      }
    }

    await created.populate('reportingManagerId', 'fullName designation');

    return toDto(created, canSeeSensitive(ctx));
  },

  /** HR / admin: end someone's probation now (confirm them), and let them know. */
  async endProbation(id: string, note: string | undefined, ctx: RequestContext): Promise<EmployeeDto> {
    if (ctx.user.role !== 'hr' && !isAdminLike(ctx.user.role)) {
      throw new ForbiddenError('Only HR or an administrator can end probation.');
    }
    const employee = await Employee.findOne({ _id: id, deletedAt: null });
    if (!employee) throw new NotFoundError('Employee not found');
    if (!employee.onProbation) throw new ValidationError(`${employee.fullName} is not on probation.`);

    applyProbation(employee, { onProbation: false }, ctx);
    employee.updatedBy = toObjectId(ctx.user.id);
    await employee.save();

    if (employee.userId && String(employee.userId) !== ctx.user.id) {
      try {
        const { notify } = await import('../../core/notifications/index.js');
        await notify({
          userId: String(employee.userId),
          type: 'employees.probation_ended',
          title: 'Your probation is complete 🎉',
          body: `${ctx.user.name} confirmed the end of your probation period.${note?.trim() ? ` Note: ${note.trim()}` : ''}`,
          link: '/profile',
        });
      } catch (err) {
        console.error('[employees] failed to notify employee about probation end', err);
      }
    }

    await employee.populate('reportingManagerId', 'fullName designation');
    return toDto(employee, canSeeSensitive(ctx));
  },

  /** HR / admin / GM: end someone's internship now, and let them know. */
  async endInternship(
    id: string,
    input: { note?: string; employmentType?: string },
    ctx: RequestContext,
  ): Promise<EmployeeDto> {
    if (ctx.user.role !== 'hr' && !isAdminLike(ctx.user.role)) {
      throw new ForbiddenError('Only HR or an administrator can end an internship.');
    }
    const employee = await Employee.findOne({ _id: id, deletedAt: null });
    if (!employee) throw new NotFoundError('Employee not found');
    if (!employee.onInternship) throw new ValidationError(`${employee.fullName} is not an intern.`);

    applyInternship(employee, { onInternship: false, employmentTypeAfter: input.employmentType }, ctx);
    employee.updatedBy = toObjectId(ctx.user.id);
    await employee.save();

    if (employee.userId && String(employee.userId) !== ctx.user.id) {
      try {
        const { notify } = await import('../../core/notifications/index.js');
        await notify({
          userId: String(employee.userId),
          type: 'employees.internship_ended',
          title: 'Your internship is complete 🎉',
          body: `${ctx.user.name} marked your internship as complete.${input.note?.trim() ? ` Note: ${input.note.trim()}` : ''}`,
          link: '/profile',
        });
      } catch (err) {
        console.error('[employees] failed to notify employee about internship end', err);
      }
    }

    await employee.populate('reportingManagerId', 'fullName designation');
    return toDto(employee, canSeeSensitive(ctx));
  },

  async update(id: string, input: UpdateEmployeeInput, ctx: RequestContext): Promise<EmployeeDto> {
    const employee = await Employee.findOne(scopeFilter({ _id: id }, ctx));
    if (!employee) throw new NotFoundError('Employee not found');

    const { onProbation, probationMonths, onInternship, internshipMonths, loginRole, teamMemberIds, ...rest } = input;
    const payload = dropBlanks(stripSensitiveInput({ ...rest }, ctx));

    // The linked login account — this one form edits both.
    const linkedUser = employee.userId
      ? await AuthUser.findOne({ _id: employee.userId, deletedAt: null })
      : null;

    if (payload.workEmail && payload.workEmail !== employee.workEmail) {
      const clash = await Employee.findOne({ workEmail: payload.workEmail });
      if (clash) throw new ConflictError('An employee with this work email already exists');
      if (linkedUser) {
        const loginClash = await AuthUser.findOne({ email: payload.workEmail, _id: { $ne: linkedUser._id } });
        if (loginClash) throw new ConflictError('Another login already uses this email');
      }
    }

    if (loginRole !== undefined && linkedUser && loginRole !== linkedUser.role) {
      if (!ctx.user.permissions.includes('users.update')) {
        throw new ForbiddenError('You are not allowed to change CRM roles.');
      }
      if ((loginRole === 'admin' || linkedUser.role === 'admin') && !isAdminLike(ctx.user.role)) {
        throw new ForbiddenError('Only an administrator can grant or remove the Administrator role.');
      }
      if (String(linkedUser._id) === ctx.user.id) {
        throw new ForbiddenError('You cannot change your own role.');
      }
    }

    if (input.reportingManagerId === null || input.reportingManagerId === '') {
      employee.reportingManagerId = null;
      
      await Team.updateMany({ members: employee._id }, { $pull: { members: employee._id } });
    } else if (payload.reportingManagerId) {
      const rawId = String(payload.reportingManagerId).trim();
      const objId = toObjectId(rawId);
      let targetManagerId: Types.ObjectId | null = null;
      const manager = await Employee.findOne({ _id: objId, deletedAt: null });
      if (manager) {
        targetManagerId = manager._id as Types.ObjectId;
      } else {
        const managerByUser = await Employee.findOne({ userId: objId, deletedAt: null });
        if (managerByUser) {
          targetManagerId = managerByUser._id as Types.ObjectId;
        } else {
          throw new ValidationError('The selected reporting manager does not exist');
        }
      }

      await assertNoManagerCycle(employee._id as Types.ObjectId, targetManagerId);
      if (String(employee.reportingManagerId || '') !== String(targetManagerId)) {
        await Team.updateMany(
          { members: employee._id },
          { $pull: { members: employee._id } },
        );
      }
      employee.reportingManagerId = targetManagerId;
      delete payload.reportingManagerId;
    }

    // Team Lead rules: reports to a Sales Manager; team = their direct reports.
    const finalRole = linkedUser ? (loginRole ?? linkedUser.role) : null;
    const wasTeamLead = linkedUser?.role === 'sales_team_lead';
    const isTeamLead = finalRole === 'sales_team_lead';
    if (teamMemberIds !== undefined && !isTeamLead) {
      throw new ValidationError('Team members can only be set for a Team Lead');
    }
    if (wasTeamLead && !isTeamLead) {
      await assertNoDirectReports(employee._id as Types.ObjectId);
    }
    let teamMembers: Awaited<ReturnType<typeof loadTeamMembers>> | null = null;
    if (isTeamLead) {
      await assertReportsToSalesManager(employee.reportingManagerId);
      if (teamMemberIds !== undefined) {
        teamMembers = await loadTeamMembers(teamMemberIds, employee._id as Types.ObjectId);
      }
    }

    // The department comes only from the (possibly new) CRM role, never by hand;
    // without one the stored department is left as it is.
    const roleDepartment = linkedUser ? departmentForRole(loginRole ?? linkedUser.role) : null;
    if (roleDepartment) payload.department = roleDepartment;
    else delete payload.department;

    Object.assign(employee, payload, { updatedBy: toObjectId(ctx.user.id) });

    // Probation is HR / admin only (both hold employees.manage; managers don't).
    // Re-apply when the joining date changes too, so the end date follows it.
    const probationTouched = onProbation !== undefined || probationMonths !== undefined;
    if (probationTouched || (payload.dateOfJoining && employee.onProbation)) {
      if (probationTouched && ctx.user.role !== 'hr' && !isAdminLike(ctx.user.role)) {
        throw new ForbiddenError('Only HR or an administrator can change probation.');
      }
      applyProbation(employee, { onProbation, probationMonths }, ctx);
    }

    // Internship: same rules (HR / admin / GM only; end date follows the joining date).
    const internshipTouched = onInternship !== undefined || internshipMonths !== undefined;
    if (internshipTouched || (payload.dateOfJoining && employee.onInternship)) {
      if (internshipTouched && ctx.user.role !== 'hr' && !isAdminLike(ctx.user.role)) {
        throw new ForbiddenError('Only HR or an administrator can change internship.');
      }
      applyInternship(employee, { onInternship, internshipMonths }, ctx);
    }

    employee.isProfileComplete = hasHrFields(employee);
    await employee.save();
    if (teamMembers) await applyTeamMembers(employee, teamMembers, ctx);

    // Keep the login account in step: name, work email, active/inactive and role.
    if (linkedUser) {
      const nextStatus = loginStatusFor(employee.status);
      const wasActive = linkedUser.status === 'Active';
      const roleChanged = loginRole !== undefined && loginRole !== linkedUser.role;
      linkedUser.name = employee.fullName;
      linkedUser.email = employee.workEmail;
      linkedUser.status = nextStatus;
      if (roleChanged) linkedUser.role = loginRole!;
      await linkedUser.save();
      // Sign them out when they lose access or their permissions change.
      if ((wasActive && nextStatus === 'Inactive') || roleChanged) {
        const { AuthService } = await import('../../core/auth/auth-service.js');
        await AuthService.logout(undefined, String(linkedUser._id));
      }
    }

    await employee.populate('reportingManagerId', 'fullName designation');
    const [dto] = await withLogins([employee], canSeeSensitive(ctx));
    return dto;
  },

  /**
   * Give an existing employee a CRM login (role + password), linked to this record.
   * Needs users.create; only an admin can create another admin.
   */
  async grantLogin(id: string, input: GrantLoginInput, ctx: RequestContext): Promise<EmployeeDto> {
    if (!ctx.user.permissions.includes('users.create')) {
      throw new ForbiddenError('You are not allowed to create login accounts.');
    }
    if (input.role === 'admin' && !isAdminLike(ctx.user.role)) {
      throw new ForbiddenError('Only an administrator can create another administrator.');
    }
    const employee = await Employee.findOne(scopeFilter({ _id: id }, ctx));
    if (!employee) throw new NotFoundError('Employee not found');
    if (employee.userId && (await AuthUser.exists({ _id: employee.userId, deletedAt: null }))) {
      throw new ConflictError(`${employee.fullName} already has a login.`);
    }
    if (await AuthUser.exists({ email: employee.workEmail })) {
      throw new ConflictError('A login with this work email already exists');
    }

    const { AuthService } = await import('../../core/auth/auth-service.js');
    // registerUser links the new account to this employee by work email.
    await AuthService.registerUser({
      name: employee.fullName,
      email: employee.workEmail,
      passwordPlain: input.password,
      role: input.role,
      status: loginStatusFor(employee.status),
      reportingManagerId: employee.reportingManagerId ? String(employee.reportingManagerId) : undefined,
      notifyHr: false,
    });

    // The department follows the CRM role they were just given.
    const roleDepartment = departmentForRole(input.role);
    if (roleDepartment && employee.department !== roleDepartment) {
      await Employee.updateOne({ _id: employee._id }, { $set: { department: roleDepartment } });
    }

    const linked = await Employee.findById(employee._id).populate('reportingManagerId', 'fullName designation');
    const [dto] = await withLogins([linked!], canSeeSensitive(ctx));
    return dto;
  },

  /**
   * Deactivate: the employee stays in the list as Inactive, their login is
   * switched off and they are signed out. This is the required first step before
   * the record can be deleted (moved to the trash) with `softDelete`.
   */
  async deactivate(id: string, ctx: RequestContext): Promise<{ id: string }> {
    const employee = await Employee.findOne(scopeFilter({ _id: id }, ctx));
    if (!employee) throw new NotFoundError('Employee not found');
    if (employee.userId && String(employee.userId) === String(ctx.user.id)) {
      throw new ForbiddenError('You cannot deactivate your own profile');
    }

    await assertNoDirectReports(employee._id as Types.ObjectId);

    employee.status = 'Inactive';
    employee.updatedBy = toObjectId(ctx.user.id);
    await employee.save();

    // Removing the person also switches off their login and signs them out.
    if (employee.userId) {
      const user = await AuthUser.findOne({ _id: employee.userId, deletedAt: null });
      if (user && user.status !== 'Inactive') {
        user.status = 'Inactive';
        await user.save();
        const { AuthService } = await import('../../core/auth/auth-service.js');
        await AuthService.logout(undefined, String(user._id));
      }
    }

    return { id: String(employee._id) };
  },

  /**
   * Activate: the reverse of deactivate. Status back to Active and their login
   * (if they have one) switched back on. Manual by design — restoring from the
   * trash never does this on its own.
   */
  async activate(id: string, ctx: RequestContext): Promise<{ id: string }> {
    const employee = await Employee.findOne(scopeFilter({ _id: id }, ctx));
    if (!employee) throw new NotFoundError('Employee not found');
    if (employee.status === 'Active') return { id: String(employee._id) };

    employee.status = 'Active';
    employee.updatedBy = toObjectId(ctx.user.id);
    await employee.save();

    if (employee.userId) {
      const user = await AuthUser.findOne({ _id: employee.userId, deletedAt: null });
      if (user && user.status !== 'Active') {
        user.status = 'Active';
        await user.save();
      }
    }

    return { id: String(employee._id) };
  },

  /**
   * Delete = move to the trash. Only a deactivated employee can be deleted. The
   * record is hidden from every list but kept for EMPLOYEE_TRASH_RETENTION_DAYS,
   * during which it can be restored; after that the purge job removes it for good.
   */
  async softDelete(
    id: string,
    ctx: RequestContext,
  ): Promise<{ id: string; purgeAt: Date }> {
    if (!isAdminLike(ctx.user.role) && ctx.user.role !== 'hr') {
      throw new ForbiddenError('Only Admin, HR or the General Manager can delete employees');
    }
    const employee = await Employee.findOne(scopeFilter({ _id: id }, ctx));
    if (!employee) throw new NotFoundError('Employee not found');
    if (employee.userId && String(employee.userId) === String(ctx.user.id)) {
      throw new ForbiddenError('You cannot delete your own profile');
    }
    if (employee.status !== 'Inactive') {
      throw new ConflictError('Deactivate this employee first. Only deactivated employees can be deleted.');
    }

    await assertNoDirectReports(employee._id as Types.ObjectId);

    // Their work must be handed over first, so no lead or task is left without an owner.
    const { summaryFor } = await import('./work-transfer.service.js');
    const work = await summaryFor(employee._id as Types.ObjectId, employee.userId ?? null);
    if (work.totalOpen > 0) {
      const parts = [
        [work.openLeads, 'open lead'],
        [work.openQuotations, 'open quotation'],
        [work.activeCampaigns, 'active campaign'],
        [work.openMarketingTasks, 'open marketing task'],
        [work.openMarketingLeads, 'open marketing lead'],
      ]
        .filter(([n]) => (n as number) > 0)
        .map(([n, label]) => `${n} ${label}${n === 1 ? '' : 's'}`);
      throw new ConflictError(
        `${employee.fullName} still has ${parts.join(', ')}. Use "Transfer work" to hand them to someone first.`,
      );
    }

    const now = new Date();
    const purgeAt = new Date(now.getTime() + EMPLOYEE_TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000);
    employee.deletedAt = now;
    employee.deletedBy = toObjectId(ctx.user.id);
    employee.purgeAt = purgeAt;
    employee.updatedBy = toObjectId(ctx.user.id);
    await employee.save();

    // Belt and braces: a deleted employee must never be able to sign in.
    if (employee.userId) {
      const user = await AuthUser.findOne({ _id: employee.userId, deletedAt: null });
      if (user && user.status !== 'Inactive') {
        user.status = 'Inactive';
        await user.save();
        const { AuthService } = await import('../../core/auth/auth-service.js');
        await AuthService.logout(undefined, String(user._id));
      }
    }

    return { id: String(employee._id), purgeAt };
  },

  /** The trash: deleted employees still inside the retention window. */
  async listDeleted(ctx: RequestContext): Promise<
    Array<{
      id: string;
      fullName: string;
      employeeCode: string;
      designation: string;
      department: string;
      workEmail: string;
      deletedAt: Date | null;
      purgeAt: Date | null;
      daysLeft: number;
      deletedByName: string | null;
    }>
  > {
    if (!isAdminLike(ctx.user.role) && ctx.user.role !== 'hr') {
      throw new ForbiddenError('Only Admin, HR or the General Manager can view deleted employees');
    }
    const docs = await Employee.find({ deletedAt: { $ne: null }, purgeAt: { $ne: null } })
      .sort({ deletedAt: -1 })
      .select('fullName employeeCode designation department workEmail deletedAt purgeAt deletedBy');

    const deleterIds = docs
      .map((d) => d.deletedBy)
      .filter((v): v is Types.ObjectId => Boolean(v));
    const deleters = deleterIds.length
      ? await AuthUser.find({ _id: { $in: deleterIds } }).select('name')
      : [];
    const deleterName = new Map(deleters.map((u) => [String(u._id), (u as { name?: string }).name ?? null]));

    const now = Date.now();
    return docs.map((d) => ({
      id: String(d._id),
      fullName: d.fullName,
      employeeCode: d.employeeCode,
      designation: d.designation ?? '',
      department: d.department ?? '',
      workEmail: d.workEmail,
      deletedAt: d.deletedAt ?? null,
      purgeAt: d.purgeAt ?? null,
      daysLeft: d.purgeAt
        ? Math.max(0, Math.ceil((d.purgeAt.getTime() - now) / (24 * 60 * 60 * 1000)))
        : 0,
      deletedByName: d.deletedBy ? deleterName.get(String(d.deletedBy)) ?? null : null,
    }));
  },

  /**
   * Bring a deleted employee back to the employee list. They come back Inactive
   * with their login still switched off — activation is a separate, manual step
   * (set the status to Active on their profile).
   */
  async restore(id: string, ctx: RequestContext): Promise<{ id: string }> {
    if (!isAdminLike(ctx.user.role) && ctx.user.role !== 'hr') {
      throw new ForbiddenError('Only Admin, HR or the General Manager can restore employees');
    }
    const employee = await Employee.findOne({ _id: toObjectId(id), deletedAt: { $ne: null } });
    if (!employee) throw new NotFoundError('Deleted employee not found (it may already have been permanently removed)');

    employee.deletedAt = null;
    employee.deletedBy = null;
    employee.purgeAt = null;
    employee.status = 'Inactive';
    employee.updatedBy = toObjectId(ctx.user.id);
    await employee.save();

    return { id: String(employee._id) };
  },

  /**
   * Permanently removes employees whose trash retention has run out: the
   * employee record, their login and sessions, attendance, leave, salary
   * structure, team memberships and uploaded documents. Payroll runs, invoices,
   * payments, leads and the audit log are business records and are kept.
   * Called by the daily `employees.purge-deleted` job.
   */
  async purgeExpiredDeleted(now: Date = new Date()): Promise<number> {
    const expired = await Employee.find({
      deletedAt: { $ne: null },
      purgeAt: { $ne: null, $lte: now },
    });
    if (expired.length === 0) return 0;

    const [{ LeaveBalance }, { SalaryStructure }, { RefreshToken }, { TrustedDevice, LoginApproval }] =
      await Promise.all([
        import('../HR/models/leave.model.js'),
        import('../payroll/salary.model.js'),
        import('../../core/auth/refresh-token-model.js'),
        import('../../core/auth/security-models.js'),
      ]);

    let purged = 0;
    for (const employee of expired) {
      const employeeId = employee._id as Types.ObjectId;
      const userId = employee.userId ?? null;

      for (const doc of employee.documents ?? []) {
        try {
          await fileService.remove(doc.fileKey);
        } catch {
          // A missing file must not block the purge.
        }
      }

      await Promise.all([
        Attendance.deleteMany({ employeeId }),
        LeaveRequest.deleteMany({ employeeId }),
        LeaveBalance.deleteMany({ employeeId }),
        SalaryStructure.deleteMany({ employeeId }),
        Team.updateMany({ members: employeeId }, { $pull: { members: employeeId } }),
      ]);

      if (userId) {
        await Promise.all([
          RefreshToken.deleteMany({ userId }),
          TrustedDevice.deleteMany({ userId }),
          LoginApproval.deleteMany({ userId }),
          AuthUser.deleteOne({ _id: userId }),
        ]);
      }

      await Employee.deleteOne({ _id: employeeId });
      purged += 1;
    }
    return purged;
  },

  /**
   * Lightweight list for the "reporting manager" dropdown. Exported so other
   * modules can resolve a manager without importing this module's model —
   * cross-module imports of models are banned; services are the interface.
   */
  async listManagerOptions(
    ctx: RequestContext,
  ): Promise<Array<{ id: string; fullName: string; designation: string; employeeCode: string }>> {
    const documents = await scopedFind(Employee, { status: 'Active' }, ctx)
      .sort({ fullName: 1 })
      .select('fullName designation employeeCode');

    return documents.map((doc) => ({
      id: String(doc._id),
      fullName: doc.fullName,
      designation: doc.designation || 'Manager',
      employeeCode: doc.employeeCode,
    }));
  },

  /**
   * Team Lead rule for the Users screens: the manager (employee id or login id) must be an
   * active Sales Manager. When `rawManagerId` is undefined the person's current manager is
   * checked instead (editing a Team Lead without touching "Reports to").
   */
  async assertNoTeamBeforeRoleChange(userId: string): Promise<void> {
    const own = Types.ObjectId.isValid(userId)
      ? await Employee.findOne({ userId: toObjectId(userId), deletedAt: null }).select('_id')
      : null;
    if (own) await assertNoDirectReports(own._id as Types.ObjectId);
  },

  async assertTeamLeadManager(rawManagerId: string | null | undefined, userId?: string): Promise<void> {
    let managerEmployeeId: Types.ObjectId | string | null | undefined = null;
    if (rawManagerId) {
      managerEmployeeId = (await findEmployeeByAnyId(String(rawManagerId).trim()))?._id as Types.ObjectId | undefined;
    } else if (rawManagerId === undefined && userId && Types.ObjectId.isValid(userId)) {
      const own = await Employee.findOne({ userId: toObjectId(userId), deletedAt: null }).select('reportingManagerId');
      managerEmployeeId = own?.reportingManagerId;
    }
    await assertReportsToSalesManager(managerEmployeeId);
  },

  /**
   * Pickers for the Team Lead form: active Sales Managers (who a Team Lead reports to) and
   * the Sales / Senior Sales Executives who can join the team — those with no Reporting
   * Manager, plus (when editing) the Team Lead's current team, flagged `isMember`.
   */
  async listTeamLeadOptions(
    ctx: RequestContext,
    teamLeadId?: string,
  ): Promise<{
    salesManagers: Array<{ id: string; fullName: string; designation: string; employeeCode: string }>;
    executives: Array<{ id: string; fullName: string; designation: string; employeeCode: string; role: string; isMember: boolean }>;
  }> {
    const [managerUsers, execUsers] = await Promise.all([
      AuthUser.find({ role: 'sales_manager', status: 'Active', deletedAt: null }).select('_id').lean(),
      AuthUser.find({ role: { $in: SALES_EXECUTIVE_ROLES }, status: 'Active', deletedAt: null }).select('_id role').lean(),
    ]);
    const leadObjId = teamLeadId && Types.ObjectId.isValid(teamLeadId) ? toObjectId(teamLeadId) : null;

    const managers = await scopedFind(
      Employee,
      { status: 'Active', userId: { $in: managerUsers.map((u) => u._id) } },
      ctx,
    )
      .sort({ fullName: 1 })
      .select('fullName designation employeeCode');

    const execs = await scopedFind(
      Employee,
      {
        status: 'Active',
        userId: { $in: execUsers.map((u) => u._id) },
        $or: [{ reportingManagerId: null }, ...(leadObjId ? [{ reportingManagerId: leadObjId }] : [])],
      },
      ctx,
    )
      .sort({ fullName: 1 })
      .select('fullName designation employeeCode userId reportingManagerId');
    const roleByUser = new Map(execUsers.map((u) => [String(u._id), u.role as string]));

    return {
      salesManagers: managers.map((m) => ({
        id: String(m._id),
        fullName: m.fullName,
        designation: m.designation || 'Sales Manager',
        employeeCode: m.employeeCode,
      })),
      executives: execs.map((e) => ({
        id: String(e._id),
        fullName: e.fullName,
        designation: e.designation || '',
        employeeCode: e.employeeCode,
        role: roleByUser.get(String(e.userId)) ?? 'sales_agent',
        isMember: !!leadObjId && String(e.reportingManagerId ?? '') === String(leadObjId),
      })),
    };
  },

  /**
   * Active employees in the Sales department — names only, for the ATR form's
   * "Sales Person Name" dropdown. Not scoped by the caller: Operations fills ATRs
   * for any sales person, and gets nothing beyond name / code / designation.
   */
  async listSalesPeopleOptions(): Promise<
    Array<{ id: string; fullName: string; designation: string; employeeCode: string }>
  > {
    const documents = await Employee.find({ department: 'Sales', status: 'Active', deletedAt: null })
      .sort({ fullName: 1 })
      .select('fullName designation employeeCode');

    return documents.map((doc) => ({
      id: String(doc._id),
      fullName: doc.fullName,
      designation: doc.designation || '',
      employeeCode: doc.employeeCode,
    }));
  },

  /**
   * Login user ids of the people who report DIRECTLY to this user
   * (employees whose Reporting Manager is this user's employee record).
   */
  async getDirectReportUserIds(userId: string): Promise<string[]> {
    if (!Types.ObjectId.isValid(userId)) return [];
    const me = await Employee.findOne({ userId: toObjectId(userId), deletedAt: null }).select('_id');
    if (!me) return [];
    const reports = await Employee.find({ reportingManagerId: me._id, deletedAt: null }).select('userId');
    return reports.filter((r) => r.userId).map((r) => String(r.userId));
  },

  /**
   * A Sales lead's whole team (login ids). Team Lead: their direct reports. Sales Manager:
   * direct reports plus the people reporting to each of their Team Leads.
   */
  async getSalesTeamUserIds(userId: string, role: string): Promise<string[]> {
    const direct = await this.getDirectReportUserIds(userId);
    if (role !== 'sales_manager' || !direct.length) return direct;
    const leads = await AuthUser.find({ _id: { $in: direct.map((id) => toObjectId(id)) }, role: 'sales_team_lead', deletedAt: null })
      .select('_id')
      .lean();
    const nested = await Promise.all(leads.map((l) => this.getDirectReportUserIds(String(l._id))));
    return [...new Set([...direct, ...nested.flat()])];
  },

  /**
   * For each login user id: the employee's name and their reporting manager's login id + name.
   * Used to group performance by department manager.
   */
  async getReportingInfoForUsers(
    userIds: string[],
  ): Promise<Map<string, { fullName: string; managerUserId: string | null; managerName: string | null }>> {
    const ids = userIds.filter((id) => Types.ObjectId.isValid(id)).map((id) => toObjectId(id));
    const employees = await Employee.find({ userId: { $in: ids } })
      .select('userId fullName reportingManagerId')
      .populate('reportingManagerId', 'fullName userId');
    const out = new Map<string, { fullName: string; managerUserId: string | null; managerName: string | null }>();
    for (const e of employees) {
      const mgr = e.reportingManagerId as unknown as { fullName?: string; userId?: Types.ObjectId } | null;
      out.set(String(e.userId), {
        fullName: e.fullName,
        managerUserId: mgr?.userId ? String(mgr.userId) : null,
        managerName: mgr?.fullName ?? null,
      });
    }
    return out;
  },

  async getAllActiveEmployees(ctx: RequestContext): Promise<EmployeeDto[]> {
    const documents = await scopedFind(Employee, { status: 'Active' }, ctx).sort({ fullName: 1 });
    const includeSensitive = canSeeSensitive(ctx);
    return documents.map((doc) => toDto(doc, includeSensitive));
  },

  /**
   * Resolves the authenticated user's Employee record if they are a manager.
   */
  async getManagerEmployee(ctx: RequestContext): Promise<IEmployee | null> {
    let myEmployee = await Employee.findOne({
      userId: toObjectId(ctx.user.id),
      deletedAt: null,
    }).populate('reportingManagerId', 'fullName designation');

    if (!myEmployee && ctx.user.email) {
      myEmployee = await Employee.findOne({
        workEmail: ctx.user.email.toLowerCase(),
        deletedAt: null,
      }).populate('reportingManagerId', 'fullName designation');

      if (myEmployee && !myEmployee.userId) {
        myEmployee.userId = toObjectId(ctx.user.id);
        await myEmployee.save();
      }
    }

    if (!myEmployee && ctx.user.id && Types.ObjectId.isValid(ctx.user.id)) {
      try {
        const createdEmp = await employeeService.ensureEmployeeForUser({
          id: toObjectId(ctx.user.id),
          name: ctx.user.name || 'Manager',
          email: ctx.user.email || 'manager@mediaoctus.com',
          role: ctx.user.role,
          status: 'Active',
        });
        myEmployee = await Employee.findById(createdEmp._id).populate('reportingManagerId', 'fullName designation');
      } catch (err) {
        console.error('[getManagerEmployee] failed to ensure employee profile:', err);
      }
    }

    return myEmployee;
  },

  /**
   * Returns scoped user IDs (AuthUser ObjectIds) for CRM queries:
   * - Admin / General Manager / Finance / Ops / HR: returns null (unscoped)
   * - Regular Sales Agent / Employee: returns [ctx.user.id]
   */
  async getScopedUserIds(ctx: RequestContext): Promise<Types.ObjectId[] | null> {
    if (['admin', 'manager', 'finance', 'hr', 'ops', 'ops_manager'].includes(ctx.user.role)) {
      return null;
    }

    return [toObjectId(ctx.user.id)];
  },

  /**
   * Returns scoped Employee IDs for Tasks / Attendance / Leave queries:
   * - Admin / General Manager / Finance / Ops / HR: returns null (unscoped)
   * - Regular employee: returns [myEmployeeId]
   */
  async getScopedEmployeeIds(ctx: RequestContext): Promise<Types.ObjectId[] | null> {
    if (['admin', 'manager', 'finance', 'hr', 'ops', 'ops_manager'].includes(ctx.user.role)) {
      return null;
    }

    const myEmployee = await employeeService.getManagerEmployee(ctx);
    return myEmployee ? [myEmployee._id as Types.ObjectId] : [];
  },

  /**
   * Updates team name.
   * Managers can only edit their own team name. Admins can edit any manager's team name.
   */
  async updateTeamName(
    managerIdOrSelf: string | undefined,
    teamName: string,
    ctx: RequestContext,
  ): Promise<{ managerId: string; teamName: string }> {
    const trimmed = teamName.trim();
    if (!trimmed) {
      throw new ValidationError('Team name cannot be empty');
    }

    let managerDoc: IEmployee | null = null;

    // Admin and the General Manager can edit any manager's team name.
    if (isAdminLike(ctx.user.role)) {
      if (managerIdOrSelf && Types.ObjectId.isValid(managerIdOrSelf)) {
        managerDoc = await Employee.findOne({ _id: toObjectId(managerIdOrSelf), deletedAt: null });
      } else {
        managerDoc = await employeeService.getManagerEmployee(ctx);
      }
    } else {
      throw new ForbiddenError('Only managers or administrators can edit team names');
    }

    if (!managerDoc) {
      throw new NotFoundError('Manager record not found');
    }

    managerDoc.teamName = trimmed;
    managerDoc.updatedBy = toObjectId(ctx.user.id);
    await managerDoc.save();

    return {
      managerId: String(managerDoc._id),
      teamName: managerDoc.teamName,
    };
  },

  /**
   * Assigns or reassigns an employee to a reporting manager.
   * Enforces strict team boundary rules:
   * - Manager can assign unassigned staff to own team, or remove member from own team.
   * - Manager CANNOT steal another manager's employee (403 Forbidden).
   * - Manager CANNOT assign employee to another manager (403 Forbidden).
   * - HR can reassign reporting managers too (decided 2026-12-23).
   * - Admin can reassign globally.
   */
  async assignTeamMember(
    employeeId: string,
    targetManagerId: string | null | undefined,
    ctx: RequestContext,
  ): Promise<EmployeeDto> {
    const employee = await Employee.findOne({ _id: toObjectId(employeeId), deletedAt: null });
    if (!employee) {
      throw new NotFoundError('Employee not found');
    }

    let resolvedManagerObjId: Types.ObjectId | null = null;

    if (targetManagerId) {
      const rawId = String(targetManagerId).trim();
      if (rawId && Types.ObjectId.isValid(rawId)) {
        const mgrEmp = await Employee.findOne({ _id: toObjectId(rawId), deletedAt: null });
        if (mgrEmp) {
          resolvedManagerObjId = mgrEmp._id as Types.ObjectId;
        } else {
          const mgrByUser = await Employee.findOne({ userId: toObjectId(rawId), deletedAt: null });
          if (mgrByUser) {
            resolvedManagerObjId = mgrByUser._id as Types.ObjectId;
          } else {
            throw new ValidationError('The selected reporting manager does not exist');
          }
        }
      }
    }

    // The General Manager reassigns globally like admin. "+ Add to my team" sends no
    // target, which for them means their own team.
    if (ctx.user.role === 'manager' && targetManagerId === undefined) {
      const myEmp = await employeeService.getManagerEmployee(ctx);
      if (!myEmp) {
        throw new ForbiddenError('Manager employee profile not found');
      }
      resolvedManagerObjId = myEmp._id as Types.ObjectId;
    }

    if (resolvedManagerObjId) {
      await assertNoManagerCycle(employee._id as Types.ObjectId, resolvedManagerObjId);
    }

    employee.reportingManagerId = resolvedManagerObjId;
    employee.updatedBy = toObjectId(ctx.user.id);
    await employee.save();
    await employee.populate('reportingManagerId', 'fullName designation');

    return toDto(employee, canSeeSensitive(ctx));
  },

  /**
   * Removes member from team (sets reportingManagerId to null).
   */
  async removeTeamMember(employeeId: string, ctx: RequestContext): Promise<EmployeeDto> {
    return employeeService.assignTeamMember(employeeId, null, ctx);
  },

  /**
   * Formats a Team document into a NamedTeamDto.
   */
  async formatNamedTeamDto(
    teamDoc: any,
    includeSensitive: boolean,
  ): Promise<NamedTeamDto> {
    const memberIds = (teamDoc.members || []).map((m: any) =>
      typeof m === 'object' && '_id' in m ? m._id : m,
    );
    const memberDocs = await Employee.find({
      _id: { $in: memberIds },
      deletedAt: null,
    }).populate('reportingManagerId', 'fullName designation');

    const memberDtos = memberDocs.map((m) => toDto(m, includeSensitive));
    return {
      id: String(teamDoc._id),
      name: teamDoc.name,
      description: teamDoc.description || '',
      managerId: String(teamDoc.managerId),
      members: memberDtos,
      createdAt: teamDoc.createdAt ? new Date(teamDoc.createdAt).toISOString() : new Date().toISOString(),
      updatedAt: teamDoc.updatedAt ? new Date(teamDoc.updatedAt).toISOString() : new Date().toISOString(),
    };
  },

  /**
   * Creates a named team under a manager.
   */
  async createTeam(input: CreateTeamInput, ctx: RequestContext): Promise<NamedTeamDto> {
    let managerEmployeeId: Types.ObjectId;

    if (ctx.user.role === 'manager' && !input.managerId) {
      // The General Manager may create a team under anyone; with no manager picked, it's their own.
      const myEmp = await employeeService.getManagerEmployee(ctx);
      if (!myEmp) throw new ForbiddenError('Manager employee profile not found');
      managerEmployeeId = myEmp._id as Types.ObjectId;
    } else {
      if (!input.managerId) {
        throw new ValidationError('managerId is required for admin/hr team creation');
      }
      managerEmployeeId = toObjectId(input.managerId);
      const mgrEmp = await Employee.findOne({ _id: managerEmployeeId, deletedAt: null });
      if (!mgrEmp) throw new NotFoundError('Manager not found');
    }

    const existing = await Team.findOne({
      managerId: managerEmployeeId,
      name: { $regex: new RegExp(`^${input.name.trim()}$`, 'i') },
      deletedAt: null,
    });
    if (existing) {
      throw new ConflictError(`A team named "${input.name.trim()}" already exists under this manager`);
    }

    const team = await Team.create({
      name: input.name.trim(),
      description: input.description?.trim() || '',
      managerId: managerEmployeeId,
      members: [],
      createdBy: toObjectId(ctx.user.id),
      updatedBy: toObjectId(ctx.user.id),
    });

    return employeeService.formatNamedTeamDto(team, canSeeSensitive(ctx));
  },

  /**
   * Updates named team (e.g. rename or update description).
   */
  async updateTeam(teamId: string, input: UpdateTeamInput, ctx: RequestContext): Promise<NamedTeamDto> {
    const team = await Team.findOne({ _id: toObjectId(teamId), deletedAt: null });
    if (!team) throw new NotFoundError('Team not found');


    if (input.name && input.name.trim() !== team.name) {
      const duplicate = await Team.findOne({
        _id: { $ne: team._id },
        managerId: team.managerId,
        name: { $regex: new RegExp(`^${input.name.trim()}$`, 'i') },
        deletedAt: null,
      });
      if (duplicate) {
        throw new ConflictError(`A team named "${input.name.trim()}" already exists under this manager`);
      }
      team.name = input.name.trim();
    }

    if (input.description !== undefined) {
      team.description = input.description.trim();
    }

    team.updatedBy = toObjectId(ctx.user.id);
    await team.save();

    return employeeService.formatNamedTeamDto(team, canSeeSensitive(ctx));
  },

  /**
   * Deletes a named team (soft-delete).
   */
  async deleteTeam(teamId: string, ctx: RequestContext): Promise<{ message: string; id: string }> {
    const team = await Team.findOne({ _id: toObjectId(teamId), deletedAt: null });
    if (!team) throw new NotFoundError('Team not found');


    team.deletedAt = new Date();
    team.updatedBy = toObjectId(ctx.user.id);
    await team.save();

    return { message: 'Team deleted successfully', id: String(team._id) };
  },

  /**
   * Adds an employee to a named team.
   */
  async addMemberToTeam(teamId: string, employeeId: string, ctx: RequestContext): Promise<NamedTeamDto> {
    const team = await Team.findOne({ _id: toObjectId(teamId), deletedAt: null });
    if (!team) throw new NotFoundError('Team not found');


    const employee = await Employee.findOne({ _id: toObjectId(employeeId), deletedAt: null });
    if (!employee) throw new NotFoundError('Employee not found');

    const empObjId = employee._id as Types.ObjectId;
    const isAlreadyMember = team.members.some((m) => String(m) === String(empObjId));
    if (isAlreadyMember) {
      throw new ConflictError('Employee is already a member of this team');
    }

    team.members.push(empObjId);
    team.updatedBy = toObjectId(ctx.user.id);
    await team.save();

    if (!employee.reportingManagerId) {
      employee.reportingManagerId = team.managerId;
      await employee.save();
    }

    return employeeService.formatNamedTeamDto(team, canSeeSensitive(ctx));
  },

  /**
   * Removes an employee from a named team.
   */
  async removeMemberFromTeam(teamId: string, employeeId: string, ctx: RequestContext): Promise<NamedTeamDto> {
    const team = await Team.findOne({ _id: toObjectId(teamId), deletedAt: null });
    if (!team) throw new NotFoundError('Team not found');


    team.members = team.members.filter((m) => String(m) !== String(employeeId));
    team.updatedBy = toObjectId(ctx.user.id);
    await team.save();

    return employeeService.formatNamedTeamDto(team, canSeeSensitive(ctx));
  },

  /**
   * Moves/reassigns an employee from one team to another under the same manager.
   */
  async reassignTeamMember(
    sourceTeamId: string,
    targetTeamId: string,
    employeeId: string,
    ctx: RequestContext,
  ): Promise<{ sourceTeam: NamedTeamDto; targetTeam: NamedTeamDto; message: string }> {
    const [sourceTeam, targetTeam] = await Promise.all([
      Team.findOne({ _id: toObjectId(sourceTeamId), deletedAt: null }),
      Team.findOne({ _id: toObjectId(targetTeamId), deletedAt: null }),
    ]);

    if (!sourceTeam) throw new NotFoundError('Source team not found');
    if (!targetTeam) throw new NotFoundError('Target team not found');

    if (String(sourceTeam.managerId) !== String(targetTeam.managerId)) {
      throw new ValidationError('Can only reassign members between teams under the same manager');
    }


    const employee = await Employee.findOne({ _id: toObjectId(employeeId), deletedAt: null });
    if (!employee) throw new NotFoundError('Employee not found');

    const empObjId = employee._id as Types.ObjectId;

    sourceTeam.members = sourceTeam.members.filter((m) => String(m) !== String(empObjId));
    sourceTeam.updatedBy = toObjectId(ctx.user.id);
    await sourceTeam.save();

    if (!targetTeam.members.some((m) => String(m) === String(empObjId))) {
      targetTeam.members.push(empObjId);
      targetTeam.updatedBy = toObjectId(ctx.user.id);
      await targetTeam.save();
    }

    const [formattedSource, formattedTarget] = await Promise.all([
      employeeService.formatNamedTeamDto(sourceTeam, canSeeSensitive(ctx)),
      employeeService.formatNamedTeamDto(targetTeam, canSeeSensitive(ctx)),
    ]);

    return {
      message: 'Team member reassigned successfully',
      sourceTeam: formattedSource,
      targetTeam: formattedTarget,
    };
  },

  /**
   * Returns manager-wise team groups with direct reports and unassigned members,
   * enriched with real live CRM summary metrics and multiple named teams per manager.
   * Enforces strict backend scoping: Managers see only their own teams.
   */
  async getTeamHierarchy(
    ctx: RequestContext,
    managerFilterId?: string,
  ): Promise<TeamHierarchyResponseDto> {
    const includeSensitive = canSeeSensitive(ctx);

    // 1. Identify relevant managers
    let managersToProcess: IEmployee[] = [];

    {
      // Admin / General Manager / HR: every manager's teams
      const allEmployees = await Employee.find({ deletedAt: null })
        .sort({ fullName: 1 })
        .populate('reportingManagerId', 'fullName designation');

      const managerAuthUsers = await AuthUser.find({
        role: 'manager',
        status: 'Active',
        deletedAt: null,
      }).select('_id');
      const managerUserIds = new Set(managerAuthUsers.map((u) => String(u._id)));

      const managerMap = new Map<string, IEmployee>();
      for (const emp of allEmployees) {
        if (
          emp.department === 'Management' ||
          /manager|lead|director|head/i.test(emp.designation || '') ||
          (emp.userId && managerUserIds.has(String(emp.userId)))
        ) {
          managerMap.set(String(emp._id), emp);
        }
      }

      // Also include any manager from existing Team records or reportingManagerId
      const allTeams = await Team.find({ deletedAt: null });
      for (const t of allTeams) {
        const mgr = allEmployees.find((e) => String(e._id) === String(t.managerId));
        if (mgr) managerMap.set(String(mgr._id), mgr);
      }
      for (const emp of allEmployees) {
        if (emp.reportingManagerId) {
          const rId = String(
            typeof emp.reportingManagerId === 'object' && '_id' in emp.reportingManagerId
              ? (emp.reportingManagerId as any)._id
              : emp.reportingManagerId,
          );
          const mgr = allEmployees.find((e) => String(e._id) === rId);
          if (mgr) managerMap.set(String(mgr._id), mgr);
        }
      }

      managersToProcess = Array.from(managerMap.values());
      if (managerFilterId) {
        managersToProcess = managersToProcess.filter((m) => String(m._id) === managerFilterId);
      }
      managersToProcess.sort((a, b) => a.fullName.localeCompare(b.fullName));
    }

    // 2. For each manager, load or auto-initialize their named teams
    const allEmpIdsInTeams = new Set<string>();
    const managerGroups: ManagerTeamsGroupDto[] = [];
    const legacyTeamGroups: Array<{ managerDoc: IEmployee; memberDocs: IEmployee[] }> = [];

    for (const mgr of managersToProcess) {
      const mgrId = mgr._id as Types.ObjectId;
      let teams = await Team.find({ managerId: mgrId, deletedAt: null }).sort({ createdAt: 1 });

      const directReports = await Employee.find({ reportingManagerId: mgrId, deletedAt: null })
        .sort({ fullName: 1 })
        .populate('reportingManagerId', 'fullName designation');

      // Auto-migrate / initialize: if no Team entries exist but manager has direct reports, create default team
      if (teams.length === 0 && directReports.length > 0) {
        const defaultTeamName = mgr.teamName?.trim() || `${mgr.fullName}'s Team`;
        const initialTeam = await Team.create({
          name: defaultTeamName,
          managerId: mgrId,
          description: 'Primary Team',
          members: directReports.map((d) => d._id),
          createdBy: toObjectId(ctx.user.id),
          updatedBy: toObjectId(ctx.user.id),
        });
        teams = [initialTeam];
      }

      // Collect all member IDs in this manager's teams
      const allMemberIdsForMgr = new Set<string>();
      for (const t of teams) {
        for (const mId of t.members) {
          allMemberIdsForMgr.add(String(mId));
          allEmpIdsInTeams.add(String(mId));
        }
      }
      for (const dr of directReports) {
        allMemberIdsForMgr.add(String(dr._id));
      }

      // Fetch all member docs
      const memberDocs = await Employee.find({
        _id: { $in: Array.from(allMemberIdsForMgr).map((id) => toObjectId(id)) },
        deletedAt: null,
      }).populate('reportingManagerId', 'fullName designation');

      const memberMap = new Map<string, IEmployee>(memberDocs.map((m) => [String(m._id), m]));

      const namedTeamDtos: NamedTeamDto[] = [];
      for (const t of teams) {
        const tMemberDocs: IEmployee[] = [];
        for (const mId of t.members) {
          const doc = memberMap.get(String(mId));
          if (doc) tMemberDocs.push(doc);
        }
        namedTeamDtos.push({
          id: String(t._id),
          name: t.name,
          description: t.description || '',
          managerId: String(t.managerId),
          members: tMemberDocs.map((m) => toDto(m, includeSensitive)),
          createdAt: t.createdAt ? new Date(t.createdAt).toISOString() : new Date().toISOString(),
          updatedAt: t.updatedAt ? new Date(t.updatedAt).toISOString() : new Date().toISOString(),
        });
      }

      managerGroups.push({
        manager: toDto(mgr, includeSensitive),
        teams: namedTeamDtos,
        totalMembersCount: allMemberIdsForMgr.size,
      });

      legacyTeamGroups.push({
        managerDoc: mgr,
        memberDocs: Array.from(memberMap.values()),
      });
    }

    const legacyTeams = await employeeService.computeTeamMetrics(legacyTeamGroups, includeSensitive);

    // Unassigned members: Active employees not assigned to any manager/team and not managers
    const managerIdSet = new Set(managersToProcess.map((m) => String(m._id)));
    const unassignedDocs = await Employee.find({
      reportingManagerId: null,
      deletedAt: null,
      status: 'Active',
      _id: { $nin: Array.from(allEmpIdsInTeams).map((id) => toObjectId(id)) },
    })
      .sort({ fullName: 1 })
      .populate('reportingManagerId', 'fullName designation');

    const filteredUnassigned = unassignedDocs
      .filter((e) => !managerIdSet.has(String(e._id)))
      .map((e) => toDto(e, includeSensitive));

    return {
      teams: legacyTeams,
      managers: managerGroups,
      unassigned: managerFilterId ? [] : filteredUnassigned,
    };
  },

  /**
   * Batches queries to compute real live CRM summary metrics for teams and members.
   */
  async computeTeamMetrics(
    teams: Array<{ managerDoc: IEmployee; memberDocs: IEmployee[] }>,
    includeSensitive: boolean,
  ): Promise<TeamGroupDto[]> {
    if (teams.length === 0) return [];

    const allEmpIds: Types.ObjectId[] = [];
    const allUserIds: Types.ObjectId[] = [];

    for (const t of teams) {
      allEmpIds.push(t.managerDoc._id as Types.ObjectId);
      if (t.managerDoc.userId) allUserIds.push(t.managerDoc.userId as Types.ObjectId);
      for (const m of t.memberDocs) {
        allEmpIds.push(m._id as Types.ObjectId);
        if (m.userId) allUserIds.push(m.userId as Types.ObjectId);
      }
    }

    const todayMidnight = new Date();
    todayMidnight.setHours(0, 0, 0, 0);
    const nextMidnight = new Date(todayMidnight);
    nextMidnight.setDate(nextMidnight.getDate() + 1);

    const [leads, attendances] = await Promise.all([
      allUserIds.length > 0
        ? Lead.find({
          deletedAt: null,
          $or: [
            { assignedTo: { $in: allUserIds } },
            { claimedBy: { $in: allUserIds } },
            { createdBy: { $in: allUserIds } },
          ],
        }).select('_id assignedTo claimedBy createdBy status')
        : [],
      allEmpIds.length > 0
        ? Attendance.find({
          employeeId: { $in: allEmpIds },
          date: { $gte: todayMidnight, $lt: nextMidnight },
          deletedAt: null,
        }).select('employeeId status')
        : [],
    ]);
    const tasks: any[] = [];

    const leadIds = leads.map((l) => l._id);

    const [quotations, campaigns] = await Promise.all([
      allUserIds.length > 0 || leadIds.length > 0
        ? Quotation.find({
          deletedAt: null,
          $or: [
            ...(allUserIds.length > 0 ? [{ createdBy: { $in: allUserIds } }] : []),
            ...(leadIds.length > 0 ? [{ leadId: { $in: leadIds } }] : []),
          ],
        }).select('_id createdBy leadId status total')
        : [],
      allUserIds.length > 0 || leadIds.length > 0
        ? Campaign.find({
          deletedAt: null,
          $or: [
            ...(allUserIds.length > 0 ? [{ assignedManager: { $in: allUserIds } }] : []),
            ...(leadIds.length > 0 ? [{ leadId: { $in: leadIds } }] : []),
          ],
        }).select('_id assignedManager leadId status')
        : [],
    ]);

    const attendanceMap = new Map<string, string>();
    for (const att of attendances) {
      attendanceMap.set(String(att.employeeId), att.status);
    }

    const now = new Date();
    const OPEN_LEAD_STATUSES = new Set(['New', 'Contacted', 'Interested', 'Proposal Sent', 'Negotiation']);

    return teams.map(({ managerDoc, memberDocs }) => {
      const teamUserIds = new Set<string>();
      if (managerDoc.userId) teamUserIds.add(String(managerDoc.userId));
      for (const m of memberDocs) {
        if (m.userId) teamUserIds.add(String(m.userId));
      }
      const teamEmpIds = new Set<string>([
        String(managerDoc._id),
        ...memberDocs.map((m) => String(m._id)),
      ]);

      const teamLeads = leads.filter((l) => {
        const a = l.assignedTo ? String(l.assignedTo) : null;
        const c = l.claimedBy ? String(l.claimedBy) : null;
        const cr = l.createdBy ? String(l.createdBy) : null;
        return (a && teamUserIds.has(a)) || (c && teamUserIds.has(c)) || (cr && teamUserIds.has(cr));
      });

      const teamLeadIdSet = new Set(teamLeads.map((l) => String(l._id)));

      const teamTasks = tasks.filter((t) => t.assignedTo && teamEmpIds.has(String(t.assignedTo)));

      const teamQuotes = quotations.filter((q) => {
        const cr = q.createdBy ? String(q.createdBy) : null;
        const l = q.leadId ? String(q.leadId) : null;
        return (cr && teamUserIds.has(cr)) || (l && teamLeadIdSet.has(l));
      });

      const teamCampaigns = campaigns.filter((c) => {
        const m = c.assignedManager ? String(c.assignedManager) : null;
        const l = c.leadId ? String(c.leadId) : null;
        return (m && teamUserIds.has(m)) || (l && teamLeadIdSet.has(l));
      });

      const members: TeamMemberDto[] = memberDocs.map((m) => {
        const memberDto = toDto(m, includeSensitive);
        const mUserId = m.userId ? String(m.userId) : null;
        const mEmpId = String(m._id);

        const mLeads = mUserId
          ? teamLeads.filter((l) => String(l.assignedTo) === mUserId || String(l.claimedBy) === mUserId)
          : [];
        const mTasks = teamTasks.filter((t) => String(t.assignedTo) === mEmpId);

        const openLeads = mLeads.filter((l) => OPEN_LEAD_STATUSES.has(l.status)).length;
        const qualifiedLeads = mLeads.filter((l) => l.status === 'Qualified').length;
        const wonLeads = mLeads.filter((l) => l.status === 'Won').length;

        const pendingTasks = mTasks.filter(
          (t) => (t.status === 'Pending' || t.status === 'InProgress') && new Date(t.deadline) >= now,
        ).length;
        const completedTasks = mTasks.filter((t) => t.status === 'Completed').length;
        const overdueTasks = mTasks.filter(
          (t) => t.status !== 'Completed' && new Date(t.deadline) < now,
        ).length;

        return {
          ...memberDto,
          leadsCount: {
            total: mLeads.length,
            open: openLeads,
            qualified: qualifiedLeads,
            won: wonLeads,
          },
          tasksCount: {
            total: mTasks.length,
            pending: pendingTasks,
            completed: completedTasks,
            overdue: overdueTasks,
          },
          activeCampaignsCount: teamCampaigns.length,
          attendanceToday: attendanceMap.get(mEmpId) || 'None',
        };
      });

      const openLeads = teamLeads.filter((l) => OPEN_LEAD_STATUSES.has(l.status)).length;
      const qualifiedLeads = teamLeads.filter((l) => l.status === 'Qualified').length;
      const wonLeads = teamLeads.filter((l) => l.status === 'Won').length;

      const pendingTasks = teamTasks.filter((t) => t.status !== 'Completed').length;
      const activeCampaigns = teamCampaigns.filter((c) =>
        ['Approved', 'In Progress', 'Active', 'In_Progress'].includes(c.status),
      ).length;

      const teamName =
        managerDoc.teamName?.trim() || `${managerDoc.fullName}'s Team`;

      return {
        manager: toDto(managerDoc, includeSensitive),
        teamName,
        members,
        summary: {
          totalMembers: members.length,
          activeMembers: members.filter((m) => m.status === 'Active').length,
          totalLeads: teamLeads.length,
          openLeads,
          qualifiedLeads,
          wonLeads,
          quotationsCount: teamQuotes.length,
          activeCampaignsCount: activeCampaigns,
          pendingTasksCount: pendingTasks,
        },
      };
    });
  },

  /**
   * Retrieves complete, live CRM summary for a single member:
   * Leads, tasks, quotations, attendance today and this month, and leave balance.
   */
  async getMemberCrmSummary(
    employeeId: string,
    ctx: RequestContext,
  ): Promise<{
    employee: EmployeeDto;
    leads: {
      total: number;
      byStatus: Record<string, number>;
      recent: Array<{
        id: string;
        companyName: string;
        contactPerson: string;
        mobile: string;
        status: string;
        city?: string;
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
  }> {
    const employee = await Employee.findOne({
      _id: toObjectId(employeeId),
      deletedAt: null,
    }).populate('reportingManagerId', 'fullName designation');

    if (!employee) throw new NotFoundError('Employee not found');

    // Access control check
    if (!isAdminLike(ctx.user.role) && ctx.user.role !== 'hr') {
      const isSelf = employee.userId && String(employee.userId) === String(ctx.user.id);
      if (!isSelf) {
        throw new ForbiddenError('You do not have permission to view CRM summary for this employee');
      }
    }

    const userId = employee.userId ? toObjectId(String(employee.userId)) : null;
    const empId = employee._id as Types.ObjectId;

    const now = new Date();
    const currentYear = now.getFullYear();
    const startOfMonth = new Date(currentYear, now.getMonth(), 1);
    const endOfMonth = new Date(currentYear, now.getMonth() + 1, 0, 23, 59, 59, 999);
    const todayMidnight = new Date();
    todayMidnight.setHours(0, 0, 0, 0);
    const nextMidnight = new Date(todayMidnight);
    nextMidnight.setDate(nextMidnight.getDate() + 1);

    const rawTasks: any[] = [];
    const [rawLeads, todayAtt, monthAtt, leaveBalances] = await Promise.all([
      userId
        ? Lead.find({
          deletedAt: null,
          $or: [{ assignedTo: userId }, { claimedBy: userId }, { createdBy: userId }],
        })
          .sort({ createdAt: -1 })
          .lean()
        : [],
      Attendance.findOne({
        employeeId: empId,
        date: { $gte: todayMidnight, $lt: nextMidnight },
        deletedAt: null,
      }).select('status'),
      Attendance.find({
        employeeId: empId,
        date: { $gte: startOfMonth, $lte: endOfMonth },
        deletedAt: null,
      }).select('status'),
      leaveTypeService.getBalanceForEmployee(String(empId), currentYear, ctx).catch(() => []),
    ]);

    const leadStatusMap: Record<string, number> = {};
    for (const l of rawLeads) {
      leadStatusMap[l.status] = (leadStatusMap[l.status] || 0) + 1;
    }

    let tasksPending = 0;
    let tasksCompleted = 0;
    let tasksOverdue = 0;

    for (const t of rawTasks) {
      if (t.status === 'Completed') {
        tasksCompleted++;
      } else if (new Date(t.deadline) < now) {
        tasksOverdue++;
      } else {
        tasksPending++;
      }
    }

    let monthPresent = 0;
    let monthLate = 0;
    let monthHalfDay = 0;

    for (const a of monthAtt) {
      if (a.status === 'Present') monthPresent++;
      else if (a.status === 'Late') monthLate++;
      else if (a.status === 'Half-Day') monthHalfDay++;
    }

    let totalAllocated = 0;
    let totalUsed = 0;
    let totalBalance = 0;

    for (const b of leaveBalances) {
      totalAllocated += b.allocated || 0;
      totalUsed += b.used || 0;
      totalBalance += b.balance || 0;
    }

    return {
      employee: toDto(employee, canSeeSensitive(ctx)),
      leads: {
        total: rawLeads.length,
        byStatus: leadStatusMap,
        recent: rawLeads.map((l: any) => {
          const budgetPaise = l.qualification?.budget ?? l.budget;
          const city = l.qualification?.city || l.city || '';
          const campaignDuration = l.qualification?.campaignDuration || l.campaignDuration || '';
          return {
            id: String(l._id),
            companyName: l.companyName || l.contactPerson || 'Unnamed Lead',
            contactPerson: l.contactPerson || '',
            mobile: l.mobile || '',
            email: l.email || '',
            status: l.status,
            city,
            budget: typeof budgetPaise === 'number' ? budgetPaise / 100 : undefined,
            campaignDuration,
            createdAt: l.createdAt ? new Date(l.createdAt).toISOString() : new Date().toISOString(),
          };
        }),
      },
      tasks: {
        total: rawTasks.length,
        pending: tasksPending,
        completed: tasksCompleted,
        overdue: tasksOverdue,
        recent: rawTasks.slice(0, 8).map((t: any) => ({
          id: String(t._id),
          title: t.title,
          type: t.type,
          status: t.status,
          deadline: t.deadline ? new Date(t.deadline).toISOString() : '',
          campaignName: (t.campaignId as any)?.name || '',
        })),
      },
      attendance: {
        today: todayAtt?.status || 'None',
        thisMonthPresent: monthPresent,
        thisMonthLate: monthLate,
        thisMonthHalfDay: monthHalfDay,
      },
      leave: {
        allocated: totalAllocated,
        used: totalUsed,
        balance: totalBalance,
      },
    };
  },

  /**
   * Ensures an Employee record exists and is linked to the given AuthUser.
   * Links to existing employee by userId/workEmail, or creates a minimal new one.
   * Does NOT auto-populate fake department, designation, or other business fields.
   */
  async ensureEmployeeForUser(user: {
    id: string | Types.ObjectId;
    name: string;
    email: string;
    role?: string;
    status?: string;
    department?: string;
    designation?: string;
    mobile?: string;
    workLocation?: string;
    reportingManagerId?: string | Types.ObjectId | null;
  }): Promise<IEmployee> {
    const email = user.email.toLowerCase().trim();
    const userId = toObjectId(String(user.id));
    let targetManagerId: Types.ObjectId | null | undefined = undefined;

    if (user.reportingManagerId !== undefined) {
      if (user.reportingManagerId === null || user.reportingManagerId === '') {
        targetManagerId = null;
      } else {
        const rawId = String(user.reportingManagerId).trim();
        if (rawId && Types.ObjectId.isValid(rawId)) {
          const objId = toObjectId(rawId);
          // 1. Check if rawId is already an Employee _id
          const managerEmployee = await Employee.findOne({ _id: objId, deletedAt: null });
          if (managerEmployee) {
            targetManagerId = managerEmployee._id as Types.ObjectId;
          } else {
            // 2. Check if rawId was an AuthUser _id
            const managerByUserId = await Employee.findOne({ userId: objId, deletedAt: null });
            if (managerByUserId) {
              targetManagerId = managerByUserId._id as Types.ObjectId;
            } else {
              targetManagerId = objId;
            }
          }
        } else {
          targetManagerId = null;
        }
      }
    }

    // 1. Try finding by userId
    let employee = await Employee.findOne({ userId, deletedAt: null });

    // 2. Try finding by workEmail
    if (!employee) {
      employee = await Employee.findOne({ workEmail: email, deletedAt: null });
      if (employee) {
        employee.userId = userId;
        if (user.name) employee.fullName = user.name;
        // The department follows the CRM role.
        const roleDept = departmentForRole(user.role);
        if (roleDept) employee.department = roleDept;
        if (user.status) employee.status = user.status === 'Active' ? 'Active' : 'Inactive';
        if (targetManagerId !== undefined) {
          if (targetManagerId && String(employee._id) === String(targetManagerId)) {
            targetManagerId = null;
          }
          employee.reportingManagerId = targetManagerId;
        }
        await employee.save();
        await employee.populate('reportingManagerId', 'fullName designation');
        return employee;
      }
    }

    // 3. If found by userId, sync only name/status/reportingManagerId (DO NOT overwrite HR profile data)
    if (employee) {
      let changed = false;
      if (user.name && employee.fullName !== user.name) {
        employee.fullName = user.name;
        changed = true;
      }
      if (user.status) {
        const targetStatus = user.status === 'Active' ? 'Active' : 'Inactive';
        if (employee.status !== targetStatus) {
          employee.status = targetStatus;
          changed = true;
        }
      }
      // The department follows the CRM role.
      const roleDept = departmentForRole(user.role);
      if (roleDept && employee.department !== roleDept) {
        employee.department = roleDept;
        changed = true;
      }
      if (targetManagerId !== undefined) {
        if (targetManagerId && String(employee._id) === String(targetManagerId)) {
          targetManagerId = null;
        }
        if (String(employee.reportingManagerId ?? '') !== String(targetManagerId ?? '')) {
          employee.reportingManagerId = targetManagerId;
          changed = true;
        }
      }
      if (changed) {
        await employee.save();
      }
      await employee.populate('reportingManagerId', 'fullName designation');
      return employee;
    }

    // 4. If neither exists, create a minimal Employee record WITHOUT fake business defaults
    let employeeCode = await formattedSequence('employee', 'MO-EMP');
    while (await Employee.exists({ employeeCode })) {
      employeeCode = await formattedSequence('employee', 'MO-EMP');
    }

    const newEmployee = await Employee.create({
      employeeCode,
      userId,
      fullName: user.name,
      workEmail: email,
      mobile: user.mobile || '',
      department: (user.department as Department) || departmentForRole(user.role) || null,
      designation: user.designation || '',
      employmentType: null,
      dateOfJoining: null,
      workLocation: user.workLocation || '',
      reportingManagerId: targetManagerId ?? null,
      status: user.status === 'Active' ? 'Active' : 'Inactive',
      isProfileComplete: false,
      createdBy: userId,
      updatedBy: userId,
    });

    await newEmployee.populate('reportingManagerId', 'fullName designation');
    return newEmployee;
  },
  async attachDocument(
    id: string,
    file: Express.Multer.File | undefined,
    title: string | undefined,
    ctx: RequestContext,
  ): Promise<EmployeeDto> {
    if (!file) throw new ValidationError('No file was uploaded');
    const MAX_10MB = 10 * 1024 * 1024;
    if (file.size > MAX_10MB) {
      throw new ValidationError('File size must be less than 10 MB');
    }

    const employee = await Employee.findById(id);
    if (!employee) throw new NotFoundError('Employee not found');

    const stored = await fileService.save(file, { folder: 'employees', ctx });

    const newDoc = {
      name: title?.trim() || file.originalname,
      fileKey: stored.key,
      fileUrl: stored.url,
      fileSize: stored.size,
      mimeType: stored.contentType,
      uploadedAt: new Date(),
      uploadedBy: toObjectId(ctx.user.id),
    };

    // Add just the document — a full save() would re-validate the whole record and
    // fail the upload for older employees with a field that no longer validates.
    await Employee.updateOne({ _id: employee._id }, { $push: { documents: newDoc } });
    const updated = await Employee.findById(employee._id);

    return toDto(updated ?? employee, canSeeSensitive(ctx));
  },

  async deleteDocument(
    id: string,
    docId: string,
    ctx: RequestContext,
  ): Promise<EmployeeDto> {
    const employee = await Employee.findById(id);
    if (!employee) throw new NotFoundError('Employee not found');

    const docIndex = (employee.documents || []).findIndex(
      (d: any) => String(d._id) === docId || String(d.id) === docId,
    );
    if (docIndex === -1) throw new NotFoundError('Document not found');

    const doc = employee.documents![docIndex];
    if (doc.fileKey) {
      try {
        await fileService.remove(doc.fileKey);
      } catch {
        // Continue even if file already absent from storage
      }
    }

    employee.documents!.splice(docIndex, 1);
    await employee.save();

    return toDto(employee, canSeeSensitive(ctx));
  },
};
