targetScope = 'resourceGroup'

import { PushConfiguration } from 'modules/runtime.bicep'

@allowed(['staging', 'prod'])
param environment string
param location string = resourceGroup().location
param addressSpace string
param containerSubnetPrefix string
param databaseSubnetPrefix string

param dbAdministrator string = 'pocket_admin'
@secure()
param dbAdministratorPassword string
param postgresSku string
@allowed(['Burstable', 'GeneralPurpose', 'MemoryOptimized'])
param postgresTier string
param backupRetentionDays int = 7
@allowed(['Basic', 'Standard', 'Premium'])
param registrySku string = 'Basic'

@description('Set an API image digest to provision the migration job and any enabled backend apps.')
param imageDigest string = ''
param imageRepository string = 'pocket'
@description('Enable after the first migration job has succeeded.')
param deployApi bool = false
param deployWorker bool = false
@description('Pin API traffic to the current revision when preparing a replacement.')
param liveRevisionName string = ''
@description('Each Web or gateway app is provisioned when its ACR image digest is supplied.')
param gatewayImageDigest string = ''
param registrationImageDigest string = ''
param webImageDigest string = ''
param gatewayImageRepository string = 'pocket-gateway'
param registrationImageRepository string = 'pocket-registration'
param webImageRepository string = 'pocket-web'
param gatewayLiveRevisionName string = ''
param registrationLiveRevisionName string = ''
param webLiveRevisionName string = ''
param publicHostname string = ''
param customDomainCertificateId string = ''
param entraTenantId string = ''
param entraClientId string = ''
param entraAdminObjectIds string = ''
param webauthnOrigins string = ''
param iosAppIds string = ''
param androidAppPackage string = ''
param androidSha256Fingerprints string = ''

@secure()
param databaseUrl string = ''
@secure()
param migrationDatabaseUrl string = ''
@secure()
param entraClientSecret string = ''
@description('Matching RSA private key and X.509 certificate in one PEM. Use instead of entraClientSecret.')
@secure()
param entraClientPem string = ''
@description('Omit to disable APNs. Only the worker receives the .p8 signing key.')
param apns PushConfiguration?
@secure()
param scimToken string = ''

var suffix = uniqueString(resourceGroup().id, environment)
var prefix = 'pocket-${environment}'

module network 'modules/network.bicep' = {
  name: '${prefix}-network'
  params: {
    location: location
    prefix: prefix
    addressSpace: addressSpace
    containerSubnetPrefix: containerSubnetPrefix
    databaseSubnetPrefix: databaseSubnetPrefix
  }
}

module database 'modules/database.bicep' = {
  name: '${prefix}-database'
  params: {
    location: location
    serverName: '${prefix}-${suffix}'
    subnetId: network.outputs.databaseSubnetId
    privateDnsZoneId: network.outputs.postgresDnsId
    administratorLogin: dbAdministrator
    administratorPassword: dbAdministratorPassword
    skuName: postgresSku
    skuTier: postgresTier
    backupRetentionDays: backupRetentionDays
  }
}

module platform 'modules/platform.bicep' = {
  name: '${prefix}-platform'
  params: {
    location: location
    prefix: prefix
    suffix: suffix
    containerSubnetId: network.outputs.containerSubnetId
    registrySku: registrySku
  }
}

module runtime 'modules/runtime.bicep' = if (!empty(imageDigest)) {
  name: '${prefix}-runtime'
  dependsOn: [
    database
  ]
  params: {
    location: location
    prefix: prefix
    environmentId: platform.outputs.containerEnvironmentId
    registryServer: platform.outputs.registryServer
    registryIdentityId: platform.outputs.registryIdentityId
    repository: imageRepository
    imageDigest: imageDigest
    deployApi: deployApi
    deployWorker: deployWorker
    liveRevisionName: liveRevisionName
    publicHostname: publicHostname
    entraTenantId: entraTenantId
    entraClientId: entraClientId
    entraAdminObjectIds: entraAdminObjectIds
    webauthnOrigins: webauthnOrigins
    iosAppIds: iosAppIds
    androidAppPackage: androidAppPackage
    androidSha256Fingerprints: androidSha256Fingerprints
    databaseUrl: databaseUrl
    migrationDatabaseUrl: migrationDatabaseUrl
    entraClientSecret: !empty(entraClientPem) && !empty(entraClientSecret) ? fail('Set only one Entra client credential.') : entraClientSecret
    entraClientPem: entraClientPem
    apns: apns
    scimToken: scimToken
  }
}

module frontend 'modules/frontend.bicep' = if (!empty(gatewayImageDigest) || !empty(registrationImageDigest) || !empty(webImageDigest)) {
  name: '${prefix}-frontend'
  params: {
    location: location
    prefix: prefix
    environmentId: platform.outputs.containerEnvironmentId
    environmentDomain: platform.outputs.containerEnvironmentDomain
    registryServer: platform.outputs.registryServer
    registryIdentityId: platform.outputs.registryIdentityId
    gatewayImageDigest: gatewayImageDigest
    registrationImageDigest: registrationImageDigest
    webImageDigest: webImageDigest
    gatewayImageRepository: gatewayImageRepository
    registrationImageRepository: registrationImageRepository
    webImageRepository: webImageRepository
    gatewayLiveRevisionName: gatewayLiveRevisionName
    registrationLiveRevisionName: registrationLiveRevisionName
    webLiveRevisionName: webLiveRevisionName
    publicHostname: publicHostname
    customDomainCertificateId: customDomainCertificateId
  }
}

output containerEnvironmentId string = platform.outputs.containerEnvironmentId
output registryName string = platform.outputs.registryName
output vaultName string = platform.outputs.vaultName
output logWorkspaceId string = platform.outputs.logWorkspaceId
output databaseHost string = database.outputs.host
output databaseName string = database.outputs.databaseName
output migrationJobName string = runtime.?outputs.migrationJobName ?? ''
output apiHost string = runtime.?outputs.apiHost ?? ''
output gatewayHost string = frontend.?outputs.gatewayHost ?? ''
