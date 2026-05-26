/**
 * Test fixtures — Entra ID user objects.
 * Only used in tests/. Never imported from production code.
 */

import type { GraphUser } from '@/lib/types/graph'

export const mockGraphUser: GraphUser = {
  id: 'entra-user-001',
  displayName: 'Sarah Johnson',
  userPrincipalName: 'sarah.johnson@contoso.com',
  givenName: 'Sarah',
  surname: 'Johnson',
  jobTitle: 'Marketing Manager',
  department: 'Marketing',
  mail: 'sarah.johnson@contoso.com',
  accountEnabled: true,
  createdDateTime: '2024-01-15T09:00:00Z',
  lastPasswordChangeDateTime: '2025-01-15T09:00:00Z',
  assignedLicenses: [
    { skuId: 'sku-m365-e3', disabledPlans: [] },
  ],
  onPremisesSyncEnabled: false,
}

export const mockDisabledUser: GraphUser = {
  ...mockGraphUser,
  id: 'entra-user-002',
  accountEnabled: false,
}

export const mockNewUserPayload = {
  displayName: 'Alex Chen',
  userPrincipalName: 'alex.chen@contoso.com',
  firstName: 'Alex',
  lastName: 'Chen',
  jobTitle: 'Software Engineer',
  department: 'Engineering',
  groupIds: ['group-engineers', 'group-all-staff'],
  licenceSkuId: 'sku-m365-e3',
  managerEntraId: 'entra-manager-001',
}
