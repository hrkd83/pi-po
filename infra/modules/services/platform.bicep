param location string
param prefix string
param suffix string
@allowed(['Basic', 'Standard', 'Premium'])
param registrySku string

resource registry 'Microsoft.ContainerRegistry/registries@2025-04-01' = {
  name: '${replace(prefix, '-', '')}${suffix}'
  location: location
  sku: {
    name: registrySku
  }
  properties: {
    adminUserEnabled: false
    policies: {
      azureADAuthenticationAsArmPolicy: {
        status: 'enabled'
      }
    }
  }
}

resource pullIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: '${prefix}-registry-pull'
  location: location
}

var acrPullRole = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '7f951dda-4ed3-4680-a7ca-43fe172d538d')

resource registryPull 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(registry.id, pullIdentity.id, acrPullRole)
  scope: registry
  properties: {
    principalId: pullIdentity.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: acrPullRole
  }
}

resource vault 'Microsoft.KeyVault/vaults@2024-11-01' = {
  // Keep the six-character uniqueness suffix within Key Vault's 24-character limit.
  name: replace('${take(prefix, 14)}-kv-${take(suffix, 6)}', '--', '-')
  location: location
  properties: {
    tenantId: tenant().tenantId
    sku: {
      family: 'A'
      name: 'standard'
    }
    enableRbacAuthorization: true
    enablePurgeProtection: true
  }
}

output registryName string = registry.name
output registryServer string = registry.properties.loginServer
output registryIdentityId string = pullIdentity.id
output vaultName string = vault.name
