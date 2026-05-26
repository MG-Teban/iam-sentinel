import { UserButton } from '@clerk/nextjs'
import { SidebarNav } from '@/components/layout/sidebar-nav'
import { ThemeToggle } from '@/components/layout/theme-toggle'
import { Separator } from '@/components/ui/separator'
import { ShieldCheck } from 'lucide-react'

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <div className="flex min-h-screen bg-background">
      {/* ── Sidebar ──────────────────────────────────────────────── */}
      <aside className="flex w-60 shrink-0 flex-col border-r border-sidebar-border bg-sidebar">
        {/* Brand */}
        <div className="flex h-14 items-center gap-2.5 px-5">
          <ShieldCheck className="size-5 text-sidebar-primary drop-shadow-[0_0_8px_oklch(0.622_0.214_260/0.7)]" />
          <div className="flex flex-col leading-none">
            <span className="text-sm font-semibold tracking-tight bg-gradient-to-r from-white to-slate-400 bg-clip-text text-transparent">
              IAM Sentinel
            </span>
            <span className="text-[10px] text-sidebar-foreground/40 tracking-wide uppercase">
              Identity Platform
            </span>
          </div>
        </div>

        <Separator />

        {/* Navigation */}
        <div className="flex-1 overflow-y-auto">
          <SidebarNav />
        </div>

        <Separator />

        {/* User */}
        <div className="flex items-center gap-3 px-5 py-4">
          <UserButton
            appearance={{
              elements: {
                avatarBox: 'size-7',
              },
            }}
          />
          <span className="text-xs text-sidebar-foreground/60 truncate">Account</span>
        </div>
      </aside>

      {/* ── Main ─────────────────────────────────────────────────── */}
      <div className="flex flex-1 flex-col min-w-0">
        {/* Top bar */}
        <header className="flex h-14 shrink-0 items-center border-b border-border px-6 gap-3">
          <div className="flex-1" />
          <span className="text-xs text-muted-foreground">
            Microsoft Entra ID — Single tenant
          </span>
          <ThemeToggle />
        </header>

        {/* Page content */}
        <main className="flex-1 overflow-y-auto p-6">{children}</main>
      </div>
    </div>
  )
}
