import { Suspense } from 'react'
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
import { Badge } from '@/components/ui/badge'
import { EvidenceExport } from '@/components/dashboard/evidence-export'
import { listAuditEvidence } from '@/actions/audit'
import { ScrollText } from 'lucide-react'

const TYPE_VARIANT: Record<string, 'default' | 'secondary' | 'destructive'> = {
  joiner: 'default',
  mover: 'secondary',
  leaver: 'destructive',
}

async function AuditTable() {
  const result = await listAuditEvidence({ limit: 100 })

  if (!result.success) {
    return <p className="text-sm text-destructive px-4 py-6">{result.error.message}</p>
  }

  const rows = result.data

  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center">
        <ScrollText className="size-8 text-muted-foreground/40 mb-3" />
        <p className="text-sm text-muted-foreground">No audit evidence yet.</p>
        <p className="text-xs text-muted-foreground/70 mt-1">
          Evidence bundles are created automatically when operations complete.
        </p>
      </div>
    )
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Operation ID</TableHead>
          <TableHead>Type</TableHead>
          <TableHead>Actor</TableHead>
          <TableHead>Hash (SHA-256)</TableHead>
          <TableHead>Created</TableHead>
          <TableHead className="text-right">Export</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.id}>
            <TableCell className="font-mono text-xs">
              {row.operationId.slice(0, 8)}…
            </TableCell>
            <TableCell>
              <Badge
                variant={TYPE_VARIANT[row.operationType] ?? 'outline'}
                className="capitalize"
              >
                {row.operationType}
              </Badge>
            </TableCell>
            <TableCell className="font-mono text-xs text-muted-foreground">
              {row.actorClerkId.slice(0, 10)}…
            </TableCell>
            <TableCell className="font-mono text-xs text-muted-foreground max-w-xs truncate">
              {row.contentHash.slice(0, 20)}…
            </TableCell>
            <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
              {new Date(row.createdAt).toLocaleString('en-AU', {
                dateStyle: 'medium',
                timeStyle: 'short',
              })}
            </TableCell>
            <TableCell className="text-right">
              <EvidenceExport operationId={row.operationId} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

export default function AuditPage() {
  return (
    <div className="flex flex-col gap-6 max-w-5xl">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Audit Evidence</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          ISO 27001-aligned evidence bundles. Each record includes pre/post state,
          AI risk assessment, approver chain, and a tamper-evident SHA-256 hash.
        </p>
      </div>

      <Card>
        <CardHeader className="border-b">
          <CardTitle className="text-sm">Evidence Log</CardTitle>
          <CardDescription>
            Append-only — records can never be modified or deleted. Export any bundle
            as JSON for external audit tools.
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
            <AuditTable />
          </Suspense>
        </CardContent>
      </Card>
    </div>
  )
}
