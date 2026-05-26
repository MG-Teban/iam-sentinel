import { describe, it, expect, vi, beforeEach } from 'vitest'
import { assertOk, assertErr } from '../../helpers/test-utils'

// ─── Mock Anthropic SDK ───────────────────────────────────────────────────────

const mockCreate = vi.fn()

vi.mock('@anthropic-ai/sdk', () => ({
  default: class MockAnthropic {
    messages = { create: mockCreate }
  },
}))

// ─── Import after mock ────────────────────────────────────────────────────────

import { parseNlInput } from '@/lib/ai/nl-parser'

// ─── Helpers ─────────────────────────────────────────────────────────────────

function makeClaudeResponse(plan: object) {
  return {
    content: [
      {
        type: 'tool_use',
        name: 'submit_action_plan',
        input: plan,
      },
    ],
  }
}

const leaverPlan = {
  operationType: 'leaver',
  subjectDisplayName: 'Sarah Johnson',
  subjectUpn: 'sarah.johnson@contoso.com',
  summary: 'Offboard Sarah Johnson (Marketing Manager) effective Friday.',
  steps: [
    'Revoke all active sign-in sessions',
    'Remove from all security groups',
    'Revoke Microsoft 365 E3 licence',
    'Disable Entra ID account',
  ],
  confidence: 'high',
}

const joinerPlan = {
  operationType: 'joiner',
  subjectDisplayName: 'John Smith',
  summary: 'Onboard John Smith as Senior DevOps Engineer in the Platform team.',
  steps: [
    'Create Entra ID account (john.smith@contoso.com)',
    'Assign to Platform team security groups',
    'Assign Microsoft 365 E3 licence',
    'Set manager',
  ],
  confidence: 'high',
  extractedData: { jobTitle: 'Senior DevOps Engineer', department: 'Platform' },
}

const moverPlan = {
  operationType: 'mover',
  subjectDisplayName: 'Alice Brown',
  summary: 'Move Alice Brown from Engineering to Product as Product Manager.',
  steps: [
    'Update job title to Product Manager',
    'Update department to Product',
    'Remove from Engineering groups, add to Product groups',
    'Update manager assignment',
  ],
  confidence: 'medium',
}

const lowConfidencePlan = {
  operationType: 'leaver',
  subjectDisplayName: 'Unknown',
  summary: 'Unable to determine operation details.',
  steps: [],
  confidence: 'low',
  clarificationNeeded: 'Please provide the employee name and their last working day.',
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe('parseNlInput', () => {
  beforeEach(() => vi.clearAllMocks())

  // ─── Happy paths ───────────────────────────────────────────────────────────

  it('leaver: parses "Sarah Johnson is leaving Friday" correctly', async () => {
    mockCreate.mockResolvedValue(makeClaudeResponse(leaverPlan))

    const result = await parseNlInput('Sarah Johnson is leaving Friday, she is the Marketing Manager')
    const plan = assertOk(result)

    expect(plan.operationType).toBe('leaver')
    expect(plan.subjectDisplayName).toBe('Sarah Johnson')
    expect(plan.confidence).toBe('high')
    expect(plan.steps.length).toBeGreaterThan(0)
  })

  it('joiner: parses new hire description correctly', async () => {
    mockCreate.mockResolvedValue(makeClaudeResponse(joinerPlan))

    const result = await parseNlInput('New hire John Smith starts Monday as Senior DevOps in Platform team')
    const plan = assertOk(result)

    expect(plan.operationType).toBe('joiner')
    expect(plan.subjectDisplayName).toBe('John Smith')
    expect(plan.confidence).toBe('high')
  })

  it('mover: parses role change with medium confidence', async () => {
    mockCreate.mockResolvedValue(makeClaudeResponse(moverPlan))

    const result = await parseNlInput('Alice Brown is moving from Engineering to Product as Product Manager')
    const plan = assertOk(result)

    expect(plan.operationType).toBe('mover')
    expect(plan.confidence).toBe('medium')
    // medium confidence still returns ok — only 'low' fails
  })

  it('extracts optional data (job title, department) when present', async () => {
    mockCreate.mockResolvedValue(makeClaudeResponse(joinerPlan))

    const result = await parseNlInput('John Smith starts Monday as Senior DevOps in Platform')
    const plan = assertOk(result)

    expect(plan.extractedData?.['jobTitle']).toBe('Senior DevOps Engineer')
    expect(plan.extractedData?.['department']).toBe('Platform')
  })

  // ─── Low confidence / ambiguous input ─────────────────────────────────────

  it('low confidence: returns err with clarification message', async () => {
    mockCreate.mockResolvedValue(makeClaudeResponse(lowConfidencePlan))

    const result = await parseNlInput('process employee')
    const error = assertErr(result) as { code: string; message: string }

    expect(error.code).toBe('AI_ERROR')
    expect(error.message).toContain('employee name')
  })

  it('low confidence without clarificationNeeded: returns generic message', async () => {
    mockCreate.mockResolvedValue(
      makeClaudeResponse({ ...lowConfidencePlan, clarificationNeeded: undefined }),
    )

    const result = await parseNlInput('someone is leaving')
    const error = assertErr(result) as { code: string; message: string }

    expect(error.code).toBe('AI_ERROR')
    expect(error.message).toBeTruthy()
  })

  // ─── Error cases ───────────────────────────────────────────────────────────

  it('Claude timeout: returns AI_TIMEOUT error (no fallback)', async () => {
    mockCreate.mockRejectedValue(new Error('Request timed out after 30000ms'))

    const result = await parseNlInput('Sarah is leaving Friday')
    const error = assertErr(result) as { code: string }

    expect(error.code).toBe('AI_TIMEOUT')
  })

  it('Claude unavailable: returns AI_ERROR (no fallback)', async () => {
    mockCreate.mockRejectedValue(new Error('Service unavailable'))

    const result = await parseNlInput('John is joining next week')
    const error = assertErr(result) as { code: string }

    expect(error.code).toBe('AI_ERROR')
  })

  it('no tool_use block returned: returns AI_ERROR', async () => {
    mockCreate.mockResolvedValue({ content: [{ type: 'text', text: 'I cannot help with that.' }] })

    const result = await parseNlInput('some input')
    const error = assertErr(result) as { code: string }

    expect(error.code).toBe('AI_ERROR')
  })

  it('Claude output fails Zod validation: returns AI_ERROR', async () => {
    mockCreate.mockResolvedValue(
      makeClaudeResponse({ operationType: 'unknown-type', subjectDisplayName: '', summary: '' }),
    )

    const result = await parseNlInput('Alice is leaving')
    const error = assertErr(result) as { code: string }

    expect(error.code).toBe('AI_ERROR')
  })

  // ─── Claude call verification ──────────────────────────────────────────────

  it('uses correct model and forces submit_action_plan tool', async () => {
    mockCreate.mockResolvedValue(makeClaudeResponse(leaverPlan))
    await parseNlInput('Sarah is leaving Friday')

    const call = mockCreate.mock.calls[0]?.[0] as {
      model: string
      tool_choice: { type: string; name: string }
      tools: { name: string }[]
    }
    expect(call.model).toBe('claude-sonnet-4-6')
    expect(call.tool_choice).toEqual({ type: 'tool', name: 'submit_action_plan' })
    expect(call.tools[0]?.name).toBe('submit_action_plan')
  })

  it('wraps raw text in quotes in the user prompt', async () => {
    mockCreate.mockResolvedValue(makeClaudeResponse(leaverPlan))
    const rawText = 'Sarah is leaving Friday'
    await parseNlInput(rawText)

    const call = mockCreate.mock.calls[0]?.[0] as { messages: { content: string }[] }
    expect(call.messages[0]?.content).toContain(`"${rawText}"`)
  })
})
