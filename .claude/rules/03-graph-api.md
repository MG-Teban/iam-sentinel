# Microsoft Graph API Rules

## Client isolation
- ALL Graph calls go through functions in `lib/graph/*`
- Never import `@microsoft/microsoft-graph-client` or `@azure/msal-node` outside `lib/graph/`
- Client factory lives in `lib/graph/client.ts` (MSAL ConfidentialClientApplication, app-only auth)

## Retry policy
- Every public function in `lib/graph/*` wraps its call with `withRetry()` from `lib/graph/retry.ts`
- Retry on: HTTP 429 (respect `Retry-After` header), 503, network errors
- Max 3 retries, exponential backoff (1s, 2s, 4s)
- Never retry: 401, 403, 404, 400 (client errors — fail immediately)

## Types
- Define typed interfaces for all Graph responses in `lib/types/graph.ts`
- Never use `any` for Graph API responses
- Graph SDK returns untyped — always cast through your interface

## Throttling awareness
- Graph throttles at ~10 000 requests / 10 min per tenant
- Drift detection: batch requests, max 10 concurrent calls (use Promise.all with chunk helper)
- Log all 429 responses to Sentry with the Retry-After value

## Required Entra app permissions (app-only)
- User.ReadWrite.All
- Group.ReadWrite.All
- Directory.Read.All
- AuditLog.Read.All
- Organization.Read.All
