targetScope = 'resourceGroup'

import { SizingEnvironment, sizingProfiles } from 'capacity.bicep'
import { NetworkConfiguration } from 'network/network.bicep'

param environment SizingEnvironment
param prefix string
param nameEnvironment string
param location string = resourceGroup().location
param networkConfig NetworkConfiguration
param legacySubnets bool = false

param dbAdministrator string = 'pocket_admin'
@secure()
param dbAdministratorPassword string
param postgresSku string?
param postgresTier ('Burstable' | 'GeneralPurpose' | 'MemoryOptimized')?
param backupRetentionDays int = 7
param registrySku ('Basic' | 'Standard' | 'Premium')?

var sizing = sizingProfiles[environment]
var suffix = uniqueString(resourceGroup().id, nameEnvironment)

module network 'network/network.bicep' = {
  name: '${prefix}-network'
  params: {
    location: location
    prefix: prefix
    config: networkConfig
    legacySubnets: legacySubnets
  }
}

module database 'services/database.bicep' = {
  name: '${prefix}-database'
  params: {
    location: location
    serverName: '${prefix}-${suffix}'
    subnetId: network.outputs.databaseSubnetId
    privateDnsZoneId: network.outputs.postgresDnsId
    administratorLogin: dbAdministrator
    administratorPassword: dbAdministratorPassword
    skuName: postgresSku ?? sizing.postgresSku
    skuTier: postgresTier ?? sizing.postgresTier
    storageSizeGB: sizing.postgresStorageSizeGB
    backupRetentionDays: backupRetentionDays
  }
}

module platform 'services/platform.bicep' = {
  name: '${prefix}-platform'
  params: {
    location: location
    prefix: prefix
    suffix: suffix
    registrySku: registrySku ?? sizing.registrySku
  }
}

module containerEnvironment 'container-apps/environment.bicep' = {
  name: '${prefix}-environment'
  params: {
    location: location
    prefix: prefix
    containerSubnetId: network.outputs.containerSubnetId
  }
}

output containerEnvironmentId string = containerEnvironment.outputs.containerEnvironmentId
output containerEnvironmentDomain string = containerEnvironment.outputs.containerEnvironmentDomain
output registryName string = platform.outputs.registryName
output registryServer string = platform.outputs.registryServer
output registryIdentityId string = platform.outputs.registryIdentityId
output vaultName string = platform.outputs.vaultName
output logWorkspaceId string = containerEnvironment.outputs.logWorkspaceId
output databaseHost string = database.outputs.host
output databaseName string = database.outputs.databaseName
