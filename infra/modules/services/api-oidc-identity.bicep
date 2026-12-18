targetScope = 'resourceGroup'

@minLength(1)
param prefix string
param location string

// Created before Entra registration so the FIC can reference a stable subject.
resource identity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: 'id-${prefix}-api-oidc'
  location: location
}

output resourceId string = identity.id
output clientId string = identity.properties.clientId
output principalId string = identity.properties.principalId
