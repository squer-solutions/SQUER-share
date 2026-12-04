using './main.bicep'

// Values for production. Client IDs are not secret; the secrets live only in Key Vault.
// Empty IDs are filled once the app registrations exist (docs/02-BETRIEB.md §2).
param internalTenantId = 'db875e60-f00f-4cf6-a89a-482b619b6d41'
param internalAuthAppId = '3786ac25-6395-4a12-9917-640e803a656f'
param externalIdAppId = '1e48aba7-2231-4f0f-9968-05bdabf876c7'
param mcpAppId = 'cd824dbc-00bc-42e3-a26b-e7f7c5ad289d'
param externalTenantId = '41b6d819-cc76-4455-8636-b48c1289f59a'
param externalTenantDomain = 'squershare.onmicrosoft.com'
param guestDirectoryAppId = '4efd2566-9dbb-47bd-bf5f-719f6baf776d'
param customDomain = 'share.squer.io'
param budgetAmount = 20
param budgetContactEmail = 'johannes.sieder@squer.io'
param budgetStartDate = '2027-01-01'
