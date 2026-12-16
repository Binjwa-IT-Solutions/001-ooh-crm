'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { type ReactNode, useState, useEffect } from 'react';
import { exceptionsApi } from '@/modules/exceptions/api';
import {
  LayoutDashboard,
  Users,
  FileText,
  FileBarChart,
  MapPin,
  Building2,
  ShoppingCart,
  Megaphone,
  ClipboardCheck,
  Camera,
  ArrowUpRight,
  BarChart3,
  TrendingUp,
  Clock,
  CalendarDays,
  CalendarCheck,
  ShieldCheck,
  AlertTriangle,
  CreditCard,
  Landmark,
  Search,
  Menu,
  X,
  LogOut,
  type LucideIcon,
} from 'lucide-react';

import { useAuth } from '../auth/auth-context';
import { ROLE_LABELS } from '../auth/types';
import { Button, cx } from '../ui';
import NotificationBell from './NotificationBell';
import { ChatbotNavButton } from '../chatbot/ChatbotNavButton';
import { AttendanceNavButton } from '@/modules/hr/components/attendance-nav-button';
import ProfileMenu from './ProfileMenu';
import { EscapeToGoBack } from './back-navigation';
import { PageHeaderProvider } from './page-header-context';
import { PageHeader } from './page-header';
import { EmployeesNavIcon, InterviewsNavIcon, UserManagementNavIcon } from './nav-icons';

interface NavGroup {
  label: string;
  items: Array<{
    href: string;
    label: string;
    icon: LucideIcon | React.ComponentType<{ className?: string }>;
    permission?: string;
    roles?: string[];
    /** Roles that never see this page, whatever their permissions. */
    hideForRoles?: string[];
    /** Other pages this item is highlighted on (its tabs). */
    activeFor?: string[];
  }>;
}

/**
 * The Sales team (Sales Manager / Sales Executive) keeps the read access their own
 * screens need (media sites in quotations, campaigns in My Campaigns), but the
 * Operations pages themselves are not theirs.
 */
const SALES_ONLY = ['sales_manager', 'sales_agent'];

/**
 * Finance likewise keeps sites.view for the quotation site picker, but the
 * Operation ATR page is not theirs (decided 2026-12-09). Finance sees the
 * Operations "Campaigns" page, not the Sales "My Campaigns" one.
 */
const NOT_FOR_SALES_OR_FINANCE = [...SALES_ONLY, 'finance'];

/** The Operations team (Executive + Manager). */
const OPS_TEAM = ['ops', 'ops_manager'];

export const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Overview',
    items: [
      { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
      // Holidays & approved leave — for everyone
      { href: '/calendar', label: 'Calendar', icon: CalendarCheck },
    ],
  },
  {
    label: 'SALES',
    items: [
      { href: '/leads', label: 'Leads', icon: Users, permission: 'leads.view' },
      { href: '/sales-atr', label: 'Sales ATR', icon: ClipboardCheck, permission: 'leads.log_call' },
      { href: '/quotations', label: 'Quotations', icon: FileText, permission: 'quotations.view' },
      {
        href: '/my-campaigns',
        label: 'My Campaigns',
        icon: Megaphone,
        permission: 'campaigns.view',
        // Finance uses the Operations "Campaigns" page instead (decided 2026-12-09).
        hideForRoles: ['finance'],
      },
    ],
  },
  {
    label: 'MARKETING',
    items: [
      {
        href: '/marketing',
        label: 'Marketing Hub',
        icon: Megaphone,
        permission: 'marketing.view',
      },
    ],
  },
  {
    label: 'OPERATIONS',
    items: [
      { href: '/vendors', label: 'Vendors', icon: Building2, permission: 'vendors.view' },
      { href: '/sites', label: 'Operation ATR', icon: MapPin, permission: 'sites.view', hideForRoles: NOT_FOR_SALES_OR_FINANCE },
      {
        href: '/purchase-orders',
        label: 'Purchase Orders',
        icon: ShoppingCart,
        permission: 'purchase_orders.view',
        // Operations works with POs from Finance → Invoices (Purchase Orders tab) instead.
        hideForRoles: OPS_TEAM,
      },
      {
        href: '/campaigns',
        label: 'Campaigns',
        icon: Megaphone,
        permission: 'campaigns.view',
        hideForRoles: SALES_ONLY,
      },
      {
        href: '/escalations',
        label: 'Escalations',
        icon: ArrowUpRight,
        permission: 'tasks.view',
        // Not for the Operations team (decided 2026-12-15).
        roles: ['admin', 'superadmin', 'manager'],
      },
      { href: '/proofs', label: 'Proofs', icon: Camera, permission: 'proofs.view', hideForRoles: SALES_ONLY },
    ],
  },
  {
    label: 'FINANCE & ANALYTICS',
    items: [
      {
        href: '/finance/sales-dashboard',
        label: 'Sales Revenue',
        icon: BarChart3,
        permission: 'finance.view_reports',
        roles: ['admin', 'superadmin', 'manager', 'finance'],
      },
      { href: '/finance/profit-dashboard', label: 'Profit Dashboard', icon: TrendingUp, permission: 'finance.view_leadership_reports' },
      {
        // Tax (GSTR-1 / B2B / B2CS / GSTR-2) and Ledger are tabs; the item is active on both.
        href: '/finance/reports/tax',
        label: 'Reports',
        icon: FileBarChart,
        permission: 'finance.view_reports',
        roles: ['admin', 'superadmin', 'manager', 'finance'],
        activeFor: ['/finance/reports/ledger'],
      },
      {
        href: '/finance/invoices',
        label: 'Invoices',
        icon: FileText,
        permission: 'finance.view_payments',
        // Operations: view-only (the Ops Manager may also create Proformas and POs).
        roles: ['admin', 'superadmin', 'manager', 'finance', ...OPS_TEAM],
      },
      {
        href: '/finance/payments',
        label: 'Payments',
        icon: Landmark,
        permission: 'finance.view_payments',
        roles: ['admin', 'superadmin', 'manager', 'finance'],
        // Client / Vendor Payments are tabs on the page; the item is active on both.
        activeFor: ['/finance/payments-in', '/finance/payments-out', '/finance/expenses'],
      },
      { href: '/finance/payroll', label: 'Payroll / Salary Payments', icon: CreditCard, permission: 'payroll.view' },
    ],
  },
  {
    label: 'HR',
    items: [
      { href: '/employees', label: 'Employees', icon: EmployeesNavIcon, permission: 'employees.view' },
      { href: '/candidates', label: 'Interviews', icon: InterviewsNavIcon, permission: 'candidates.view' },
      { href: '/attendance', label: 'Attendance', icon: Clock, permission: 'attendance.self' },
      { href: '/leave', label: 'Leave', icon: CalendarDays, permission: 'leave.self' },
      { href: '/hr/salary', label: 'Salary Management', icon: CreditCard, permission: 'salary.view' },
    ],
  },
  {
    label: 'COMPLIANCE',
    items: [
      { href: '/audit', label: 'Audit', icon: ShieldCheck, permission: 'audit.view' },
      {
        href: '/exceptions',
        label: 'Exceptions',
        icon: AlertTriangle,
        permission: 'audit.view',
      },
    ],
  },
  {
    label: 'ADMINISTRATION',
    items: [
      { href: '/users', label: 'Users', icon: UserManagementNavIcon, permission: 'users.view' },
      {
        href: '/security/approvals',
        label: 'Login approvals',
        icon: ShieldCheck,
        roles: ['admin', 'manager', 'hr'],
      },
      {
        href: '/settings/company',
        label: 'Company settings',
        icon: Building2,
        roles: ['admin', 'manager'],
      },
    ],
  },
];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, hasPermission, signOut } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [exceptionCount, setExceptionCount] = useState<number>(0);

  // A page hidden from this role is closed to it too, not just missing from the menu.
  const role = (user?.role || '').toLowerCase();
  const blockedPage = NAV_GROUPS.flatMap((g) => g.items).find(
    (item) =>
      item.hideForRoles?.includes(role) &&
      (pathname === item.href || pathname.startsWith(item.href + '/')),
  );
  useEffect(() => {
    if (blockedPage) router.replace('/dashboard');
  }, [blockedPage, router]);

  useEffect(() => {
    exceptionsApi
      .getCount()
      .then((res) => {
        if (res.data?.totalUnresolved !== undefined) {
          setExceptionCount(res.data.totalUnresolved);
        }
      })
      .catch(() => {});
  }, [pathname]);

  return (
    <div className="min-h-screen bg-white font-sans">
      <EscapeToGoBack />
      {/* Mobile sidebar backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/80 backdrop-blur-sm lg:hidden print:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar (Fixed on Desktop, Drawer on Mobile) */}
      <div
        className={cx(
          'fixed inset-y-0 left-0 z-50 w-64 flex-col border-r border-[#E6E8EC] bg-white transition-transform duration-300 lg:flex print:hidden',
          sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0',
        )}
      >
        <div className="relative flex h-16 shrink-0 items-center justify-center px-4">
          <Link href="/dashboard" className="flex items-center justify-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/logo.png?v=4"
              alt="Media Octus"
              className="h-[52px] w-auto max-w-[190px] object-contain"
            />
          </Link>
          <button
            onClick={() => setSidebarOpen(false)}
            className="absolute right-3 p-1 text-slate-500 hover:text-slate-900 lg:hidden"
          >
            <X className="h-6 w-6" />
          </button>
        </div>

        <div className="flex flex-1 flex-col overflow-y-auto pt-4 pb-12 no-scrollbar">
          <nav className="flex-1 space-y-6">
            {NAV_GROUPS.map((group) => {
              const visibleItems = group.items.filter((item) => {
                if (item.href === '/marketing') {
                  // Marketing roles, General Manager and Admin (marketing.view) — plus
                  // marketing staff still on the plain Employee role, recognised by email
                  // or designation until they are moved to a Marketing role.
                  if (hasPermission('marketing.view')) return true;
                  if ((user?.role || '').toLowerCase() === 'employee') {
                    const email = (user?.email || '').toLowerCase();
                    const desig = (user?.designation || '').toLowerCase();
                    return (
                      email.includes('marketing') ||
                      /marketing|designer|editor|content|creative|reel|video|social|media/.test(desig)
                    );
                  }
                  return false;
                }

                if (item.hideForRoles?.includes(role)) return false;
                if (item.roles) {
                  const userRole = (user?.role || '').toLowerCase();
                  if (!item.roles.map((r) => r.toLowerCase()).includes(userRole)) {
                    return false;
                  }
                }
                return !item.permission || hasPermission(item.permission);
              });

              if (visibleItems.length === 0) return null;

              const isOverview = group.label === 'Overview';

              return (
                <div key={group.label}>
                  {!isOverview && (
                    <h3 className="mb-2 px-6 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">
                      {group.label}
                    </h3>
                  )}
                  <ul className="space-y-0.5">
                    {visibleItems.map((item) => {
                      const onPath = (href: string) => pathname === href || pathname.startsWith(href + '/');
                      const isActive = onPath(item.href) || !!item.activeFor?.some(onPath);
                      const Icon = item.icon;

                      return (
                        <li key={item.href}>
                          <Link
                            href={item.href}
                            prefetch={false}
                            className={cx(
                              'flex items-center gap-3 px-6 py-2.5 text-sm transition-colors border-l-4',
                              isActive
                                ? 'bg-[#F8E6E6] text-[#6E1D1D] border-[#6E1D1D] font-medium'
                                : 'border-transparent text-slate-500 hover:bg-[#F8E6E6] hover:text-[#6E1D1D]',
                            )}
                            onClick={() => setSidebarOpen(false)}
                          >
                            <Icon
                              className={cx(
                                'h-5 w-5',
                                isActive ? 'text-[#6E1D1D]' : 'text-slate-500',
                              )}
                            />
                            <span className="flex-1">{item.label}</span>
                            {item.href === '/exceptions' && exceptionCount > 0 && (
                              <span className="ml-auto rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white shadow-xs">
                                {exceptionCount}
                              </span>
                            )}
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })}
          </nav>
        </div>
      </div>

      {/* Main content wrapper */}
      <PageHeaderProvider>
        <div className="flex flex-1 flex-col lg:pl-64 min-h-screen print:pl-0 print:m-0 print:min-h-0 print:w-full">
          {/* Header (Sticky) */}
          <header className="sticky top-0 z-40 flex h-16 shrink-0 items-center justify-between gap-x-4 border-b border-[#E6E8EC] bg-white px-4 sm:gap-x-6 sm:px-6 lg:px-8 print:hidden">
            <div className="flex items-center gap-4">
              <button
                type="button"
                className="-m-2.5 p-2.5 text-slate-700 lg:hidden"
                onClick={() => setSidebarOpen(true)}
              >
                <span className="sr-only">Open sidebar</span>
                <Menu className="h-6 w-6" />
              </button>
            </div>

            <div className="flex flex-1 items-center justify-between gap-x-4 lg:gap-x-6 pr-2 w-full">
              <PageHeader />

              <div className="flex items-center justify-end gap-x-4 lg:gap-x-6">
                {/* Search Bar - aligned to the right */}
                <form
                  className="relative flex w-64 items-center"
                  action="#"
                  method="GET"
                  onSubmit={(e) => e.preventDefault()}
                >
                  <label htmlFor="search-field" className="sr-only">
                    Search
                  </label>
                  <div className="relative w-full flex items-center">
                    <Search className="absolute left-3 h-4 w-4 text-[#687280]" />
                    <input
                      id="search-field"
                      className="block h-10 w-full rounded-full border border-[#E6E8EC] bg-white py-2 pl-9 pr-3 text-sm text-[#1F2937] placeholder:text-[#687280] focus:border-primary focus:ring-1 focus:ring-primary focus:outline-none sm:text-sm/6 shadow-sm"
                      placeholder="Search"
                      type="search"
                      name="search"
                    />
                  </div>
                </form>

                {/* Check in / Check out — always visible */}
                <AttendanceNavButton />

                {/* Ask Octus AI Navbar Button */}
                <ChatbotNavButton />

                <div className="flex items-center gap-x-3">
                  {/* Notification Bell */}
                  <NotificationBell />

                  {/* Shared Profile Menu */}
                  <ProfileMenu />

                  <Button
                    variant="ghost"
                    onClick={() => void signOut()}
                    className="h-10 px-3 text-[#687280] hover:text-primary transition-colors border border-transparent"
                    title="Sign out"
                  >
                    <LogOut className="h-4 w-4" />
                    <span className="sr-only">Sign out</span>
                  </Button>
                </div>
              </div>
            </div>
          </header>

          {/* Main content */}
          <main className="flex-1 bg-white p-4 sm:p-6 lg:p-8 print:p-0 print:m-0 print:w-full">
            <div className="mx-auto w-full max-w-[1200px] print:max-w-none print:w-full print:m-0 print:p-0">
              {children}
            </div>
          </main>
        </div>
      </PageHeaderProvider>
    </div>
  );
}
