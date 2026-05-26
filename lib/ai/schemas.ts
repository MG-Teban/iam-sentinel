/**
 * Zod schemas for all AI-generated structured outputs.
 * These are used both to validate Claude responses AND to define the
 * JSON Schema passed to Claude's tool_use input_schema.
 */

import { z } from 'zod'

// ─── Risk Assessment ─────────────────────────────────────────────────────────

export const RiskFactorSchema = z.object({
  factor: z.string().describe('Short name of the risk factor'),
  severity: z.enum(['low', 'medium', 'high']).describe('Severity level of this factor'),
  description: z.string().describe('One-sentence explanation of the risk'),
})

export type RiskFactor = z.infer<typeof RiskFactorSchema>

export const RiskAssessmentOutputSchema = z.object({
  riskScore: z
    .number()
    .int()
    .min(1)
    .max(10)
    .describe('Overall risk score from 1 (lowest) to 10 (highest)'),
  riskReasoning: z
    .string()
    .describe('2-3 sentence summary explaining the overall score'),
  riskFactors: z
    .array(RiskFactorSchema)
    .describe('Individual risk factors identified in the analysis'),
})

export type RiskAssessmentOutput = z.infer<typeof RiskAssessmentOutputSchema>

/** JSON Schema representation for Claude tool_use input_schema */
export const riskAssessmentToolInputSchema = {
  type: 'object' as const,
  properties: {
    riskScore: {
      type: 'integer',
      minimum: 1,
      maximum: 10,
      description: 'Overall risk score from 1 (lowest) to 10 (highest)',
    },
    riskReasoning: {
      type: 'string',
      description: '2-3 sentence summary explaining the overall score',
    },
    riskFactors: {
      type: 'array',
      description: 'Individual risk factors identified',
      items: {
        type: 'object',
        properties: {
          factor: { type: 'string' },
          severity: { type: 'string', enum: ['low', 'medium', 'high'] },
          description: { type: 'string' },
        },
        required: ['factor', 'severity', 'description'],
      },
    },
  },
  required: ['riskScore', 'riskReasoning', 'riskFactors'],
}

// ─── NL Parser (Phase 4) ─────────────────────────────────────────────────────

export const NlActionPlanOutputSchema = z.object({
  operationType: z.enum(['joiner', 'mover', 'leaver']),
  subjectDisplayName: z.string(),
  subjectUpn: z.string().optional(),
  summary: z.string().describe('One-sentence human-readable summary of the planned operation'),
  steps: z.array(z.string()).describe('Ordered list of concrete steps that will be executed'),
  confidence: z.enum(['high', 'medium', 'low']),
  clarificationNeeded: z.string().optional().describe('If confidence is low, what info is missing'),
  extractedData: z.record(z.string(), z.unknown()).optional(),
})

export type NlActionPlanOutput = z.infer<typeof NlActionPlanOutputSchema>

/** JSON Schema for the NL parser tool_use input_schema */
export const nlActionPlanToolInputSchema = {
  type: 'object' as const,
  properties: {
    operationType: {
      type: 'string',
      enum: ['joiner', 'mover', 'leaver'],
      description: 'The JML operation type: joiner (new hire), mover (role/team change), leaver (offboarding)',
    },
    subjectDisplayName: {
      type: 'string',
      description: 'Full display name of the person the operation is about',
    },
    subjectUpn: {
      type: 'string',
      description: 'User Principal Name (email format) if mentioned or inferable',
    },
    summary: {
      type: 'string',
      description: 'One-sentence human-readable summary of the planned operation',
    },
    steps: {
      type: 'array',
      items: { type: 'string' },
      description: 'Ordered list of concrete IAM steps that will be executed',
    },
    confidence: {
      type: 'string',
      enum: ['high', 'medium', 'low'],
      description: 'How confident you are in the parsed intent. Use low if key info is ambiguous or missing.',
    },
    clarificationNeeded: {
      type: 'string',
      description: 'If confidence is low, describe what information is missing or ambiguous',
    },
    extractedData: {
      type: 'object',
      description: 'Any additional structured data extracted (start date, department, job title, etc.)',
    },
  },
  required: ['operationType', 'subjectDisplayName', 'summary', 'steps', 'confidence'],
}
