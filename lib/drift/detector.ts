/**
 * Drift Detection Engine.
 *
 * Compares the expected state of monitored Entra ID resources (stored as
 * drift_baselines) against their live state fetched from Graph API.
 * Creates drift_alerts for any unauthorised changes detected.
 *
 * Called by the Vercel Cron route every 60 minutes.
 * Max 10 concurrent Graph calls to stay within throttle limits.
 */

import { getServiceClient } from '@/lib/supabase/server'
import { getUser } from '@/lib/graph/users'
import { listUserGroups } from '@/lib/graph/groups'
import { notifyDriftAlert } from '@/lib/slack/notifications'

// ─── Types ────────────────────────────────────────────────────────────────────

export type DriftSeverity = 'low' | 'medium' | 'high' | 'critical'

export interface DiffEntry {
  field: string
  expected: unknown
  actual: unknown
}

export interface BaselineRow {
  id: string
  resource_type: string
  resource_entra_id: string
  resource_display_name: string
  expected_state: Record<string, unknown>
}

export interface DriftCheckSummary {
  checkedAt: string
  baselines: number
  drifted: number
  alertsCreated: number
  errors: string[]
}

// ─── Diff utilities ───────────────────────────────────────────────────────────

/**
 * Compute a flat list of differences between two plain objects.
 * Only compares top-level scalar and array fields.
 */
export function computeDiff(
  expected: Record<string, unknown>,
  actual: Record<string, unknown>,
): DiffEntry[] {
  const diffs: DiffEntry[] = []
  const allKeys = new Set([...Object.keys(expected), ...Object.keys(actual)])

  for (const key of allKeys) {
    const exp = expected[key]
    const act = actual[key]

    if (Array.isArray(exp) && Array.isArray(act)) {
      // For arrays: compare sorted string representations
      const expSorted = [...exp].map(String).sort().join(',')
      const actSorted = [...act].map(String).sort().join(',')
      if (expSorted !== actSorted) {
        diffs.push({ field: key, expected: exp, actual: act })
      }
    } else if (exp !== act) {
      diffs.push({ field: key, expected: exp, actual: act })
    }
  }

  return diffs
}

/**
 * Classify the severity of detected drift based on which fields changed.
 *
 * critical: disabled account re-enabled (biggest blast radius)
 * high:     unauthorised group membership added (new access granted)
 * medium:   licence changes
 * low:      attribute changes (jobTitle, department, etc.)
 */
export function classifySeverity(diffs: DiffEntry[]): DriftSeverity {
  // Account re-enabled — highest risk, someone restored a deactivated user
  if (diffs.some((d) => d.field === 'accountEnabled' && d.actual === true && d.expected === false)) {
    return 'critical'
  }

  // New group memberships added — could grant unauthorised access
  if (
    diffs.some((d) => {
      if (d.field !== 'groupIds') return false
      const exp = Array.isArray(d.expected) ? d.expected : []
      const act = Array.isArray(d.actual) ? d.actual : []
      return act.length > exp.length
    })
  ) {
    return 'high'
  }

  // Licence re-assigned after revocation
  if (diffs.some((d) => d.field === 'licenceSkuIds')) {
    return 'medium'
  }

  // Any other attribute drift (department, jobTitle, UPN, etc.)
  return 'low'
}

// ─── Live state fetcher ───────────────────────────────────────────────────────

/**
 * Fetch the current live state for a user baseline.
 * Returns a normalised snapshot matching the baseline schema.
 */
async function fetchUserLiveState(entraId: string): Promise<
  Record<string, unknown> | null
> {
  const [userResult, groupsResult] = await Promise.all([
    getUser(entraId),
    listUserGroups(entraId),
  ])

  if (!userResult.success) return null

  const user = userResult.data
  const groups = groupsResult.success ? groupsResult.data : []

  return {
    accountEnabled: user.accountEnabled,
    displayName: user.displayName,
    jobTitle: user.jobTitle,
    department: user.department,
    groupIds: groups.map((g) => g.id),
    licenceSkuIds: user.assignedLicenses.map((l) => l.skuId),
  }
}

// ─── Batch helper ─────────────────────────────────────────────────────────────

async function chunked<T, R>(
  items: T[],
  size: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = []
  for (let i = 0; i < items.length; i += size) {
    const chunk = items.slice(i, i + size)
    const chunkResults = await Promise.all(chunk.map(fn))
    results.push(...chunkResults)
  }
  return results
}

// ─── Single baseline check ────────────────────────────────────────────────────

async function checkBaseline(
  baseline: BaselineRow,
  db: ReturnType<typeof getServiceClient>,
): Promise<{ alertCreated: boolean; error?: string }> {
  // Only user baselines supported in this phase
  if (baseline.resource_type !== 'user') {
    return { alertCreated: false }
  }

  const liveState = await fetchUserLiveState(baseline.resource_entra_id)

  if (!liveState) {
    return { alertCreated: false, error: `Could not fetch state for ${baseline.resource_entra_id}` }
  }

  const diffs = computeDiff(baseline.expected_state, liveState)

  if (diffs.length === 0) {
    // No drift — check if any open alert should be auto-resolved
    return { alertCreated: false }
  }

  // Check for existing open alert to avoid duplicate noise
  const { data: existing } = await db
    .from('drift_alerts')
    .select('id')
    .eq('baseline_id', baseline.id)
    .eq('status', 'open')
    .single()

  if (existing) {
    // Alert already open — don't create another
    return { alertCreated: false }
  }

  const severity = classifySeverity(diffs)

  const { error: insertError } = await db.from('drift_alerts').insert({
    baseline_id: baseline.id,
    resource_type: baseline.resource_type,
    resource_entra_id: baseline.resource_entra_id,
    resource_display_name: baseline.resource_display_name,
    expected_state: baseline.expected_state,
    actual_state: liveState,
    diff: diffs,
    severity,
    status: 'open',
  })

  if (insertError) {
    return { alertCreated: false, error: `Alert insert failed: ${insertError.message}` }
  }

  // Send Slack notification — best-effort, non-blocking
  void notifyDriftAlert({
    alertId: baseline.id,
    resourceDisplayName: baseline.resource_display_name,
    resourceType: baseline.resource_type,
    severity,
    diffSummary: diffs
      .slice(0, 5)
      .map((d) => `${d.field}: ${JSON.stringify(d.expected)} → ${JSON.stringify(d.actual)}`)
      .join('\n'),
    detectedAt: new Date().toISOString(),
    dashboardUrl: process.env.NEXT_PUBLIC_APP_URL,
  })

  return { alertCreated: true }
}

// ─── Main entry point ─────────────────────────────────────────────────────────

/**
 * Run a full drift check against all active baselines.
 * Called by the Vercel Cron job every 60 minutes.
 */
export async function runDriftCheck(): Promise<DriftCheckSummary> {
  const db = getServiceClient()
  const checkedAt = new Date().toISOString()

  // Fetch all active baselines
  const { data: baselines, error: fetchError } = await db
    .from('drift_baselines')
    .select('id, resource_type, resource_entra_id, resource_display_name, expected_state')
    .eq('is_active', true)

  if (fetchError || !baselines) {
    return {
      checkedAt,
      baselines: 0,
      drifted: 0,
      alertsCreated: 0,
      errors: [`Failed to fetch baselines: ${fetchError?.message ?? 'unknown'}`],
    }
  }

  // Process in batches of 10 (Graph API throttle limit)
  const results = await chunked(baselines as BaselineRow[], 10, (baseline) =>
    checkBaseline(baseline, db),
  )

  const alertsCreated = results.filter((r) => r.alertCreated).length
  const errors = results.flatMap((r) => (r.error ? [r.error] : []))

  return {
    checkedAt,
    baselines: baselines.length,
    drifted: results.filter((r) => r.alertCreated || r.error).length,
    alertsCreated,
    errors,
  }
}
