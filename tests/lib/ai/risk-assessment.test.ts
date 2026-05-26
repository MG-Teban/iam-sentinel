import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { EntraFootprint } from '@/lib/types/graph'
import { mockGraphUser, } from '../../fixtures/mock-user'
import { mockGroups } from '../../fixtures/mock-graph-responses'

// ─── Mock Anthropic SDK ───────────────────────────────────────────────────────

const mockCreate = vi.fn()

vi.mock('@anthropic-ai/sdk', () => ({
  default: class MockAnthropic {
    messages = { create: mockCreate }
  },
}))

// ─── Imports (after mocks) ────────────────────────────────────────────────────

import { assessLeaverRisk, RISK_BLOCK_THRESHOLD } from '@/lib/ai/risk-assessment'

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const baseFootprint: EntraFootprint = {
  user: mockGraphUser,
  memberGroups: mockGroups.slice(0, 2),
  ownedGroups: [],
  directReports: [],
  signInActivity: { lastSignInDateTime: '2026-05-20T10:00:00Z', lastNonInteractiveSignInDateTime: null },
  assignedLicences: mockGraphUser.assignedLicenses,
  activeSessionCount: 1,
}

function makeClaudeResponse(riskScore: number) {
  return {
    content: [
      {
        type: 'tool_use',
        name: 'submit_risk_assessment',
        input: {
          riskScore,
          riskReasoning: `Risk score ${riskScore} — test assessment.`,
          riskFactors: [
            { factor: 'Group membership', severity: 'low', description: 'Standard memberships.' },
          ],
        },
      },
    ],
  }
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('assessLeaverRisk', () => {
  beforeEach(() => vi.clearAllMocks())

  it('score 5 (medium): returns assessment, does not trigger block threshold', async () => {
    mockCreate.mockResolvedValue(makeClaudeResponse(5))

    const result = await assessLeaverRisk(baseFootprint)

    expect(result.riskScore).toBe(5)
    expect(result.riskScore).toBeLessThan(RISK_BLOCK_THRESHOLD)
    expect(result.riskReasoning).toContain('5')
    expect(result.riskFactors).toHaveLength(1)
    expect(mockCreate).toHaveBeenCalledOnce()
  })

  it('score 7 (high): meets block threshold exactly', async () => {
    mockCreate.mockResolvedValue(makeClaudeResponse(7))

    const result = await assessLeaverRisk(baseFootprint)

    expect(result.riskScore).toBe(7)
    expect(result.riskScore).toBeGreaterThanOrEqual(RISK_BLOCK_THRESHOLD)
  })

  it('score 9 (critical): exceeds block threshold', async () => {
    mockCreate.mockResolvedValue(makeClaudeResponse(9))

    const result = await assessLeaverRisk(baseFootprint)

    expect(result.riskScore).toBe(9)
    expect(result.riskScore).toBeGreaterThanOrEqual(RISK_BLOCK_THRESHOLD)
  })

  it('Claude timeout: returns fallback score 5', async () => {
    mockCreate.mockRejectedValue(new Error('Request timed out'))

    const result = await assessLeaverRisk(baseFootprint)

    expect(result.riskScore).toBe(5)
    expect(result.riskReasoning).toContain('timed out')
    expect(result.riskFactors[0]?.factor).toBe('AI Assessment Unavailable')
  })

  it('Claude returns invalid output: returns fallback score 5', async () => {
    mockCreate.mockResolvedValue({
      content: [
        {
          type: 'tool_use',
          name: 'submit_risk_assessment',
          input: { riskScore: 'not-a-number', riskReasoning: 'bad', riskFactors: [] },
        },
      ],
    })

    const result = await assessLeaverRisk(baseFootprint)

    expect(result.riskScore).toBe(5)
  })

  it('Claude returns no tool_use block: returns fallback score 5', async () => {
    mockCreate.mockResolvedValue({ content: [{ type: 'text', text: 'Sorry, I cannot help.' }] })

    const result = await assessLeaverRisk(baseFootprint)

    expect(result.riskScore).toBe(5)
  })

  it('passes correct model and tool to Claude', async () => {
    mockCreate.mockResolvedValue(makeClaudeResponse(3))
    await assessLeaverRisk(baseFootprint)

    const call = mockCreate.mock.calls[0]?.[0] as { model: string; tool_choice: { name: string } }
    expect(call.model).toBe('claude-sonnet-4-6')
    expect(call.tool_choice.name).toBe('submit_risk_assessment')
  })

  it('footprint data is included in the prompt', async () => {
    mockCreate.mockResolvedValue(makeClaudeResponse(4))
    await assessLeaverRisk(baseFootprint)

    const call = mockCreate.mock.calls[0]?.[0] as { messages: { content: string }[] }
    const prompt = call.messages[0]?.content ?? ''
    expect(prompt).toContain(mockGraphUser.displayName)
    expect(prompt).toContain(mockGraphUser.userPrincipalName)
  })
})
