/**
 * Slack Notification Module
 *
 * Sends Block Kit messages for:
 *   1. Approval required  — high-risk leaver blocked, needs human sign-off
 *   2. Approval decision  — someone approved or denied via the dashboard
 *   3. Drift alert        — Vercel Cron detected unauthorised state change
 *
 * Security:
 *   - Bot token is server-only (never in NEXT_PUBLIC_*)
 *   - Webhook signature validation lives in app/api/webhooks/slack/route.ts
 *
 * Env vars required:
 *   SLACK_BOT_TOKEN          — xoxb-... token from your Slack app
 *   SLACK_APPROVAL_CHANNEL_ID — channel where approval requests are posted
 */

import { WebClient } from '@slack/web-api'
import type { Block, KnownBlock } from '@slack/web-api'

// ── Client (lazy singleton — instantiated on first call) ──────────────────────

let _client: WebClient | null = null

function getClient(): WebClient {
  if (!_client) {
    const token = process.env.SLACK_BOT_TOKEN
    if (!token) throw new Error('SLACK_BOT_TOKEN env var is not set')
    _client = new WebClient(token)
  }
  return _client
}

function getChannel(): string {
  const ch = process.env.SLACK_APPROVAL_CHANNEL_ID
  if (!ch) throw new Error('SLACK_APPROVAL_CHANNEL_ID env var is not set')
  return ch
}

// ── Risk colour helper ─────────────────────────────────────────────────────────

function riskEmoji(score: number): string {
  if (score >= 9) return '🔴'
  if (score >= 7) return '🟠'
  if (score >= 5) return '🟡'
  return '🟢'
}

// ── 1. Approval request ───────────────────────────────────────────────────────

export interface ApprovalRequestPayload {
  approvalRequestId: string
  operationId: string
  operationType: string
  subjectDisplayName: string
  subjectEntraId: string
  riskScore: number
  riskReasoning: string
  requestedByClerkId: string
  /** Public URL of the dashboard approvals page */
  dashboardUrl?: string
}

/**
 * Post an approval-request message with interactive Approve / Deny buttons.
 * Returns the Slack message `ts` (timestamp ID) for future updates.
 */
export async function notifyApprovalRequired(
  payload: ApprovalRequestPayload,
): Promise<{ ok: boolean; ts?: string }> {
  try {
    const client = getClient()
    const channel = getChannel()
    const emoji = riskEmoji(payload.riskScore)

    const blocks: (KnownBlock | Block)[] = [
      {
        type: 'header',
        text: {
          type: 'plain_text',
          text: `${emoji} IAM Sentinel — Approval Required`,
          emoji: true,
        },
      },
      {
        type: 'section',
        fields: [
          {
            type: 'mrkdwn',
            text: `*Subject*\n${payload.subjectDisplayName}`,
          },
          {
            type: 'mrkdwn',
            text: `*Operation*\n${payload.operationType.charAt(0).toUpperCase()}${payload.operationType.slice(1)}`,
          },
          {
            type: 'mrkdwn',
            text: `*Risk Score*\n${emoji} ${payload.riskScore} / 10`,
          },
          {
            type: 'mrkdwn',
            text: `*Entra ID*\n\`${payload.subjectEntraId.slice(0, 8)}…\``,
          },
        ],
      },
      {
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: `*AI Risk Assessment*\n${payload.riskReasoning}`,
        },
      },
      {
        type: 'divider',
      },
      {
        type: 'actions',
        block_id: `approval_${payload.approvalRequestId}`,
        elements: [
          {
            type: 'button',
            text: { type: 'plain_text', text: '✅ Approve', emoji: true },
            style: 'primary',
            action_id: 'approval_approve',
            value: JSON.stringify({
              approvalRequestId: payload.approvalRequestId,
              operationId: payload.operationId,
            }),
            confirm: {
              title: { type: 'plain_text', text: 'Approve operation?' },
              text: {
                type: 'mrkdwn',
                text: `This will allow the ${payload.operationType} offboarding for *${payload.subjectDisplayName}* to proceed immediately.`,
              },
              confirm: { type: 'plain_text', text: 'Approve' },
              deny: { type: 'plain_text', text: 'Cancel' },
            },
          },
          {
            type: 'button',
            text: { type: 'plain_text', text: '❌ Deny', emoji: true },
            style: 'danger',
            action_id: 'approval_deny',
            value: JSON.stringify({
              approvalRequestId: payload.approvalRequestId,
              operationId: payload.operationId,
            }),
          },
          ...(payload.dashboardUrl
            ? [
                {
                  type: 'button' as const,
                  text: { type: 'plain_text' as const, text: 'View in Dashboard', emoji: true },
                  url: `${payload.dashboardUrl}/dashboard/approvals`,
                  action_id: 'approval_view',
                },
              ]
            : []),
        ],
      },
      {
        type: 'context',
        elements: [
          {
            type: 'mrkdwn',
            text: `Operation ID: \`${payload.operationId.slice(0, 8)}…\` | Requested by: \`${payload.requestedByClerkId.slice(0, 10)}…\``,
          },
        ],
      },
    ]

    const response = await client.chat.postMessage({
      channel,
      text: `${emoji} Approval required: ${payload.operationType} for ${payload.subjectDisplayName} (risk ${payload.riskScore}/10)`,
      blocks,
    })

    return { ok: response.ok ?? false, ts: response.ts }
  } catch (error) {
    console.error('[slack] notifyApprovalRequired failed:', error)
    return { ok: false }
  }
}

// ── 2. Approval decision ──────────────────────────────────────────────────────

export interface ApprovalDecisionPayload {
  approvalRequestId: string
  operationId: string
  subjectDisplayName: string
  decision: 'approved' | 'denied'
  decidedByClerkId: string
  reason?: string
  /** Slack message ts to update (from the original approval message) */
  originalMessageTs?: string
}

/** Update or post a follow-up message when an approval decision is made. */
export async function notifyApprovalDecision(
  payload: ApprovalDecisionPayload,
): Promise<{ ok: boolean }> {
  try {
    const client = getClient()
    const channel = getChannel()

    const icon = payload.decision === 'approved' ? '✅' : '❌'
    const label = payload.decision === 'approved' ? 'APPROVED' : 'DENIED'
    const text = `${icon} *${label}*: ${payload.subjectDisplayName} — ${payload.decision === 'approved' ? 'offboarding will proceed' : 'offboarding blocked'}${payload.reason ? `\nReason: ${payload.reason}` : ''}`

    if (payload.originalMessageTs) {
      // Update the original message to remove action buttons
      await client.chat.update({
        channel,
        ts: payload.originalMessageTs,
        text,
        blocks: [
          {
            type: 'section',
            text: { type: 'mrkdwn', text },
          },
          {
            type: 'context',
            elements: [
              {
                type: 'mrkdwn',
                text: `Decided by: \`${payload.decidedByClerkId.slice(0, 10)}…\` | Operation: \`${payload.operationId.slice(0, 8)}…\``,
              },
            ],
          },
        ],
      })
    } else {
      await client.chat.postMessage({ channel, text })
    }

    return { ok: true }
  } catch (error) {
    console.error('[slack] notifyApprovalDecision failed:', error)
    return { ok: false }
  }
}

// ── 3. Drift alert ────────────────────────────────────────────────────────────

export interface DriftAlertPayload {
  alertId: string
  resourceDisplayName: string
  resourceType: string
  severity: 'critical' | 'high' | 'medium' | 'low'
  diffSummary: string
  detectedAt: string
  dashboardUrl?: string
}

const DRIFT_SEVERITY_EMOJI: Record<string, string> = {
  critical: '🚨',
  high: '🔴',
  medium: '🟠',
  low: '🟡',
}

/** Post a drift alert notification. */
export async function notifyDriftAlert(
  payload: DriftAlertPayload,
): Promise<{ ok: boolean }> {
  try {
    const client = getClient()
    const channel = getChannel()
    const emoji = DRIFT_SEVERITY_EMOJI[payload.severity] ?? '⚠️'

    const blocks: (KnownBlock | Block)[] = [
      {
        type: 'header',
        text: {
          type: 'plain_text',
          text: `${emoji} IAM Drift Alert — ${payload.severity.toUpperCase()}`,
          emoji: true,
        },
      },
      {
        type: 'section',
        fields: [
          {
            type: 'mrkdwn',
            text: `*Resource*\n${payload.resourceDisplayName}`,
          },
          {
            type: 'mrkdwn',
            text: `*Type*\n${payload.resourceType.replace('_', ' ')}`,
          },
          {
            type: 'mrkdwn',
            text: `*Severity*\n${emoji} ${payload.severity.charAt(0).toUpperCase()}${payload.severity.slice(1)}`,
          },
          {
            type: 'mrkdwn',
            text: `*Detected*\n${new Date(payload.detectedAt).toLocaleString('en-AU')}`,
          },
        ],
      },
      {
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: `*Changes detected*\n\`\`\`${payload.diffSummary}\`\`\``,
        },
      },
      ...(payload.dashboardUrl
        ? [
            {
              type: 'actions' as const,
              elements: [
                {
                  type: 'button' as const,
                  text: { type: 'plain_text' as const, text: 'View Drift Alerts', emoji: true },
                  url: `${payload.dashboardUrl}/dashboard/drift`,
                  action_id: 'drift_view',
                },
              ],
            },
          ]
        : []),
      {
        type: 'context',
        elements: [
          {
            type: 'mrkdwn',
            text: `Alert ID: \`${payload.alertId.slice(0, 8)}…\` | IAM Sentinel Drift Detector`,
          },
        ],
      },
    ]

    const response = await client.chat.postMessage({
      channel,
      text: `${emoji} Drift alert (${payload.severity}): ${payload.resourceDisplayName} has unauthorised state changes`,
      blocks,
    })

    return { ok: response.ok ?? false }
  } catch (error) {
    console.error('[slack] notifyDriftAlert failed:', error)
    return { ok: false }
  }
}
