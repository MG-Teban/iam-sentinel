/**
 * Microsoft Graph — Group membership operations.
 *
 * All functions return Result<T, AppError> and retry on throttle.
 */

import { getGraphClient } from './client'
import { withRetry } from './retry'
import type { Result } from '@/lib/types/result'
import type { AppError } from '@/lib/types/jml'
import type { GraphGroup, GraphPagedResponse } from '@/lib/types/graph'

/** List all groups the user is a direct member of. */
export async function listUserGroups(
  userId: string,
): Promise<Result<GraphGroup[], AppError>> {
  return withRetry(async () => {
    const client = getGraphClient()
    const groups: GraphGroup[] = []
    let endpoint: string | undefined = `/users/${userId}/memberOf?$select=id,displayName,description,groupTypes,mailEnabled,securityEnabled&$top=100`

    // Page through all results
    while (endpoint) {
      const response = await client
        .api(endpoint)
        .get() as GraphPagedResponse<GraphGroup>
      groups.push(...response.value)
      endpoint = response['@odata.nextLink']
    }
    return groups
  }, 'listUserGroups')
}

/** List groups the user owns. */
export async function listOwnedGroups(
  userId: string,
): Promise<Result<GraphGroup[], AppError>> {
  return withRetry(async () => {
    const client = getGraphClient()
    const groups: GraphGroup[] = []
    let endpoint: string | undefined = `/users/${userId}/ownedObjects/microsoft.graph.group?$select=id,displayName,description,groupTypes,mailEnabled,securityEnabled&$top=100`

    while (endpoint) {
      const response = await client
        .api(endpoint)
        .get() as GraphPagedResponse<GraphGroup>
      groups.push(...response.value)
      endpoint = response['@odata.nextLink']
    }
    return groups
  }, 'listOwnedGroups')
}

/** Add a user to a group by group ID. */
export async function addUserToGroup(
  groupId: string,
  userId: string,
): Promise<Result<void, AppError>> {
  return withRetry(
    () =>
      getGraphClient()
        .api(`/groups/${groupId}/members/$ref`)
        .post({
          '@odata.id': `https://graph.microsoft.com/v1.0/directoryObjects/${userId}`,
        }) as Promise<void>,
    'addUserToGroup',
  )
}

/** Remove a user from a group. */
export async function removeUserFromGroup(
  groupId: string,
  userId: string,
): Promise<Result<void, AppError>> {
  return withRetry(
    () =>
      getGraphClient()
        .api(`/groups/${groupId}/members/${userId}/$ref`)
        .delete() as Promise<void>,
    'removeUserFromGroup',
  )
}

/**
 * Remove a user from all their current groups.
 * Processes removals sequentially to avoid Graph throttling.
 */
export async function removeUserFromAllGroups(
  userId: string,
): Promise<Result<{ removed: number; errors: string[] }, AppError>> {
  const groupsResult = await listUserGroups(userId)
  if (!groupsResult.success) return groupsResult

  const errors: string[] = []
  let removed = 0

  for (const group of groupsResult.data) {
    // Skip dynamic groups — membership is managed by Azure, not manually
    if (group.groupTypes.includes('DynamicMembership')) continue

    const result = await removeUserFromGroup(group.id, userId)
    if (result.success) {
      removed++
    } else {
      errors.push(`Failed to remove from group ${group.displayName}: ${result.error.message}`)
    }
  }

  return { success: true, data: { removed, errors } }
}
