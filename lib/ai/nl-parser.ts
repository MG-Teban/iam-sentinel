/**
 * Natural Language Interface — JML action plan parser.
 *
 * Converts a free-text description of an identity event into a structured
 * ActionPlan for user confirmation before execution.
 *
 * Examples of valid inputs:
 *   "Sarah Johnson is leaving on Friday, she's the Marketing Manager"
 *   "New hire John Smith starts Monday as Senior DevOps in the Platform team"
 *   "Alice Brown is moving from Engineering to Product as a Product Manager"
 *
 * The caller MUST show the returned plan to the user for confirmation.
 * Never execute directly from NL input without a confirmation step.
 *
 * Returns err() when:
 * - Claude is unavailable (no fallback — NL parsing requires the model)
 * - Confidence is 'low' (clarification message is included in the error)
 * - Output fails Zod validation
 */

import Anthropic from '@anthropic-ai/sdk'
import { NlActionPlanOutputSchema, nlActionPlanToolInputSchema } from './schemas'
import type { NlActionPlanOutput } from './schemas'
import { ok, err } from '@/lib/types/result'
import type { Result } from '@/lib/types/result'
import type { AppError } from '@/lib/types/jml'

const MODEL = 'claude-sonnet-4-6'
const TIMEOUT_MS = 30_000

const SYSTEM_PROMPT = `You are an expert IAM (Identity & Access Management) analyst \
specialising in Microsoft Entra ID identity lifecycle management.

Your task is to parse natural language descriptions of HR/identity events and produce \
a structured action plan for review.

## Operation types
- **joiner**: A new employee joining the organisation. Steps typically include: create Entra \
  ID account, assign to relevant security groups, assign Microsoft 365 licence, set manager.
- **mover**: An existing employee changing role, team, or department. Steps typically include: \
  update job title/department, reassign groups, adjust licences, update manager.
- **leaver**: An employee leaving the organisation. Steps typically include: revoke all active \
  sessions, remove from all security groups, revoke licences, disable Entra ID account.

## Confidence guide
- **high**: Name, operation type, and enough context are all clear.
- **medium**: Operation type is clear but some details are missing (e.g. start date not specified).
- **low**: The intent is ambiguous, the person cannot be identified, or key info is missing. \
  Use clarificationNeeded to explain what is missing.

## Steps format
List the concrete Entra ID/IAM actions that will be taken, in order. Be specific. \
Example leaver steps: ["Revoke all active sign-in sessions", "Remove from all security groups (estimated 5)", \
"Revoke Microsoft 365 E3 licence", "Disable Entra ID account"].

Always use the submit_action_plan tool to return your structured output.`

export async function parseNlInput(
  rawText: string,
): Promise<Result<NlActionPlanOutput, AppError>> {
  try {
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })

    const response = await client.messages.create(
      {
        model: MODEL,
        max_tokens: 1024,
        system: SYSTEM_PROMPT,
        tools: [
          {
            name: 'submit_action_plan',
            description:
              'Submit the structured IAM action plan parsed from the natural language input.',
            input_schema: nlActionPlanToolInputSchema,
          },
        ],
        tool_choice: { type: 'tool', name: 'submit_action_plan' },
        messages: [
          {
            role: 'user',
            content: `Parse this identity lifecycle event and produce a structured action plan:\n\n"${rawText}"`,
          },
        ],
      },
      { timeout: TIMEOUT_MS },
    )

    const toolUseBlock = response.content.find((block) => block.type === 'tool_use')
    if (!toolUseBlock || toolUseBlock.type !== 'tool_use') {
      return err({
        code: 'AI_ERROR',
        message: 'Could not parse the input. Please use the structured form instead.',
      })
    }

    const parsed = NlActionPlanOutputSchema.safeParse(toolUseBlock.input)
    if (!parsed.success) {
      return err({
        code: 'AI_ERROR',
        message: 'Parsing returned an unexpected format. Please use the structured form.',
        detail: parsed.error,
      })
    }

    const plan = parsed.data

    // Low confidence means Claude couldn't determine the intent — fail explicitly
    if (plan.confidence === 'low') {
      return err({
        code: 'AI_ERROR',
        message:
          plan.clarificationNeeded ??
          'Could not determine the operation from the description. Please provide more details.',
      })
    }

    return ok(plan)
  } catch (error) {
    const isTimeout =
      error instanceof Error &&
      (error.message.includes('timeout') || error.message.includes('timed out'))

    return err({
      code: isTimeout ? 'AI_TIMEOUT' : 'AI_ERROR',
      message: isTimeout
        ? 'The AI service timed out. Please try again or use the structured form.'
        : 'The AI service is unavailable. Please use the structured form instead.',
      detail: error,
    })
  }
}
