/**
 * Typed interfaces for Microsoft Graph API responses.
 * Never use `any` when consuming Graph API — cast through these.
 */

export interface GraphUser {
  id: string
  displayName: string
  userPrincipalName: string
  givenName: string | null
  surname: string | null
  jobTitle: string | null
  department: string | null
  mail: string | null
  accountEnabled: boolean
  createdDateTime: string
  lastPasswordChangeDateTime: string | null
  assignedLicenses: GraphAssignedLicense[]
  onPremisesSyncEnabled: boolean | null
}

export interface GraphAssignedLicense {
  skuId: string
  disabledPlans: string[]
}

export interface GraphGroup {
  id: string
  displayName: string
  description: string | null
  groupTypes: string[]
  mailEnabled: boolean
  securityEnabled: boolean
}

export interface GraphSignInActivity {
  lastSignInDateTime: string | null
  lastNonInteractiveSignInDateTime: string | null
}

export interface GraphDirectReport {
  id: string
  displayName: string
  userPrincipalName: string
}

/** Used by footprint collector for risk assessment */
export interface EntraFootprint {
  user: GraphUser
  memberGroups: GraphGroup[]
  ownedGroups: GraphGroup[]
  directReports: GraphDirectReport[]
  signInActivity: GraphSignInActivity | null
  assignedLicences: GraphAssignedLicense[]
  activeSessionCount: number
}

/** Graph API paged response wrapper */
export interface GraphPagedResponse<T> {
  value: T[]
  '@odata.nextLink'?: string
}

/** Graph API error response */
export interface GraphErrorResponse {
  error: {
    code: string
    message: string
    innerError?: {
      'request-id': string
      date: string
    }
  }
}
