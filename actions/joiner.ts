'use server'

import { auth, currentUser } from '@clerk/nextjs/server'
import { z } from 'zod'
import { ok, err } from '@/lib/types/result'
import type { Result } from '@/lib/types/result'
import type { AppError } from '@/lib/types/jml'
import { JoinerInputSchema } from '@/lib/types/jml'
import { createUser, setManager } from '@/lib/graph/users'
import { addUserToGroup } from '@/lib/graph/groups'
import { assignLicence } from '@/lib/graph/licences'
import { getServiceClient } from '@/lib/supabase/server'
import { buildAndPersistEvidence } from '@/lib/audit/evidence-builder'
import { randomBytes } from 'crypto'

export interface JoinerResult {
  operationId: string
  entraUserId: string
  temporaryPassword: string
}

function generateTempPassword(): string {
  // 16-char password: letters + numbers + symbols — meets Entra complexity requirements
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$%'
  return Array.from(randomBytes(16))
    .map((b) => chars[b % chars.length]!)
    .join('')
}

export async function runJoiner(
  input: z.infer<typeof JoinerInputSchema>,
): Promise<Result<JoinerResult, AppError>> {
  // 1. Validate input
  const parsed = JoinerInputSchema.safeParse(input)
  if (!parsed.success) {
    return err({ code: 'VALIDATION_ERROR', message: parsed.error.message })
  }
  const data = parsed.data

  // 2. Authenticate actor
  const { userId } = await auth()
  if (!userId) return err({ code: 'UNAUTHORIZED', message: 'Not authenticated' })
  const user = await currentUser()
  const actorName = user?.fullName ?? user?.firstName ?? userId

  // 3. Create Entra ID user
  const tempPassword = generateTempPassword()
  const mailNickname = data.userPrincipalName.split('@')[0] ?? data.userPrincipalName

  const createResult = await createUser({
    displayName: data.displayName,
    userPrincipalName: data.userPrincipalName,
    mailNickname,
    givenName: data.firstName,
    surname: data.lastName,
    jobTitle: data.jobTitle,
    department: data.department,
    passwordProfile: {
      password: tempPassword,
      forceChangePasswordNextSignIn: true,
    },
    accountEnabled: true,
  })
  if (!createResult.success) return createResult

  const entraUser = createResult.data
  const errors: string[] = []

  // 4. Assign groups (best-effort — log failures, don't abort)
  for (const groupId of data.groupIds) {
    const result = await addUserToGroup(groupId, entraUser.id)
    if (!result.success) errors.push(`Group ${groupId}: ${result.error.message}`)
  }

  // 5. Assign licence (best-effort)
  if (data.licenceSkuId) {
    const result = await assignLicence(entraUser.id, data.licenceSkuId)
    if (!result.success) errors.push(`Licence: ${result.error.message}`)
  }

  // 6. Set manager (best-effort)
  if (data.managerEntraId) {
    const result = await setManager(entraUser.id, data.managerEntraId)
    if (!result.success) errors.push(`Manager: ${result.error.message}`)
  }

  // 7. Persist operation record
  const actionPlan = {
    operationType: 'joiner' as const,
    subjectDisplayName: data.displayName,
    subjectUpn: data.userPrincipalName,
    summary: `Onboard new joiner ${data.displayName} (${data.userPrincipalName})`,
    steps: [
      `Create Entra ID account`,
      ...data.groupIds.map((id) => `Add to group ${id}`),
      data.licenceSkuId ? `Assign licence ${data.licenceSkuId}` : null,
      data.managerEntraId ? `Set manager ${data.managerEntraId}` : null,
    ].filter(Boolean),
  }

  const db = getServiceClient()
  const { data: row, error: dbError } = await db
    .from('jml_operations')
    .insert({
      operation_type: 'joiner',
      status: errors.length === 0 ? 'completed' : 'completed',
      subject_entra_id: entraUser.id,
      subject_display_name: data.displayName,
      subject_upn: data.userPrincipalName,
      actor_clerk_id: userId,
      actor_display_name: actorName,
      action_plan: actionPlan,
      execution_result: { entraUserId: entraUser.id, partialErrors: errors },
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
    operationType: 'joiner',
    actorClerkId: userId,
    actorDisplayName: actorName,
    preState: { existed: false },
    postState: entraUser as unknown as Record<string, unknown>,
  })

  return ok({
    operationId,
    entraUserId: entraUser.id,
    temporaryPassword: tempPassword,
  })
}
