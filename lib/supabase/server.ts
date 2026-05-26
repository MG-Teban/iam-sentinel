/**
 * Supabase server-side client.
 *
 * Uses the SERVICE ROLE key — bypasses RLS.
 * Only use this in Server Actions and API routes, never in components.
 *
 * For RLS-respecting queries (reads on behalf of a user), use the
 * anon client with the user's Clerk JWT passed as the Authorization header.
 */

import { createClient } from '@supabase/supabase-js'

function requireEnv(key: string): string {
  const value = process.env[key]
  if (!value) throw new Error(`Missing required environment variable: ${key}`)
  return value
}

/**
 * Service-role Supabase client.
 * Bypasses RLS — use for trusted server-side writes only.
 */
export function getServiceClient() {
  return createClient(
    requireEnv('NEXT_PUBLIC_SUPABASE_URL'),
    requireEnv('SUPABASE_SERVICE_ROLE_KEY'),
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    },
  )
}

/**
 * Anon Supabase client with a Clerk JWT attached.
 * Respects RLS — use for reads that should be scoped to the authenticated user.
 */
export function getAnonClientWithToken(clerkToken: string) {
  return createClient(
    requireEnv('NEXT_PUBLIC_SUPABASE_URL'),
    requireEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY'),
    {
      global: {
        headers: {
          Authorization: `Bearer ${clerkToken}`,
        },
      },
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    },
  )
}
