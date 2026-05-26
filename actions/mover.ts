'use server'

import { auth, currentUser } from '@clerk/nextjs/server'
import { z } from 'zod'
import { ok, err } from '@/lib/types/result'
import type { Result } from '@/lib/types/result'
import type { AppError } from '@/lib/types/jml'
import { MoverInputSchema } from '@/lib/types/jml'
import { getUser, updateUserAttributes, setManager } from '@/lib/graph/users'
import { addUserToGroup, removeUserFromGroup } from '@/lib/graph/groups'
import { assignLicence, revokeLicence } from '@/lib/graph/licences'
import { getServiceClient } from '@/lib/supabase/server'
import { buildAndPersistEvidence } from '@/lib/audit/evidence-builder'

export interface MoverResult {
  operationId: string
}

export async function runMover(
  input: z.infer<typeof MoverInputSchema>,
): Promise<Result<MoverResult, AppError>> {
  // 1. Validate input
  const parsed = MoverInputSchema.safeParse(input)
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

  const errors: string[] = []
  const steps: string[] = []

  // 4. Update attributes
  const attributeUpdates = Object.fromEntries(
    Object.entries(data.updates).filter(([, v]) => v !== undefined),
  ) as Parameters<typeof updateUserAttributes>[1]

  if (Object.keys(attributeUpdates).length > 0) {
    const result = await updateUserAttributes(data.subjectEntraId, attributeUpdates)
    if (!result.success) {
      errors.push(`Attribute update: ${result.error.message}`)
    } else {
      steps.push(`Updated attributes: ${Object.keys(attributeUpdates).join(', ')}`)
    }
  }

  // 5. Update manager
  if (data.updates.managerEntraId) {
    const result = await setManager(data.subjectEntraId, data.updates.managerEntraId)
    if (!result.success) {
      errors.push(`Manager update: ${result.error.message}`)
    } else {
      steps.push(`Set manager to ${data.updates.managerEntraId}`)
    }
  }

  // 6. Group changes
  for (const groupId of data.addGroupIds) {
    const result = await addUserToGroup(groupId, data.subjectEntraId)
    if (!result.success) {
      errors.push(`Add to group ${groupId}: ${result.error.message}`)
    } else {
      steps.push(`Added to group ${groupId}`)
    }
  }

  for (const groupId of data.removeGroupIds) {
    const result = await removeUserFromGroup(groupId, data.subjectEntraId)
    if (!result.success) {
      errors.push(`Remove from group ${groupId}: ${result.error.message}`)
    } else {
      steps.push(`Removed from group ${groupId}`)
    }
  }

  // 7. Licence changes
  if (data.removeLicenceSkuId) {
    const result = await revokeLicence(data.subjectEntraId, data.removeLicenceSkuId)
    if (!result.success) {
      errors.push(`Revoke licence: ${result.error.message}`)
    } else {
      steps.push(`Revoked licence ${data.removeLicenceSkuId}`)
    }
  }

  if (data.newLicenceSkuId) {
    const result = await assignLicence(data.subjectEntraId, data.newLicenceSkuId)
    if (!result.success) {
      errors.push(`Assign licence: ${result.error.message}`)
    } else {
      steps.push(`Assigned licence ${data.newLicenceSkuId}`)
    }
  }

  // 8. Persist operation
  const actionPlan = {
    operationType: 'mover' as const,
    subjectDisplayName: preState.displayName,
    subjectUpn: preState.userPrincipalName,
    subjectEntraId: data.subjectEntraId,
    summary: `Move ${preState.displayName} — role/department change`,
    steps,
  }

  const db = getServiceClient()
  const { data: row, error: dbError } = await db
    .from('jml_operations')
    .insert({
      operation_type: 'mover',
      status: 'completed',
      subject_entra_id: data.subjectEntraId,
      subject_display_name: preState.displayName,
      subject_upn: preState.userPrincipalName,
      actor_clerk_id: userId,
      actor_display_name: actorName,
      action_plan: actionPlan,
      execution_result: { steps, partialErrors: errors },
      completed_at: new Date().toISOString(),
    })
    .select('id')
    .single()

  if (dbError) {
    return err({ code: 'SUPABASE_ERROR', message: dbError.message })
  }

  const operationId = row.id as string

  // Build and persist audit evidence
  await buildAndPersistEvidence({
    operationId,
    operationType: 'mover',
    actorClerkId: userId,
    actorDisplayName: actorName,
    preState: preState as unknown as Record<string, unknown>,
    postState: { steps, partialErrors: errors },
  })

  return ok({ operationId })
}
