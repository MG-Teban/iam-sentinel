'use server'

/**
 * Leaver Server Action — Phase 3 (with AI risk gate).
 *
 * Flow:
 * 1. Validate input
 * 2. Authenticate actor
 * 3. Capture pre-state
 * 4. Collect Entra footprint
 * 5. Run AI risk assessment (claude-sonnet-4-6, 30s timeout, fallback score 5)
 * 6. Persist risk_assessment record
 * 7. If score ≥ 7 → persist operation as 'awaiting_approval' + create approval_request → BLOCK
 * 8. If score < 7 → proceed: revoke sessions → remove groups → revoke licences → disable account
 * 9. Persist completed operation
 */

import { auth, currentUser } from '@clerk/nextjs/server'
import { z } from 'zod'
import { ok, err } from '@/lib/types/result'
import type { Result } from '@/lib/types/result'
import type { AppError } from '@/lib/types/jml'
import { LeaverInputSchema } from '@/lib/types/jml'
import { getUser, disableUser } from '@/lib/graph/users'
import { removeUserFromAllGroups } from '@/lib/graph/groups'
import { revokeAllLicences } from '@/lib/graph/licences'
import { revokeAllSessions } from '@/lib/graph/sessions'
import { collectEntraFootprint } from '@/lib/graph/footprint'
import { assessLeaverRisk, RISK_BLOCK_THRESHOLD } from '@/lib/ai/risk-assessment'
import { getServiceClient } from '@/lib/supabase/server'
import { buildAndPersistEvidence } from '@/lib/audit/evidence-builder'
import { notifyApprovalRequired } from '@/lib/slack/notifications'

export interface LeaverResult {
  operationId: string
  blocked: boolean
  riskScore: number
  riskReasoning: string
  // Populated when blocked === true
  approvalRequestId?: string
  // Populated when blocked === false
  sessionsRevoked?: boolean
  groupsRemoved?: number
  licencesRevoked?: number
  accountDisabled?: boolean
}

export async function runLeaver(
  input: z.infer<typeof LeaverInputSchema>,
): Promise<Result<LeaverResult, AppError>> {
  // 1. Validate input
  const parsed = LeaverInputSchema.safeParse(input)
  if (!parsed.success) {
    return err({ code: 'VALIDATION_ERROR', message: parsed.error.message })
  }
  const data = parsed.data

  // 2. Authenticate actor
  const { userId } = await auth()
  if (!userId) return err({ code: 'UNAUTHORIZED', message: 'Not authenticated' })
  const user = await currentUser()
  const actorName = user?.fullName ?? user?.firstName ?? userId

  // 3. Capture pre-state
  const preStateResult = await getUser(data.subjectEntraId)
  if (!preStateResult.success) return preStateResult
  const preState = preStateResult.data

  // 4. Collect Entra footprint for AI assessment
  const footprintResult = await collectEntraFootprint(data.subjectEntraId)
  if (!footprintResult.success) return footprintResult
  const footprint = footprintResult.data

  // 5. Run AI risk assessment (never throws — fallback returns score 5)
  const assessment = await assessLeaverRisk(footprint)

  const db = getServiceClient()

  // 6. Persist risk assessment record
  const actionPlan = {
    operationType: 'leaver' as const,
    subjectDisplayName: data.subjectDisplayName,
    subjectUpn: data.subjectUpn,
    subjectEntraId: data.subjectEntraId,
    summary: `Offboard leaver ${data.subjectDisplayName} (${data.subjectUpn})`,
    steps: [
      'Revoke all active sessions',
      'Remove from all security groups',
      `Revoke ${preState.assignedLicenses.length} licence(s)`,
      'Disable Entra ID account',
    ],
  }

  // Insert operation first (needed as FK for risk assessment)
  const operationStatus =
    assessment.riskScore >= RISK_BLOCK_THRESHOLD ? 'awaiting_approval' : 'executing'

  const { data: opRow, error: opError } = await db
    .from('jml_operations')
    .insert({
      operation_type: 'leaver',
      status: operationStatus,
      subject_entra_id: data.subjectEntraId,
      subject_display_name: data.subjectDisplayName,
      subject_upn: data.subjectUpn,
      actor_clerk_id: userId,
      actor_display_name: actorName,
      action_plan: actionPlan,
      execution_result: null,
    })
    .select('id')
    .single()

  if (opError) return err({ code: 'SUPABASE_ERROR', message: opError.message })
  const operationId = opRow.id as string

  // Insert risk assessment record
  const { data: raRow, error: raError } = await db
    .from('risk_assessments')
    .insert({
      operation_id: operationId,
      risk_score: assessment.riskScore,
      risk_reasoning: assessment.riskReasoning,
      risk_factors: assessment.riskFactors,
      entra_footprint: footprint as unknown as Record<string, unknown>,
      model_used: 'claude-sonnet-4-6',
    })
    .select('id')
    .single()

  if (raError) return err({ code: 'SUPABASE_ERROR', message: raError.message })
  const riskAssessmentId = raRow.id as string

  // 7. BLOCK if score ≥ threshold
  if (assessment.riskScore >= RISK_BLOCK_THRESHOLD) {
    const { data: arRow, error: arError } = await db
      .from('approval_requests')
      .insert({
        operation_id: operationId,
        risk_assessment_id: riskAssessmentId,
        requested_by_clerk_id: userId,
        status: 'pending',
      })
      .select('id')
      .single()

    if (arError) return err({ code: 'SUPABASE_ERROR', message: arError.message })

    // Notify Slack — best-effort, never blocks the response
    void notifyApprovalRequired({
      approvalRequestId: arRow.id as string,
      operationId,
      operationType: 'leaver',
      subjectDisplayName: data.subjectDisplayName,
      subjectEntraId: data.subjectEntraId,
      riskScore: assessment.riskScore,
      riskReasoning: assessment.riskReasoning,
      requestedByClerkId: userId,
      dashboardUrl: process.env.NEXT_PUBLIC_APP_URL,
    })

    // Build evidence for the blocked operation (no post-state — not executed)
    await buildAndPersistEvidence({
      operationId,
      operationType: 'leaver',
      actorClerkId: userId,
      actorDisplayName: actorName,
      preState: preState as unknown as Record<string, unknown>,
      postState: null,
      riskAssessmentId,
      riskScore: assessment.riskScore,
    })

    return ok({
      operationId,
      blocked: true,
      riskScore: assessment.riskScore,
      riskReasoning: assessment.riskReasoning,
      approvalRequestId: arRow.id as string,
    })
  }

  // 8. Score < threshold — proceed with offboarding
  const errors: string[] = []
  let sessionsRevoked = false
  let groupsRemoved = 0
  let licencesRevoked = 0
  let accountDisabled = false

  const sessionResult = await revokeAllSessions(data.subjectEntraId)
  if (sessionResult.success) {
    sessionsRevoked = sessionResult.data.revoked
  } else {
    errors.push(`Session revocation: ${sessionResult.error.message}`)
  }

  const groupResult = await removeUserFromAllGroups(data.subjectEntraId)
  if (groupResult.success) {
    groupsRemoved = groupResult.data.removed
    if (groupResult.data.errors.length > 0) errors.push(...groupResult.data.errors)
  } else {
    errors.push(`Group removal: ${groupResult.error.message}`)
  }

  const licenceResult = await revokeAllLicences(data.subjectEntraId, preState.assignedLicenses)
  if (licenceResult.success) {
    licencesRevoked = licenceResult.data.revoked
  } else {
    errors.push(`Licence revocation: ${licenceResult.error.message}`)
  }

  const disableResult = await disableUser(data.subjectEntraId)
  if (disableResult.success) {
    accountDisabled = true
  } else {
    return err({
      code: 'GRAPH_ERROR',
      message: `Failed to disable account: ${disableResult.error.message}`,
      detail: errors,
    })
  }

  // 9. Update operation to completed
  const executionResult = { sessionsRevoked, groupsRemoved, licencesRevoked, accountDisabled, partialErrors: errors }
  await db
    .from('jml_operations')
    .update({
      status: 'completed',
      execution_result: executionResult,
      completed_at: new Date().toISOString(),
    })
    .eq('id', operationId)

  // Build and persist audit evidence for completed leaver
  await buildAndPersistEvidence({
    operationId,
    operationType: 'leaver',
    actorClerkId: userId,
    actorDisplayName: actorName,
    preState: preState as unknown as Record<string, unknown>,
    postState: executionResult,
    riskAssessmentId,
    riskScore: assessment.riskScore,
  })

  return ok({
    operationId,
    blocked: false,
    riskScore: assessment.riskScore,
    riskReasoning: assessment.riskReasoning,
    sessionsRevoked,
    groupsRemoved,
    licencesRevoked,
    accountDisabled,
  })
}
