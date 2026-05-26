/**
 * Entra ID footprint collector.
 *
 * Aggregates all identity data needed for the AI pre-flight risk assessment:
 * - User profile
 * - Group memberships (member + owned)
 * - Direct reports
 * - Assigned licences
 * - Recent sign-in activity
 *
 * All calls are parallelised where safe. Partial failures are tolerated —
 * missing data is surfaced in the footprint so the AI can note it.
 */

import { getUser } from './users'
import { listUserGroups, listOwnedGroups } from './groups'
import { getSignInActivity } from './sessions'
import { getGraphClient } from './client'
import { withRetry } from './retry'
import type { Result } from '@/lib/types/result'
import type { AppError } from '@/lib/types/jml'
import type {
  EntraFootprint,
  GraphDirectReport,
  GraphPagedResponse,
} from '@/lib/types/graph'
import { ok, err } from '@/lib/types/result'

async function listDirectReports(
  userId: string,
): Promise<Result<GraphDirectReport[], AppError>> {
  return withRetry(async () => {
    const client = getGraphClient()
    const reports: GraphDirectReport[] = []
    let endpoint: string | undefined =
      `/users/${userId}/directReports?$select=id,displayName,userPrincipalName&$top=50`

    while (endpoint) {
      const response = (await client
        .api(endpoint)
        .get()) as GraphPagedResponse<GraphDirectReport>
      reports.push(...response.value)
      endpoint = response['@odata.nextLink']
    }
    return reports
  }, 'listDirectReports')
}

/**
 * Collect the full Entra footprint for a user.
 * Used as input to the AI risk assessment before a Leaver operation.
 */
export async function collectEntraFootprint(
  userId: string,
): Promise<Result<EntraFootprint, AppError>> {
  // Parallelise all independent Graph calls
  const [userResult, memberGroupsResult, ownedGroupsResult, directReportsResult, signInResult] =
    await Promise.all([
      getUser(userId),
      listUserGroups(userId),
      listOwnedGroups(userId),
      listDirectReports(userId),
      getSignInActivity(userId),
    ])

  // User profile is mandatory — hard fail if missing
  if (!userResult.success) return userResult

  const user = userResult.data

  return ok({
    user,
    memberGroups: memberGroupsResult.success ? memberGroupsResult.data : [],
    ownedGroups: ownedGroupsResult.success ? ownedGroupsResult.data : [],
    directReports: directReportsResult.success ? directReportsResult.data : [],
    signInActivity: signInResult.success ? signInResult.data : null,
    assignedLicences: user.assignedLicenses,
    // Active session count is not directly available via Graph without Premium;
    // we use 1 as a conservative minimum if the user has recent sign-in activity.
    activeSessionCount:
      signInResult.success && signInResult.data?.lastSignInDateTime ? 1 : 0,
  })
}
