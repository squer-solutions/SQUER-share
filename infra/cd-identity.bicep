// Identity of the GitHub deployment (CD). Signs in through OIDC without a secret, only from the
// environment "production" of this repository, and may deploy code to exactly the Function App and
// the Static Web App. It changes no infrastructure, settings, rights or data.
// Rights change: apply only after the owner's yes (AGENTS.md).

targetScope = 'resourceGroup'

param location string = resourceGroup().location
param functionAppName string
param staticWebAppName string
// The organization squer-solutions uses a customized OIDC subject with the immutable IDs of
// organization and repository (owner@id/repo@id). Entra compares the subject exactly.
param repository string = 'squer-solutions@52717572/SQUER-share@1483825080'

var roles = {
  websiteContributor: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', 'de139f84-1756-47ae-9be6-808fbbe84772')
  contributor: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', 'b24988ac-6180-42a0-ab88-20f7382dd24c')
}

resource cdIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: 'id-share-cd'
  location: location
  tags: { product: 'squer-share', managedBy: 'bicep' }

  resource github 'federatedIdentityCredentials' = {
    name: 'github-production'
    properties: {
      issuer: 'https://token.actions.githubusercontent.com'
      subject: 'repo:${repository}:environment:production'
      audiences: ['api://AzureADTokenExchange']
    }
  }
}

resource functionApp 'Microsoft.Web/sites@2024-04-01' existing = {
  name: functionAppName
}

resource staticWebApp 'Microsoft.Web/staticSites@2024-04-01' existing = {
  name: staticWebAppName
}

// Code deployment of the Function App (Flex Consumption one-deploy).
resource deployFunction 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(functionApp.id, cdIdentity.id, roles.websiteContributor)
  scope: functionApp
  properties: {
    roleDefinitionId: roles.websiteContributor
    principalId: cdIdentity.properties.principalId
    principalType: 'ServicePrincipal'
  }
}

// Reading the deployment token of the Static Web App needs listSecrets on exactly this resource.
resource deployStaticWebApp 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(staticWebApp.id, cdIdentity.id, roles.contributor)
  scope: staticWebApp
  properties: {
    roleDefinitionId: roles.contributor
    principalId: cdIdentity.properties.principalId
    principalType: 'ServicePrincipal'
  }
}

output clientId string = cdIdentity.properties.clientId
