'use server'

/**
 * JML Operations read actions — used by the Dashboard Operations table.
 * Write operations live in actions/joiner.ts, mover.ts, leaver.ts.
 */

import { auth } from '@clerk/nextjs/server'
import { z } from 'zod'
import { ok, err } from '@/lib/types/result'
import type { Result } from '@/lib/types/result'
import type { AppError } from '@/lib/types/jml'
import { getServiceClient } from '@/lib/supabase/server'

export interface JmlOperationRow {
  id: string
  operationType: 'joiner' | 'mover' | 'leaver'
  subjectEntraId: string
  subjectDisplayName: string
  status: string
  riskScore: number | null
  requestedBy: string
  createdAt: string
}

const ListOperationsSchema = z.object({
  limit: z.number().int().min(1).max(100).optional().default(50),
  offset: z.number().int().min(0).optional().default(0),
  type: z.enum(['joiner', 'mover', 'leaver']).optional(),
  status: z.string().optional(),
})

export async function listJmlOperations(
  input?: {
    limit?: number
    offset?: number
    type?: 'joiner' | 'mover' | 'leaver'
    status?: string
  },
): Promise<Result<JmlOperationRow[], AppError>> {
  const parsed = ListOperationsSchema.safeParse(input ?? {})
  if (!parsed.success) {
    return err({ code: 'VALIDATION_ERROR', message: parsed.error.message })
  }

  const { userId } = await auth()
  if (!userId) return err({ code: 'UNAUTHORIZED', message: 'Not authenticated' })

  const db = getServiceClient()

  let query = db
    .from('jml_operations')
    .select(
      'id, operation_type, subject_entra_id, subject_display_name, status, actor_clerk_id, created_at, risk_assessments(risk_score)',
    )
    .order('created_at', { ascending: false })
    .range(parsed.data.offset, parsed.data.offset + parsed.data.limit - 1)

  if (parsed.data.type) {
    query = query.eq('operation_type', parsed.data.type)
  }

  if (parsed.data.status) {
    query = query.eq('status', parsed.data.status)
  }

  const { data, error } = await query

  if (error) return err({ code: 'SUPABASE_ERROR', message: error.message })

  return ok(
    (data ?? []).map((row) => {
      const ra = row.risk_assessments
      const riskScore = Array.isArray(ra)
        ? ((ra[0] as { risk_score?: number } | undefined)?.risk_score ?? null)
        : ((ra as { risk_score?: number } | null)?.risk_score ?? null)
      return {
        id: row.id as string,
        operationType: row.operation_type as 'joiner' | 'mover' | 'leaver',
        subjectEntraId: row.subject_entra_id as string,
        subjectDisplayName: row.subject_display_name as string,
        status: row.status as string,
        riskScore,
        requestedBy: row.actor_clerk_id as string,
        createdAt: row.created_at as string,
      }
    }),
  )
}

/** Dashboard stat counts — single Supabase query per count. */
export interface DashboardStats {
  totalOperations: number
  pendingApprovals: number
  openDriftAlerts: number
  auditRecords: number
}

export async function getDashboardStats(): Promise<Result<DashboardStats, AppError>> {
  const { userId } = await auth()
  if (!userId) return err({ code: 'UNAUTHORIZED', message: 'Not authenticated' })

  const db = getServiceClient()

  const [ops, approvals, drift, audit] = await Promise.all([
    db.from('jml_operations').select('id', { count: 'exact', head: true }),
    db.from('approval_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
    db.from('drift_alerts').select('id', { count: 'exact', head: true }).eq('status', 'open'),
    db.from('audit_evidence').select('id', { count: 'exact', head: true }),
  ])

  return ok({
    totalOperations: ops.count ?? 0,
    pendingApprovals: approvals.count ?? 0,
    openDriftAlerts: drift.count ?? 0,
    auditRecords: audit.count ?? 0,
  })
}
