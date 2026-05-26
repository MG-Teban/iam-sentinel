'use server'

/**
 * NL Parse Server Action.
 *
 * Parses a natural language identity event description into a structured
 * action plan and returns it for user confirmation.
 *
 * IMPORTANT: This action only parses — it does NOT execute any IAM operations.
 * The returned plan must be shown to the user for confirmation before
 * calling runJoiner / runMover / runLeaver.
 */

import { auth } from '@clerk/nextjs/server'
import { z } from 'zod'
import { ok, err } from '@/lib/types/result'
import type { Result } from '@/lib/types/result'
import type { AppError } from '@/lib/types/jml'
import { parseNlInput } from '@/lib/ai/nl-parser'
import type { NlActionPlanOutput } from '@/lib/ai/schemas'

const InputSchema = z.object({
  text: z
    .string()
    .min(10, 'Please provide more detail (at least 10 characters)')
    .max(1000, 'Input too long — please keep it under 1000 characters')
    .trim(),
})

export interface NlParseResult {
  plan: NlActionPlanOutput
  /** Raw input preserved for display and audit */
  originalText: string
}

export async function parseNaturalLanguageInput(
  input: z.infer<typeof InputSchema>,
): Promise<Result<NlParseResult, AppError>> {
  // 1. Validate input
  const parsed = InputSchema.safeParse(input)
  if (!parsed.success) {
    return err({ code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Invalid input' })
  }

  // 2. Authenticate
  const { userId } = await auth()
  if (!userId) return err({ code: 'UNAUTHORIZED', message: 'Not authenticated' })

  // 3. Parse via Claude (no fallback — NL parsing requires the model)
  const planResult = await parseNlInput(parsed.data.text)
  if (!planResult.success) return planResult

  return ok({
    plan: planResult.data,
    originalText: parsed.data.text,
  })
}
