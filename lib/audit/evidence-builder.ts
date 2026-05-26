/**
 * ISO 27001 Audit Evidence Builder.
 *
 * Compiles a signed evidence bundle for every JML operation and persists
 * it to the append-only `audit_evidence` table. The bundle includes:
 *   - Full actor + approver chain
 *   - Pre/post Entra ID state snapshots
 *   - AI risk assessment reference (leaver operations)
 *   - SHA-256 content hash for tamper detection
 *
 * The `audit_evidence` table has no UPDATE or DELETE policies — once
 * written, evidence is immutable. This is enforced at the RLS layer.
 */

import { hashPayload } from './hash'
import { getServiceClient } from '@/lib/supabase/server'
import { ok, err } from '@/lib/types/result'
import type { Result } from '@/lib/types/result'
import type { AppError, JmlOperationType } from '@/lib/types/jml'

export const EVIDENCE_SCHEMA_VERSION = '1.0' as const

export interface ApprovalRecord {
  approverClerkId: string
  decision: 'approved' | 'denied'
  reason?: string
  decidedAt: string
}

export interface EvidencePayload {
  schemaVersion: typeof EVIDENCE_SCHEMA_VERSION
  operationId: string
  operationType: JmlOperationType
  actorClerkId: string
  actorDisplayName: string
  approverChain: ApprovalRecord[]
  preState: Record<string, unknown>
  postState: Record<string, unknown> | null
  riskAssessmentId: string | null
  riskScore: number | null
  nlInput: string | null
  executedAt: string
}

export interface BuildEvidenceParams {
  operationId: string
  operationType: JmlOperationType
  actorClerkId: string
  actorDisplayName: string
  preState: Record<string, unknown>
  postState?: Record<string, unknown> | null
  riskAssessmentId?: string | null
  riskScore?: number | null
  nlInput?: string | null
  approverChain?: ApprovalRecord[]
}

export interface EvidenceResult {
  evidenceId: string
  contentHash: string
}

/**
 * Build a canonical evidence payload, hash it, and persist to `audit_evidence`.
 *
 * @returns The DB row ID and the SHA-256 content hash.
 */
export async function buildAndPersistEvidence(
  params: BuildEvidenceParams,
): Promise<Result<EvidenceResult, AppError>> {
  const payload: EvidencePayload = {
    schemaVersion: EVIDENCE_SCHEMA_VERSION,
    operationId: params.operationId,
    operationType: params.operationType,
    actorClerkId: params.actorClerkId,
    actorDisplayName: params.actorDisplayName,
    approverChain: params.approverChain ?? [],
    preState: params.preState,
    postState: params.postState ?? null,
    riskAssessmentId: params.riskAssessmentId ?? null,
    riskScore: params.riskScore ?? null,
    nlInput: params.nlInput ?? null,
    executedAt: new Date().toISOString(),
  }

  const contentHash = hashPayload(payload as unknown as Record<string, unknown>)

  const db = getServiceClient()

  const { data, error } = await db
    .from('audit_evidence')
    .insert({
      operation_id: params.operationId,
      risk_assessment_id: params.riskAssessmentId ?? null,
      actor_clerk_id: params.actorClerkId,
      approver_chain: params.approverChain ?? [],
      pre_state: params.preState,
      post_state: params.postState ?? null,
      evidence_payload: payload as unknown as Record<string, unknown>,
      content_hash: contentHash,
    })
    .select('id')
    .single()

  if (error) {
    return err({ code: 'SUPABASE_ERROR', message: `Evidence persistence failed: ${error.message}` })
  }

  return ok({ evidenceId: data.id as string, contentHash })
}
