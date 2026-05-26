# IAM Sentinel

**AI-powered Identity Lifecycle Platform for Microsoft Entra ID.**

Built as a portfolio piece demonstrating production-grade IAM engineering patterns for an Australian Cloud Identity & Security Engineering role search.

---

## What it does

IAM Sentinel wraps Microsoft Entra ID JML (Joiner-Mover-Leaver) operations with four AI-powered features:

| Feature | Description |
|---|---|
| **Pre-flight Risk Assessment** | Claude analyses the Entra footprint of every leaver and scores risk 1–10. Score ≥ 7 blocks execution and creates an approval request. |
| **Natural Language Interface** | Describe an identity event in plain English. Claude parses it into a structured action plan for human review before anything executes. |
| **ISO 27001 Audit Evidence** | Every operation generates a tamper-evident evidence bundle (pre-state, post-state, AI assessment, approver chain, SHA-256 hash). |
| **Drift Detection** | Vercel Cron compares live Entra state against captured baselines hourly. Unauthorised changes create severity-classified alerts. |

---

## Architecture

```mermaid
graph TD
    subgraph Browser
        UI[Dashboard UI\nNext.js App Router]
    end

    subgraph "Next.js Server (Vercel)"
        SA[Server Actions\njoiner / mover / leaver\napprovals / drift / audit]
        CRON[Cron Route\nGET /api/cron/drift-check\nEvery 60 min]
        SLACK_WH[Slack Webhook\nPOST /api/webhooks/slack\nSignature validated]
    end

    subgraph "AI Layer"
        CLAUDE[Claude claude-sonnet-4-6\nRisk Assessment\nNL Parser]
    end

    subgraph "Microsoft Entra ID"
        GRAPH[Graph API\nUsers · Groups · Licences\nSessions · Audit Logs]
        MSAL[MSAL Client\nApp-only auth\nClient Credentials]
    end

    subgraph "Supabase (Sydney)"
        DB[(Postgres\njml_operations\nrisk_assessments\napproval_requests\naudit_evidence\ndrift_baselines\ndrift_alerts)]
        RLS[Row Level Security\n24 policies]
    end

    subgraph "Slack"
        BOT[Block Kit Messages\nApprove / Deny buttons]
    end

    UI -->|Server Action calls| SA
    SA -->|Authenticated via Clerk JWT| DB
    SA -->|Graph SDK + MSAL| GRAPH
    MSAL -->|Client credentials| GRAPH
    SA -->|claude-sonnet-4-6 tool_use| CLAUDE
    SA -->|Block Kit notification| BOT
    BOT -->|Button click| SLACK_WH
    SLACK_WH -->|approveRequest / denyRequest| SA
    CRON -->|runDriftCheck| GRAPH
    CRON -->|insert drift_alerts| DB
    CRON -->|notifyDriftAlert| BOT
    DB --- RLS
```

---

## Tech Stack

| Layer | Technology |
|---|---|
| Framework | Next.js 16 App Router + TypeScript strict |
| Auth | Clerk (`@clerk/nextjs`) with JWT bridge to Supabase |
| Database | Supabase Postgres, Sydney `ap-southeast-2`, RLS on all tables |
| AI | Anthropic `claude-sonnet-4-6` via `@anthropic-ai/sdk`, forced `tool_use` |
| Graph API | `@microsoft/microsoft-graph-client` + `@azure/msal-node` (app-only) |
| Notifications | `@slack/web-api` — Block Kit messages + interactive webhooks |
| Styling | Tailwind CSS v4 + shadcn/ui (base-nova) |
| Hosting | Vercel (serverless + cron jobs) |
| Testing | Vitest — 72 tests, 7 test files |

---

## Key Design Decisions

### Result\<T, E\> pattern — no raw throws
Every function returns `Result<T, AppError>` from `lib/types/result.ts`. No raw `throw` outside tests. Errors propagate explicitly.

### AI fallback policy
- **Risk assessment**: Fallback score = 5 on Claude failure (fail-open — better than blocking all leavers if Claude is unavailable)
- **NL parser**: No fallback — returns `AI_ERROR`. NL input requires a functional model.

### Audit evidence integrity
SHA-256 of deterministically serialised JSON (keys sorted at every nesting level). Any post-write modification is detectable via `verifyPayloadHash()`.

### Drift deduplication
Before inserting a new `drift_alert`, the detector queries for existing open alerts on the same baseline. Duplicate noise is suppressed silently.

### Cron security
`GET /api/cron/drift-check` validates `Authorization: Bearer ${CRON_SECRET}` before any logic. Returns 401 immediately on failure.

### Slack webhook security
`POST /api/webhooks/slack` validates the Slack signing secret (HMAC-SHA256) and rejects requests with timestamps older than 5 minutes (replay attack prevention).

---

## Project Structure

```
app/
  (dashboard)/          <- Sidebar layout + 5 pages
    page.tsx            <- Overview: stat cards + NL input
    operations/         <- JML operations table
    approvals/          <- Pending approvals queue
    drift/              <- Drift alerts panel
    audit/              <- Audit evidence log
  api/
    cron/drift-check/   <- Vercel Cron endpoint
    webhooks/slack/     <- Slack interactive components

actions/                <- Server Actions (one domain per file)
  joiner.ts  mover.ts  leaver.ts
  approvals.ts  drift.ts  audit.ts  operations.ts  nl-parse.ts

lib/
  ai/                   <- Risk assessment + NL parser
  audit/                <- Evidence builder + SHA-256 hash
  drift/                <- Drift detector engine
  graph/                <- Entra ID Graph API client + retry
  slack/                <- Slack Block Kit notifications
  supabase/             <- Supabase client helpers
  types/                <- Result<T,E>, AppError, JML schemas, Graph types

components/
  ui/                   <- badge, button, card, dialog, separator, table, textarea
  layout/               <- SidebarNav (client)
  dashboard/            <- NlInputPanel, ApprovalActions, DriftActions, EvidenceExport

supabase/
  migrations/0001_initial.sql   <- 6 tables, 24 RLS policies, 10 indexes

tests/                  <- Vitest (mirrors lib/ and actions/)
```

---

## Environment Variables

| Variable | Required | Description |
|---|---|---|
| `AZURE_TENANT_ID` | Yes | Entra ID tenant GUID |
| `AZURE_CLIENT_ID` | Yes | App registration client ID |
| `AZURE_CLIENT_SECRET` | Yes | App registration secret |
| `NEXT_PUBLIC_SUPABASE_URL` | Yes | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Yes | Supabase anon key (safe for browser) |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes | Supabase service role key (server-only) |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | Yes | Clerk publishable key |
| `CLERK_SECRET_KEY` | Yes | Clerk secret key |
| `ANTHROPIC_API_KEY` | Yes | Anthropic API key |
| `CRON_SECRET` | Yes | Bearer token for Vercel Cron endpoint |
| `SLACK_BOT_TOKEN` | Yes | Slack bot token (`xoxb-...`) |
| `SLACK_SIGNING_SECRET` | Yes | Slack app signing secret |
| `SLACK_APPROVAL_CHANNEL_ID` | Yes | Channel ID for approval notifications |
| `NEXT_PUBLIC_APP_URL` | Yes | Public URL (e.g. `https://iam-sentinel.vercel.app`) |

---

## Local Development

```bash
# Install dependencies
pnpm install

# Copy and fill in secrets
cp .env.example .env.local

# Run dev server
pnpm dev

# Type check
pnpm typecheck

# Run tests
pnpm test

# Run tests with coverage
pnpm test:coverage
```

### Required Entra ID app permissions (app-only)
- `User.ReadWrite.All`
- `Group.ReadWrite.All`
- `Directory.Read.All`
- `AuditLog.Read.All`
- `Organization.Read.All`

---

## Phases completed

- Phase 0 — Project scaffold, Supabase schema, RLS policies
- Phase 1 — Microsoft Graph API layer (users, groups, licences, sessions, footprint)
- Phase 2 — JML core engine (Joiner, Mover, Leaver Server Actions)
- Phase 3 — AI pre-flight risk assessment + approval gate
- Phase 4 — Natural language interface (NL parser + confirmation action)
- Phase 5 — ISO 27001 audit evidence system
- Phase 6 — Drift detection worker + Vercel Cron
- Phase 7 — Dashboard UI (sidebar, operations, approvals, drift, audit)
- Phase 8 — Slack notifications + production deploy
