import { describe, it, expect, vi, beforeEach } from 'vitest'
import { hashPayload, verifyPayloadHash } from '@/lib/audit/hash'
import { assertOk, assertErr } from '../../helpers/test-utils'
import { supabaseInsertOk, supabaseErr } from '../../fixtures/mock-graph-responses'

// ─── Mock Supabase ────────────────────────────────────────────────────────────

const mockSingle = vi.fn()
const mockInsert = vi.fn().mockReturnThis()
const mockSelect = vi.fn().mockReturnThis()

vi.mock('@/lib/supabase/server', () => ({
  getServiceClient: vi.fn(() => ({
    from: vi.fn(() => ({
      insert: mockInsert,
      select: mockSelect,
      single: mockSingle,
    })),
  })),
}))

// ─── Import after mock ────────────────────────────────────────────────────────

import { buildAndPersistEvidence, EVIDENCE_SCHEMA_VERSION } from '@/lib/audit/evidence-builder'

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const baseParams = {
  operationId: 'op-uuid-001',
  operationType: 'leaver' as const,
  actorClerkId: 'clerk-user-001',
  actorDisplayName: 'Test Admin',
  preState: { accountEnabled: true, displayName: 'Sarah Johnson' },
  postState: { accountEnabled: false },
}

// ─── Hash tests ───────────────────────────────────────────────────────────────

describe('hashPayload', () => {
  it('returns a 64-char hex string', () => {
    const hash = hashPayload({ foo: 'bar' })
    expect(hash).toHaveLength(64)
    expect(hash).toMatch(/^[0-9a-f]+$/)
  })

  it('is deterministic — same payload always produces the same hash', () => {
    const payload = { a: 1, b: 'hello', c: [1, 2, 3] }
    expect(hashPayload(payload)).toBe(hashPayload(payload))
  })

  it('is order-independent — key order does not affect hash', () => {
    const a = hashPayload({ foo: 1, bar: 2 })
    const b = hashPayload({ bar: 2, foo: 1 })
    expect(a).toBe(b)
  })

  it('different payloads produce different hashes', () => {
    expect(hashPayload({ score: 5 })).not.toBe(hashPayload({ score: 6 }))
  })

  it('nested objects are also sorted deterministically', () => {
    const a = hashPayload({ outer: { z: 1, a: 2 } })
    const b = hashPayload({ outer: { a: 2, z: 1 } })
    expect(a).toBe(b)
  })
})

describe('verifyPayloadHash', () => {
  it('returns true for a matching hash', () => {
    const payload = { operationId: 'op-001', actorClerkId: 'clerk-001' }
    const hash = hashPayload(payload)
    expect(verifyPayloadHash(payload, hash)).toBe(true)
  })

  it('returns false for a tampered payload', () => {
    const original = { actorClerkId: 'clerk-001', operationId: 'op-001' }
    const hash = hashPayload(original)
    const tampered = { ...original, actorClerkId: 'attacker-999' }
    expect(verifyPayloadHash(tampered, hash)).toBe(false)
  })

  it('returns false for a wrong hash', () => {
    const payload = { foo: 'bar' }
    expect(verifyPayloadHash(payload, 'a'.repeat(64))).toBe(false)
  })
})

// ─── Evidence builder tests ───────────────────────────────────────────────────

describe('buildAndPersistEvidence', () => {
  beforeEach(() => vi.clearAllMocks())

  it('persists evidence and returns evidenceId + contentHash', async () => {
    mockSingle.mockResolvedValue(supabaseInsertOk('ev-001'))

    const result = await buildAndPersistEvidence(baseParams)
    const data = assertOk(result)

    expect(data.evidenceId).toBe('ev-001')
    expect(data.contentHash).toHaveLength(64)
    expect(data.contentHash).toMatch(/^[0-9a-f]+$/)
  })

  it('payload contains correct schema version and all required fields', async () => {
    mockSingle.mockResolvedValue(supabaseInsertOk('ev-002'))

    await buildAndPersistEvidence(baseParams)

    // Check what was passed to insert
    const insertArg = mockInsert.mock.calls[0]?.[0] as {
      evidence_payload: {
        schemaVersion: string
        operationId: string
        operationType: string
        actorClerkId: string
        approverChain: unknown[]
        preState: Record<string, unknown>
        postState: Record<string, unknown>
      }
      content_hash: string
    }

    expect(insertArg.evidence_payload.schemaVersion).toBe(EVIDENCE_SCHEMA_VERSION)
    expect(insertArg.evidence_payload.operationId).toBe(baseParams.operationId)
    expect(insertArg.evidence_payload.operationType).toBe('leaver')
    expect(insertArg.evidence_payload.actorClerkId).toBe(baseParams.actorClerkId)
    expect(insertArg.evidence_payload.approverChain).toEqual([])
    expect(insertArg.evidence_payload.preState).toEqual(baseParams.preState)
    expect(insertArg.content_hash).toHaveLength(64)
  })

  it('stored hash matches a fresh recomputation of the payload', async () => {
    mockSingle.mockResolvedValue(supabaseInsertOk('ev-003'))

    const result = await buildAndPersistEvidence(baseParams)
    const { contentHash } = assertOk(result)

    const insertArg = mockInsert.mock.calls[0]?.[0] as {
      evidence_payload: Record<string, unknown>
    }
    const recomputed = hashPayload(insertArg.evidence_payload)
    expect(contentHash).toBe(recomputed)
  })

  it('includes riskAssessmentId and riskScore when provided', async () => {
    mockSingle.mockResolvedValue(supabaseInsertOk('ev-004'))

    await buildAndPersistEvidence({
      ...baseParams,
      riskAssessmentId: 'ra-uuid-001',
      riskScore: 8,
    })

    const insertArg = mockInsert.mock.calls[0]?.[0] as {
      risk_assessment_id: string
      evidence_payload: { riskScore: number }
    }
    expect(insertArg.risk_assessment_id).toBe('ra-uuid-001')
    expect(insertArg.evidence_payload.riskScore).toBe(8)
  })

  it('defaults approverChain to [] when not provided', async () => {
    mockSingle.mockResolvedValue(supabaseInsertOk('ev-005'))

    await buildAndPersistEvidence(baseParams)

    const insertArg = mockInsert.mock.calls[0]?.[0] as { approver_chain: unknown[] }
    expect(insertArg.approver_chain).toEqual([])
  })

  it('handles null postState correctly', async () => {
    mockSingle.mockResolvedValue(supabaseInsertOk('ev-006'))

    await buildAndPersistEvidence({ ...baseParams, postState: null })

    const insertArg = mockInsert.mock.calls[0]?.[0] as { post_state: null }
    expect(insertArg.post_state).toBeNull()
  })

  it('returns SUPABASE_ERROR if DB insert fails', async () => {
    mockSingle.mockResolvedValue(supabaseErr('Evidence insert failed'))

    const result = await buildAndPersistEvidence(baseParams)
    const error = assertErr(result) as { code: string; message: string }

    expect(error.code).toBe('SUPABASE_ERROR')
    expect(error.message).toContain('Evidence persistence failed')
  })
})
