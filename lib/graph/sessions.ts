/**
 * Microsoft Graph — Session revocation.
 *
 * Revokes all active refresh tokens for a user, forcing re-authentication
 * across all sessions and devices. Access tokens remain valid until expiry
 * (~1 hour) — this is an Entra ID platform limitation.
 *
 * All functions return Result<T, AppError> and retry on throttle.
 */

import { getGraphClient } from './client'
import { withRetry } from './retry'
import type { Result } from '@/lib/types/result'
import type { AppError } from '@/lib/types/jml'
import type { GraphSignInActivity } from '@/lib/types/graph'

/**
 * Revoke all sign-in sessions (refresh tokens) for a user.
 * Returns true if the revocation was applied.
 */
export async function revokeAllSessions(
  userId: string,
): Promise<Result<{ revoked: boolean }, AppError>> {
  return withRetry(async () => {
    const response = await getGraphClient()
      .api(`/users/${userId}/revokeSignInSessions`)
      .post({}) as { value: boolean }

    return { revoked: response.value }
  }, 'revokeAllSessions')
}

/**
 * Get a user's last sign-in activity.
 * Requires AuditLog.Read.All permission.
 * Returns null if no sign-in data is available.
 */
export async function getSignInActivity(
  userId: string,
): Promise<Result<GraphSignInActivity | null, AppError>> {
  return withRetry(async () => {
    const response = await getGraphClient()
      .api(`/users/${userId}`)
      .select('signInActivity')
      .get() as { signInActivity?: GraphSignInActivity }

    return response.signInActivity ?? null
  }, 'getSignInActivity')
}
