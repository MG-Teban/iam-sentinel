/**
 * withRetry — wraps any async Graph call with retry logic.
 *
 * Retries on: 429 (throttle), 503 (service unavailable), network errors.
 * Never retries on: 400, 401, 403, 404 (client errors — fail immediately).
 *
 * Backoff: 1s → 2s → 4s (exponential). On 429, respects Retry-After if available.
 */

import type { AppError } from '@/lib/types/jml'
import { err } from '@/lib/types/result'
import type { Result } from '@/lib/types/result'

const RETRYABLE_STATUS_CODES = new Set([429, 503, 502, 504])
const MAX_ATTEMPTS = 3
const BASE_DELAY_MS = 1000

interface GraphLikeError {
  statusCode?: number
  body?: string
  message?: string
}

function isRetryable(error: unknown): boolean {
  const e = error as GraphLikeError
  if (typeof e.statusCode === 'number') {
    return RETRYABLE_STATUS_CODES.has(e.statusCode)
  }
  // Network errors (no statusCode) are retryable
  return true
}

function getRetryAfterMs(error: unknown): number {
  const e = error as GraphLikeError
  if (e.statusCode === 429 && typeof e.body === 'string') {
    try {
      const parsed = JSON.parse(e.body) as { error?: { innerError?: { retryAfterSeconds?: number } } }
      const seconds = parsed.error?.innerError?.retryAfterSeconds
      if (typeof seconds === 'number') return seconds * 1000
    } catch {
      // Body not JSON — fall through to exponential backoff
    }
  }
  return 0
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export async function withRetry<T>(
  fn: () => Promise<T>,
  label = 'graph-call',
): Promise<Result<T, AppError>> {
  let lastError: unknown

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const data = await fn()
      return { success: true, data }
    } catch (error) {
      lastError = error
      const e = error as GraphLikeError

      // Non-retryable client errors — fail immediately
      if (
        typeof e.statusCode === 'number' &&
        !RETRYABLE_STATUS_CODES.has(e.statusCode)
      ) {
        return err({
          code: e.statusCode === 429 ? 'GRAPH_THROTTLED' : 'GRAPH_ERROR',
          message: e.message ?? `Graph API error ${e.statusCode}`,
          detail: e.body,
        })
      }

      if (!isRetryable(error) || attempt === MAX_ATTEMPTS) break

      // Respect Retry-After if present, otherwise exponential backoff
      const retryAfterMs = getRetryAfterMs(error)
      const backoffMs = retryAfterMs > 0
        ? retryAfterMs
        : BASE_DELAY_MS * Math.pow(2, attempt - 1)

      console.warn(
        `[graph/${label}] attempt ${attempt} failed (${e.statusCode ?? 'network'}), retrying in ${backoffMs}ms`,
      )
      await delay(backoffMs)
    }
  }

  const e = lastError as GraphLikeError
  return err({
    code: e.statusCode === 429 ? 'GRAPH_THROTTLED' : 'GRAPH_ERROR',
    message: e.message ?? 'Graph API call failed after retries',
    detail: lastError,
  })
}
