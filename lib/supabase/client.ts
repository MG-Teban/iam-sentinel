/**
 * Supabase browser client.
 *
 * Uses the anon key — subject to RLS.
 * Safe to use in Client Components.
 *
 * For authenticated requests, pass the Clerk JWT via the Authorization header
 * (see server.ts getAnonClientWithToken).
 */

'use client'

import { createClient } from '@supabase/supabase-js'

let client: ReturnType<typeof createClient> | null = null

export function getBrowserClient() {
  if (!client) {
    client = createClient(
      process.env['NEXT_PUBLIC_SUPABASE_URL']!,
      process.env['NEXT_PUBLIC_SUPABASE_ANON_KEY']!,
    )
  }
  return client
}
