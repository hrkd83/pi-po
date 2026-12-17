targetScope = 'resourceGroup'

import { SizingEnvironment, sizingProfiles } from 'capacity.bicep'

param environment SizingEnvironment
@description('Preserve the existing resource-naming seed when updating a legacy deployment.')
param nameEnvironment SizingEnvironment | 'staging' = environment
param location string = resourceGroup().location
param addressSpace string
param containerSubnetPrefix string
param databaseSubnetPrefix string

param dbAdministrator string = 'pocket_admin'
@secure()
param dbAdministratorPassword string
param postgresSku string?
param postgresTier ('Burstable' | 'GeneralPurpose' | 'MemoryOptimized')?
param backupRetentionDays int = 7
param registrySku ('Basic' | 'Standard' | 'Premium')?

var sizing = sizingProfiles[environment]
var suffix = uniqueString(resourceGroup().id, nameEnvironment)
var prefix = 'pocket-${nameEnvironment}'

module network 'network/network.bicep' = {
  name: '${prefix}-network'
  params: {
    location: location
    prefix: prefix
    addressSpace: addressSpace
    containerSubnetPrefix: containerSubnetPrefix
    databaseSubnetPrefix: databaseSubnetPrefix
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
    containerSubnetId: network.outputs.containerSubnetId
    registrySku: registrySku ?? sizing.registrySku
  }
}

output containerEnvironmentId string = platform.outputs.containerEnvironmentId
output containerEnvironmentDomain string = platform.outputs.containerEnvironmentDomain
output registryName string = platform.outputs.registryName
output registryServer string = platform.outputs.registryServer
output registryIdentityId string = platform.outputs.registryIdentityId
output vaultName string = platform.outputs.vaultName
output logWorkspaceId string = platform.outputs.logWorkspaceId
output databaseHost string = database.outputs.host
output databaseName string = database.outputs.databaseName
