import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ok } from '@/lib/types/result'
import { mockGraphUser } from '../fixtures/mock-user'
import { graphErr, supabaseInsertOk, supabaseErr } from '../fixtures/mock-graph-responses'
import { makeSupabaseMock, assertOk, assertErr } from '../helpers/test-utils'

// ─── Mocks ───────────────────────────────────────────────────────────────────

vi.mock('@clerk/nextjs/server', () => ({
  auth: vi.fn().mockResolvedValue({ userId: 'clerk-user-001' }),
  currentUser: vi.fn().mockResolvedValue({ id: 'clerk-user-001', fullName: 'Test Admin' }),
}))

vi.mock('@/lib/graph/users', () => ({
  getUser: vi.fn(),
  updateUserAttributes: vi.fn(),
  setManager: vi.fn(),
}))

vi.mock('@/lib/graph/groups', () => ({
  addUserToGroup: vi.fn(),
  removeUserFromGroup: vi.fn(),
}))

vi.mock('@/lib/graph/licences', () => ({
  assignLicence: vi.fn(),
  revokeLicence: vi.fn(),
}))

const mockDb = makeSupabaseMock(supabaseInsertOk())
vi.mock('@/lib/supabase/server', () => ({
  getServiceClient: vi.fn(() => mockDb),
}))

// ─── Imports (after mocks) ────────────────────────────────────────────────────

import { runMover } from '@/actions/mover'
import * as graphUsers from '@/lib/graph/users'
import * as graphGroups from '@/lib/graph/groups'
import * as graphLicences from '@/lib/graph/licences'

const validInput = {
  subjectEntraId: mockGraphUser.id,
  updates: { jobTitle: 'Senior Marketing Manager', department: 'Marketing' },
  addGroupIds: ['group-senior-staff'],
  removeGroupIds: ['group-junior-staff'],
  newLicenceSkuId: 'sku-m365-e5',
  removeLicenceSkuId: 'sku-m365-e3',
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('runMover', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockDb._chain.insert.mockReturnThis()
    mockDb._chain.select.mockReturnThis()
    mockDb._chain.single.mockResolvedValue(supabaseInsertOk())

    vi.mocked(graphUsers.getUser).mockResolvedValue(ok(mockGraphUser))
    vi.mocked(graphUsers.updateUserAttributes).mockResolvedValue(ok(undefined))
    vi.mocked(graphUsers.setManager).mockResolvedValue(ok(undefined))
    vi.mocked(graphGroups.addUserToGroup).mockResolvedValue(ok(undefined))
    vi.mocked(graphGroups.removeUserFromGroup).mockResolvedValue(ok(undefined))
    vi.mocked(graphLicences.assignLicence).mockResolvedValue(ok(undefined))
    vi.mocked(graphLicences.revokeLicence).mockResolvedValue(ok(undefined))
  })

  it('happy path: updates attributes, reassigns groups and licences, persists operation', async () => {
    const result = await runMover(validInput)
    const data = assertOk(result)

    expect(data.operationId).toBe('op-uuid-001')
    expect(graphUsers.getUser).toHaveBeenCalledWith(mockGraphUser.id)
    expect(graphUsers.updateUserAttributes).toHaveBeenCalledOnce()
    expect(graphGroups.addUserToGroup).toHaveBeenCalledWith('group-senior-staff', mockGraphUser.id)
    expect(graphGroups.removeUserFromGroup).toHaveBeenCalledWith('group-junior-staff', mockGraphUser.id)
    expect(graphLicences.revokeLicence).toHaveBeenCalledWith(mockGraphUser.id, 'sku-m365-e3')
    expect(graphLicences.assignLicence).toHaveBeenCalledWith(mockGraphUser.id, 'sku-m365-e5')
    expect(mockDb.from).toHaveBeenCalledWith('jml_operations')
  })

  it('validation error: rejects empty subjectEntraId', async () => {
    const result = await runMover({ ...validInput, subjectEntraId: '' })
    const error = assertErr(result) as { code: string }
    expect(error.code).toBe('VALIDATION_ERROR')
    expect(graphUsers.getUser).not.toHaveBeenCalled()
  })

  it('graph error: returns err if getUser (pre-state capture) fails', async () => {
    vi.mocked(graphUsers.getUser).mockResolvedValue(graphErr('User not found', 404))

    const result = await runMover(validInput)
    const error = assertErr(result) as { code: string }
    expect(error.code).toBe('GRAPH_ERROR')
    expect(graphUsers.updateUserAttributes).not.toHaveBeenCalled()
  })

  it('partial success: group add failure is logged but operation completes', async () => {
    vi.mocked(graphGroups.addUserToGroup).mockResolvedValue(graphErr('Forbidden', 403))

    const result = await runMover(validInput)
    // Still completes — partial failures are logged in execution_result
    assertOk(result)
    expect(mockDb.from).toHaveBeenCalledWith('jml_operations')
  })

  it('supabase error: returns err if DB insert fails', async () => {
    mockDb._chain.single.mockResolvedValue(supabaseErr('connection timeout'))

    const result = await runMover(validInput)
    const error = assertErr(result) as { code: string }
    expect(error.code).toBe('SUPABASE_ERROR')
  })

  it('no-op: works with empty updates, no group/licence changes', async () => {
    const result = await runMover({
      subjectEntraId: mockGraphUser.id,
      updates: {},
      addGroupIds: [],
      removeGroupIds: [],
    })
    assertOk(result)
    expect(graphUsers.updateUserAttributes).not.toHaveBeenCalled()
    expect(graphGroups.addUserToGroup).not.toHaveBeenCalled()
  })
})
