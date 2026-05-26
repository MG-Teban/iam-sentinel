/**
 * SHA-256 hashing for audit evidence integrity.
 *
 * Uses Node.js built-in `crypto` — no external dependency.
 * The hash is deterministic: same payload JSON always produces the same hash.
 * JSON is serialised with sorted keys and no extra whitespace for consistency.
 */

import { createHash } from 'crypto'

/**
 * Sort object keys recursively so the hash is deterministic
 * regardless of property insertion order.
 */
function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys)
  if (value !== null && typeof value === 'object') {
    return Object.keys(value as Record<string, unknown>)
      .sort()
      .reduce<Record<string, unknown>>((acc, key) => {
        acc[key] = sortKeys((value as Record<string, unknown>)[key])
        return acc
      }, {})
  }
  return value
}

/**
 * Compute a SHA-256 hash of an arbitrary JSON-serialisable payload.
 * Keys are sorted before serialisation to ensure determinism.
 *
 * @returns Lowercase hex digest string (64 chars)
 */
export function hashPayload(payload: Record<string, unknown>): string {
  const canonical = JSON.stringify(sortKeys(payload))
  return createHash('sha256').update(canonical, 'utf8').digest('hex')
}

/**
 * Verify that a stored hash matches the given payload.
 * Use this to confirm an evidence bundle has not been tampered with.
 */
export function verifyPayloadHash(
  payload: Record<string, unknown>,
  storedHash: string,
): boolean {
  return hashPayload(payload) === storedHash
}
