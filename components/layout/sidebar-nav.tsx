'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { cn } from '@/lib/utils'
import {
  LayoutDashboard,
  Users,
  ShieldAlert,
  Activity,
  ScrollText,
} from 'lucide-react'

const navItems = [
  {
    href: '/dashboard',
    label: 'Overview',
    icon: LayoutDashboard,
    exact: true,
  },
  {
    href: '/dashboard/operations',
    label: 'Operations',
    icon: Users,
    exact: false,
  },
  {
    href: '/dashboard/approvals',
    label: 'Approvals',
    icon: ShieldAlert,
    exact: false,
  },
  {
    href: '/dashboard/drift',
    label: 'Drift Alerts',
    icon: Activity,
    exact: false,
  },
  {
    href: '/dashboard/audit',
    label: 'Audit Evidence',
    icon: ScrollText,
    exact: false,
  },
]

export function SidebarNav() {
  const pathname = usePathname()

  return (
    <nav className="flex flex-col gap-0.5 px-3 py-4">
      {navItems.map((item) => {
        const isActive = item.exact
          ? pathname === item.href
          : pathname.startsWith(item.href)
        const Icon = item.icon

        return (
          <Link
            key={item.href}
            href={item.href}
            className={cn(
              'group flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-all border-l-2 pl-[10px]',
              isActive
                ? 'bg-sidebar-accent text-sidebar-accent-foreground border-sidebar-primary'
                : 'text-sidebar-foreground/60 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground border-transparent',
            )}
          >
            <Icon
              className={cn(
                'size-4 shrink-0 transition-colors',
                isActive ? 'text-sidebar-primary' : 'text-sidebar-foreground/40 group-hover:text-sidebar-foreground/70',
              )}
            />
            {item.label}
          </Link>
        )
      })}
    </nav>
  )
}
