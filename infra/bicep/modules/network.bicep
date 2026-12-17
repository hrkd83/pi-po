param location string
param prefix string
param addressSpace string
param containerSubnetPrefix string
param databaseSubnetPrefix string

resource network 'Microsoft.Network/virtualNetworks@2024-05-01' = {
  name: '${prefix}-vnet'
  location: location
  properties: {
    addressSpace: {
      addressPrefixes: [
        addressSpace
      ]
    }
  }
}

resource containers 'Microsoft.Network/virtualNetworks/subnets@2024-05-01' = {
  parent: network
  name: 'containers'
  properties: {
    addressPrefix: containerSubnetPrefix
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

resource database 'Microsoft.Network/virtualNetworks/subnets@2024-05-01' = {
  parent: network
  // Azure serializes writes to a VNet, including its child subnets.
  dependsOn: [containers]
  name: 'postgres'
  properties: {
    addressPrefix: databaseSubnetPrefix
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

output containerSubnetId string = containers.id
output databaseSubnetId string = database.id
output postgresDnsId string = postgresDns.id
