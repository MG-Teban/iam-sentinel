import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ok, err } from '@/lib/types/result'
import { mockGraphUser, mockNewUserPayload } from '../fixtures/mock-user'
import { graphErr, supabaseInsertOk, supabaseErr } from '../fixtures/mock-graph-responses'
import { makeSupabaseMock, assertOk, assertErr } from '../helpers/test-utils'

// ─── Mocks ───────────────────────────────────────────────────────────────────

vi.mock('@clerk/nextjs/server', () => ({
  auth: vi.fn().mockResolvedValue({ userId: 'clerk-user-001' }),
  currentUser: vi.fn().mockResolvedValue({ id: 'clerk-user-001', fullName: 'Test Admin' }),
}))

vi.mock('@/lib/graph/users', () => ({
  createUser: vi.fn(),
  setManager: vi.fn(),
}))

vi.mock('@/lib/graph/groups', () => ({
  addUserToGroup: vi.fn(),
}))

vi.mock('@/lib/graph/licences', () => ({
  assignLicence: vi.fn(),
}))

const mockDb = makeSupabaseMock(supabaseInsertOk())
vi.mock('@/lib/supabase/server', () => ({
  getServiceClient: vi.fn(() => mockDb),
}))

// ─── Imports (after mocks) ────────────────────────────────────────────────────

import { runJoiner } from '@/actions/joiner'
import * as graphUsers from '@/lib/graph/users'
import * as graphGroups from '@/lib/graph/groups'
import * as graphLicences from '@/lib/graph/licences'

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('runJoiner', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockDb._chain.insert.mockReturnThis()
    mockDb._chain.select.mockReturnThis()
    mockDb._chain.single.mockResolvedValue(supabaseInsertOk())

    vi.mocked(graphUsers.createUser).mockResolvedValue(ok(mockGraphUser))
    vi.mocked(graphGroups.addUserToGroup).mockResolvedValue(ok(undefined))
    vi.mocked(graphLicences.assignLicence).mockResolvedValue(ok(undefined))
    vi.mocked(graphUsers.setManager).mockResolvedValue(ok(undefined))
  })

  it('happy path: creates user, assigns groups, licence, manager, persists operation', async () => {
    const result = await runJoiner(mockNewUserPayload)
    const data = assertOk(result)

    expect(data.entraUserId).toBe(mockGraphUser.id)
    expect(data.operationId).toBe('op-uuid-001')
    expect(data.temporaryPassword).toHaveLength(16)

    expect(graphUsers.createUser).toHaveBeenCalledOnce()
    expect(graphGroups.addUserToGroup).toHaveBeenCalledTimes(2) // 2 groups
    expect(graphLicences.assignLicence).toHaveBeenCalledOnce()
    expect(graphUsers.setManager).toHaveBeenCalledOnce()
    expect(mockDb.from).toHaveBeenCalledWith('jml_operations')
  })

  it('validation error: rejects invalid UPN', async () => {
    const result = await runJoiner({ ...mockNewUserPayload, userPrincipalName: 'not-an-email' })
    const error = assertErr(result) as { code: string }
    expect(error.code).toBe('VALIDATION_ERROR')

    expect(graphUsers.createUser).not.toHaveBeenCalled()
  })

  it('validation error: rejects empty displayName', async () => {
    const result = await runJoiner({ ...mockNewUserPayload, displayName: '' })
    const error = assertErr(result) as { code: string }
    expect(error.code).toBe('VALIDATION_ERROR')
  })

  it('graph error: returns err if createUser fails', async () => {
    vi.mocked(graphUsers.createUser).mockResolvedValue(
      graphErr('Insufficient permissions', 403),
    )

    const result = await runJoiner(mockNewUserPayload)
    const error = assertErr(result) as { code: string }
    expect(error.code).toBe('GRAPH_ERROR')
    expect(graphGroups.addUserToGroup).not.toHaveBeenCalled()
  })

  it('partial success: group failure does not abort operation', async () => {
    vi.mocked(graphGroups.addUserToGroup)
      .mockResolvedValueOnce(graphErr('Group not found', 404))
      .mockResolvedValueOnce(ok(undefined))

    const result = await runJoiner(mockNewUserPayload)
    // Still succeeds — group failure is best-effort
    assertOk(result)
    expect(mockDb.from).toHaveBeenCalledWith('jml_operations')
  })

  it('supabase error: returns err if DB insert fails', async () => {
    mockDb._chain.single.mockResolvedValue(supabaseErr('unique constraint'))

    const result = await runJoiner(mockNewUserPayload)
    const error = assertErr(result) as { code: string }
    expect(error.code).toBe('SUPABASE_ERROR')
  })
})
