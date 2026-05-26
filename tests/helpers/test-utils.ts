/**
 * Shared test utilities.
 */

import { vi } from 'vitest'
import { ok } from '@/lib/types/result'

/** Build a chainable Supabase mock that returns the given result on .single() */
export function makeSupabaseMock(result: { data: unknown; error: unknown }) {
  const chain = {
    insert: vi.fn().mockReturnThis(),
    update: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    single: vi.fn().mockResolvedValue(result),
  }
  return {
    from: vi.fn(() => chain),
    _chain: chain,
  }
}

/** Standard Clerk auth mock — authenticated user */
export const mockClerkAuth = {
  auth: vi.fn().mockResolvedValue({ userId: 'clerk-user-001' }),
  currentUser: vi.fn().mockResolvedValue({
    id: 'clerk-user-001',
    firstName: 'Test',
    lastName: 'Admin',
    fullName: 'Test Admin',
  }),
}

/** Standard Clerk auth mock — unauthenticated */
export const mockClerkUnauth = {
  auth: vi.fn().mockResolvedValue({ userId: null }),
  currentUser: vi.fn().mockResolvedValue(null),
}

/** Wrap Result assertions for cleaner test readability */
export function assertOk<T>(result: { success: boolean; data?: T; error?: unknown }): T {
  if (!result.success) throw new Error(`Expected ok, got err: ${JSON.stringify(result)}`)
  return result.data as T
}

export function assertErr(result: { success: boolean; error?: unknown }) {
  if (result.success) throw new Error(`Expected err, got ok: ${JSON.stringify(result)}`)
  return result.error
}
