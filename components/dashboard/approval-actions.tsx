'use client'

import * as React from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogBody,
  DialogFooter,
} from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { approveRequest, denyRequest } from '@/actions/approvals'
import { CheckCircle, XCircle, Loader2 } from 'lucide-react'
import { useRouter } from 'next/navigation'

interface ApprovalActionsProps {
  approvalRequestId: string
  operationId: string
  riskScore: number
  subjectDisplayName: string
}

export function ApprovalActions({
  approvalRequestId,
  operationId,
  riskScore,
  subjectDisplayName,
}: ApprovalActionsProps) {
  const router = useRouter()
  const [dialogType, setDialogType] = React.useState<'approve' | 'deny' | null>(null)
  const [reason, setReason] = React.useState('')
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  async function handleDecision() {
    if (!dialogType) return
    setLoading(true)
    setError(null)

    const result =
      dialogType === 'approve'
        ? await approveRequest({ approvalRequestId, reason: reason || undefined })
        : await denyRequest({ approvalRequestId, reason: reason || undefined })

    setLoading(false)

    if (!result.success) {
      setError(result.error.message)
      return
    }

    setDialogType(null)
    setReason('')
    router.refresh()
  }

  return (
    <>
      <div className="flex items-center gap-2">
        <Button
          size="sm"
          variant="outline"
          className="gap-1.5 border-emerald-300 text-emerald-700 hover:bg-emerald-50"
          onClick={() => setDialogType('approve')}
        >
          <CheckCircle className="size-3.5" />
          Approve
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="gap-1.5 border-destructive/40 text-destructive hover:bg-destructive/5"
          onClick={() => setDialogType('deny')}
        >
          <XCircle className="size-3.5" />
          Deny
        </Button>
      </div>

      <Dialog
        open={dialogType !== null}
        onOpenChange={(v) => {
          if (!v) { setDialogType(null); setReason(''); setError(null) }
        }}
      >
        {dialogType && (
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {dialogType === 'approve' ? 'Approve operation' : 'Deny operation'}
              </DialogTitle>
              <DialogDescription>
                {dialogType === 'approve'
                  ? `This will allow the leaver offboarding for ${subjectDisplayName} (risk score ${riskScore}/10) to proceed.`
                  : `This will block the leaver offboarding for ${subjectDisplayName} and mark it as denied.`}
              </DialogDescription>
            </DialogHeader>

            <DialogBody className="flex flex-col gap-3">
              <Textarea
                placeholder="Reason (optional)…"
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                disabled={loading}
              />
              {error && <p className="text-sm text-destructive">{error}</p>}
              <p className="text-xs text-muted-foreground">
                Operation ID: <span className="font-mono">{operationId.slice(0, 8)}…</span>
              </p>
            </DialogBody>

            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => { setDialogType(null); setReason(''); setError(null) }}
                disabled={loading}
              >
                Cancel
              </Button>
              <Button
                variant={dialogType === 'approve' ? 'default' : 'destructive'}
                onClick={handleDecision}
                disabled={loading}
                className="gap-2"
              >
                {loading && <Loader2 className="size-4 animate-spin" />}
                {loading
                  ? 'Processing…'
                  : dialogType === 'approve'
                    ? 'Confirm approval'
                    : 'Confirm denial'}
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </>
  )
}
