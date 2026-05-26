# Anthropic Claude API Rules

## Model
- Use `claude-sonnet-4-6` for ALL AI features (risk assessment + NL parser)
- Import from `@anthropic-ai/sdk`

## Required call shape
Every Claude API call must include:
1. `timeout: 30_000` (30 seconds)
2. Structured output via `tool_use` with a Zod-validated response schema
3. A fallback behaviour if the call fails or times out (log to Sentry, return safe default)

## Risk Assessment (`lib/ai/risk-assessment.ts`)
- Score range: 1–10 (integer, never fractional)
- Score ≥ 7 → blocks leaver execution, creates `approval_request` record
- Fallback on failure: score = 5, log warning to Sentry, allow execution to proceed
- Input: Entra footprint snapshot (groups owned, direct reports, licences, active sessions, recent sign-in activity)
- Output schema validated with Zod before persisting

## NL Parser (`lib/ai/nl-parser.ts`)
- Always return a structured `ActionPlan` for user confirmation before any execution
- Never execute directly from NL input — the confirmation step is mandatory
- If parse fails or confidence is low, return `err()` and prompt user to use the structured form

## Prompt hygiene
- System prompts are defined as constants in the same file as the function that uses them
- Never interpolate raw user input directly into system prompts
- Include IAM domain context in every system prompt (what JML means, what the operation does)
