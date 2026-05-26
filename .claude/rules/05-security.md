# Security Rules

## Secrets
- ALL secrets in `.env.local` — never committed
- Never `console.log` any env var, token, key, or secret
- `NEXT_PUBLIC_*` variables must contain zero secrets

## Cron endpoint protection
- `/api/cron/drift-check` must validate: `Authorization: Bearer ${CRON_SECRET}`
- Return HTTP 401 immediately on missing or wrong secret — before any logic runs

## Slack webhook protection
- `/api/webhooks/slack` must validate the Slack signing secret on every request
- Reject requests with timestamp older than 5 minutes (replay attack prevention)
- Return HTTP 403 on invalid signature

## Supabase / RLS
- Service role key (`SUPABASE_SERVICE_ROLE_KEY`) only used server-side — never in browser code
- Anon key (`NEXT_PUBLIC_SUPABASE_ANON_KEY`) is safe for browser — but RLS must be correct
- Every table has RLS enabled — if RLS is not set up, the table must not exist yet
- Use `security_invoker = true` on all views

## Graph API
- App-only auth (client credentials flow) — no delegated/user-interactive permissions
- Never store Graph access tokens in the database or logs
- Token is fetched fresh per request via MSAL (MSAL handles caching internally)

## Audit evidence integrity
- `audit_evidence.content_hash` is SHA-256 of the full `evidence_payload` JSON
- Never update or delete rows in `audit_evidence` — Postgres RLS policy enforces this
- Hash verification is available via `lib/audit/hash.ts`
