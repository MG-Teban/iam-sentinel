'use server'

import { auth } from '@clerk/nextjs/server'
import { z } from 'zod'
import { ok, err } from '@/lib/types/result'
import type { Result } from '@/lib/types/result'
import type { AppError } from '@/lib/types/jml'
import { getServiceClient } from '@/lib/supabase/server'

const DecisionSchema = z.object({
  approvalRequestId: z.string().uuid(),
  reason: z.string().optional(),
})

export interface ApprovalDecisionResult {
  approvalRequestId: string
  operationId: string
  decision: 'approved' | 'denied'
}

export async function approveRequest(
  input: z.infer<typeof DecisionSchema>,
): Promise<Result<ApprovalDecisionResult, AppError>> {
  const parsed = DecisionSchema.safeParse(input)
  if (!parsed.success) {
    return err({ code: 'VALIDATION_ERROR', message: parsed.error.message })
  }

  const { userId } = await auth()
  if (!userId) return err({ code: 'UNAUTHORIZED', message: 'Not authenticated' })

  const db = getServiceClient()

  // Fetch the request (verify it exists and is pending)
  const { data: request, error: fetchError } = await db
    .from('approval_requests')
    .select('id, operation_id, status')
    .eq('id', parsed.data.approvalRequestId)
    .single()

  if (fetchError) return err({ code: 'NOT_FOUND', message: 'Approval request not found' })
  if (request.status !== 'pending') {
    return err({ code: 'VALIDATION_ERROR', message: `Request is already ${request.status as string}` })
  }

  // Update approval request
  const { error: updateArError } = await db
    .from('approval_requests')
    .update({
      status: 'approved',
      decided_by: userId,
      decision_reason: parsed.data.reason ?? null,
      decided_at: new Date().toISOString(),
    })
    .eq('id', parsed.data.approvalRequestId)

  if (updateArError) return err({ code: 'SUPABASE_ERROR', message: updateArError.message })

  // Update risk assessment with approver
  await db
    .from('risk_assessments')
    .update({ approved_by_clerk_id: userId, approved_at: new Date().toISOString() })
    .eq('operation_id', request.operation_id as string)

  return ok({
    approvalRequestId: parsed.data.approvalRequestId,
    operationId: request.operation_id as string,
    decision: 'approved',
  })
}

export async function denyRequest(
  input: z.infer<typeof DecisionSchema>,
): Promise<Result<ApprovalDecisionResult, AppError>> {
  const parsed = DecisionSchema.safeParse(input)
  if (!parsed.success) {
    return err({ code: 'VALIDATION_ERROR', message: parsed.error.message })
  }

  const { userId } = await auth()
  if (!userId) return err({ code: 'UNAUTHORIZED', message: 'Not authenticated' })

  const db = getServiceClient()

  const { data: request, error: fetchError } = await db
    .from('approval_requests')
    .select('id, operation_id, status')
    .eq('id', parsed.data.approvalRequestId)
    .single()

  if (fetchError) return err({ code: 'NOT_FOUND', message: 'Approval request not found' })
  if (request.status !== 'pending') {
    return err({ code: 'VALIDATION_ERROR', message: `Request is already ${request.status as string}` })
  }

  const { error: updateError } = await db
    .from('approval_requests')
    .update({
      status: 'denied',
      decided_by: userId,
      decision_reason: parsed.data.reason ?? null,
      decided_at: new Date().toISOString(),
    })
    .eq('id', parsed.data.approvalRequestId)

  if (updateError) return err({ code: 'SUPABASE_ERROR', message: updateError.message })

  // Update operation status back to blocked
  await db
    .from('jml_operations')
    .update({ status: 'blocked' })
    .eq('id', request.operation_id as string)

  return ok({
    approvalRequestId: parsed.data.approvalRequestId,
    operationId: request.operation_id as string,
    decision: 'denied',
  })
}

export interface PendingApprovalDetail {
  id: string
  operationId: string
  operationType: string
  subjectDisplayName: string
  riskScore: number
  riskReasoning: string
  requestedAt: string
}

/** Extended list used by the Approvals dashboard page. */
export async function getPendingApprovalsWithDetails(): Promise<
  Result<PendingApprovalDetail[], AppError>
> {
  const { userId } = await auth()
  if (!userId) return err({ code: 'UNAUTHORIZED', message: 'Not authenticated' })

  const db = getServiceClient()

  const { data, error } = await db
    .from('approval_requests')
    .select(
      'id, operation_id, created_at, risk_assessments(risk_score, risk_reasoning), jml_operations(operation_type, subject_display_name)',
    )
    .eq('status', 'pending')
    .order('created_at', { ascending: false })

  if (error) return err({ code: 'SUPABASE_ERROR', message: error.message })

  return ok(
    (data ?? []).map((row) => {
      const ra = Array.isArray(row.risk_assessments)
        ? (row.risk_assessments[0] as { risk_score: number; risk_reasoning: string } | undefined)
        : null
      const op = Array.isArray(row.jml_operations)
        ? (row.jml_operations[0] as { operation_type: string; subject_display_name: string } | undefined)
        : null
      return {
        id: row.id as string,
        operationId: row.operation_id as string,
        operationType: op?.operation_type ?? 'leaver',
        subjectDisplayName: op?.subject_display_name ?? 'Unknown',
        riskScore: ra?.risk_score ?? 0,
        riskReasoning: ra?.risk_reasoning ?? '',
        requestedAt: row.created_at as string,
      }
    }),
  )
}

export async function getPendingApprovals(): Promise<
  Result<
    { id: string; operationId: string; riskScore: number; requestedAt: string }[],
    AppError
  >
> {
  const { userId } = await auth()
  if (!userId) return err({ code: 'UNAUTHORIZED', message: 'Not authenticated' })

  const db = getServiceClient()

  const { data, error } = await db
    .from('approval_requests')
    .select('id, operation_id, created_at, risk_assessments(risk_score)')
    .eq('status', 'pending')
    .order('created_at', { ascending: false })

  if (error) return err({ code: 'SUPABASE_ERROR', message: error.message })

  return ok(
    (data ?? []).map((row) => ({
      id: row.id as string,
      operationId: row.operation_id as string,
      riskScore:
        (Array.isArray(row.risk_assessments)
          ? (row.risk_assessments[0] as { risk_score: number } | undefined)?.risk_score
          : null) ?? 0,
      requestedAt: row.created_at as string,
    })),
  )
}
