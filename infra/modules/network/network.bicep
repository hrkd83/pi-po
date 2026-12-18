@export()
@sealed()
type NetworkConfiguration = {
  @minLength(1)
  addressSpaces: string[]
  @sealed()
  subnetPrefixes: {
    containers: string
    postgres: string
  }
}

param location string
param prefix string
param config NetworkConfiguration
@description('Keep separate subnet PUTs for deployments that used the original template.')
param legacySubnets bool = false

var containersSubnet = {
  name: 'containers'
  properties: {
    addressPrefix: config.subnetPrefixes.containers
    delegations: [
      {
        name: 'container-apps'
        properties: {
          serviceName: 'Microsoft.App/environments'
        }
      }
    ]
  }
}

var postgresSubnet = {
  name: 'postgres'
  properties: {
    addressPrefix: config.subnetPrefixes.postgres
    delegations: [
      {
        name: 'postgres-flexible'
        properties: {
          serviceName: 'Microsoft.DBforPostgreSQL/flexibleServers'
        }
      }
    ]
  }
}

resource network 'Microsoft.Network/virtualNetworks@2024-05-01' = {
  name: '${prefix}-vnet'
  location: location
  properties: {
    addressSpace: {
      addressPrefixes: config.addressSpaces
    }
    // Send the two delegated subnets in the VNet PUT on initial and repeat foundation runs.
    ...(legacySubnets ? {} : {
      subnets: [containersSubnet, postgresSubnet]
    })
  }
}

resource containers 'Microsoft.Network/virtualNetworks/subnets@2024-05-01' = if (legacySubnets) {
  parent: network
  name: containersSubnet.name
  properties: containersSubnet.properties
}

resource database 'Microsoft.Network/virtualNetworks/subnets@2024-05-01' = if (legacySubnets) {
  parent: network
  // Azure serializes writes to a VNet, including its child subnets.
  dependsOn: [containers]
  name: postgresSubnet.name
  properties: postgresSubnet.properties
}

resource postgresDns 'Microsoft.Network/privateDnsZones@2024-06-01' = {
  name: '${prefix}.private.postgres.database.azure.com'
  location: 'global'
}

resource postgresDnsLink 'Microsoft.Network/privateDnsZones/virtualNetworkLinks@2024-06-01' = {
  parent: postgresDns
  dependsOn: [database]
  name: 'workload'
  location: 'global'
  properties: {
    registrationEnabled: false
    virtualNetwork: {
      id: network.id
    }
  }
}

output containerSubnetId string = resourceId('Microsoft.Network/virtualNetworks/subnets', network.name, containersSubnet.name)
output databaseSubnetId string = resourceId('Microsoft.Network/virtualNetworks/subnets', network.name, postgresSubnet.name)
output postgresDnsId string = postgresDns.id
