/**
 * Test fixtures — Graph API response shapes.
 * Only used in tests/. Never imported from production code.
 */

import type { GraphGroup } from '@/lib/types/graph'
import { ok, err } from '@/lib/types/result'

// ─── Success results ──────────────────────────────────────────────────────────

export const mockGroups: GraphGroup[] = [
  {
    id: 'group-engineers',
    displayName: 'Engineers',
    description: 'All engineering staff',
    groupTypes: [],
    mailEnabled: false,
    securityEnabled: true,
  },
  {
    id: 'group-all-staff',
    displayName: 'All Staff',
    description: 'All company employees',
    groupTypes: [],
    mailEnabled: false,
    securityEnabled: true,
  },
  {
    id: 'group-dynamic',
    displayName: 'Dynamic Group',
    description: 'Azure-managed membership',
    groupTypes: ['DynamicMembership'],
    mailEnabled: false,
    securityEnabled: true,
  },
]

export const graphOk = <T>(data: T) => ok(data)
export const graphErr = (message = 'Graph API error', code = 500) =>
  err({ code: 'GRAPH_ERROR' as const, message, detail: { statusCode: code } })

export const supabaseInsertOk = (id = 'op-uuid-001') => ({
  data: { id },
  error: null,
})

export const supabaseErr = (message = 'DB insert failed') => ({
  data: null,
  error: { message, code: '23505', details: '', hint: '' },
})
