import { z } from 'zod'

// ─── Error types ─────────────────────────────────────────────────────────────

export type AppErrorCode =
  | 'VALIDATION_ERROR'
  | 'GRAPH_ERROR'
  | 'GRAPH_THROTTLED'
  | 'SUPABASE_ERROR'
  | 'AI_ERROR'
  | 'AI_TIMEOUT'
  | 'RISK_BLOCKED'
  | 'NOT_FOUND'
  | 'UNAUTHORIZED'
  | 'INTERNAL_ERROR'

export interface AppError {
  code: AppErrorCode
  message: string
  detail?: unknown
}

// ─── JML operation types ──────────────────────────────────────────────────────

export type JmlOperationType = 'joiner' | 'mover' | 'leaver'

export type JmlOperationStatus =
  | 'pending'
  | 'awaiting_approval'
  | 'executing'
  | 'completed'
  | 'failed'
  | 'blocked'

// ─── Joiner ───────────────────────────────────────────────────────────────────

export const JoinerInputSchema = z.object({
  displayName: z.string().min(1),
  userPrincipalName: z.string().email(),
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  jobTitle: z.string().optional(),
  department: z.string().optional(),
  groupIds: z.array(z.string()).default([]),
  licenceSkuId: z.string().optional(),
  managerEntraId: z.string().optional(),
})

export type JoinerInput = z.infer<typeof JoinerInputSchema>

// ─── Mover ────────────────────────────────────────────────────────────────────

export const MoverInputSchema = z.object({
  subjectEntraId: z.string().min(1),
  updates: z.object({
    jobTitle: z.string().optional(),
    department: z.string().optional(),
    managerEntraId: z.string().optional(),
  }),
  addGroupIds: z.array(z.string()).default([]),
  removeGroupIds: z.array(z.string()).default([]),
  newLicenceSkuId: z.string().optional(),
  removeLicenceSkuId: z.string().optional(),
})

export type MoverInput = z.infer<typeof MoverInputSchema>

// ─── Leaver ───────────────────────────────────────────────────────────────────

export const LeaverInputSchema = z.object({
  subjectEntraId: z.string().min(1),
  subjectDisplayName: z.string().min(1),
  subjectUpn: z.string().email(),
  effectiveDate: z.string().datetime().optional(),
  reason: z.string().optional(),
})

export type LeaverInput = z.infer<typeof LeaverInputSchema>

// ─── Action plan (used by NL parser and confirmation flow) ────────────────────

export const ActionPlanSchema = z.object({
  operationType: z.enum(['joiner', 'mover', 'leaver']),
  subjectDisplayName: z.string(),
  subjectUpn: z.string().optional(),
  subjectEntraId: z.string().optional(),
  summary: z.string(),
  steps: z.array(z.string()),
  joinerData: JoinerInputSchema.optional(),
  moverData: MoverInputSchema.optional(),
  leaverData: LeaverInputSchema.optional(),
})

export type ActionPlan = z.infer<typeof ActionPlanSchema>

// ─── Operation record (mirrors DB row) ───────────────────────────────────────

export interface JmlOperation {
  id: string
  operationType: JmlOperationType
  status: JmlOperationStatus
  subjectEntraId: string
  subjectDisplayName: string
  subjectUpn: string | null
  actorClerkId: string
  actorDisplayName: string
  nlInput: string | null
  actionPlan: ActionPlan
  executionResult: Record<string, unknown> | null
  createdAt: string
  updatedAt: string
  completedAt: string | null
}
