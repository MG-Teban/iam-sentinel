/**
 * Microsoft Graph — User operations.
 *
 * All functions return Result<T, AppError> and retry on throttle.
 */

import { getGraphClient } from './client'
import { withRetry } from './retry'
import type { Result } from '@/lib/types/result'
import type { AppError } from '@/lib/types/jml'
import type { GraphUser } from '@/lib/types/graph'

const USER_SELECT_FIELDS = [
  'id',
  'displayName',
  'userPrincipalName',
  'givenName',
  'surname',
  'jobTitle',
  'department',
  'mail',
  'accountEnabled',
  'createdDateTime',
  'lastPasswordChangeDateTime',
  'assignedLicenses',
  'onPremisesSyncEnabled',
].join(',')

/** Fetch a single Entra ID user by their object ID or UPN. */
export async function getUser(
  idOrUpn: string,
): Promise<Result<GraphUser, AppError>> {
  return withRetry(
    () =>
      getGraphClient()
        .api(`/users/${idOrUpn}`)
        .select(USER_SELECT_FIELDS)
        .get() as Promise<GraphUser>,
    'getUser',
  )
}

/** Disable a user account (sets accountEnabled = false). */
export async function disableUser(
  userId: string,
): Promise<Result<void, AppError>> {
  return withRetry(
    () =>
      getGraphClient()
        .api(`/users/${userId}`)
        .patch({ accountEnabled: false }) as Promise<void>,
    'disableUser',
  )
}

/** Update mutable user attributes (jobTitle, department, etc.). */
export async function updateUserAttributes(
  userId: string,
  attributes: Partial<Pick<GraphUser, 'jobTitle' | 'department' | 'displayName' | 'givenName' | 'surname'>>,
): Promise<Result<void, AppError>> {
  return withRetry(
    () =>
      getGraphClient()
        .api(`/users/${userId}`)
        .patch(attributes) as Promise<void>,
    'updateUserAttributes',
  )
}

/** Create a new Entra ID user (Joiner operation). */
export async function createUser(payload: {
  displayName: string
  userPrincipalName: string
  mailNickname: string
  givenName: string
  surname: string
  jobTitle?: string
  department?: string
  passwordProfile: {
    password: string
    forceChangePasswordNextSignIn: boolean
  }
  accountEnabled: boolean
}): Promise<Result<GraphUser, AppError>> {
  return withRetry(
    () =>
      getGraphClient()
        .api('/users')
        .post(payload) as Promise<GraphUser>,
    'createUser',
  )
}

/** Search users by display name or UPN prefix (max 10 results). */
export async function searchUsers(
  query: string,
  limit = 10,
): Promise<Result<GraphUser[], AppError>> {
  return withRetry(async () => {
    const client = getGraphClient()
    const res = await client
      .api('/users')
      .header('ConsistencyLevel', 'eventual')
      .search(`"displayName:${query}"`)
      .select('id,displayName,userPrincipalName,jobTitle,department,accountEnabled')
      .top(limit)
      .get() as { value: GraphUser[] }
    return res.value ?? []
  }, 'searchUsers')
}

/** Set a user's manager via directory reference. */
export async function setManager(
  userId: string,
  managerUserId: string,
): Promise<Result<void, AppError>> {
  return withRetry(
    () =>
      getGraphClient()
        .api(`/users/${userId}/manager/$ref`)
        .put({
          '@odata.id': `https://graph.microsoft.com/v1.0/users/${managerUserId}`,
        }) as Promise<void>,
    'setManager',
  )
}
