# IAM Sentinel — CLAUDE.md

## Project Overview
IAM Sentinel is an AI-powered Identity Lifecycle Platform built to demonstrate
production-grade IAM engineering. It wraps Microsoft Entra ID JML (Joiner-Mover-Leaver)
operations with four AI features: Pre-flight Risk Assessment, Natural Language Interface,
ISO 27001 Audit Evidence Packages, and Drift Detection.

**Single-tenant: one Entra tenant, multiple IAM admin users (Clerk auth).**

## Directory Layout
Root-level App Router — NO `src/` prefix.

```
app/            ← Next.js App Router pages and API routes
components/     ← React components (ui/, layout/, operations/, etc.)
lib/            ← Pure logic: graph/, ai/, audit/, drift/, supabase/, types/
actions/        ← Server Actions (joiner.ts, mover.ts, leaver.ts, approvals.ts, audit.ts)
tests/          ← Vitest tests (mirrors lib/ and actions/)
supabase/       ← Migrations
```

## Commands
- `pnpm dev`            — start dev server
- `pnpm build`          — production build
- `pnpm typecheck`      — TypeScript strict check (zero errors allowed)
- `pnpm lint`           — ESLint
- `pnpm test`           — Vitest (run once)
- `pnpm test:watch`     — Vitest watch mode
- `pnpm test:coverage`  — Vitest with v8 coverage
- `pnpm db:types`       — regenerate Supabase types after any schema change

## Tech Stack (FIXED — do not substitute)
- Next.js 16 App Router + TypeScript strict
- Tailwind CSS v4 + shadcn/ui
- Clerk (authentication — `@clerk/nextjs`)
- Supabase Postgres (Sydney ap-southeast-2, `@supabase/ssr` + `@supabase/supabase-js`)
- Anthropic `claude-sonnet-4-6` (AI features — `@anthropic-ai/sdk`)
- `@azure/msal-node` + `@microsoft/microsoft-graph-client` (Graph API)
- Vercel (hosting + cron jobs)
- pnpm (package manager)
- Vitest (tests)
- Sentry (`@sentry/nextjs`) + PostHog (`posthog-js`)
- `zod` v4 for all validation
- `@slack/web-api` for approval notifications

## Architecture Rules (see .claude/rules/ for detail)
1. Server Components by default; `'use client'` only for interactivity
2. All mutations via Server Actions; never client-side fetch for writes
3. All inputs validated with Zod before any Server Action body executes
4. All functions return `Result<T, E>` — never throw outside test files
5. All Graph API calls go through `lib/graph/*` — never import Graph client elsewhere
6. Graph calls always include retry-on-throttle (HTTP 429) via `lib/graph/retry.ts`
7. Claude API calls always include: 30s timeout, structured Zod output schema, fallback
8. Supabase queries use generated types from `lib/supabase/types.ts`
9. RLS is the security boundary — never rely on app-level filtering alone
10. `audit_evidence` is append-only — no UPDATE or DELETE ever

## DO NOT INTRODUCE
- `src/` directory (App Router is at root level)
- Pages Router
- Axios (use native fetch or the Graph SDK)
- Redux / Zustand (React state + Server Components)
- Material UI / Chakra UI / @base-ui/react
- Mock data in production code paths (test fixtures go in `tests/fixtures/` only)
- Raw `throw` outside of test files (use Result pattern)
- Secrets in any committed file

## Secrets
All secrets in `.env.local`. Never commit. Never log.
