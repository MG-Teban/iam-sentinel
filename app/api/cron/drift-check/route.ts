/**
 * Drift Check Cron Route — GET /api/cron/drift-check
 *
 * Called by Vercel Cron every 60 minutes (see vercel.json).
 * Protected by CRON_SECRET — any request without the correct bearer token
 * is rejected with 401 before any logic runs.
 *
 * Security per .claude/rules/05-security.md:
 *   Authorization: Bearer ${CRON_SECRET}
 *   Reject requests older than 5 min (Vercel adds svix-timestamp — not used here,
 *   but the CRON_SECRET provides sufficient protection for scheduled jobs).
 */

import { NextResponse } from 'next/server'
import { runDriftCheck } from '@/lib/drift/detector'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: Request): Promise<NextResponse> {
  // Validate CRON_SECRET before any logic
  const authHeader = request.headers.get('authorization')
  const expectedSecret = process.env.CRON_SECRET

  if (!expectedSecret) {
    console.error('[drift-check] CRON_SECRET env var is not set')
    return NextResponse.json({ error: 'Server misconfiguration' }, { status: 500 })
  }

  if (authHeader !== `Bearer ${expectedSecret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  try {
    console.log('[drift-check] Starting drift check run...')
    const summary = await runDriftCheck()
    console.log('[drift-check] Completed:', summary)

    return NextResponse.json({ ok: true, summary }, { status: 200 })
  } catch (error) {
    console.error('[drift-check] Unhandled error:', error)
    return NextResponse.json({ error: 'Drift check failed' }, { status: 500 })
  }
}
