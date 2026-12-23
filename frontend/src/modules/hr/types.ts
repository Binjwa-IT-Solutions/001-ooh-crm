export type AttendanceStatus = 'Present' | 'Absent' | 'Leave' | 'Break' | 'Half-Day' | 'Late';
export type WorkType = 'Office' | 'Remote' | 'Field Visit';
export type LeaveStatus = 'Pending' | 'Approved' | 'Rejected' | 'Cancelled';

export interface EmployeeRef {
  id: string;
  _id?: string;
  name?: string;
  fullName?: string;
  department?: string;
  employeeCode?: string;
  workEmail?: string;
  [key: string]: unknown;
}

export interface IGps {
  lat: number;
  lng: number;
}

export interface BreakRecord {
  type: 'Lunch' | 'Tea' | 'Other';
  startTime: string | number | Date;
  /** Empty while the break is still running. */
  endTime?: string | number | Date | null;
  durationMinutes: number;
}

export interface ShiftSnapshot {
  name?: string;
  startTime?: string;
  endTime?: string;
  requiredHours?: number;
  /** Grace minutes in force at check-in. Missing on older records. */
  graceMinutes?: number;
}

/** Someone on the team attendance screen (no salary or personal data). */
export interface TeamMember {
  id: string;
  fullName: string;
  employeeCode: string;
  department: string;
  designation: string;
  workEmail: string;
  avatar: string | null;
  status: string;
}

export interface Attendance {
  id: string;
  _id?: string;
  employeeId: EmployeeRef | string;
  date: string;
  checkInTime?: string;
  checkOutTime?: string;
  checkInGps?: IGps;
  checkOutGps?: IGps;
  totalHours?: number;
  actualHours?: number;
  overtimeHours?: number;
  totalBreakMinutes?: number;
  breaks?: BreakRecord[];
  shiftDetails?: ShiftSnapshot;
  workType: WorkType;
  status: AttendanceStatus;
  /** Checked in after the grace period; stays set when status is 'Half-Day'. Missing on older records. */
  isLate?: boolean;
  /** Minutes after shift start at check-in (0 when on time). Missing on older records. */
  lateMinutes?: number;
  deviceInfo?: string;
  reviewNotes?: string;
}

export type QuotaPeriod = 'Monthly' | 'Yearly' | 'Unlimited';

export interface LeaveType {
  id: string;
  _id?: string;
  name: string;
  code: string;
  /** Monthly = quotaDays credited every month · Yearly = quotaDays per year · Unlimited */
  quotaPeriod: QuotaPeriod;
  quotaDays: number;
  /** Derived: days per full year (null = unlimited) */
  annualQuota: number | null;
  carryForward: boolean;
  /** 0 = no limit */
  maxCarryForward: number;
  /** Carried days must be used within N months of the new year (null = whole year) */
  carryForwardExpiryMonths: number | null;
  /** Monthly leave: the most days a person can hold at once (0 = no cap) */
  maxBalance: number;
  encashable: boolean;
  requiresDocument: boolean;
  status: 'Active' | 'Inactive';
}

export interface LeaveRequest {
  id: string;
  _id?: string;
  employeeId: EmployeeRef | string;
  leaveTypeId: LeaveType | string;
  fromDate: string;
  toDate: string;
  days: number;
  reason: string;
  status: LeaveStatus;
  documentUrl?: string;
  approverId?: string;
  rejectionReason?: string;
  approvedAt?: string | null;
  /** Who approved / rejected it, e.g. "Priya Sharma" + "HR". */
  decidedByName?: string;
  decidedByRole?: string;
  decidedAt?: string | null;
  /** Probation leave — approved normally but not taken from the allocated leave pool. */
  outsideQuota?: boolean;
  employeeName?: string;
  employeeCode?: string;
  department?: string;
  leaveTypeName?: string;
  allocated?: number;
  used?: number;
  remaining?: number;
  attendance?: Array<{
    id: string;
    date: string;
    checkInTime?: string;
    checkOutTime?: string;
    totalHours?: number;
    status: string;
    workType: WorkType;
  }>;
  createdAt: string;
}

export interface LeaveBalance {
  id: string;
  employeeId: string;
  leaveTypeId: string;
  leaveTypeName: string;
  year: number;
  allocated: number;
  used: number;
  carriedForward: number;
  balance: number;
  unlimited?: boolean;
  quotaPeriod?: QuotaPeriod;
  quotaDays?: number;
  yearEntitlement?: number | null;
  carriedExpiresOn?: string | null;
  carriedExpired?: boolean;
}

export interface EmployeeLeaveSummary {
  year: number;
  balances: LeaveBalance[];
  stats: {
    presentDays: number;
    lateDays: number;
    halfDays: number;
    approvedLeaveDays: number;
    unapprovedAbsenceDays: number;
    workingDaysSoFar: number;
  };
  approvedLeaves: Array<{
    id: string;
    type: string;
    fromDate: string;
    toDate: string;
    days: number;
    reason: string;
    decidedByName?: string;
    decidedByRole?: string;
    decidedAt: string | null;
    upcoming: boolean;
  }>;
  pendingLeaves: Array<{ id: string; type: string; fromDate: string; toDate: string; days: number }>;
  rejectedLeaves: number;
  unapprovedAbsences: Array<{ date: string; markedAbsent: boolean }>;
}

export interface Holiday {
  id: string;
  name: string;
  date: string;
  description?: string;
}

export interface DayAttendanceDetail {
  status: string;
  checkInTime?: string | Date;
  checkOutTime?: string | Date;
  totalHours?: number;
  actualHours?: number;
  overtimeHours?: number;
  totalBreakMinutes?: number;
  breaks?: BreakRecord[];
  shiftDetails?: ShiftSnapshot;
  isLate?: boolean;
  lateMinutes?: number;
  workType?: string;
  location?: string;
}

export interface MonthlyRegisterRow {
  employee: EmployeeRef;
  attendance: Record<string | number, string>;
  details?: Record<string | number, DayAttendanceDetail>;
}

export interface AbsenceRow {
  date: string;
  employee: EmployeeRef;
  status: string;
}

export interface OvertimeRow {
  employee: EmployeeRef;
  daysCount: number;
  totalOvertimeHours: number;
  avgMinutesPerDay: number;
  records: Array<{
    date: string;
    actualHours: number;
    overtimeHours: number;
    checkInTime?: string;
    checkOutTime?: string;
  }>;
}

export type CandidateStatus = 'Scheduled' | 'Interviewed' | 'Selected' | 'Rejected' | 'On Hold';

export interface InterviewRound {
  _id?: string;
  roundNumber?: number;
  roundName?: string;
  interviewDate: string;
  interviewedBy: { _id: string; name: string; role?: string } | string;
  notes?: string | null;
  status?: string | null;
  createdAt?: string;
}

export interface Candidate {
  _id: string;
  name: string;
  email: string;
  mobile: string;
  position: string;
  interviewDate: string;
  interviewedBy?: { _id: string; name: string; role?: string } | string;
  status: CandidateStatus;
  resumeFileKey?: string | null;
  resumeUrl?: string | null;
  notes?: string | null;
  interviewRounds?: InterviewRound[];
  createdAt?: string;
  updatedAt?: string;
}

export interface CandidateListQuery {
  search?: string;
  status?: CandidateStatus | '';
  position?: string;
  resume?: 'all' | 'available' | 'none';
  startDate?: string;
  endDate?: string;
  page?: number;
  pageSize?: number;
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
}
