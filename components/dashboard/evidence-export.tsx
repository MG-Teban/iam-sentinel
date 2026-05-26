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
import { getEvidenceForOperation } from '@/actions/audit'
import { Download, Loader2, ShieldCheck, ShieldX } from 'lucide-react'
import { Badge } from '@/components/ui/badge'

interface EvidenceExportProps {
  operationId: string
}

export function EvidenceExport({ operationId }: EvidenceExportProps) {
  const [open, setOpen] = React.useState(false)
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [evidence, setEvidence] = React.useState<Awaited<
    ReturnType<typeof getEvidenceForOperation>
  > | null>(null)

  async function handleOpen() {
    setOpen(true)
    setLoading(true)
    setError(null)

    const result = await getEvidenceForOperation({ operationId })
    setLoading(false)

    if (!result.success) {
      setError(result.error.message)
      return
    }

    setEvidence(result)
  }

  function handleDownload() {
    if (!evidence?.success) return
    const json = JSON.stringify(evidence.data.evidencePayload, null, 2)
    const blob = new Blob([json], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `audit-evidence-${operationId.slice(0, 8)}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <>
      <Button size="xs" variant="outline" onClick={handleOpen} className="gap-1">
        <Download className="size-3" />
        Export
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Audit Evidence Bundle</DialogTitle>
            <DialogDescription className="font-mono text-[11px]">
              operation: {operationId.slice(0, 8)}…
            </DialogDescription>
          </DialogHeader>

          <DialogBody>
            {loading && (
              <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" />
                Fetching evidence…
              </div>
            )}

            {error && <p className="text-sm text-destructive">{error}</p>}

            {evidence?.success && (
              <div className="flex flex-col gap-4">
                {/* Integrity */}
                <div className="flex items-center gap-2">
                  {evidence.data.integrityVerified ? (
                    <>
                      <ShieldCheck className="size-4 text-emerald-600" />
                      <Badge variant="success">Integrity verified</Badge>
                      <span className="text-xs text-muted-foreground">
                        SHA-256 hash matches
                      </span>
                    </>
                  ) : (
                    <>
                      <ShieldX className="size-4 text-destructive" />
                      <Badge variant="destructive">Integrity FAILED</Badge>
                      <span className="text-xs text-destructive">
                        Hash mismatch — evidence may have been tampered
                      </span>
                    </>
                  )}
                </div>

                {/* Hash */}
                <div>
                  <p className="text-xs font-medium text-muted-foreground mb-1">
                    Content hash (SHA-256)
                  </p>
                  <code className="block text-[11px] font-mono break-all bg-muted rounded-md px-3 py-2 text-foreground">
                    {evidence.data.contentHash}
                  </code>
                </div>

                {/* Payload preview */}
                <div>
                  <p className="text-xs font-medium text-muted-foreground mb-1">
                    Evidence payload (ISO 27001 bundle)
                  </p>
                  <pre className="text-[11px] font-mono bg-muted rounded-md px-3 py-2 overflow-auto max-h-48 text-foreground">
                    {JSON.stringify(evidence.data.evidencePayload, null, 2)}
                  </pre>
                </div>
              </div>
            )}
          </DialogBody>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Close
            </Button>
            {evidence?.success && (
              <Button onClick={handleDownload} className="gap-2">
                <Download className="size-4" />
                Download JSON
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
