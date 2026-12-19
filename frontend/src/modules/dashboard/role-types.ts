/** Shapes returned by /api/dashboard/me, /hr and /ops (see backend role-dashboards.service.ts). */

export interface Holiday {
  name: string;
  date: string;
}

export type MyDashboard =
  | { hasProfile: false; holidays: Holiday[] }
  | {
      hasProfile: true;
      employee: { name: string; department: string | null; designation: string };
      today: {
        status: string | null;
        checkInTime: string | null;
        checkOutTime: string | null;
        lateMinutes: number | null;
        isSunday: boolean;
      };
      month: {
        workingDays: number;
        present: number;
        late: number;
        halfDay: number;
        leave: number;
        absent: number;
        hoursWorked: number;
        avgCheckInMinutes: number | null;
        avgLateMinutes: number | null;
        /** Sum of minutes late across all late check-ins this month. */
        totalLateMinutes: number;
      };
      leave: {
        balances: { type: string; balance: number; allocated: number; used: number }[];
        pending: number;
        next: { type: string; fromDate: string; toDate: string; days: number } | null;
      };
      tasks: {
        open: number;
        overdue: number;
        items: { id: string; title: string; type: string; status: string; deadline: string }[];
      };
      holidays: Holiday[];
    };

export interface HrDashboardData {
  /** Everyone on probation; endingSoon = ending within 30 days or overdue (negative daysLeft). */
  probation: {
    total: number;
    endingSoon: { id: string; name: string; department: string | null; endDate: string; daysLeft: number }[];
  };
  /** Everyone on an internship; endingSoon = within 30 days or overdue. */
  internship?: {
    total: number;
    endingSoon: { id: string; name: string; department: string | null; endDate: string; daysLeft: number }[];
  };
  today: {
    date: string;
    isSunday: boolean;
    total: number;
    checkedIn: number;
    late: number;
    onLeave: number;
    notCheckedIn: number;
    stillWorking: number;
    /** Name of today's holiday, if any. */
    holiday?: string | null;
  };
  /** Attendance so far this month (active + on-notice people). */
  month?: {
    workingDays: number;
    /** Person-days with a check-in. */
    attended: number;
    present: number;
    late: number;
    halfDay: number;
    absent: number;
    leave: number;
    /** Person-days expected at work (working days since joining). */
    expected: number;
    /** attended ÷ (expected − leave), %. */
    rate: number;
  };
  /** Latest salary month with slips (amounts in paise). */
  payroll?: {
    month: number;
    year: number;
    slips: number;
    needsReview: number;
    awaitingPayment: number;
    paid: number;
    failed: number;
    netTotal: number;
    paidTotal: number;
    withoutSlip: number;
  };
  actions: {
    pendingLeaves: number;
    pendingLogins: number;
    /** Missing designation, joining date or mobile. */
    incompleteProfiles: number;
    incomplete?: { id: string; name: string; missing: string[] }[];
    leaveRequests: {
      id: string;
      employeeName: string;
      type: string;
      fromDate: string;
      toDate: string;
      days: number;
      requestedAt: string | null;
    }[];
  };
  awayThisWeek: { employeeName: string; type: string; fromDate: string; toDate: string }[];
  lateThisMonth: { employeeName: string; count: number }[];
  recruitment: {
    pipeline: Record<string, number>;
    upcomingInterviews: { name: string; position: string; date: string; status: string }[];
  };
  people: {
    byDepartment: { department: string; count: number }[];
    newJoiners: { name: string; department: string | null; date: string }[];
    birthdays: { name: string; date: string }[];
    joinedThisMonth?: number;
    leftThisMonth?: number;
    onNotice?: { id: string; name: string; department: string | null; exitDate: string | null }[];
  };
  holidays: Holiday[];
}

export interface OpsCampaign {
  id: string;
  code: string;
  name: string;
  city?: string;
  clientName?: string | null;
  startDate: string | null;
  endDate: string | null;
  status: string;
  /** Rupees. */
  value: number;
}

export interface OpsAtr {
  id: string;
  atrNo: string;
  clientName: string | null;
  city: string | null;
  location: string | null;
  mediaType: string | null;
  availability: string | null;
  vendorName: string | null;
  createdByName: string | null;
  createdAt: string | null;
}

export interface OpsPow {
  id: string;
  powNo: string;
  clientName: string | null;
  city: string | null;
  salesPersonName: string | null;
  createdByName: string | null;
  createdAt: string | null;
}

export interface OpsTeamRow {
  userId: string;
  name: string;
  role: string;
  atrsThisMonth: number;
  atrsToday: number;
  vendorsThisMonth: number;
  lastAtrAt: string | null;
}

export interface OpsPurchaseDoc {
  id: string;
  number: string;
  type: 'purchase_order' | 'purchase_invoice';
  vendorName: string | null;
  status: string;
  /** Rupees. */
  total: number;
  balance: number;
  date: string | null;
}

export interface OpsDashboardData {
  /** own = an Operations Executive's own ATRs; team = a manager's team; all = Admin / GM. */
  scope: 'own' | 'team' | 'all';
  campaigns: {
    total: number;
    live: number;
    inProgress: number;
    ended: number;
    rejected: number;
    /** Rupees. */
    liveValue: number;
    startingThisWeek: OpsCampaign[];
    endingThisWeek: OpsCampaign[];
    recent: OpsCampaign[];
  };
  tasks: {
    open: number;
    overdue: number;
    dueToday: number;
    unassigned: number;
    byType: { type: string; count: number }[];
    urgent: {
      id: string;
      title: string;
      type: string;
      status: string;
      deadline: string;
      assignee: string | null;
      campaign: string | null;
      proofRequired: boolean;
    }[];
  };
  proofs: { pendingReview: number; rejectedThisWeek: number };
  atrs: {
    total: number;
    today: number;
    thisMonth: number;
    byAvailability: { status: string; count: number }[];
    recent: OpsAtr[];
  };
  pow: { total: number; thisMonth: number; recent: OpsPow[] };
  team: OpsTeamRow[];
  purchaseOrders: {
    openPOs: number;
    poValue: number;
    poBalance: number;
    purchaseInvoices: number;
    piValue: number;
    piBalance: number;
    recent: OpsPurchaseDoc[];
  };
  vendors: { total: number; addedThisMonth: number };
}

/* ------------------------------------------------------------------ Sales (/api/dashboard/sales) */

export interface SalesFollowUp {
  id: string;
  companyName: string;
  contactPerson: string;
  mobile: string;
  email: string;
  city: string;
  companyAddress: string;
  status: string;
  nextActionDate: string | null;
  /** Paise. */
  budget: number | null;
  owner: string | null;
}

export interface SalesTeamRow {
  userId: string;
  name: string;
  role: string;
  activeLeads: number;
  wonThisMonth: number;
  overdue: number;
  callsThisMonth: number;
  quotations: number;
}

/** Money in paise. */
export interface SalesDashboardData {
  /** own = a Sales Executive; team = a Sales Manager + direct reports; all = Admin / GM. */
  scope: 'own' | 'team' | 'all';
  leads: {
    total: number;
    active: number;
    newThisMonth: number;
    won: number;
    wonThisMonth: number;
    lost: number;
    winRate: number | null;
    wonValue: number;
    stageCounts: Record<string, number>;
    unclaimedPool: number;
    topCities: { city: string; count: number }[];
    bySource: { source: string; count: number }[];
    recent: {
      id: string;
      companyName: string;
      contactPerson: string;
      mobile: string;
      city: string;
      status: string;
      source: string;
      receivedAt: string | null;
      owner: string | null;
    }[];
  };
  followUps: {
    overdueCount: number;
    todayCount: number;
    upcomingCount: number;
    overdue: SalesFollowUp[];
    today: SalesFollowUp[];
    upcoming: SalesFollowUp[];
  };
  calls: {
    today: number;
    thisWeek: number;
    thisMonth: number;
    recent: { leadId: string; companyName: string; status: string; type: string; note: string; at: string | null; by: string | null }[];
  };
  quotations: {
    total: number;
    totalValue: number;
    draft: number;
    sent: number;
    sentValue: number;
    accepted: number;
    acceptedValue: number;
    rejected: number;
    recent: { id: string; number: string; client: string; status: string; total: number; updatedAt: string | null }[];
  };
  campaigns: {
    total: number;
    live: number;
    inProgress: number;
    ended: number;
    rejected: number;
    value: number;
    recent: {
      id: string;
      code: string;
      name: string;
      clientName: string;
      city: string;
      status: string;
      startDate: string | null;
      endDate: string | null;
      value: number;
    }[];
  };
  billing: { invoices: number; invoiced: number; received: number; outstanding: number };
  team: SalesTeamRow[];
  generatedAt: string;
}

// ---------------------------------------------------------------------------
// Marketing desk — /api/dashboard/marketing (budget / spend / revenue in rupees)
// ---------------------------------------------------------------------------

export interface MarketingDashTask {
  id: string;
  title: string;
  type: string;
  status: string;
  priority: string;
  dueDate: string | null;
  assignee: string | null;
  overdue: boolean;
  stale: boolean;
}

export interface MarketingDashboardData {
  scope: 'own' | 'team' | 'all';
  canManage: boolean;
  tasks: {
    counts: {
      open: number;
      todo: number;
      inProgress: number;
      inReview: number;
      onHold: number;
      overdue: number;
      dueToday: number;
      dueThisWeek: number;
      stale: number;
      doneThisWeek: number;
      doneThisMonth: number;
      urgent: number;
    };
    attention: MarketingDashTask[];
    awaitingReview: (MarketingDashTask & { submittedAt: string })[];
    recentlyDone: (MarketingDashTask & { completedAt: string; mediaCount: number; hasLink: boolean; note: string | null })[];
    byType: { type: string; count: number }[];
  };
  logs: {
    myTodayHours: number;
    myLoggedToday: boolean;
    todayHours: number;
    weekHours: number;
    monthHours: number;
    weekEntries: number;
    blocked: number;
    byCategory: { category: string; hours: number }[];
    recent: { id: string; person: string | null; date: string; category: string; title: string; hours: number; status: string }[];
    notLoggedToday: string[];
  };
  team: {
    id: string;
    name: string;
    role: string;
    open: number;
    inReview: number;
    overdue: number;
    doneThisMonth: number;
    weekHours: number;
    loggedToday: boolean;
  }[];
  /** Marketing Manager / GM / admin only. Amounts in rupees. */
  performance: {
    month: string;
    budget: { isSet: boolean; planned: number | null; spent: number; remaining: number | null; utilizationPct: number | null; isAlert: boolean };
    leads: number;
    won: number;
    revenue: number;
    cpl: number;
    roas: number;
    topPlatforms: { platform: string; spend: number; leadsCount: number; wonCount: number }[];
  } | null;
  generatedAt: string;
}

/** Operations Manager summary cards. Amounts in paise. */
export interface OpsMoneyFigure {
  withGst: number;
  gst: number;
  withoutGst: number;
  count: number;
}

export interface OpsSummary {
  from: string;
  to: string;
  sales: OpsMoneyFigure;
  purchase: OpsMoneyFigure;
  profit: { withGst: number; withoutGst: number };
}
