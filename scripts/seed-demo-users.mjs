#!/usr/bin/env node
/**
 * scripts/seed-demo-users.mjs
 *
 * Seeds 50 realistic demo users into the connected Entra ID tenant.
 * Run once:  node scripts/seed-demo-users.mjs
 *
 * Creates:
 *   • 12 security groups (All Staff, Engineering Team, Security Council, etc.)
 *   • 50 employees with realistic names, titles, departments, manager hierarchy
 *   • Group memberships per employee
 *   • Microsoft 365 licence assignment (if seats are available)
 *
 * Demo highlights:
 *   carol.westbrook@ → Senior Eng Manager, 6 groups, 8 direct reports
 *                      → HIGH RISK leaver — triggers AI block + Slack approval
 *
 * All demo users share temp password: IAMSentinel2024!
 */

import { readFileSync } from 'fs'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))

// ── Env loader ───────────────────────────────────────────────────────────────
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
const { AZURE_TENANT_ID: TENANT_ID, AZURE_CLIENT_ID: CLIENT_ID, AZURE_CLIENT_SECRET: CLIENT_SECRET } = env

if (!TENANT_ID || !CLIENT_ID || !CLIENT_SECRET) {
  console.error('❌  Missing AZURE_TENANT_ID, AZURE_CLIENT_ID, or AZURE_CLIENT_SECRET in .env.local')
  process.exit(1)
}

// ── Auth ─────────────────────────────────────────────────────────────────────
async function getToken() {
  const res = await fetch(
    `https://login.microsoftonline.com/${TENANT_ID}/oauth2/v2.0/token`,
    {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: CLIENT_ID,
        client_secret: CLIENT_SECRET,
        scope: 'https://graph.microsoft.com/.default',
      }),
    },
  )
  if (!res.ok) throw new Error(`Token failed: ${await res.text()}`)
  return (await res.json()).access_token
}

// ── Graph helper ─────────────────────────────────────────────────────────────
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function gq(token, method, path, body, retries = 4) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    const res = await fetch(`https://graph.microsoft.com/v1.0${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ConsistencyLevel: 'eventual',
      },
      body: body != null ? JSON.stringify(body) : undefined,
    })
    if (res.status === 429) {
      const wait = Number(res.headers.get('Retry-After') ?? 15) * 1000
      process.stdout.write(`  ⏳ throttled — waiting ${wait / 1000}s\n`)
      await sleep(wait)
      continue
    }
    if (res.status === 204) return null
    const json = await res.json()
    if (!res.ok) throw new Error(`${method} ${path} → ${res.status}: ${json?.error?.message ?? JSON.stringify(json)}`)
    return json
  }
}

// ── Data definitions ─────────────────────────────────────────────────────────

const TEMP_PASSWORD = 'IAMSentinel2024!'

const GROUP_DEFS = [
  ['All Staff',        'All company employees'],
  ['Engineering Team', 'Software Engineering department'],
  ['Sales Team',       'Sales and Business Development'],
  ['Marketing Team',   'Marketing and Communications'],
  ['Finance Team',     'Finance and Accounting'],
  ['HR Team',          'Human Resources'],
  ['IT Team',          'Information Technology'],
  ['Operations Team',  'Operations and Project Management'],
  ['Product Team',     'Product Management and Design'],
  ['Leadership Team',  'Executive and Senior Leadership'],
  ['Remote Workers',   'Employees working remotely'],
  ['Security Council', 'Cross-functional information security committee'],
]

// Columns: given, family, displayOverride|null, title, dept, office, groups[], managerUPNPrefix|null
const USER_DEFS = [
  // ── Leadership (5) ──────────────────────────────────────────────────────
  ['Sarah',    'Mitchell',   null,                'Chief Executive Officer',             'Leadership',  'Sydney Office',    ['All Staff','Leadership Team','Security Council'],                                                       null],
  ['James',    'Chen',       null,                'Chief Technology Officer',            'Leadership',  'Sydney Office',    ['All Staff','Leadership Team','Engineering Team','Security Council'],                                    'sarah.mitchell'],
  ['Maria',    'Rodriguez',  null,                'Chief Financial Officer',             'Leadership',  'Sydney Office',    ['All Staff','Leadership Team','Finance Team'],                                                           'sarah.mitchell'],
  ['David',    'Thompson',   null,                'Chief Marketing Officer',             'Leadership',  'Sydney Office',    ['All Staff','Leadership Team','Marketing Team'],                                                         'sarah.mitchell'],
  ['Emma',     'Watson',     null,                'Chief Human Resources Officer',       'Leadership',  'Sydney Office',    ['All Staff','Leadership Team','HR Team','Security Council'],                                            'sarah.mitchell'],

  // ── Engineering (12) ────────────────────────────────────────────────────
  // Carol = HIGH-RISK leaver demo (6 groups, 8 direct reports)
  ['Carol',    'Westbrook',  null,                'Senior Engineering Manager',          'Engineering', 'Sydney Office',    ['All Staff','Engineering Team','Leadership Team','Operations Team','Remote Workers','Security Council'], 'james.chen'],
  ['Priya',    'Sharma',     null,                'Senior Software Engineer',            'Engineering', 'Sydney Office',    ['All Staff','Engineering Team'],                                                                         'carol.westbrook'],
  ['Lucas',    'Andersen',   null,                'Senior Software Engineer',            'Engineering', 'Melbourne Office', ['All Staff','Engineering Team','Remote Workers'],                                                       'carol.westbrook'],
  ['Sophie',   'Martin',     null,                'Software Engineer',                   'Engineering', 'Sydney Office',    ['All Staff','Engineering Team'],                                                                         'carol.westbrook'],
  ['Kai',      'Nakamura',   null,                'Software Engineer',                   'Engineering', 'Sydney Office',    ['All Staff','Engineering Team'],                                                                         'carol.westbrook'],
  ['Omar',     'Hassan',     null,                'Software Engineer',                   'Engineering', 'Perth Office',     ['All Staff','Engineering Team','Remote Workers'],                                                       'carol.westbrook'],
  ['Isabella', 'Rossi',      null,                'Software Engineer',                   'Engineering', 'Sydney Office',    ['All Staff','Engineering Team'],                                                                         'carol.westbrook'],
  ['Ethan',    'Williams',   null,                'DevOps Engineer',                     'Engineering', 'Sydney Office',    ['All Staff','Engineering Team','IT Team'],                                                              'carol.westbrook'],
  ['Zoe',      'Taylor',     null,                'Security Engineer',                   'Engineering', 'Sydney Office',    ['All Staff','Engineering Team','Security Council'],                                                     'carol.westbrook'],
  ['Marcus',   'Johnson',    null,                'QA Engineer',                         'Engineering', 'Brisbane Office',  ['All Staff','Engineering Team','Remote Workers'],                                                       'carol.westbrook'],
  ['Lily',     'Chang',      null,                'Frontend Engineer',                   'Engineering', 'Sydney Office',    ['All Staff','Engineering Team'],                                                                         'carol.westbrook'],
  ['Ryan',     'OBrien',     "Ryan O'Brien",      'Backend Engineer',                    'Engineering', 'Sydney Office',    ['All Staff','Engineering Team'],                                                                         'carol.westbrook'],

  // ── Sales (8) ───────────────────────────────────────────────────────────
  ['Carlos',   'Mendez',     null,                'Sales Manager',                       'Sales',       'Sydney Office',    ['All Staff','Sales Team','Leadership Team'],                                                             'sarah.mitchell'],
  ['Aisha',    'Okonkwo',    null,                'Senior Account Executive',            'Sales',       'Sydney Office',    ['All Staff','Sales Team'],                                                                               'carlos.mendez'],
  ['Tom',      'Bradley',    null,                'Account Executive',                   'Sales',       'Melbourne Office', ['All Staff','Sales Team','Remote Workers'],                                                             'carlos.mendez'],
  ['Fatima',   'AlRashid',   'Fatima Al-Rashid',  'Account Executive',                   'Sales',       'Sydney Office',    ['All Staff','Sales Team'],                                                                               'carlos.mendez'],
  ['Jake',     'Morrison',   null,                'Business Development Representative', 'Sales',       'Brisbane Office',  ['All Staff','Sales Team','Remote Workers'],                                                             'carlos.mendez'],
  ['Nina',     'Petrov',     null,                'Business Development Representative', 'Sales',       'Sydney Office',    ['All Staff','Sales Team'],                                                                               'carlos.mendez'],
  ['Sam',      'Foster',     null,                'Sales Operations Analyst',            'Sales',       'Sydney Office',    ['All Staff','Sales Team','Operations Team'],                                                             'carlos.mendez'],
  ['Chloe',    'Anderson',   null,                'Account Manager',                     'Sales',       'Perth Office',     ['All Staff','Sales Team','Remote Workers'],                                                             'carlos.mendez'],

  // ── Marketing (6) ───────────────────────────────────────────────────────
  ['Diana',    'Lee',        null,                'Marketing Manager',                   'Marketing',   'Sydney Office',    ['All Staff','Marketing Team','Leadership Team'],                                                         'david.thompson'],
  ['Ben',      'Wright',     null,                'Content Strategist',                  'Marketing',   'Sydney Office',    ['All Staff','Marketing Team'],                                                                           'diana.lee'],
  ['Amara',    'Diallo',     null,                'Social Media Specialist',             'Marketing',   'Remote',           ['All Staff','Marketing Team','Remote Workers'],                                                         'diana.lee'],
  ['Oscar',    'Fernandez',  null,                'Marketing Analyst',                   'Marketing',   'Melbourne Office', ['All Staff','Marketing Team','Remote Workers'],                                                         'diana.lee'],
  ['Rachel',   'Kim',        null,                'Brand Designer',                      'Marketing',   'Sydney Office',    ['All Staff','Marketing Team'],                                                                           'diana.lee'],
  ['Chris',    'Murphy',     null,                'Email Marketing Specialist',           'Marketing',   'Sydney Office',    ['All Staff','Marketing Team'],                                                                           'diana.lee'],

  // ── Finance (5) ─────────────────────────────────────────────────────────
  ['Robert',   'Chen',       null,                'Finance Manager',                     'Finance',     'Sydney Office',    ['All Staff','Finance Team','Leadership Team'],                                                           'maria.rodriguez'],
  ['Hannah',   'Schmidt',    null,                'Senior Financial Analyst',            'Finance',     'Sydney Office',    ['All Staff','Finance Team'],                                                                             'robert.chen'],
  ['Michael',  'Osei',       null,                'Financial Analyst',                   'Finance',     'Sydney Office',    ['All Staff','Finance Team'],                                                                             'robert.chen'],
  ['Laura',    'Gonzalez',   null,                'Accountant',                          'Finance',     'Melbourne Office', ['All Staff','Finance Team','Remote Workers'],                                                           'robert.chen'],
  ['Patrick',  'Sullivan',   null,                'Financial Controller',                'Finance',     'Sydney Office',    ['All Staff','Finance Team','Security Council'],                                                         'robert.chen'],

  // ── HR (4) ──────────────────────────────────────────────────────────────
  ['Jessica',  'Park',       null,                'HR Manager',                          'HR',          'Sydney Office',    ['All Staff','HR Team','Leadership Team'],                                                                'emma.watson'],
  ['Daniel',   'Mbeki',      null,                'HR Business Partner',                 'HR',          'Sydney Office',    ['All Staff','HR Team'],                                                                                  'jessica.park'],
  ['Sophia',   'Andrade',    null,                'Talent Acquisition Specialist',       'HR',          'Sydney Office',    ['All Staff','HR Team'],                                                                                  'jessica.park'],
  ['Liam',     'OConnor',    "Liam O'Connor",     'Learning & Development Specialist',   'HR',          'Perth Office',     ['All Staff','HR Team','Remote Workers'],                                                                'jessica.park'],

  // ── IT (5) ──────────────────────────────────────────────────────────────
  ['Nathan',   'Blake',      null,                'IT Manager',                          'IT',          'Sydney Office',    ['All Staff','IT Team','Security Council','Leadership Team'],                                            'james.chen'],
  ['Yuki',     'Tanaka',     null,                'Systems Administrator',               'IT',          'Sydney Office',    ['All Staff','IT Team','Security Council'],                                                              'nathan.blake'],
  ['Ava',      'Patel',      null,                'Security Analyst',                    'IT',          'Sydney Office',    ['All Staff','IT Team','Security Council'],                                                              'nathan.blake'],
  ['Jerome',   'Washington', null,                'IT Support Specialist',               'IT',          'Sydney Office',    ['All Staff','IT Team'],                                                                                  'nathan.blake'],
  ['MeiLing',  'Zhou',       'Mei-Ling Zhou',     'Network Engineer',                    'IT',          'Sydney Office',    ['All Staff','IT Team','Security Council'],                                                              'nathan.blake'],

  // ── Operations (3) ──────────────────────────────────────────────────────
  ['Victoria', 'Hughes',     null,                'Operations Manager',                  'Operations',  'Sydney Office',    ['All Staff','Operations Team','Leadership Team'],                                                        'sarah.mitchell'],
  ['Andre',    'Rousseau',   'André Rousseau',    'Project Manager',                     'Operations',  'Melbourne Office', ['All Staff','Operations Team','Remote Workers'],                                                        'victoria.hughes'],
  ['Keanu',    'Makoa',      null,                'Business Analyst',                    'Operations',  'Sydney Office',    ['All Staff','Operations Team'],                                                                          'victoria.hughes'],

  // ── Product (2) ─────────────────────────────────────────────────────────
  ['Ingrid',   'Larsson',    null,                'Head of Product',                     'Product',     'Sydney Office',    ['All Staff','Product Team','Leadership Team','Engineering Team'],                                       'james.chen'],
  ['Felix',    'Brauer',     null,                'Product Owner',                       'Product',     'Sydney Office',    ['All Staff','Product Team','Engineering Team'],                                                          'ingrid.larsson'],
]

// Derive UPN prefix from given + family (ASCII, lowercase, alphanumeric + dot)
function upnPrefix(given, family) {
  return `${given}.${family}`.toLowerCase().replace(/[^a-z0-9.]/g, '')
}

// ── Main ─────────────────────────────────────────────────────────────────────
async function main() {
  console.log('╔══════════════════════════════════════════════════╗')
  console.log('║        IAM Sentinel — Demo User Seeder          ║')
  console.log('╚══════════════════════════════════════════════════╝\n')

  // Auth
  process.stdout.write('🔐  Authenticating with Entra ID... ')
  const token = await getToken()
  console.log('done')

  // Tenant domain
  process.stdout.write('🌐  Discovering tenant domain... ')
  const domainsRes = await gq(token, 'GET', '/domains')
  const domain = domainsRes.value.find((d) => d.isDefault)?.id
  if (!domain) throw new Error('Could not find default domain in tenant')
  console.log(domain)

  // Available licences
  process.stdout.write('📋  Checking available licences... ')
  const skuRes = await gq(token, 'GET', '/subscribedSkus')
  const sku = skuRes.value.find(
    (s) => s.capabilityStatus === 'Enabled' && s.consumedUnits < s.prepaidUnits.enabled,
  )
  if (sku) {
    console.log(`${sku.skuPartNumber} (${sku.prepaidUnits.enabled - sku.consumedUnits} seats free)`)
  } else {
    console.log('none available — users will be created without licences')
  }

  // ── Step 1: Groups ──────────────────────────────────────────────────────
  console.log('\n📁  Creating security groups...')
  const groupIds = {}

  // Pre-load existing groups to avoid duplicates
  const existingGroups = await gq(token, 'GET', '/groups?$select=id,displayName&$top=100')
  for (const g of existingGroups.value ?? []) groupIds[g.displayName] = g.id

  for (const [name, description] of GROUP_DEFS) {
    if (groupIds[name]) {
      console.log(`    ⚡ ${name} (exists)`)
      continue
    }
    try {
      const g = await gq(token, 'POST', '/groups', {
        displayName: name,
        description,
        mailEnabled: false,
        mailNickname: name.replace(/\s+/g, '-').toLowerCase(),
        securityEnabled: true,
      })
      groupIds[name] = g.id
      console.log(`    ✅ ${name}`)
    } catch (e) {
      console.error(`    ❌ ${name}: ${e.message}`)
    }
    await sleep(300)
  }

  // ── Step 2: Users ───────────────────────────────────────────────────────
  console.log('\n👤  Creating users...')
  const userIds = {} // upnPrefix → { id, upn }
  let created = 0
  let skipped = 0

  for (const [given, family, displayOverride, title, dept, office] of USER_DEFS) {
    const prefix = upnPrefix(given, family)
    const userUpn = `${prefix}@${domain}`
    const displayName = displayOverride ?? `${given} ${family}`

    // Check if user already exists
    try {
      const existing = await gq(token, 'GET', `/users/${encodeURIComponent(userUpn)}?$select=id`)
      userIds[prefix] = { id: existing.id, upn: userUpn }
      console.log(`    ⚡ ${displayName} (exists)`)
      skipped++
      continue
    } catch {
      // 404 means user doesn't exist — proceed to create
    }

    try {
      const u = await gq(token, 'POST', '/users', {
        displayName,
        givenName: given,
        surname: family,
        userPrincipalName: userUpn,
        mailNickname: prefix.replace(/\./g, ''),
        jobTitle: title,
        department: dept,
        officeLocation: office,
        usageLocation: 'AU',
        accountEnabled: true,
        passwordProfile: {
          password: TEMP_PASSWORD,
          forceChangePasswordNextSignIn: false,
        },
      })
      userIds[prefix] = { id: u.id, upn: userUpn }
      console.log(`    ✅ ${displayName} — ${title}`)
      created++
    } catch (e) {
      console.error(`    ❌ ${displayName}: ${e.message}`)
    }
    await sleep(300)
  }

  // ── Step 3: Group memberships ───────────────────────────────────────────
  console.log('\n🔗  Assigning group memberships...')
  let memberships = 0

  for (const [given, family, , , , , groups] of USER_DEFS) {
    const prefix = upnPrefix(given, family)
    const user = userIds[prefix]
    if (!user) continue

    for (const groupName of groups) {
      const groupId = groupIds[groupName]
      if (!groupId) continue
      try {
        await gq(token, 'POST', `/groups/${groupId}/members/$ref`, {
          '@odata.id': `https://graph.microsoft.com/v1.0/directoryObjects/${user.id}`,
        })
        memberships++
      } catch (e) {
        // "already exist" errors are expected and safe to ignore
        if (!e.message.toLowerCase().includes('already exist')) {
          console.error(`    ❌ ${prefix} → ${groupName}: ${e.message}`)
        }
      }
      await sleep(120)
    }
  }
  console.log(`    ✅ ${memberships} memberships assigned`)

  // ── Step 4: Manager hierarchy ───────────────────────────────────────────
  console.log('\n👔  Setting manager relationships...')
  let managers = 0

  for (const [given, family, , , , , , managerKey] of USER_DEFS) {
    if (!managerKey) continue
    const prefix = upnPrefix(given, family)
    const user = userIds[prefix]
    const manager = userIds[managerKey]
    if (!user || !manager) continue
    try {
      await gq(token, 'PUT', `/users/${user.id}/manager/$ref`, {
        '@odata.id': `https://graph.microsoft.com/v1.0/users/${manager.id}`,
      })
      managers++
    } catch (e) {
      console.error(`    ❌ ${prefix} manager → ${managerKey}: ${e.message}`)
    }
    await sleep(150)
  }
  console.log(`    ✅ ${managers} manager relationships set`)

  // ── Step 5: Licences ────────────────────────────────────────────────────
  if (sku) {
    console.log('\n📜  Assigning Microsoft 365 licences...')
    let licensed = 0
    for (const prefix of Object.keys(userIds)) {
      const user = userIds[prefix]
      try {
        await gq(token, 'POST', `/users/${user.id}/assignLicense`, {
          addLicenses: [{ skuId: sku.skuId }],
          removeLicenses: [],
        })
        licensed++
      } catch {
        // already licensed or no seats — skip
      }
      await sleep(250)
    }
    console.log(`    ✅ ${licensed} licences assigned`)
  }

  // ── Summary ─────────────────────────────────────────────────────────────
  const carolUpn = `carol.westbrook@${domain}`
  const priyaUpn = `priya.sharma@${domain}`

  console.log('\n' + '═'.repeat(58))
  console.log('✅  SEED COMPLETE')
  console.log('═'.repeat(58))
  console.log(`\n  Users created   : ${created}  (${skipped} already existed)`)
  console.log(`  Groups created  : ${Object.keys(groupIds).length}`)
  console.log(`  Memberships     : ${memberships}`)
  console.log(`  Manager links   : ${managers}`)
  console.log(`  Temp password   : ${TEMP_PASSWORD}`)
  console.log(`  Tenant domain   : ${domain}`)

  console.log('\n  ─── Demo scenarios ────────────────────────────────')

  console.log('\n  JOINER — onboard a new hire:')
  console.log('    Dashboard → Overview → type in the NL panel:')
  console.log('    "Onboard Alex Turner as Junior Developer in Engineering"')

  console.log('\n  MOVER — internal transfer:')
  console.log('    "Move Priya Sharma from Engineering to the Product team"')
  console.log(`    (${priyaUpn})`)

  console.log('\n  LEAVER (HIGH RISK) → triggers Slack approval:')
  console.log('    "Offboard Carol Westbrook"')
  console.log(`    (${carolUpn})`)
  console.log('    ↳ 6 group memberships + 8 direct reports')
  console.log('    ↳ AI risk score ≥ 7 → blocked → Slack message sent')

  console.log('\n  DRIFT — detect unauthorised changes:')
  console.log('    1. Run a joiner to capture a baseline')
  console.log('    2. Go to Entra and manually add that user to a group')
  console.log('    3. Trigger cron:')
  console.log('       curl -H "Authorization: Bearer <CRON_SECRET>" \\')
  console.log('            https://iam-sentinel.vercel.app/api/cron/drift-check')
  console.log('    ↳ Drift alert appears in the dashboard')

  console.log()
}

main().catch((e) => {
  console.error('\n💥  Fatal error:', e.message)
  process.exit(1)
})
