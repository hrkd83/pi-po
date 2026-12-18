// Personal validation only. Deploy into an isolated, disposable resource group.
targetScope = 'resourceGroup'

@allowed(['japaneast'])
param location string = 'japaneast'
param dbAdministrator string = 'pocket_admin'
@secure()
@minLength(8)
param dbAdministratorPassword string

var prefix = 'pocket-pilot'

module network '../modules/network/network.bicep' = {
  name: '${prefix}-network'
  params: {
    location: location
    prefix: prefix
    legacySubnets: true
    config: {
      addressSpaces: ['10.82.0.0/16']
      subnetPrefixes: {
        containers: '10.82.0.0/24'
        postgres: '10.82.1.0/26'
      }
    }
  }
}

// The shared database module creates a private PostgreSQL 17 server with 32 GiB.
// Burstable B1ms runs without HA. The DNS link is ready when the network module completes.
module database '../modules/services/database.bicep' = {
  name: '${prefix}-database'
  params: {
    location: location
    serverName: '${prefix}-${uniqueString(resourceGroup().id)}'
    subnetId: network.outputs.databaseSubnetId
    privateDnsZoneId: network.outputs.postgresDnsId
    administratorLogin: dbAdministrator
    administratorPassword: dbAdministratorPassword
    skuName: 'Standard_B1ms'
    skuTier: 'Burstable'
    backupRetentionDays: 7
  }
}

resource environment 'Microsoft.App/managedEnvironments@2025-01-01' = {
  name: '${prefix}-apps'
  location: location
  properties: {
    workloadProfiles: [{ name: 'Consumption', workloadProfileType: 'Consumption' }]
    vnetConfiguration: {
      infrastructureSubnetId: network.outputs.containerSubnetId
      internal: false
    }
  }
}

// ACR and its repository permissions are managed separately.
resource pullIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: '${prefix}-registry-pull'
  location: location
}

output location string = environment.location
output existingEnvironmentId string = environment.id
output environmentName string = environment.name
output registryIdentityId string = pullIdentity.id
output registryPrincipalId string = pullIdentity.properties.principalId
output databaseHost string = database.outputs.host
output databaseName string = database.outputs.databaseName
