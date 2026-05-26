'use server'

/**
 * Execution bridge between the NL panel and the JML Server Actions.
 * Provides user search and tenant domain discovery for the execute forms.
 */

import { auth } from '@clerk/nextjs/server'
import { z } from 'zod'
import { ok, err } from '@/lib/types/result'
import type { Result } from '@/lib/types/result'
import type { AppError } from '@/lib/types/jml'
import { searchUsers } from '@/lib/graph/users'
import { getGraphClient } from '@/lib/graph/client'

export interface EntraUserSummary {
  id: string
  displayName: string
  userPrincipalName: string
  jobTitle: string | null
  department: string | null
  accountEnabled: boolean
}

const SearchSchema = z.object({ query: z.string().min(2).max(100) })

/** Search Entra ID users by display name — used by leaver and mover forms. */
export async function searchEntraUsers(
  input: { query: string },
): Promise<Result<EntraUserSummary[], AppError>> {
  const parsed = SearchSchema.safeParse(input)
  if (!parsed.success) return err({ code: 'VALIDATION_ERROR', message: parsed.error.message })

  const { userId } = await auth()
  if (!userId) return err({ code: 'UNAUTHORIZED', message: 'Not authenticated' })

  const result = await searchUsers(parsed.data.query, 8)
  if (!result.success) return result

  return ok(
    result.data.map((u) => ({
      id: u.id,
      displayName: u.displayName,
      userPrincipalName: u.userPrincipalName,
      jobTitle: u.jobTitle ?? null,
      department: u.department ?? null,
      accountEnabled: u.accountEnabled ?? true,
    })),
  )
}

/** Return the default domain of the Entra tenant — used to auto-generate UPNs in joiner form. */
export async function getTenantDomain(): Promise<Result<string, AppError>> {
  const { userId } = await auth()
  if (!userId) return err({ code: 'UNAUTHORIZED', message: 'Not authenticated' })

  try {
    const client = getGraphClient()
    const res = await client.api('/domains').select('id,isDefault').get() as { value: Array<{ id: string; isDefault: boolean }> }
    const defaultDomain = res.value.find((d) => d.isDefault)
    if (!defaultDomain) return err({ code: 'GRAPH_ERROR', message: 'No default domain found' })
    return ok(defaultDomain.id)
  } catch (e) {
    return err({ code: 'GRAPH_ERROR', message: e instanceof Error ? e.message : 'Unknown error' })
  }
}
