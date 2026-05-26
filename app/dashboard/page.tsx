import { Suspense } from 'react'
import Link from 'next/link'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Separator } from '@/components/ui/separator'
import { NlInputPanel } from '@/components/dashboard/nl-input-panel'
import { getDashboardStats } from '@/actions/operations'
import { Users, ShieldAlert, Activity, ScrollText } from 'lucide-react'

// ── Stat card data ────────────────────────────────────────────────────────────

async function StatCards() {
  const result = await getDashboardStats()
  const stats = result.success
    ? result.data
    : { totalOperations: 0, pendingApprovals: 0, openDriftAlerts: 0, auditRecords: 0 }

  const cards = [
    {
      label: 'Total Operations',
      value: stats.totalOperations,
      icon: Users,
      description: 'JML operations executed',
      href: '/dashboard/operations',
    },
    {
      label: 'Pending Approvals',
      value: stats.pendingApprovals,
      icon: ShieldAlert,
      description: 'Awaiting human sign-off',
      highlight: stats.pendingApprovals > 0,
      href: '/dashboard/approvals',
    },
    {
      label: 'Open Drift Alerts',
      value: stats.openDriftAlerts,
      icon: Activity,
      description: 'Unauthorised state changes',
      highlight: stats.openDriftAlerts > 0,
      href: '/dashboard/drift',
    },
    {
      label: 'Audit Evidence',
      value: stats.auditRecords,
      icon: ScrollText,
      description: 'ISO 27001 evidence bundles',
      href: '/dashboard/audit',
    },
  ]

  return (
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      {cards.map((card) => {
        const Icon = card.icon
        return (
          <Link key={card.label} href={card.href} className="group block">
            <Card
              size="sm"
              className="transition-all duration-200 group-hover:ring-primary/40 group-hover:shadow-lg group-hover:shadow-primary/10 group-hover:-translate-y-0.5 cursor-pointer"
            >
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardDescription>{card.label}</CardDescription>
                  <Icon
                    className={`size-4 transition-colors ${card.highlight ? 'text-destructive' : 'text-muted-foreground group-hover:text-primary'}`}
                  />
                </div>
                <CardTitle>
                  <span
                    className={`text-3xl font-bold tabular-nums ${card.highlight ? 'text-destructive' : 'text-foreground'}`}
                  >
                    {card.value}
                  </span>
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-xs text-muted-foreground">{card.description}</p>
              </CardContent>
            </Card>
          </Link>
        )
      })}
    </div>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function DashboardPage() {
  return (
    <div className="flex flex-col gap-8 max-w-5xl">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Overview</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Identity lifecycle operations for your Microsoft Entra ID tenant.
        </p>
      </div>

      {/* Stats */}
      <Suspense
        fallback={
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Card key={i} size="sm" className="animate-pulse">
                <CardContent className="h-20" />
              </Card>
            ))}
          </div>
        }
      >
        <StatCards />
      </Suspense>

      <Separator />

      {/* NL Input */}
      <div className="flex flex-col gap-3">
        <div>
          <h2 className="text-base font-semibold tracking-tight">
            Natural Language Input
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Describe an identity event in plain English. Claude will parse it into
            a structured action plan for your review before anything is executed.
          </p>
        </div>
        <NlInputPanel />
      </div>
    </div>
  )
}
