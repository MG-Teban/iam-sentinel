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
import { ApprovalActions } from '@/components/dashboard/approval-actions'
import { getPendingApprovalsWithDetails } from '@/actions/approvals'
import { ShieldAlert } from 'lucide-react'

function RiskBadge({ score }: { score: number }) {
  const variant = score >= 8 ? 'destructive' : score >= 7 ? 'warning' : 'secondary'
  return <Badge variant={variant}>{score}/10</Badge>
}

async function PendingApprovalsTable() {
  const result = await getPendingApprovalsWithDetails()

  if (!result.success) {
    return <p className="text-sm text-destructive px-4 py-6">{result.error.message}</p>
  }

  const rows = result.data

  if (rows.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center">
        <ShieldAlert className="size-8 text-muted-foreground/40 mb-3" />
        <p className="text-sm text-muted-foreground">No pending approvals.</p>
        <p className="text-xs text-muted-foreground/70 mt-1">
          High-risk leaver operations (score ≥ 7) require human sign-off before execution.
        </p>
      </div>
    )
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Subject</TableHead>
          <TableHead>Risk score</TableHead>
          <TableHead>AI reasoning</TableHead>
          <TableHead>Requested</TableHead>
          <TableHead className="text-right">Actions</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.id}>
            <TableCell>
              <div className="flex flex-col gap-0.5">
                <span className="font-medium text-sm">{row.subjectDisplayName}</span>
                <span className="text-xs text-muted-foreground capitalize">
                  {row.operationType}
                </span>
              </div>
            </TableCell>
            <TableCell>
              <RiskBadge score={row.riskScore} />
            </TableCell>
            <TableCell className="max-w-sm">
              <p className="text-xs text-muted-foreground line-clamp-2">
                {row.riskReasoning || '—'}
              </p>
            </TableCell>
            <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
              {new Date(row.requestedAt).toLocaleString('en-AU', {
                dateStyle: 'medium',
                timeStyle: 'short',
              })}
            </TableCell>
            <TableCell className="text-right">
              <ApprovalActions
                approvalRequestId={row.id}
                operationId={row.operationId}
                riskScore={row.riskScore}
                subjectDisplayName={row.subjectDisplayName}
              />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

export default function ApprovalsPage() {
  return (
    <div className="flex flex-col gap-6 max-w-5xl">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Approvals</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Leaver operations with AI risk score ≥ 7 require explicit approval before execution.
        </p>
      </div>

      <Card>
        <CardHeader className="border-b">
          <CardTitle className="text-sm">Pending Approvals</CardTitle>
          <CardDescription>
            Review the AI risk assessment and approve or deny each request.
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
            <PendingApprovalsTable />
          </Suspense>
        </CardContent>
      </Card>
    </div>
  )
}
