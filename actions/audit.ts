'use server'

/**
 * Audit Evidence Server Actions.
 *
 * Fetch and verify audit evidence bundles. The exported JSON is suitable
 * for ISO 27001 compliance audits — it contains actor, approver chain,
 * pre/post state, AI risk assessment, and a SHA-256 integrity hash.
 */

import { auth } from '@clerk/nextjs/server'
import { z } from 'zod'
import { ok, err } from '@/lib/types/result'
import type { Result } from '@/lib/types/result'
import type { AppError } from '@/lib/types/jml'
import { getServiceClient } from '@/lib/supabase/server'
import { verifyPayloadHash } from '@/lib/audit/hash'
import type { EvidencePayload } from '@/lib/audit/evidence-builder'

const OperationIdSchema = z.object({
  operationId: z.string().uuid(),
})

export interface AuditEvidenceRecord {
  id: string
  operationId: string
  actorClerkId: string
  approverChain: unknown[]
  preState: Record<string, unknown>
  postState: Record<string, unknown> | null
  evidencePayload: EvidencePayload
  contentHash: string
  createdAt: string
  /** true if the stored hash matches a freshly-computed hash of the payload */
  integrityVerified: boolean
}

/** Fetch the audit evidence bundle for a specific operation. */
export async function getEvidenceForOperation(
  input: z.infer<typeof OperationIdSchema>,
): Promise<Result<AuditEvidenceRecord, AppError>> {
  const parsed = OperationIdSchema.safeParse(input)
  if (!parsed.success) {
    return err({ code: 'VALIDATION_ERROR', message: parsed.error.message })
  }

  const { userId } = await auth()
  if (!userId) return err({ code: 'UNAUTHORIZED', message: 'Not authenticated' })

  const db = getServiceClient()

  const { data, error } = await db
    .from('audit_evidence')
    .select('*')
    .eq('operation_id', parsed.data.operationId)
    .single()

  if (error) {
    return err({ code: 'NOT_FOUND', message: 'No evidence found for this operation' })
  }

  const payload = data.evidence_payload as unknown as EvidencePayload
  const storedHash = data.content_hash as string

  const integrityVerified = verifyPayloadHash(
    payload as unknown as Record<string, unknown>,
    storedHash,
  )

  return ok({
    id: data.id as string,
    operationId: data.operation_id as string,
    actorClerkId: data.actor_clerk_id as string,
    approverChain: (data.approver_chain as unknown[]) ?? [],
    preState: data.pre_state as Record<string, unknown>,
    postState: data.post_state as Record<string, unknown> | null,
    evidencePayload: payload,
    contentHash: storedHash,
    createdAt: data.created_at as string,
    integrityVerified,
  })
}

/** List all evidence records for display in the audit log table. */
export async function listAuditEvidence(opts?: {
  limit?: number
  offset?: number
}): Promise<Result<{ id: string; operationId: string; operationType: string; actorClerkId: string; contentHash: string; createdAt: string }[], AppError>> {
  const { userId } = await auth()
  if (!userId) return err({ code: 'UNAUTHORIZED', message: 'Not authenticated' })

  const limit = opts?.limit ?? 50
  const offset = opts?.offset ?? 0

  const db = getServiceClient()

  const { data, error } = await db
    .from('audit_evidence')
    .select('id, operation_id, actor_clerk_id, content_hash, created_at, evidence_payload')
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1)

  if (error) return err({ code: 'SUPABASE_ERROR', message: error.message })

  return ok(
    (data ?? []).map((row) => {
      const payload = row.evidence_payload as { operationType?: string } | null
      return {
        id: row.id as string,
        operationId: row.operation_id as string,
        operationType: payload?.operationType ?? 'unknown',
        actorClerkId: row.actor_clerk_id as string,
        contentHash: row.content_hash as string,
        createdAt: row.created_at as string,
      }
    }),
  )
}
