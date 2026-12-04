using './main.bicep'

// Values for production. Client IDs are not secret; the secrets live only in Key Vault.
// Empty IDs are filled once the app registrations exist (docs/02-BETRIEB.md §2).
param internalTenantId = 'db875e60-f00f-4cf6-a89a-482b619b6d41'
param internalAuthAppId = ''
param externalIdAppId = ''
param mcpAppId = ''
param customDomain = ''
param budgetAmount = 20
param budgetContactEmail = 'johannes.sieder@squer.io'
param budgetStartDate = '2027-01-01'
