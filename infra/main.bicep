// SQUER Share: infrastructure in its own resource group (docs/01-ARCHITEKTUR.md §3).
// Everything is reachable only with managed identities; no account keys, no secrets in this file.
// Deploy only with infra/deploy.sh: what-if first, apply only after the owner's yes (AGENTS.md).

targetScope = 'resourceGroup'

@description('Azure region of the resources')
param location string = resourceGroup().location

@description('Region of the Static Web App (only some regions offer it)')
param swaLocation string = 'westeurope'

@description('Short name that is part of every resource name')
@minLength(3)
@maxLength(12)
param baseName string = 'share'

@description('Entra tenant of SQUER; only its accounts can administer')
param internalTenantId string

@description('Client ID of the internal app registration (SQUER tenant) used for sign-in of employees')
param internalAuthAppId string

@description('Client ID of the app registration in the External ID tenant used for sign-in of guests')
param externalIdAppId string

@description('Client ID of the app registration "SQUER Share MCP" (SQUER tenant) for Claude; empty switches the MCP endpoint off')
param mcpAppId string = ''

@description('External ID tenant of the externals, where guest accounts are created on invitation (S-2)')
param externalTenantId string = ''

@description('Initial domain of the External ID tenant, e.g. squershare.onmicrosoft.com')
param externalTenantDomain string = ''

@description('Client ID of the multi-tenant app registration "SQUER Share Gastkonten" (SQUER tenant) that id-share signs in to; empty means nothing can be shared')
param guestDirectoryAppId string = ''

@description('App role that grants the administration area')
param adminAppRole string = 'Share.Admin'

@description('Custom domain of the portal, e.g. share.squer.io; empty for the default host name')
param customDomain string = ''

@description('Monthly cost budget of the resource group in EUR; 0 declares none')
param budgetAmount int = 20

@description('Contact for budget alerts')
param budgetContactEmail string = ''

@description('First day of the budget, yyyy-MM-01')
param budgetStartDate string = '2027-01-01'

var suffix = uniqueString(resourceGroup().id)
var names = {
  identity: 'id-${baseName}'
  logAnalytics: 'log-${baseName}'
  appInsights: 'appi-${baseName}'
  keyVault: take('kv-${baseName}-${suffix}', 24)
  storage: take('st${baseName}${suffix}', 24)
  plan: 'plan-${baseName}'
  functionApp: 'func-${baseName}-${take(suffix, 8)}'
  staticWebApp: 'swa-${baseName}'
  budget: 'budget-${baseName}'
  deploymentContainer: 'deployment'
  filesContainer: 'artifacts'
}
var tables = ['artifacts', 'grants', 'views', 'invitations', 'tickets']
var secrets = {
  internalAuth: 'aad-client-secret'
  externalIdAuth: 'externalid-client-secret'
}
var tags = { product: 'squer-share', managedBy: 'bicep' }
var roles = {
  storageBlobDataOwner: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', 'b7e6dc6d-f1e8-4753-8033-0f276bb0955b')
  storageTableDataContributor: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '0a9a7e1f-b9d0-4cc4-a60d-0319b160aaa3')
  keyVaultSecretsUser: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '4633458b-17de-408a-b874-0445c86b69e6')
  monitoringMetricsPublisher: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '3913510d-42f4-4e42-8a64-420c390055eb')
}

// ---------------------------------------------------------------------------
// Identity and monitoring
// ---------------------------------------------------------------------------
resource identity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: names.identity
  location: location
  tags: tags
}

resource logAnalytics 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: names.logAnalytics
  location: location
  tags: tags
  properties: {
    sku: { name: 'PerGB2018' }
    retentionInDays: 30
  }
}

resource appInsights 'Microsoft.Insights/components@2020-02-02' = {
  name: names.appInsights
  location: location
  tags: tags
  kind: 'web'
  properties: {
    Application_Type: 'web'
    WorkspaceResourceId: logAnalytics.id
    DisableLocalAuth: true
  }
}

resource appInsightsPublisher 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(appInsights.id, identity.id, roles.monitoringMetricsPublisher)
  scope: appInsights
  properties: {
    roleDefinitionId: roles.monitoringMetricsPublisher
    principalId: identity.properties.principalId
    principalType: 'ServicePrincipal'
  }
}

// ---------------------------------------------------------------------------
// Key Vault: only the two client secrets of the sign-in, set by hand (docs/02-BETRIEB.md §2)
// ---------------------------------------------------------------------------
resource keyVault 'Microsoft.KeyVault/vaults@2023-07-01' = {
  name: names.keyVault
  location: location
  tags: tags
  properties: {
    tenantId: subscription().tenantId
    sku: { family: 'A', name: 'standard' }
    enableRbacAuthorization: true
    enableSoftDelete: true
    softDeleteRetentionInDays: 90
    enablePurgeProtection: true
    publicNetworkAccess: 'Enabled'
  }
}

// ---------------------------------------------------------------------------
// Storage: records in tables, files in blobs; identity only, versioning keeps every upload
// ---------------------------------------------------------------------------
resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  name: names.storage
  location: location
  tags: tags
  kind: 'StorageV2'
  sku: { name: 'Standard_LRS' }
  properties: {
    accessTier: 'Hot'
    minimumTlsVersion: 'TLS1_2'
    supportsHttpsTrafficOnly: true
    allowBlobPublicAccess: false
    allowSharedKeyAccess: false
    defaultToOAuthAuthentication: true
    publicNetworkAccess: 'Enabled'
    networkAcls: { defaultAction: 'Allow', bypass: 'AzureServices' }
  }

  resource blobServices 'blobServices' = {
    name: 'default'
    properties: {
      isVersioningEnabled: true
      deleteRetentionPolicy: { enabled: true, days: 30 }
      containerDeleteRetentionPolicy: { enabled: true, days: 30 }
    }
    resource deploymentContainer 'containers' = {
      name: names.deploymentContainer
      properties: { publicAccess: 'None' }
    }
    resource filesContainer 'containers' = {
      name: names.filesContainer
      properties: { publicAccess: 'None' }
    }
  }

  resource tableServices 'tableServices' = {
    name: 'default'
  }
}

resource storageTables 'Microsoft.Storage/storageAccounts/tableServices/tables@2023-05-01' = [for table in tables: {
  parent: storage::tableServices
  name: table
}]

resource storageRoleBlob 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(storage.id, identity.id, roles.storageBlobDataOwner)
  scope: storage
  properties: {
    roleDefinitionId: roles.storageBlobDataOwner
    principalId: identity.properties.principalId
    principalType: 'ServicePrincipal'
  }
}

resource storageRoleTable 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(storage.id, identity.id, roles.storageTableDataContributor)
  scope: storage
  properties: {
    roleDefinitionId: roles.storageTableDataContributor
    principalId: identity.properties.principalId
    principalType: 'ServicePrincipal'
  }
}

// ---------------------------------------------------------------------------
// Function App (Flex Consumption, Node 22): API behind the Static Web App and content host
// ---------------------------------------------------------------------------
resource plan 'Microsoft.Web/serverfarms@2024-04-01' = {
  name: names.plan
  location: location
  tags: tags
  kind: 'functionapp'
  sku: { tier: 'FlexConsumption', name: 'FC1' }
  properties: { reserved: true }
}

resource functionApp 'Microsoft.Web/sites@2024-04-01' = {
  name: names.functionApp
  location: location
  tags: tags
  kind: 'functionapp,linux'
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: { '${identity.id}': {} }
  }
  properties: {
    serverFarmId: plan.id
    httpsOnly: true
    functionAppConfig: {
      deployment: {
        storage: {
          type: 'blobContainer'
          value: '${storage.properties.primaryEndpoints.blob}${names.deploymentContainer}'
          authentication: {
            type: 'UserAssignedIdentity'
            userAssignedIdentityResourceId: identity.id
          }
        }
      }
      scaleAndConcurrency: {
        maximumInstanceCount: 10
        instanceMemoryMB: 2048
      }
      runtime: { name: 'node', version: '22' }
    }
    siteConfig: {
      minTlsVersion: '1.2'
      ftpsState: 'Disabled'
      http20Enabled: true
    }
  }
  dependsOn: [storageRoleBlob, storageRoleTable]
}

var portalOrigin = empty(customDomain) ? 'https://${staticWebApp.properties.defaultHostname}' : 'https://${customDomain}'

// Settings of the API; names and meaning in docs/02-BETRIEB.md §3. Replaces all settings on apply.
resource functionSettings 'Microsoft.Web/sites/config@2024-04-01' = {
  parent: functionApp
  name: 'appsettings'
  properties: {
    AzureWebJobsStorage__accountName: storage.name
    AzureWebJobsStorage__credential: 'managedidentity'
    AzureWebJobsStorage__clientId: identity.properties.clientId
    APPLICATIONINSIGHTS_CONNECTION_STRING: appInsights.properties.ConnectionString
    APPLICATIONINSIGHTS_AUTHENTICATION_STRING: 'Authorization=AAD;ClientId=${identity.properties.clientId}'
    AZURE_CLIENT_ID: identity.properties.clientId
    STORAGE_ACCOUNT_NAME: storage.name
    INTERNAL_TENANT_ID: internalTenantId
    ADMIN_APP_ROLE: adminAppRole
    PORTAL_ORIGIN: portalOrigin
    CONTENT_BASE_URL: 'https://${functionApp.properties.defaultHostName}'
    MCP_CLIENT_ID: mcpAppId
    EXTERNAL_TENANT_ID: externalTenantId
    EXTERNAL_TENANT_DOMAIN: externalTenantDomain
    GUEST_DIRECTORY_CLIENT_ID: guestDirectoryAppId
  }
}

// ---------------------------------------------------------------------------
// Static Web App (Standard): portal, administration, sign-in, linked API
// ---------------------------------------------------------------------------
resource staticWebApp 'Microsoft.Web/staticSites@2024-04-01' = {
  name: names.staticWebApp
  location: swaLocation
  tags: tags
  sku: { name: 'Standard', tier: 'Standard' }
  identity: { type: 'SystemAssigned' }
  properties: {
    stagingEnvironmentPolicy: 'Disabled'
    allowConfigFileUpdates: true
    enterpriseGradeCdnStatus: 'Disabled'
  }

  resource linkedBackend 'linkedBackends' = {
    name: 'api'
    properties: {
      backendResourceId: functionApp.id
      region: location
    }
  }

  resource domain 'customDomains' = if (!empty(customDomain)) {
    name: empty(customDomain) ? 'none' : customDomain
    properties: { validationMethod: 'cname-delegation' }
  }

  resource appSettings 'config' = {
    name: 'appsettings'
    properties: {
      AAD_CLIENT_ID: internalAuthAppId
      AAD_CLIENT_SECRET: '@Microsoft.KeyVault(SecretUri=${keyVault.properties.vaultUri}secrets/${secrets.internalAuth}/)'
      EXTERNALID_CLIENT_ID: externalIdAppId
      EXTERNALID_CLIENT_SECRET: '@Microsoft.KeyVault(SecretUri=${keyVault.properties.vaultUri}secrets/${secrets.externalIdAuth}/)'
    }
  }
}

resource kvSecretsUserSwa 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(keyVault.id, staticWebApp.id, roles.keyVaultSecretsUser)
  scope: keyVault
  properties: {
    roleDefinitionId: roles.keyVaultSecretsUser
    principalId: staticWebApp.identity.principalId
    principalType: 'ServicePrincipal'
  }
}

// The API trusts the header x-ms-client-principal. That is only safe if every request passes the
// Static Web App: the platform answers 401 to everything else before a function runs. The single
// exception is /api/content, the content host: it reads no principal, only a short-lived ticket,
// and serves artifacts under this host name so that they never share an origin with the portal.
// infra/tests/infra.test.mjs checks that nothing else is excluded.
resource functionAuth 'Microsoft.Web/sites/config@2024-04-01' = {
  parent: functionApp
  name: 'authsettingsV2'
  properties: {
    platform: { enabled: true }
    globalValidation: {
      requireAuthentication: true
      unauthenticatedClientAction: 'Return401'
      // Exact paths only match the path itself; the /* entries cover the ticket and the OAuth metadata.
      excludedPaths: ['/api/content', '/api/content/*', '/api/mcp', '/api/mcp/*']
    }
    identityProviders: {
      azureStaticWebApps: {
        enabled: true
        registration: { clientId: staticWebApp.properties.defaultHostname }
      }
    }
    httpSettings: { requireHttps: true }
  }
  dependsOn: [staticWebApp::linkedBackend]
}

// ---------------------------------------------------------------------------
// Cost budget
// ---------------------------------------------------------------------------
resource budget 'Microsoft.Consumption/budgets@2023-11-01' = if (budgetAmount > 0 && !empty(budgetContactEmail)) {
  name: names.budget
  properties: {
    category: 'Cost'
    amount: budgetAmount
    timeGrain: 'Monthly'
    timePeriod: { startDate: budgetStartDate }
    notifications: {
      actual80: {
        enabled: true
        operator: 'GreaterThan'
        threshold: 80
        contactEmails: [budgetContactEmail]
        thresholdType: 'Actual'
      }
      forecast100: {
        enabled: true
        operator: 'GreaterThan'
        threshold: 100
        contactEmails: [budgetContactEmail]
        thresholdType: 'Forecasted'
      }
    }
  }
}

output functionAppName string = functionApp.name
output staticWebAppName string = staticWebApp.name
output staticWebAppHostname string = staticWebApp.properties.defaultHostname
output contentOrigin string = 'https://${functionApp.properties.defaultHostName}'
output keyVaultName string = keyVault.name
output storageAccountName string = storage.name
