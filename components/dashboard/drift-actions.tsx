'use client'

import * as React from 'react'
import { Button } from '@/components/ui/button'
import { acknowledgeDriftAlert, resolveDriftAlert } from '@/actions/drift'
import { Eye, CheckCheck, Loader2 } from 'lucide-react'
import { useRouter } from 'next/navigation'

interface DriftActionsProps {
  alertId: string
}

export function DriftActions({ alertId }: DriftActionsProps) {
  const router = useRouter()
  const [pending, setPending] = React.useState<'ack' | 'resolve' | null>(null)
  const [error, setError] = React.useState<string | null>(null)

  async function handleAck() {
    setPending('ack')
    setError(null)
    const result = await acknowledgeDriftAlert({ alertId })
    setPending(null)
    if (!result.success) {
      setError(result.error.message)
      return
    }
    router.refresh()
  }

  async function handleResolve() {
    setPending('resolve')
    setError(null)
    const result = await resolveDriftAlert({ alertId })
    setPending(null)
    if (!result.success) {
      setError(result.error.message)
      return
    }
    router.refresh()
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex items-center gap-2">
        <Button
          size="xs"
          variant="outline"
          onClick={handleAck}
          disabled={pending !== null}
          className="gap-1"
          title="Mark as acknowledged (alert stays open for tracking)"
        >
          {pending === 'ack' ? (
            <Loader2 className="size-3 animate-spin" />
          ) : (
            <Eye className="size-3" />
          )}
          Acknowledge
        </Button>
        <Button
          size="xs"
          variant="outline"
          onClick={handleResolve}
          disabled={pending !== null}
          className="gap-1 border-emerald-300 text-emerald-700 hover:bg-emerald-50"
          title="Mark as resolved (manual remediation confirmed)"
        >
          {pending === 'resolve' ? (
            <Loader2 className="size-3 animate-spin" />
          ) : (
            <CheckCheck className="size-3" />
          )}
          Resolve
        </Button>
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  )
}
