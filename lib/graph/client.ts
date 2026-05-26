/**
 * Microsoft Graph API client factory.
 *
 * Uses MSAL ConfidentialClientApplication with client credentials flow (app-only).
 * MSAL handles token caching internally — tokens are reused until near-expiry.
 *
 * Usage:
 *   const client = getGraphClient()
 *   const user = await client.api('/users/me').get()
 */

import { ConfidentialClientApplication } from '@azure/msal-node'
import { Client } from '@microsoft/microsoft-graph-client'

function requireEnv(key: string): string {
  const value = process.env[key]
  if (!value) throw new Error(`Missing required environment variable: ${key}`)
  return value
}

// Module-level singleton — one MSAL app per server instance.
// Safe for Next.js App Router server components and Server Actions.
let msalApp: ConfidentialClientApplication | null = null

function getMsalApp(): ConfidentialClientApplication {
  if (!msalApp) {
    msalApp = new ConfidentialClientApplication({
      auth: {
        clientId: requireEnv('AZURE_CLIENT_ID'),
        clientSecret: requireEnv('AZURE_CLIENT_SECRET'),
        authority: `https://login.microsoftonline.com/${requireEnv('AZURE_TENANT_ID')}`,
      },
    })
  }
  return msalApp
}

async function acquireToken(): Promise<string> {
  const app = getMsalApp()
  const result = await app.acquireTokenByClientCredential({
    scopes: ['https://graph.microsoft.com/.default'],
  })
  if (!result?.accessToken) {
    throw new Error('MSAL returned no access token')
  }
  return result.accessToken
}

/**
 * Returns an authenticated Microsoft Graph client.
 * Call this at the top of every graph/* module function.
 */
export function getGraphClient(): Client {
  return Client.init({
    authProvider: async (done) => {
      try {
        const token = await acquireToken()
        done(null, token)
      } catch (error) {
        done(error as Error, null)
      }
    },
  })
}
