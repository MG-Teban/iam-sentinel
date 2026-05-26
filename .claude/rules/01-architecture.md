# Architecture Rules

## Directory layout
- App Router at ROOT level: `app/`, `components/`, `lib/`, `actions/`
- NO `src/` prefix — ever
- Path alias: `@/` → project root

## Component model
- Default to React Server Components
- Add `'use client'` only when needed: event handlers, useState, useEffect, browser APIs
- Co-locate client wrappers as sibling `*-client.tsx` files

## Data flow
- Server Actions for ALL mutations (`'use server'` at top of file)
- Never POST from a Client Component — always call a Server Action
- Server Components fetch directly (no useEffect data fetching)

## Error handling
- Use `Result<T, E>` from `lib/types/result.ts` everywhere
- All Server Actions return `Promise<Result<OutputType, AppError>>`
- Log errors to Sentry before returning `err()`
- Never use raw `throw` outside of test files

## Validation
- Define Zod schema BEFORE the function that uses it
- `.safeParse()` at the entry of every Server Action
- Return `err({ code: 'VALIDATION_ERROR', ... })` on failure — never throw
