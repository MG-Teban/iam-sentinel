import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ok } from '@/lib/types/result'
import { mockGraphUser } from '../fixtures/mock-user'
import { graphErr, supabaseInsertOk, supabaseErr } from '../fixtures/mock-graph-responses'
import { makeSupabaseMock, assertOk, assertErr } from '../helpers/test-utils'
import type { EntraFootprint } from '@/lib/types/graph'
import type { RiskAssessmentOutput } from '@/lib/ai/schemas'

// ─── Mocks ───────────────────────────────────────────────────────────────────

vi.mock('@clerk/nextjs/server', () => ({
  auth: vi.fn().mockResolvedValue({ userId: 'clerk-user-001' }),
  currentUser: vi.fn().mockResolvedValue({ id: 'clerk-user-001', fullName: 'Test Admin' }),
}))

vi.mock('@/lib/graph/users', () => ({
  getUser: vi.fn(),
  disableUser: vi.fn(),
}))

vi.mock('@/lib/graph/groups', () => ({
  removeUserFromAllGroups: vi.fn(),
}))

vi.mock('@/lib/graph/licences', () => ({
  revokeAllLicences: vi.fn(),
}))

vi.mock('@/lib/graph/sessions', () => ({
  revokeAllSessions: vi.fn(),
}))

vi.mock('@/lib/graph/footprint', () => ({
  collectEntraFootprint: vi.fn(),
}))

vi.mock('@/lib/ai/risk-assessment', () => ({
  assessLeaverRisk: vi.fn(),
  RISK_BLOCK_THRESHOLD: 7,
}))

// Mock evidence builder — tested independently in tests/lib/audit/
vi.mock('@/lib/audit/evidence-builder', () => ({
  buildAndPersistEvidence: vi.fn().mockResolvedValue({ success: true, data: { evidenceId: 'ev-001', contentHash: 'abc' } }),
}))

// Supabase mock — needs to handle multiple sequential calls (operation, risk_assessment, approval_request)
const makeChain = (result: ReturnType<typeof supabaseInsertOk>) => ({
  insert: vi.fn().mockReturnThis(),
  update: vi.fn().mockReturnThis(),
  select: vi.fn().mockReturnThis(),
  eq: vi.fn().mockReturnThis(),
  single: vi.fn().mockResolvedValue(result),
})

let chain1 = makeChain(supabaseInsertOk('op-001'))
let chain2 = makeChain(supabaseInsertOk('ra-001'))
let chain3 = makeChain(supabaseInsertOk('ar-001'))
let callCount = 0

const mockDb = {
  from: vi.fn(() => {
    callCount++
    if (callCount === 1) return chain1
    if (callCount === 2) return chain2
    return chain3
  }),
}

vi.mock('@/lib/supabase/server', () => ({
  getServiceClient: vi.fn(() => mockDb),
}))

// ─── Imports (after mocks) ────────────────────────────────────────────────────

import { runLeaver } from '@/actions/leaver'
import * as graphUsers from '@/lib/graph/users'
import * as graphGroups from '@/lib/graph/groups'
import * as graphLicences from '@/lib/graph/licences'
import * as graphSessions from '@/lib/graph/sessions'
import * as footprintModule from '@/lib/graph/footprint'
import * as riskModule from '@/lib/ai/risk-assessment'

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const validInput = {
  subjectEntraId: mockGraphUser.id,
  subjectDisplayName: mockGraphUser.displayName,
  subjectUpn: mockGraphUser.userPrincipalName,
  reason: 'Resignation effective 2026-06-01',
}

const mockFootprint: EntraFootprint = {
  user: mockGraphUser,
  memberGroups: [],
  ownedGroups: [],
  directReports: [],
  signInActivity: null,
  assignedLicences: mockGraphUser.assignedLicenses,
  activeSessionCount: 0,
}

const lowRiskAssessment: RiskAssessmentOutput = {
  riskScore: 4,
  riskReasoning: 'Low risk offboarding.',
  riskFactors: [],
}

const highRiskAssessment: RiskAssessmentOutput = {
  riskScore: 8,
  riskReasoning: 'User owns critical groups and has many direct reports.',
  riskFactors: [
    { factor: 'Group Ownership', severity: 'high', description: 'Owns 3 security groups.' },
  ],
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('runLeaver (Phase 3 — with risk gate)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    callCount = 0
    chain1 = makeChain(supabaseInsertOk('op-001'))
    chain2 = makeChain(supabaseInsertOk('ra-001'))
    chain3 = makeChain(supabaseInsertOk('ar-001'))

    vi.mocked(graphUsers.getUser).mockResolvedValue(ok(mockGraphUser))
    vi.mocked(footprintModule.collectEntraFootprint).mockResolvedValue(ok(mockFootprint))
    vi.mocked(riskModule.assessLeaverRisk).mockResolvedValue(lowRiskAssessment)
    vi.mocked(graphSessions.revokeAllSessions).mockResolvedValue(ok({ revoked: true }))
    vi.mocked(graphGroups.removeUserFromAllGroups).mockResolvedValue(ok({ removed: 2, errors: [] }))
    vi.mocked(graphLicences.revokeAllLicences).mockResolvedValue(ok({ revoked: 1 }))
    vi.mocked(graphUsers.disableUser).mockResolvedValue(ok(undefined))
  })

  // ─── Risk gate ─────────────────────────────────────────────────────────────

  it('score < 7: proceeds with offboarding and returns blocked=false', async () => {
    const result = await runLeaver(validInput)
    const data = assertOk(result)

    expect(data.blocked).toBe(false)
    expect(data.riskScore).toBe(4)
    expect(data.accountDisabled).toBe(true)
    expect(data.sessionsRevoked).toBe(true)
    expect(graphUsers.disableUser).toHaveBeenCalledOnce()
  })

  it('score ≥ 7: blocks execution, creates approval_request, returns blocked=true', async () => {
    vi.mocked(riskModule.assessLeaverRisk).mockResolvedValue(highRiskAssessment)

    const result = await runLeaver(validInput)
    const data = assertOk(result)

    expect(data.blocked).toBe(true)
    expect(data.riskScore).toBe(8)
    expect(data.approvalRequestId).toBe('ar-001')
    expect(data.operationId).toBe('op-001')

    // Must NOT execute offboarding steps
    expect(graphSessions.revokeAllSessions).not.toHaveBeenCalled()
    expect(graphUsers.disableUser).not.toHaveBeenCalled()

    // Must create 3 DB records: operation, risk_assessment, approval_request
    expect(mockDb.from).toHaveBeenCalledTimes(3)
  })

  it('score exactly 7: blocked (boundary condition)', async () => {
    vi.mocked(riskModule.assessLeaverRisk).mockResolvedValue({
      riskScore: 7,
      riskReasoning: 'Boundary score.',
      riskFactors: [],
    })

    const result = await runLeaver(validInput)
    const data = assertOk(result)

    expect(data.blocked).toBe(true)
    expect(graphUsers.disableUser).not.toHaveBeenCalled()
  })

  // ─── Validation ────────────────────────────────────────────────────────────

  it('validation error: rejects invalid UPN', async () => {
    const result = await runLeaver({ ...validInput, subjectUpn: 'not-an-email' })
    const error = assertErr(result) as { code: string }
    expect(error.code).toBe('VALIDATION_ERROR')
    expect(graphUsers.getUser).not.toHaveBeenCalled()
  })

  // ─── Graph errors ──────────────────────────────────────────────────────────

  it('returns err if getUser (pre-state) fails', async () => {
    vi.mocked(graphUsers.getUser).mockResolvedValue(graphErr('Not found', 404))
    const result = await runLeaver(validInput)
    const error = assertErr(result) as { code: string }
    expect(error.code).toBe('GRAPH_ERROR')
    expect(footprintModule.collectEntraFootprint).not.toHaveBeenCalled()
  })

  it('returns err if footprint collection fails', async () => {
    vi.mocked(footprintModule.collectEntraFootprint).mockResolvedValue(graphErr('Throttled', 429))
    const result = await runLeaver(validInput)
    assertErr(result)
    expect(riskModule.assessLeaverRisk).not.toHaveBeenCalled()
  })

  it('critical: returns hard err if disableUser fails', async () => {
    vi.mocked(graphUsers.disableUser).mockResolvedValue(graphErr('Forbidden', 403))
    const result = await runLeaver(validInput)
    const error = assertErr(result) as { code: string }
    expect(error.code).toBe('GRAPH_ERROR')
  })

  // ─── Partial success ───────────────────────────────────────────────────────

  it('session revocation failure does not abort — logs partial error', async () => {
    vi.mocked(graphSessions.revokeAllSessions).mockResolvedValue(graphErr('503', 503))
    const result = await runLeaver(validInput)
    const data = assertOk(result)
    expect(data.blocked).toBe(false)
    expect(data.sessionsRevoked).toBe(false)
    expect(data.accountDisabled).toBe(true)
  })
})
