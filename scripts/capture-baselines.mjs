#!/usr/bin/env node
/**
 * scripts/capture-baselines.mjs
 *
 * Captures drift baselines for all users in the tenant.
 * Run after seeding demo users and BEFORE making any changes in Entra.
 *
 * Usage:  node scripts/capture-baselines.mjs
 *
 * What it does:
 *   1. Lists all users in the Entra tenant
 *   2. For each user fetches: account status, attributes, group memberships, licences
 *   3. Stores the snapshot in Supabase drift_baselines table
 *
 * After running this, change something in Entra (add a group, change a title, etc.)
 * then trigger the cron to see drift alerts.
 */

import { readFileSync } from 'fs'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))

// ── Env ──────────────────────────────────────────────────────────────────────
function loadEnv() {
  const raw = readFileSync(resolve(__dirname, '..', '.env.local'), 'utf-8')
  const env = {}
  for (const line of raw.split('\n')) {
    const t = line.trim()
    if (!t || t.startsWith('#')) continue
    const i = t.indexOf('=')
    if (i < 0) continue
    env[t.slice(0, i).trim()] = t.slice(i + 1).trim().replace(/^["']|["']$/g, '')
  }
  return env
}

const env = loadEnv()
const { AZURE_TENANT_ID, AZURE_CLIENT_ID, AZURE_CLIENT_SECRET, NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = env

if (!AZURE_TENANT_ID || !AZURE_CLIENT_ID || !AZURE_CLIENT_SECRET) {
  console.error('❌  Missing AZURE_* vars in .env.local')
  process.exit(1)
}
if (!NEXT_PUBLIC_SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('❌  Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local')
  process.exit(1)
}

// ── Graph auth ───────────────────────────────────────────────────────────────
async function getToken() {
  const res = await fetch(
    `https://login.microsoftonline.com/${AZURE_TENANT_ID}/oauth2/v2.0/token`,
    {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: AZURE_CLIENT_ID,
        client_secret: AZURE_CLIENT_SECRET,
        scope: 'https://graph.microsoft.com/.default',
      }),
    },
  )
  if (!res.ok) throw new Error(`Token: ${await res.text()}`)
  return (await res.json()).access_token
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function gq(token, path, retries = 3) {
  for (let i = 0; i <= retries; i++) {
    const res = await fetch(`https://graph.microsoft.com/v1.0${path}`, {
      headers: { Authorization: `Bearer ${token}`, ConsistencyLevel: 'eventual' },
    })
    if (res.status === 429) {
      const wait = Number(res.headers.get('Retry-After') ?? 10) * 1000
      await sleep(wait)
      continue
    }
    if (!res.ok) {
      const err = await res.json().catch(() => ({}))
      throw new Error(`GET ${path} → ${res.status}: ${err?.error?.message ?? ''}`)
    }
    return res.json()
  }
}

// ── Supabase helper ───────────────────────────────────────────────────────────
async function supabaseInsert(table, rows) {
  const res = await fetch(`${NEXT_PUBLIC_SUPABASE_URL}/rest/v1/${table}`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json',
      Prefer: 'return=minimal',
    },
    body: JSON.stringify(rows),
  })
  if (!res.ok) {
    const text = await res.text()
    throw new Error(`Supabase insert ${table}: ${res.status} ${text}`)
  }
}

// Deactivate all existing baselines before recapturing
async function deactivateOldBaselines() {
  const res = await fetch(
    `${NEXT_PUBLIC_SUPABASE_URL}/rest/v1/drift_baselines?is_active=eq.true`,
    {
      method: 'PATCH',
      headers: {
        apikey: SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
      },
      body: JSON.stringify({ is_active: false }),
    },
  )
  if (!res.ok) {
    const text = await res.text()
    throw new Error(`Deactivate baselines: ${res.status} ${text}`)
  }
}

// ── Main ─────────────────────────────────────────────────────────────────────
async function main() {
  console.log('╔══════════════════════════════════════════════════╗')
  console.log('║     IAM Sentinel — Baseline Capture Script      ║')
  console.log('╚══════════════════════════════════════════════════╝\n')

  process.stdout.write('🔐  Getting Graph token... ')
  const token = await getToken()
  console.log('done')

  // List all users (paginate through all pages)
  process.stdout.write('📋  Fetching all users from Entra... ')
  const users = []
  let nextLink = '/users?$select=id,displayName,userPrincipalName,jobTitle,department,accountEnabled,assignedLicenses&$top=100'
  while (nextLink) {
    const page = await gq(token, nextLink)
    users.push(...(page.value ?? []))
    nextLink = page['@odata.nextLink']
      ? page['@odata.nextLink'].replace('https://graph.microsoft.com/v1.0', '')
      : null
    await sleep(200)
  }
  console.log(`${users.length} users found`)

  // Deactivate old baselines
  process.stdout.write('🗑️   Deactivating old baselines... ')
  await deactivateOldBaselines()
  console.log('done')

  // Capture baseline for each user
  console.log('\n📸  Capturing baselines...')
  let captured = 0
  let failed = 0

  for (const user of users) {
    process.stdout.write(`    ${user.displayName ?? user.userPrincipalName}... `)

    try {
      // Fetch group memberships
      const groupsRes = await gq(token, `/users/${user.id}/memberOf?$select=id,displayName&$top=100`)
      const groupIds = (groupsRes.value ?? []).map((g) => g.id)

      // Build expected state (matches the format in lib/drift/detector.ts)
      const expectedState = {
        accountEnabled: user.accountEnabled ?? true,
        displayName: user.displayName ?? '',
        jobTitle: user.jobTitle ?? null,
        department: user.department ?? null,
        groupIds,
        licenceSkuIds: (user.assignedLicenses ?? []).map((l) => l.skuId),
      }

      await supabaseInsert('drift_baselines', {
        resource_type: 'user',
        resource_entra_id: user.id,
        resource_display_name: user.displayName ?? user.userPrincipalName,
        expected_state: expectedState,
        captured_by_clerk_id: 'script:capture-baselines',
        is_active: true,
      })

      console.log(`✅ (${groupIds.length} groups)`)
      captured++
    } catch (e) {
      console.log(`❌ ${e.message}`)
      failed++
    }

    await sleep(150)
  }

  console.log('\n' + '═'.repeat(52))
  console.log('✅  BASELINE CAPTURE COMPLETE')
  console.log('═'.repeat(52))
  console.log(`\n  Captured : ${captured}`)
  console.log(`  Failed   : ${failed}`)
  console.log(`  Total    : ${users.length}`)

  console.log('\n  ─── Next steps ─────────────────────────────────')
  console.log('\n  1. Go to Entra and change something for any user:')
  console.log('     e.g. Add Lucas Andersen to Finance Team')
  console.log('          or change Priya Sharma\'s job title')
  console.log('          or re-enable a disabled account')
  console.log('\n  2. Trigger the drift cron:')
  console.log('     curl -X GET "https://iam-sentinel.vercel.app/api/cron/drift-check" \\')
  console.log('          -H "Authorization: Bearer 575afe24303df27b427a25a6917361456f33a8f3f037dae4273f4ce9e416fd7d"')
  console.log('\n  3. Check /dashboard/drift for alerts\n')
}

main().catch((e) => {
  console.error('\n💥  Fatal:', e.message)
  process.exit(1)
})
