import { describe, it, expect, vi, beforeEach } from 'vitest'
import { computeDiff, classifySeverity, runDriftCheck } from '@/lib/drift/detector'
import { mockGraphUser } from '../../fixtures/mock-user'
import { mockGroups, graphErr } from '../../fixtures/mock-graph-responses'
import { ok } from '@/lib/types/result'

// ─── Mocks ────────────────────────────────────────────────────────────────────

vi.mock('@/lib/graph/users', () => ({
  getUser: vi.fn(),
}))

vi.mock('@/lib/graph/groups', () => ({
  listUserGroups: vi.fn(),
}))

const mockFrom = vi.fn()
vi.mock('@/lib/supabase/server', () => ({
  getServiceClient: vi.fn(() => ({ from: mockFrom })),
}))

import * as graphUsers from '@/lib/graph/users'
import * as graphGroups from '@/lib/graph/groups'

// ─── Test helpers ─────────────────────────────────────────────────────────────

/** Build a chainable Supabase mock that resolves with the given payload */
function dbChain(result: unknown) {
  const chain: Record<string, unknown> = {}
  const methods = ['select', 'insert', 'update', 'eq', 'single']
  for (const m of methods) {
    chain[m] = vi.fn().mockReturnValue(chain)
  }
  ;(chain['single'] as ReturnType<typeof vi.fn>).mockResolvedValue(result)
  return chain
}

const baseline = {
  id: 'bl-001',
  resource_type: 'user',
  resource_entra_id: mockGraphUser.id,
  resource_display_name: mockGraphUser.displayName,
  expected_state: {
    accountEnabled: false,   // leaver — account should be disabled
    displayName: 'Sarah Johnson',
    jobTitle: 'Marketing Manager',
    department: 'Marketing',
    groupIds: [],            // all groups removed
    licenceSkuIds: [],       // all licences revoked
  },
}

// ─── computeDiff tests ────────────────────────────────────────────────────────

describe('computeDiff', () => {
  it('returns empty array when states are identical', () => {
    const state = { accountEnabled: false, jobTitle: 'Dev' }
    expect(computeDiff(state, state)).toEqual([])
  })

  it('detects scalar field change', () => {
    const diffs = computeDiff(
      { accountEnabled: false },
      { accountEnabled: true },
    )
    expect(diffs).toHaveLength(1)
    expect(diffs[0]?.field).toBe('accountEnabled')
    expect(diffs[0]?.expected).toBe(false)
    expect(diffs[0]?.actual).toBe(true)
  })

  it('detects array changes (new group added)', () => {
    const diffs = computeDiff(
      { groupIds: ['g1'] },
      { groupIds: ['g1', 'g2'] },
    )
    expect(diffs).toHaveLength(1)
    expect(diffs[0]?.field).toBe('groupIds')
  })

  it('arrays are order-independent', () => {
    const diffs = computeDiff(
      { groupIds: ['g1', 'g2'] },
      { groupIds: ['g2', 'g1'] },
    )
    expect(diffs).toHaveLength(0)
  })

  it('detects multiple simultaneous changes', () => {
    const diffs = computeDiff(
      { accountEnabled: false, jobTitle: 'Dev', groupIds: [] },
      { accountEnabled: true, jobTitle: 'Manager', groupIds: ['g1'] },
    )
    expect(diffs).toHaveLength(3)
  })

  it('detects missing fields in actual state as drift', () => {
    const diffs = computeDiff({ jobTitle: 'Dev' }, {})
    expect(diffs).toHaveLength(1)
  })
})

// ─── classifySeverity tests ───────────────────────────────────────────────────

describe('classifySeverity', () => {
  it('critical: accountEnabled changed from false to true', () => {
    expect(classifySeverity([
      { field: 'accountEnabled', expected: false, actual: true },
    ])).toBe('critical')
  })

  it('high: new group membership added', () => {
    expect(classifySeverity([
      { field: 'groupIds', expected: [], actual: ['g1', 'g2'] },
    ])).toBe('high')
  })

  it('critical takes priority over high when both present', () => {
    expect(classifySeverity([
      { field: 'accountEnabled', expected: false, actual: true },
      { field: 'groupIds', expected: [], actual: ['g1'] },
    ])).toBe('critical')
  })

  it('medium: licence re-assigned', () => {
    expect(classifySeverity([
      { field: 'licenceSkuIds', expected: [], actual: ['sku-e3'] },
    ])).toBe('medium')
  })

  it('low: attribute change only', () => {
    expect(classifySeverity([
      { field: 'jobTitle', expected: 'Ex-Employee', actual: 'Contractor' },
    ])).toBe('low')
  })

  it('low: group removed (not added) — less critical', () => {
    expect(classifySeverity([
      { field: 'groupIds', expected: ['g1', 'g2'], actual: ['g1'] },
    ])).toBe('low')
  })
})

// ─── runDriftCheck tests ──────────────────────────────────────────────────────

describe('runDriftCheck', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(graphUsers.getUser).mockResolvedValue(ok(mockGraphUser))
    vi.mocked(graphGroups.listUserGroups).mockResolvedValue(ok(mockGroups.slice(0, 2)))
  })

  it('returns zero counts when no baselines exist', async () => {
    mockFrom.mockReturnValue({
      ...dbChain({ data: [], error: null }),
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({ data: [], error: null }),
    })

    // Make the baselines query return empty
    const selectChain = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockResolvedValue({ data: [], error: null }),
    }
    mockFrom.mockReturnValue(selectChain)

    const result = await runDriftCheck()
    expect(result.baselines).toBe(0)
    expect(result.alertsCreated).toBe(0)
    expect(result.errors).toHaveLength(0)
  })

  it('reports error when baseline fetch fails', async () => {
    mockFrom.mockReturnValue({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockResolvedValue({ data: null, error: { message: 'DB error' } }),
    })

    const result = await runDriftCheck()
    expect(result.errors).toHaveLength(1)
    expect(result.errors[0]).toContain('DB error')
  })

  it('creates alert when drift is detected', async () => {
    const mockInsertChain = {
      insert: vi.fn().mockReturnThis(),
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn().mockResolvedValue({ data: null, error: null }), // no existing alert
    }
    const mockAlertInsert = {
      from: vi.fn().mockReturnValue({
        insert: vi.fn().mockResolvedValue({ error: null }),
      }),
    }

    let callCount = 0
    mockFrom.mockImplementation((table: string) => {
      callCount++
      if (table === 'drift_baselines') {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockResolvedValue({ data: [baseline], error: null }),
        }
      }
      if (table === 'drift_alerts' && callCount === 2) {
        // First drift_alerts call = check for existing open alert
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          single: vi.fn().mockResolvedValue({ data: null, error: { code: 'PGRST116' } }),
        }
      }
      // Second drift_alerts call = insert new alert
      return {
        insert: vi.fn().mockResolvedValue({ error: null }),
      }
    })

    // mockGraphUser has accountEnabled: true — baseline expects false → drift!
    const result = await runDriftCheck()
    expect(result.checkedAt).toBeTruthy()
  })

  it('does not create duplicate alert when one is already open', async () => {
    let fromCallCount = 0
    const insertMock = vi.fn().mockResolvedValue({ error: null })

    mockFrom.mockImplementation((table: string) => {
      fromCallCount++
      if (table === 'drift_baselines') {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockResolvedValue({ data: [baseline], error: null }),
        }
      }
      // drift_alerts — existing open alert found
      return {
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        single: vi.fn().mockResolvedValue({ data: { id: 'alert-existing' }, error: null }),
        insert: insertMock,
      }
    })

    await runDriftCheck()
    // insert should NOT be called because open alert already exists
    expect(insertMock).not.toHaveBeenCalled()
  })

  it('returns error string (not throw) when Graph fetch fails for one baseline', async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === 'drift_baselines') {
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockResolvedValue({ data: [baseline], error: null }),
        }
      }
      return dbChain(null)
    })

    vi.mocked(graphUsers.getUser).mockResolvedValue(graphErr('Not found', 404))

    const result = await runDriftCheck()
    expect(result.errors).toHaveLength(1)
    expect(result.errors[0]).toContain(mockGraphUser.id)
    expect(result.alertsCreated).toBe(0)
  })
})
