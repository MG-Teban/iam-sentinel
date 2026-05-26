/**
 * Slack Interactive Components Webhook — POST /api/webhooks/slack
 *
 * Handles button clicks from Block Kit approval messages:
 *   - approval_approve → calls approveRequest()
 *   - approval_deny    → calls denyRequest()
 *
 * Security (per .claude/rules/05-security.md):
 *   1. Validates Slack signing secret (HMAC-SHA256 of "v0:<ts>:<rawBody>")
 *   2. Rejects requests with svix-style timestamp older than 5 minutes
 *   3. Returns 403 on any signature failure — before any business logic
 *
 * Docs: https://api.slack.com/authentication/verifying-requests-from-slack
 */

import { NextResponse } from 'next/server'
import { createHmac, timingSafeEqual } from 'crypto'
import { getServiceClient } from '@/lib/supabase/server'
import { notifyApprovalDecision } from '@/lib/slack/notifications'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// ── Signature verification ─────────────────────────────────────────────────────

const MAX_AGE_SECONDS = 5 * 60 // 5 minutes

/**
 * Verifies the Slack request signature.
 * Returns true only if:
 *   - SLACK_SIGNING_SECRET is set
 *   - X-Slack-Request-Timestamp is present and within 5 minutes of now
 *   - X-Slack-Signature matches HMAC-SHA256("v0:<ts>:<rawBody>", signingSecret)
 */
function verifySlackSignature(
  rawBody: string,
  timestamp: string | null,
  signature: string | null,
): boolean {
  const signingSecret = process.env.SLACK_SIGNING_SECRET
  if (!signingSecret || !timestamp || !signature) return false

  // Replay attack prevention: reject stale requests (> 5 min)
  const requestTime = parseInt(timestamp, 10)
  if (isNaN(requestTime)) return false
  const nowSeconds = Math.floor(Date.now() / 1000)
  if (Math.abs(nowSeconds - requestTime) > MAX_AGE_SECONDS) {
    console.warn('[slack-webhook] Rejected stale request, age:', nowSeconds - requestTime, 's')
    return false
  }

  // Compute expected signature
  const sigBase = `v0:${timestamp}:${rawBody}`
  const expected = `v0=${createHmac('sha256', signingSecret).update(sigBase).digest('hex')}`

  // Timing-safe comparison to prevent timing attacks
  try {
    const expectedBuf = Buffer.from(expected, 'utf8')
    const receivedBuf = Buffer.from(signature, 'utf8')
    if (expectedBuf.length !== receivedBuf.length) return false
    return timingSafeEqual(expectedBuf, receivedBuf)
  } catch {
    return false
  }
}

// ── Payload types ──────────────────────────────────────────────────────────────

interface SlackActionValue {
  approvalRequestId: string
  operationId: string
}

interface SlackAction {
  action_id: string
  value: string // JSON-encoded SlackActionValue
  block_id: string
}

interface SlackInteractivePayload {
  type: string
  actions: SlackAction[]
  user: { id: string; name: string }
  message?: { ts: string }
  response_url: string
}

// ── Route handler ──────────────────────────────────────────────────────────────

export async function POST(request: Request): Promise<NextResponse> {
  // 1. Read raw body (needed for signature verification before any parsing)
  const rawBody = await request.text()

  // 2. Validate signature
  const timestamp = request.headers.get('x-slack-request-timestamp')
  const signature = request.headers.get('x-slack-signature')

  if (!verifySlackSignature(rawBody, timestamp, signature)) {
    console.error('[slack-webhook] Signature verification failed')
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  // 3. Parse the URL-encoded body (Slack sends payload=<JSON>)
  let slackPayload: SlackInteractivePayload
  try {
    const params = new URLSearchParams(rawBody)
    const payloadJson = params.get('payload')
    if (!payloadJson) {
      return NextResponse.json({ error: 'Missing payload' }, { status: 400 })
    }
    slackPayload = JSON.parse(payloadJson) as SlackInteractivePayload
  } catch {
    return NextResponse.json({ error: 'Invalid payload' }, { status: 400 })
  }

  // 4. Only handle block_actions type
  if (slackPayload.type !== 'block_actions') {
    // Acknowledge other event types silently (URL verification, etc.)
    return NextResponse.json({ ok: true })
  }

  const action = slackPayload.actions[0]
  if (!action) {
    return NextResponse.json({ ok: true })
  }

  // 5. Parse action value
  let actionValue: SlackActionValue
  try {
    actionValue = JSON.parse(action.value) as SlackActionValue
  } catch {
    return NextResponse.json({ error: 'Invalid action value' }, { status: 400 })
  }

  // 6. Dispatch approve or deny
  const slackUserId = slackPayload.user.id
  const slackUsername = slackPayload.user.name
  const messageTs = slackPayload.message?.ts

  console.log(
    `[slack-webhook] Action "${action.action_id}" by ${slackUsername} (${slackUserId})`,
    'request:', actionValue.approvalRequestId,
  )

  // Link buttons — just ACK
  if (action.action_id === 'drift_view' || action.action_id === 'approval_view') {
    return NextResponse.json({ ok: true })
  }

  const isApprove = action.action_id === 'approval_approve'
  const isDeny = action.action_id === 'approval_deny'
  if (!isApprove && !isDeny) return NextResponse.json({ ok: true })

  // Use service client directly — webhook is authenticated by Slack signing secret, not Clerk
  const db = getServiceClient()
  const decidedBy = `slack:${slackUserId}`
  const reason = isApprove
    ? `Approved via Slack by @${slackUsername}`
    : `Denied via Slack by @${slackUsername}`
  const newStatus = isApprove ? 'approved' : 'denied'

  try {
    // 1. Fetch the request (verify it exists and is still pending)
    const { data: request, error: fetchError } = await db
      .from('approval_requests')
      .select('id, operation_id, status')
      .eq('id', actionValue.approvalRequestId)
      .single()

    if (fetchError || !request) {
      console.error('[slack-webhook] Approval request not found:', actionValue.approvalRequestId)
      await fetch(slackPayload.response_url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ response_type: 'ephemeral', text: '❌ Approval request not found.' }),
      })
      return NextResponse.json({ ok: false }, { status: 200 })
    }

    if ((request.status as string) !== 'pending') {
      await fetch(slackPayload.response_url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ response_type: 'ephemeral', text: `ℹ️ Request is already ${request.status as string}.` }),
      })
      return NextResponse.json({ ok: true })
    }

    // 2. Update approval_request
    const { error: updateError } = await db
      .from('approval_requests')
      .update({
        status: newStatus,
        decided_by: decidedBy,
        decision_reason: reason,
        decided_at: new Date().toISOString(),
      })
      .eq('id', actionValue.approvalRequestId)

    if (updateError) throw new Error(updateError.message)

    // 3. Update operation status
    await db
      .from('jml_operations')
      .update({ status: isApprove ? 'completed' : 'blocked' })
      .eq('id', request.operation_id as string)

    // 4. Update risk_assessment approver (best-effort)
    if (isApprove) {
      await db
        .from('risk_assessments')
        .update({ approved_by_clerk_id: decidedBy, approved_at: new Date().toISOString() })
        .eq('operation_id', request.operation_id as string)
    }

    // 5. Notify decision back to Slack
    await notifyApprovalDecision({
      approvalRequestId: actionValue.approvalRequestId,
      operationId: actionValue.operationId,
      subjectDisplayName: 'User',
      decision: isApprove ? 'approved' : 'denied',
      decidedByClerkId: decidedBy,
      reason,
      originalMessageTs: messageTs,
    })

    console.log(`[slack-webhook] ${newStatus} by ${slackUsername} — request ${actionValue.approvalRequestId}`)
  } catch (error) {
    console.error('[slack-webhook] Error processing action:', error)
    await fetch(slackPayload.response_url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ response_type: 'ephemeral', text: `❌ Error: ${error instanceof Error ? error.message : 'Unknown error'}` }),
    })
    return NextResponse.json({ ok: false }, { status: 200 })
  }

  // 7. Return 200 ACK — Slack requires a response within 3 seconds
  return NextResponse.json({ ok: true })
}
