// External ID tenant for the externals (S-2, S-11): sign-in with e-mail and one-time code at
// https://squershare.ciamlogin.com. Creates a new Entra tenant linked to this subscription for billing.
// Creating a tenant needs the owner's yes (AGENTS.md). The name cannot be changed later.
// Branding (logo, background) and app registrations are not Azure resources; they are set inside
// the new tenant afterwards (docs/02-BETRIEB.md §2, steps 3 and 4).

targetScope = 'resourceGroup'

@description('Initial domain prefix: <name>.onmicrosoft.com and <name>.ciamlogin.com')
param tenantName string = 'squershare'

@description('Display name of the tenant, shown in the Entra admin center')
param displayName string = 'SQUER Share'

@description('Country of the organization; determines the data location together with location')
param countryCode string = 'AT'

@description('Data location of the tenant')
param location string = 'Europe'

resource externalId 'Microsoft.AzureActiveDirectory/ciamDirectories@2023-05-17-preview' = {
  name: '${tenantName}.onmicrosoft.com'
  location: location
  tags: { product: 'squer-share', managedBy: 'bicep' }
  sku: { name: 'Base', tier: 'A0' }
  properties: {
    createTenantProperties: {
      displayName: displayName
      countryCode: countryCode
    }
  }
}

output tenantId string = externalId.properties.tenantId
output domainName string = externalId.properties.domainName
output wellKnown string = 'https://${tenantName}.ciamlogin.com/${externalId.properties.tenantId}/v2.0/.well-known/openid-configuration'
