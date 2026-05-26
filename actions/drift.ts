'use server'

/**
 * Drift Baseline Server Actions.
 *
 * Baselines capture the expected state of an Entra ID resource.
 * The drift detector compares live Graph state against these baselines
 * every 60 minutes and raises alerts on unauthorised changes.
 */

import { auth } from '@clerk/nextjs/server'
import { z } from 'zod'
import { ok, err } from '@/lib/types/result'
import type { Result } from '@/lib/types/result'
import type { AppError } from '@/lib/types/jml'
import { getServiceClient } from '@/lib/supabase/server'
import { getUser } from '@/lib/graph/users'
import { listUserGroups } from '@/lib/graph/groups'

const CaptureBaselineSchema = z.object({
  resourceEntraId: z.string().min(1),
  resourceDisplayName: z.string().min(1),
  resourceType: z.enum(['user', 'group', 'role_assignment']),
})

const AlertActionSchema = z.object({
  alertId: z.string().uuid(),
  reason: z.string().optional(),
})

export interface CaptureBaselineResult {
  baselineId: string
  resourceEntraId: string
  snapshotKeys: string[]
}

/**
 * Capture the current live state of an Entra ID user and store it as a baseline.
 * Deactivates any previous active baseline for the same resource.
 */
export async function captureUserBaseline(
  input: z.infer<typeof CaptureBaselineSchema>,
): Promise<Result<CaptureBaselineResult, AppError>> {
  const parsed = CaptureBaselineSchema.safeParse(input)
  if (!parsed.success) {
    return err({ code: 'VALIDATION_ERROR', message: parsed.error.message })
  }

  const { userId } = await auth()
  if (!userId) return err({ code: 'UNAUTHORIZED', message: 'Not authenticated' })

  const db = getServiceClient()

  // Fetch current live state from Graph
  const [userResult, groupsResult] = await Promise.all([
    getUser(parsed.data.resourceEntraId),
    listUserGroups(parsed.data.resourceEntraId),
  ])

  if (!userResult.success) return userResult

  const user = userResult.data
  const groups = groupsResult.success ? groupsResult.data : []

  const expectedState: Record<string, unknown> = {
    accountEnabled: user.accountEnabled,
    displayName: user.displayName,
    jobTitle: user.jobTitle,
    department: user.department,
    groupIds: groups.map((g) => g.id),
    licenceSkuIds: user.assignedLicenses.map((l) => l.skuId),
  }

  // Deactivate previous baseline for this resource
  await db
    .from('drift_baselines')
    .update({ is_active: false })
    .eq('resource_entra_id', parsed.data.resourceEntraId)
    .eq('resource_type', parsed.data.resourceType)
    .eq('is_active', true)

  // Create new baseline
  const { data, error } = await db
    .from('drift_baselines')
    .insert({
      resource_type: parsed.data.resourceType,
      resource_entra_id: parsed.data.resourceEntraId,
      resource_display_name: parsed.data.resourceDisplayName,
      expected_state: expectedState,
      captured_by_clerk_id: userId,
      is_active: true,
    })
    .select('id')
    .single()

  if (error) return err({ code: 'SUPABASE_ERROR', message: error.message })

  return ok({
    baselineId: data.id as string,
    resourceEntraId: parsed.data.resourceEntraId,
    snapshotKeys: Object.keys(expectedState),
  })
}

/** Acknowledge a drift alert (mark as seen, keep open for tracking). */
export async function acknowledgeDriftAlert(
  input: z.infer<typeof AlertActionSchema>,
): Promise<Result<{ alertId: string }, AppError>> {
  const parsed = AlertActionSchema.safeParse(input)
  if (!parsed.success) return err({ code: 'VALIDATION_ERROR', message: parsed.error.message })

  const { userId } = await auth()
  if (!userId) return err({ code: 'UNAUTHORIZED', message: 'Not authenticated' })

  const db = getServiceClient()
  const { error } = await db
    .from('drift_alerts')
    .update({
      status: 'acknowledged',
      acknowledged_by: userId,
      acknowledged_at: new Date().toISOString(),
    })
    .eq('id', parsed.data.alertId)
    .eq('status', 'open')

  if (error) return err({ code: 'SUPABASE_ERROR', message: error.message })
  return ok({ alertId: parsed.data.alertId })
}

/** Resolve a drift alert (manual remediation confirmed). */
export async function resolveDriftAlert(
  input: z.infer<typeof AlertActionSchema>,
): Promise<Result<{ alertId: string }, AppError>> {
  const parsed = AlertActionSchema.safeParse(input)
  if (!parsed.success) return err({ code: 'VALIDATION_ERROR', message: parsed.error.message })

  const { userId } = await auth()
  if (!userId) return err({ code: 'UNAUTHORIZED', message: 'Not authenticated' })

  const db = getServiceClient()
  const { error } = await db
    .from('drift_alerts')
    .update({
      status: 'resolved',
      acknowledged_by: userId,
      resolved_at: new Date().toISOString(),
    })
    .eq('id', parsed.data.alertId)

  if (error) return err({ code: 'SUPABASE_ERROR', message: error.message })
  return ok({ alertId: parsed.data.alertId })
}

/** List all open drift alerts, ordered by severity. */
export async function listOpenDriftAlerts(): Promise<
  Result<
    {
      id: string
      resourceDisplayName: string
      resourceType: string
      severity: string
      diff: unknown
      detectedAt: string
    }[],
    AppError
  >
> {
  const { userId } = await auth()
  if (!userId) return err({ code: 'UNAUTHORIZED', message: 'Not authenticated' })

  const db = getServiceClient()
  const { data, error } = await db
    .from('drift_alerts')
    .select('id, resource_display_name, resource_type, severity, diff, detected_at')
    .eq('status', 'open')
    .order('detected_at', { ascending: false })

  if (error) return err({ code: 'SUPABASE_ERROR', message: error.message })

  return ok(
    (data ?? []).map((row) => ({
      id: row.id as string,
      resourceDisplayName: row.resource_display_name as string,
      resourceType: row.resource_type as string,
      severity: row.severity as string,
      diff: row.diff,
      detectedAt: row.detected_at as string,
    })),
  )
}
