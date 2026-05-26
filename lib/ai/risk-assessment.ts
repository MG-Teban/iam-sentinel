/**
 * Pre-flight AI Risk Assessment.
 *
 * Analyses an Entra ID user's footprint before a Leaver operation and
 * returns a structured risk score (1–10). Score ≥ 7 blocks execution
 * until a manager approves via Slack.
 *
 * Fallback: if Claude is unavailable, returns score 5 (proceed with warning).
 * This is a deliberate "fail open" choice — audit evidence captures the fallback.
 */

import Anthropic from '@anthropic-ai/sdk'
import type { EntraFootprint } from '@/lib/types/graph'
import {
  RiskAssessmentOutputSchema,
  riskAssessmentToolInputSchema,
} from './schemas'
import type { RiskAssessmentOutput } from './schemas'

export const RISK_BLOCK_THRESHOLD = 7
export const AI_TIMEOUT_MS = 30_000
export const MODEL = 'claude-sonnet-4-6'

const SYSTEM_PROMPT = `You are an expert IAM (Identity & Access Management) security analyst \
specialising in Microsoft Entra ID identity lifecycle management.

Your task is to assess the risk of offboarding (leaver) operations before they execute. \
You will receive an Entra ID user's identity footprint and must produce a structured risk \
assessment.

Risk score guide:
1-3: Low risk — standard employee with minimal access, safe to offboard immediately
4-6: Medium risk — some considerations, proceed with care (sessions revoked, groups removed)
7-8: High risk — owns critical resources or has sensitive access; manager approval required
9-10: Critical risk — significant blast radius (e.g., owns many groups, has many direct reports, \
      holds admin licences); immediate escalation required

Consider these factors:
- Number and sensitivity of owned groups (group owner = controls access for others)
- Number of direct reports (orphaned reporting lines need reassignment)
- Licence types (E5/Premium = elevated privileges possible)
- Recent sign-in activity (very recent = actively working on something)
- Number of group memberships (more memberships = wider access footprint)
- Account age (long tenure = deeper institutional access)

Always use the submit_risk_assessment tool to return your analysis.`

function buildUserPrompt(footprint: EntraFootprint): string {
  const { user, memberGroups, ownedGroups, directReports, signInActivity, assignedLicences } =
    footprint

  return `Assess the offboarding risk for this Entra ID user:

## User Profile
- Display Name: ${user.displayName}
- UPN: ${user.userPrincipalName}
- Job Title: ${user.jobTitle ?? 'Not set'}
- Department: ${user.department ?? 'Not set'}
- Account Created: ${user.createdDateTime}
- On-Premises Sync: ${user.onPremisesSyncEnabled ? 'Yes (hybrid identity)' : 'No'}

## Access Footprint
- Member of ${memberGroups.length} group(s): ${memberGroups.map((g) => g.displayName).join(', ') || 'None'}
- Owns ${ownedGroups.length} group(s): ${ownedGroups.map((g) => g.displayName).join(', ') || 'None'}
- Direct reports: ${directReports.length > 0 ? directReports.map((r) => r.displayName).join(', ') : 'None'}
- Assigned licences: ${assignedLicences.length > 0 ? assignedLicences.map((l) => l.skuId).join(', ') : 'None'}

## Activity
- Last interactive sign-in: ${signInActivity?.lastSignInDateTime ?? 'Unknown'}
- Last non-interactive sign-in: ${signInActivity?.lastNonInteractiveSignInDateTime ?? 'Unknown'}

Please assess the risk of offboarding this user immediately.`
}

function getFallbackAssessment(): RiskAssessmentOutput {
  return {
    riskScore: 5,
    riskReasoning:
      'Risk assessment unavailable — AI service timed out or failed. ' +
      'Defaulting to score 5 (medium risk). Proceed with caution. ' +
      'This fallback is recorded in the audit evidence.',
    riskFactors: [
      {
        factor: 'AI Assessment Unavailable',
        severity: 'medium',
        description: 'Could not complete automated risk analysis. Manual review recommended.',
      },
    ],
  }
}

export async function assessLeaverRisk(
  footprint: EntraFootprint,
): Promise<RiskAssessmentOutput> {
  try {
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })

    const response = await client.messages.create(
      {
        model: MODEL,
        max_tokens: 1024,
        system: SYSTEM_PROMPT,
        tools: [
          {
            name: 'submit_risk_assessment',
            description:
              'Submit the structured IAM risk assessment result for this leaver operation.',
            input_schema: riskAssessmentToolInputSchema,
          },
        ],
        tool_choice: { type: 'tool', name: 'submit_risk_assessment' },
        messages: [{ role: 'user', content: buildUserPrompt(footprint) }],
      },
      { timeout: AI_TIMEOUT_MS },
    )

    const toolUseBlock = response.content.find((block) => block.type === 'tool_use')
    if (!toolUseBlock || toolUseBlock.type !== 'tool_use') {
      console.warn('[risk-assessment] Claude returned no tool_use block — using fallback')
      return getFallbackAssessment()
    }

    const parsed = RiskAssessmentOutputSchema.safeParse(toolUseBlock.input)
    if (!parsed.success) {
      console.warn('[risk-assessment] Claude output failed Zod validation — using fallback', parsed.error)
      return getFallbackAssessment()
    }

    return parsed.data
  } catch (error) {
    console.warn('[risk-assessment] Claude call failed — using fallback', error)
    return getFallbackAssessment()
  }
}
