# IAM Sentinel — Session Handoff

_Last updated: 2026-05-22 (Session 3). Read this first thing in any new chat._

---

## 1. What this project is

**IAM Sentinel** — AI-powered Identity Lifecycle Platform for Microsoft Entra ID.
Portfolio project for an Australian Cloud Identity & Security Engineer role search.
Owner: **Esteban Espinosa** (MG-Teban) — IAM specialist, Perth WA, AU.

**Not related to the IAO Automator project** (Esteban's separate SaaS product — leave that alone).

**Four AI features:**
1. Pre-flight Risk Assessment — Claude scores leaver operations 1–10; ≥7 blocks until approved
2. Natural Language Interface — describe events in plain text → structured Action Plan → execute
3. ISO 27001 Audit Evidence Packages — SHA-256 signed, append-only
4. Drift Detection — nightly Vercel Cron compares Entra baselines vs live Graph state

---

## 2. Build status — ALL 8 PHASES COMPLETE ✅

| Phase | Feature | Status |
|-------|---------|--------|
| 0 | Project scaffold, CLAUDE.md, rules, tooling | ✅ Done |
| 1 | Foundation: types, Graph layer, Supabase, Clerk | ✅ Done |
| 1b | Auth pages + placeholder dashboard | ✅ Done |
| 2 | JML Core Engine: Joiner, Mover, Leaver | ✅ Done |
| 3 | AI Pre-flight Risk Assessment + approval gate | ✅ Done |
| 4 | Natural Language Interface | ✅ Done |
| 5 | ISO 27001 Audit Evidence System | ✅ Done |
| 6 | Drift Detection Worker + Vercel Cron | ✅ Done |
| 7 | Dashboard UI (sidebar, all pages, NL panel) | ✅ Done |
| 8 | Slack notifications + webhook + Vercel deploy | ✅ Done |

**Production URL: `https://iam-sentinel.vercel.app`** ← live and deployed

---

## 3. Production environment

| Item | Value |
|------|-------|
| URL | `https://iam-sentinel.vercel.app` |
| Hosting | Vercel Hobby plan |
| Auth | Clerk (Google sign-in confirmed working) |
| Database | Supabase `ap-southeast-2` (Sydney) |
| Cron | Daily `0 0 * * *` (Hobby plan limit — hourly is blocked) |
| Cron endpoint | `GET /api/cron/drift-check` + `Authorization: Bearer <CRON_SECRET>` |
| Cron confirmed | Returns `{"ok":true,"summary":{"baselines":X,"drifted":Y,...}}` ✅ |

---

## 4. Tech Stack (FIXED — do not change)

| Layer | Choice |
|-------|--------|
| Framework | Next.js 16 App Router + TypeScript strict |
| Styling | Tailwind CSS v4 + shadcn/ui |
| Auth | Clerk (`@clerk/nextjs`) |
| Database | Supabase Postgres `ap-southeast-2` |
| AI | `@anthropic-ai/sdk` — model **`claude-sonnet-4-6`** |
| Graph API | `@azure/msal-node` + `@microsoft/microsoft-graph-client` |
| Hosting | Vercel |
| Package manager | pnpm |
| Testing | Vitest |
| Monitoring | Sentry + PostHog |
| Validation | Zod v4 |
| Slack | `@slack/web-api` |

---

## 5. Environment variables — status as of last deploy

```
# Clerk
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY   ✅
CLERK_SECRET_KEY                    ✅

# Supabase
NEXT_PUBLIC_SUPABASE_URL            ✅
NEXT_PUBLIC_SUPABASE_ANON_KEY       ✅
SUPABASE_SERVICE_ROLE_KEY           ✅
SUPABASE_JWT_SECRET                 ✅

# Microsoft Entra / Graph (code reads AZURE_* names — lib/graph/client.ts)
AZURE_TENANT_ID                     ✅
AZURE_CLIENT_ID                     ✅
AZURE_CLIENT_SECRET                 ✅

# Anthropic
ANTHROPIC_API_KEY                   ✅

# Slack
SLACK_BOT_TOKEN                     ✅
SLACK_SIGNING_SECRET                ✅
SLACK_APPROVAL_CHANNEL_ID           ✅

# Security
CRON_SECRET   575afe24303df27b427a25a6917361456f33a8f3f037dae4273f4ce9e416fd7d  ✅
NEXT_PUBLIC_APP_URL   https://iam-sentinel.vercel.app  ✅
```

---

## 6. Configuration steps — status

| Step | Status |
|------|--------|
| Clerk JWT Template (Supabase integration) | ✅ Configured |
| Slack Interactivity URL | ✅ Configured |
| Slack Approve/Deny buttons working via webhook | ✅ Confirmed working |

**Clerk JWT Template details (already done):**
- Template name: `supabase`
- Claims: `{ "role": "authenticated", "aud": "authenticated" }` — `sub` is set automatically by Clerk
- Signed with Supabase JWT Secret

---

## 7. Demo data (seeded in Session 3)

### Entra tenant
- **Domain:** `tebanazuausoutlook.onmicrosoft.com`
- **50 demo users** seeded via `scripts/seed-demo-users.mjs`
- **12 security groups:** All Staff, Engineering Team, Sales Team, Finance Team, HR Team,
  Customer Success Team, Product Team, IT Admin, Leadership Team, Contractors Group,
  Data Science Team, DevOps Team
- **All users temp password:** `IAMSentinel2024!` (force change on next sign-in)

### Key demo persona
- **Carol Westbrook** — VP of Engineering, 6 groups, 8 direct reports → triggers HIGH RISK score (8/10) when offboarded
- **Lucas Andersen** — Senior Software Engineer → good target for drift detection test
- **Alex Turner** — successfully created via Joiner NL panel ✅

### Operations confirmed working in prod (Session 3)
- ✅ Joiner: Alex Turner created via NL panel
- ✅ Leaver: Carol Westbrook blocked (score 8/10), Slack message sent, Approve button worked
- ✅ Operations table showing records
- ✅ Audit Evidence page with export
- ✅ Approvals page (empty = correct when no pending)
- ⏳ Drift Detection: **NOT YET TESTED** — baselines not captured yet

---

## 8. Pending task — DRIFT DETECTION (last thing to test)

### Step 1 — Capture baselines (NOT YET RUN)
```bash
cd "C:\Users\esteb\OneDrive\Documentos\Claude Projects\iam-sentinel"
node scripts/capture-baselines.mjs
```
Expected output: ~51 users captured, 12 groups each, stored in `drift_baselines` table.

### Step 2 — Make a manual change in Entra
1. Go to https://entra.microsoft.com
2. Users → find **Lucas Andersen**
3. Groups → Add to **Finance Team** (he's not in it currently)
   OR change his job title from "Senior Software Engineer" to something else

### Step 3 — Trigger drift cron
```bash
curl -X GET "https://iam-sentinel.vercel.app/api/cron/drift-check" \
     -H "Authorization: Bearer 575afe24303df27b427a25a6917361456f33a8f3f037dae4273f4ce9e416fd7d"
```
Expected: `{"ok":true,"summary":{"baselines":51,"drifted":1,"alertsCreated":1,"errors":[]}}`

### Step 4 — Verify alert
- Go to `/dashboard/drift`
- Should show Lucas Andersen with field-level diff (groupIds changed)
- A Slack message should also appear in the approvals channel

---

## 9. Files added/modified in Session 3

### New files
| File | Purpose |
|------|---------|
| `scripts/seed-demo-users.mjs` | Seeds 50 realistic users + 12 groups in Entra |
| `scripts/capture-baselines.mjs` | Captures drift baselines for all Entra users into Supabase |
| `actions/execute.ts` | Server Actions for NL panel: `searchEntraUsers`, `getTenantDomain` |

### Modified files
| File | Change |
|------|--------|
| `lib/graph/users.ts` | Added `searchUsers()` function; added `mailNickname` to `createUser` payload type |
| `actions/joiner.ts` | Added `mailNickname` computation and pass-through to `createUser` |
| `actions/operations.ts` | Fixed `risk_score` (FK join), fixed `requested_by_clerk_id` → `actor_clerk_id` |
| `components/dashboard/nl-input-panel.tsx` | Full rewrite: 3-step dialog (Plan → Form → Result), JoinerForm, LeaverForm, MoverForm, UserSearch |
| `app/api/webhooks/slack/route.ts` | Rewrote dispatch to bypass Clerk auth — uses `getServiceClient()` directly |

---

## 10. Key architecture rules (never break these)

1. Server Components by default; `'use client'` only for interactivity
2. All mutations via Server Actions; no client-side POST
3. All inputs validated with Zod `.safeParse()` before action body runs
4. All functions return `Result<T, E>` — never `throw` outside tests
5. All Graph API calls go through `lib/graph/*` only
6. Graph calls always use `withRetry()` from `lib/graph/retry.ts`
7. Claude calls: 30s timeout + Zod-validated structured output + fallback
8. Supabase queries use generated types from `lib/supabase/types.ts`
9. RLS is the security boundary — never rely on app-level filtering alone
10. `audit_evidence` is append-only — no UPDATE or DELETE ever

**DO NOT introduce:** `src/` prefix, Pages Router, Axios, Redux/Zustand,
Material UI / Chakra / @base-ui/react, mock data in production paths, raw `throw` outside tests.

---

## 11. Known gotchas (hard-won lessons)

| Problem | Fix |
|---------|-----|
| shadcn base-nova generates `@base-ui/react` imports | Rewrite badge.tsx, separator.tsx, dialog.tsx as native React |
| `app/(dashboard)/` is a route group — `/dashboard` 404s | Rename to `app/dashboard/` (no parentheses) |
| Zod `.default()` doesn't make TS input optional | Use explicit partial `{ limit?: number }` on function signature |
| JSX attribute `&#10;` breaks TypeScript | Use template literal with `\n` |
| PowerShell `curl` is `Invoke-WebRequest` | Use Bash `curl` for HTTP testing |
| Vercel Hobby cron max = once/day | Use `0 0 * * *` not `0 * * * *` |
| `pnpm add -g vercel` fails (esbuild blocked) | Use `npm install -g vercel` or `npx vercel --prod` |
| Graph API `createUser` fails — mailNickname required | Always pass `mailNickname` (derived from UPN before `@`) |
| `risk_score` column doesn't exist on `jml_operations` | It lives in `risk_assessments` — use FK join: `risk_assessments(risk_score)` |
| `requested_by_clerk_id` doesn't exist on `jml_operations` | Correct column name is `actor_clerk_id` |
| Slack webhook "Not authenticated" on Approve/Deny | `auth()` (Clerk) returns null in webhook context — use `getServiceClient()` directly |
| Drift cron returns `baselines: 0` | Run `node scripts/capture-baselines.mjs` first |
| Clerk JWT Template `sub` claim reserved | Clerk sets `sub` automatically — omit it from template claims |

---

## 12. Full file tree (current state)

```
iam-sentinel/
├── .claude/
│   ├── rules/
│   │   ├── 01-architecture.md
│   │   ├── 02-server-actions.md
│   │   ├── 03-graph-api.md
│   │   ├── 04-ai-integration.md
│   │   └── 05-security.md
│   └── settings.json
├── actions/
│   ├── approvals.ts        ← approveRequest, denyRequest, getPendingApprovals
│   ├── audit.ts            ← getEvidenceForOperation, listAuditEvidence
│   ├── drift.ts            ← captureUserBaseline, acknowledge/resolveDriftAlert, listOpenDriftAlerts
│   ├── execute.ts          ← searchEntraUsers, getTenantDomain (for NL panel)
│   ├── joiner.ts           ← runJoiner
│   ├── leaver.ts           ← runLeaver (fires Slack on block)
│   ├── mover.ts            ← runMover
│   ├── nl-parse.ts         ← parseNaturalLanguageInput
│   └── operations.ts       ← listJmlOperations, getDashboardStats
├── app/
│   ├── (auth)/
│   │   ├── sign-in/[[...sign-in]]/page.tsx
│   │   └── sign-up/[[...sign-up]]/page.tsx
│   ├── dashboard/          ← REAL directory (NOT a route group)
│   │   ├── layout.tsx      ← sidebar nav + Clerk UserButton
│   │   ├── page.tsx        ← stat cards + NL input panel
│   │   ├── operations/page.tsx
│   │   ├── approvals/page.tsx
│   │   ├── drift/page.tsx
│   │   └── audit/page.tsx
│   ├── api/
│   │   ├── cron/drift-check/route.ts
│   │   └── webhooks/slack/route.ts   ← HMAC-SHA256, uses getServiceClient() directly
│   ├── globals.css
│   ├── layout.tsx
│   └── page.tsx            ← redirect('/dashboard')
├── components/
│   ├── ui/
│   │   ├── badge.tsx       ← native React (no @base-ui), warning+success variants
│   │   ├── button.tsx
│   │   ├── card.tsx
│   │   ├── dialog.tsx      ← native React portal (no Radix)
│   │   ├── separator.tsx
│   │   ├── table.tsx
│   │   └── textarea.tsx
│   ├── layout/
│   │   └── sidebar-nav.tsx
│   ├── dashboard/
│   │   ├── stat-cards.tsx
│   │   └── nl-input-panel.tsx  ← 3-step dialog: Plan → Form → Result
│   └── operations/
│       └── operations-table.tsx
├── lib/
│   ├── ai/
│   │   ├── nl-parser.ts
│   │   ├── risk-assessment.ts
│   │   └── schemas.ts
│   ├── audit/
│   │   ├── evidence-builder.ts
│   │   └── hash.ts
│   ├── drift/
│   │   └── detector.ts
│   ├── graph/
│   │   ├── client.ts
│   │   ├── footprint.ts
│   │   ├── groups.ts
│   │   ├── licences.ts
│   │   ├── retry.ts
│   │   ├── sessions.ts
│   │   └── users.ts        ← includes searchUsers() and updated createUser()
│   ├── slack/
│   │   └── notifications.ts
│   ├── supabase/
│   │   ├── client.ts
│   │   ├── server.ts
│   │   └── types.ts
│   ├── types/
│   │   ├── graph.ts
│   │   ├── jml.ts
│   │   └── result.ts
│   └── utils.ts
├── middleware.ts
├── scripts/
│   ├── seed-demo-users.mjs     ← seeds 50 users + 12 groups in Entra
│   └── capture-baselines.mjs  ← captures drift_baselines in Supabase
├── supabase/migrations/
│   └── 0001_initial.sql
├── tests/
├── vercel.json                 ← cron: "0 0 * * *"
├── README.md
├── CLAUDE.md
├── IAM_SENTINEL_HANDOFF.md    ← this file
└── .env.local                  ← all secrets (never commit)
```

---

## 13. Commands reference

```bash
pnpm dev            # local dev server (localhost:3000)
pnpm build          # production build
pnpm typecheck      # TypeScript strict check (0 errors required)
pnpm lint           # ESLint
pnpm test           # Vitest run once
pnpm test:watch     # Vitest watch mode
pnpm test:coverage  # Vitest with v8 coverage
pnpm db:types       # regenerate lib/supabase/types.ts after schema changes

# Seed demo data (run once, after initial setup)
node scripts/seed-demo-users.mjs

# Capture drift baselines (run before testing drift detection)
node scripts/capture-baselines.mjs

# Trigger drift cron manually
curl -X GET "https://iam-sentinel.vercel.app/api/cron/drift-check" \
     -H "Authorization: Bearer 575afe24303df27b427a25a6917361456f33a8f3f037dae4273f4ce9e416fd7d"

# Deploy to production
npx vercel --prod
```

---

## 14. Esteban's collaboration preferences

- **Direct, no fluff** — skip pleasantries, get to the point
- **Phase gates** — stop after each logical batch of files and wait for "proceed"
- **Show before execute** — list files to create/modify before doing it
- **No unsolicited rewrites** — don't touch files outside the current task
- **No extra dependencies** — ask before adding any new package
- **Typecheck + test before every commit** — zero errors at commit time
- **Language** — Esteban writes in Spanish, code and commits in English
- **NEVER add `Co-Authored-By:` to commit messages** — Esteban is the only author

---

*This file is safe to commit. It contains no secrets.*
