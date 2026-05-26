import { Suspense } from 'react'
import { Badge } from '@/components/ui/badge'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { DriftActions } from '@/components/dashboard/drift-actions'
import { listOpenDriftAlerts } from '@/actions/drift'
import { Activity } from 'lucide-react'

// ── Severity badge ─────────────────────────────────────────────────────────────

type Severity = 'critical' | 'high' | 'medium' | 'low'

const SEVERITY_VARIANT: Record<
  Severity,
  'destructive' | 'warning' | 'secondary' | 'outline'
> = {
  critical: 'destructive',
  high: 'warning',
  medium: 'secondary',
  low: 'outline',
}

const SEVERITY_ORDER: Record<Severity, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
}

function SeverityBadge({ severity }: { severity: string }) {
  const s = severity as Severity
  return (
    <Badge variant={SEVERITY_VARIANT[s] ?? 'outline'} className="capitalize">
      {severity}
    </Badge>
  )
}

// ── Diff preview ───────────────────────────────────────────────────────────────

type DiffEntry = { field: string; expected: unknown; actual: unknown }

function DiffPreview({ diff }: { diff: unknown }) {
  const entries = Array.isArray(diff) ? (diff as DiffEntry[]) : []
  if (entries.length === 0) return <span className="text-muted-foreground text-xs">—</span>

  return (
    <div className="flex flex-col gap-0.5">
      {entries.slice(0, 3).map((d, i) => (
        <span key={i} className="text-xs font-mono">
          <span className="text-muted-foreground">{d.field}:</span>{' '}
          <span className="text-destructive">{JSON.stringify(d.expected)}</span>
          {' → '}
          <span className="text-foreground">{JSON.stringify(d.actual)}</span>
        </span>
      ))}
      {entries.length > 3 && (
        <span className="text-xs text-muted-foreground">
          +{entries.length - 3} more field{entries.length - 3 > 1 ? 's' : ''}
        </span>
      )}
    </div>
  )
}

// ── Alerts table ───────────────────────────────────────────────────────────────

async function DriftAlertsTable() {
  const result = await listOpenDriftAlerts()

  if (!result.success) {
    return <p className="text-sm text-destructive px-4 py-6">{result.error.message}</p>
  }

  const rows = [...result.data].sort(
    (a, b) =>
      (SEVERITY_ORDER[a.severity as Severity] ?? 99) -
      (SEVERITY_ORDER[b.severity as Severity] ?? 99),
  )

  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center">
        <Activity className="size-8 text-emerald-500/60 mb-3" />
        <p className="text-sm font-medium text-foreground">All clear</p>
        <p className="text-xs text-muted-foreground mt-1">
          No open drift alerts. The Vercel Cron checks every 60 minutes.
        </p>
      </div>
    )
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Resource</TableHead>
          <TableHead>Type</TableHead>
          <TableHead>Severity</TableHead>
          <TableHead>Changes detected</TableHead>
          <TableHead>Detected at</TableHead>
          <TableHead className="text-right">Actions</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.id}>
            <TableCell className="font-medium text-sm">
              {row.resourceDisplayName}
            </TableCell>
            <TableCell className="text-xs text-muted-foreground capitalize">
              {row.resourceType.replace('_', ' ')}
            </TableCell>
            <TableCell>
              <SeverityBadge severity={row.severity} />
            </TableCell>
            <TableCell>
              <DiffPreview diff={row.diff} />
            </TableCell>
            <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
              {new Date(row.detectedAt).toLocaleString('en-AU', {
                dateStyle: 'medium',
                timeStyle: 'short',
              })}
            </TableCell>
            <TableCell className="text-right">
              <DriftActions alertId={row.id} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function DriftPage() {
  return (
    <div className="flex flex-col gap-6 max-w-5xl">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Drift Alerts</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Unauthorised state changes detected against captured Entra ID baselines.
          Checked hourly via Vercel Cron.
        </p>
      </div>

      <Card>
        <CardHeader className="border-b">
          <CardTitle className="text-sm">Open Alerts</CardTitle>
          <CardDescription>
            Critical and high severity alerts require immediate attention — they indicate
            privilege escalation or account re-enablement.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <Suspense
            fallback={
              <div className="flex items-center justify-center py-16">
                <span className="text-sm text-muted-foreground animate-pulse">Loading…</span>
              </div>
            }
          >
            <DriftAlertsTable />
          </Suspense>
        </CardContent>
      </Card>
    </div>
  )
}
