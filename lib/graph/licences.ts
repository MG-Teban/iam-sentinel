/**
 * Microsoft Graph — Licence assignment operations.
 *
 * Uses the assignLicense endpoint (single call for both add and remove).
 * All functions return Result<T, AppError> and retry on throttle.
 */

import { getGraphClient } from './client'
import { withRetry } from './retry'
import type { Result } from '@/lib/types/result'
import type { AppError } from '@/lib/types/jml'
import type { GraphAssignedLicense } from '@/lib/types/graph'

/** Assign a licence SKU to a user. */
export async function assignLicence(
  userId: string,
  skuId: string,
): Promise<Result<void, AppError>> {
  return withRetry(
    () =>
      getGraphClient()
        .api(`/users/${userId}/assignLicense`)
        .post({
          addLicenses: [{ skuId, disabledPlans: [] }],
          removeLicenses: [],
        }) as Promise<void>,
    'assignLicence',
  )
}

/** Revoke a specific licence SKU from a user. */
export async function revokeLicence(
  userId: string,
  skuId: string,
): Promise<Result<void, AppError>> {
  return withRetry(
    () =>
      getGraphClient()
        .api(`/users/${userId}/assignLicense`)
        .post({
          addLicenses: [],
          removeLicenses: [skuId],
        }) as Promise<void>,
    'revokeLicence',
  )
}

/** Revoke all licences currently assigned to a user. */
export async function revokeAllLicences(
  userId: string,
  assignedLicenses: GraphAssignedLicense[],
): Promise<Result<{ revoked: number }, AppError>> {
  if (assignedLicenses.length === 0) {
    return { success: true, data: { revoked: 0 } }
  }

  const skuIds = assignedLicenses.map((l) => l.skuId)

  return withRetry(
    () =>
      getGraphClient()
        .api(`/users/${userId}/assignLicense`)
        .post({
          addLicenses: [],
          removeLicenses: skuIds,
        }) as Promise<void>,
    'revokeAllLicences',
  ).then((result) =>
    result.success
      ? { success: true as const, data: { revoked: skuIds.length } }
      : result,
  )
}
