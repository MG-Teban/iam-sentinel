import { Suspense } from 'react'
import {
  Table,
  TableHeader,
  TableBody,
  TableHead,
  TableRow,
  TableCell,
} from '@/components/ui/table'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { OperationsFilters } from '@/components/dashboard/operations-filters'
import { listJmlOperations } from '@/actions/operations'

// ── Severity badge ─────────────────────────────────────────────────────────────

function RiskBadge({ score }: { score: number | null }) {
  if (score === null) return <span className="text-muted-foreground text-xs">—</span>
  const variant =
    score >= 7 ? 'destructive' : score >= 5 ? 'warning' : 'success'
  return <Badge variant={variant}>{score}/10</Badge>
}

// ── Operation type badge ───────────────────────────────────────────────────────

function TypeBadge({ type }: { type: string }) {
  const variants: Record<string, 'default' | 'secondary' | 'destructive'> = {
    joiner: 'default',
    mover: 'secondary',
    leaver: 'destructive',
  }
  return (
    <Badge variant={variants[type] ?? 'outline'} className="capitalize">
      {type}
    </Badge>
  )
}

// ── Status badge ───────────────────────────────────────────────────────────────

function StatusBadge({ status }: { status: string }) {
  const variants: Record<string, 'success' | 'warning' | 'destructive' | 'secondary' | 'outline'> = {
    completed: 'success',
    in_progress: 'warning',
    blocked: 'destructive',
    failed: 'destructive',
    pending: 'secondary',
  }
  return (
    <Badge variant={variants[status] ?? 'outline'} className="capitalize">
      {status.replace('_', ' ')}
    </Badge>
  )
}

// ── Table (server) ─────────────────────────────────────────────────────────────

async function OperationsTable({
  type,
  status,
}: {
  type?: string
  status?: string
}) {
  const result = await listJmlOperations({
    type: type as 'joiner' | 'mover' | 'leaver' | undefined,
    status,
  })

  if (!result.success) {
    return (
      <p className="text-sm text-destructive px-1">{result.error.message}</p>
    )
  }

  const rows = result.data

  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center">
        <p className="text-sm text-muted-foreground">No operations found.</p>
        <p className="text-xs text-muted-foreground/70 mt-1">
          Adjust the filters or start a new operation from the Overview page.
        </p>
      </div>
    )
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Subject</TableHead>
          <TableHead>Type</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Risk</TableHead>
          <TableHead>Created</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.id}>
            <TableCell>
              <div className="flex flex-col gap-0.5">
                <span className="font-medium text-sm">{row.subjectDisplayName}</span>
                <span className="text-xs text-muted-foreground font-mono">
                  {row.subjectEntraId.slice(0, 8)}…
                </span>
              </div>
            </TableCell>
            <TableCell>
              <TypeBadge type={row.operationType} />
            </TableCell>
            <TableCell>
              <StatusBadge status={row.status} />
            </TableCell>
            <TableCell>
              <RiskBadge score={row.riskScore} />
            </TableCell>
            <TableCell className="text-xs text-muted-foreground">
              {new Date(row.createdAt).toLocaleString('en-AU', {
                dateStyle: 'medium',
                timeStyle: 'short',
              })}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function OperationsPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; status?: string }>
}) {
  return (
    <div className="flex flex-col gap-6 max-w-5xl">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Operations</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          All Joiner, Mover, and Leaver operations executed against the Entra ID tenant.
        </p>
      </div>

      <Card>
        <CardHeader className="border-b">
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div>
              <CardTitle className="text-sm">JML Operations Log</CardTitle>
              <CardDescription>Filter by operation type and status.</CardDescription>
            </div>
            <Suspense>
              <OperationsFilters />
            </Suspense>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <Suspense
            fallback={
              <div className="flex items-center justify-center py-16">
                <span className="text-sm text-muted-foreground animate-pulse">Loading…</span>
              </div>
            }
          >
            <OperationsTableWithParams searchParamsPromise={searchParams} />
          </Suspense>
        </CardContent>
      </Card>
    </div>
  )
}

async function OperationsTableWithParams({
  searchParamsPromise,
}: {
  searchParamsPromise: Promise<{ type?: string; status?: string }>
}) {
  const params = await searchParamsPromise
  return <OperationsTable type={params.type} status={params.status} />
}
