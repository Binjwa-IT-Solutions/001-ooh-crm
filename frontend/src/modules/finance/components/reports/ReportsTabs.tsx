'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Briefcase, FileText, Landmark, Calculator } from 'lucide-react';

const TABS = [
  { href: '/finance/reports/tax', label: 'Tax', icon: FileText },
  { href: '/finance/reports/ledger', label: 'Ledger', icon: Landmark },
  { href: '/finance/reports/assets', label: 'Assets', icon: Briefcase },
  { href: '/finance/reports/tds', label: 'TDS', icon: Calculator },
  { href: '/finance/reports/tds-payable', label: 'TDS Payable', icon: Calculator },
];

/** Reports → Tax | Ledger | Assets, shown on top of every report page. */
export function ReportsTabs() {
  const pathname = usePathname();
  return (
    <div className="flex items-center gap-1 border-b border-gray-200">
      {TABS.map((t) => {
        const active = pathname?.startsWith(t.href);
        return (
          <Link
            key={t.href}
            href={t.href}
            className={`-mb-px inline-flex items-center gap-1.5 border-b-2 px-4 py-2.5 text-sm font-semibold transition-colors ${
              active ? 'border-[#8B2424] text-[#8B2424]' : 'border-transparent text-gray-500 hover:text-gray-800'
            }`}
          >
            <t.icon className="h-4 w-4" />
            {t.label}
          </Link>
        );
      })}
    </div>
  );
}
