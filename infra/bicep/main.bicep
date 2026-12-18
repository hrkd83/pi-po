targetScope = 'resourceGroup'

import { PushConfiguration } from '../modules/container-apps/runtime.bicep'
import { SizingEnvironment } from '../modules/capacity.bicep'

@description('Capacity environment. Existing deployments can continue passing the legacy staging alias.')
param environment SizingEnvironment | 'staging'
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

var sizingEnvironment = environment == 'dev' ? 'dev' : environment == 'prod' ? 'prod' : 'stg'
var prefix = 'pocket-${environment}'

module foundation '../modules/foundation.bicep' = {
  name: '${prefix}-foundation'
  params: {
    environment: sizingEnvironment
    nameEnvironment: environment
    prefix: prefix
    location: location
    legacySubnets: true
    networkConfig: {
      addressSpaces: [addressSpace]
      subnetPrefixes: {
        containers: containerSubnetPrefix
        postgres: databaseSubnetPrefix
      }
    }
    dbAdministrator: dbAdministrator
    dbAdministratorPassword: dbAdministratorPassword
    postgresSku: postgresSku
    postgresTier: postgresTier
    backupRetentionDays: backupRetentionDays
    registrySku: registrySku
  }
}

module runtime '../modules/container-apps/runtime.bicep' = if (!empty(imageDigest)) {
  name: '${prefix}-runtime'
  params: {
    location: location
    prefix: prefix
    environmentId: foundation.outputs.containerEnvironmentId
    sizingEnvironment: sizingEnvironment
    registryServer: foundation.outputs.registryServer
    registryIdentityId: foundation.outputs.registryIdentityId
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

module frontend '../modules/container-apps/frontend.bicep' = if (!empty(gatewayImageDigest) || !empty(registrationImageDigest) || !empty(webImageDigest)) {
  name: '${prefix}-frontend'
  params: {
    location: location
    prefix: prefix
    environmentId: foundation.outputs.containerEnvironmentId
    sizingEnvironment: sizingEnvironment
    environmentDomain: foundation.outputs.containerEnvironmentDomain
    registryServer: foundation.outputs.registryServer
    registryIdentityId: foundation.outputs.registryIdentityId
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

output containerEnvironmentId string = foundation.outputs.containerEnvironmentId
output containerEnvironmentDomain string = foundation.outputs.containerEnvironmentDomain
output registryName string = foundation.outputs.registryName
output registryServer string = foundation.outputs.registryServer
output registryIdentityId string = foundation.outputs.registryIdentityId
output vaultName string = foundation.outputs.vaultName
output logWorkspaceId string = foundation.outputs.logWorkspaceId
output databaseHost string = foundation.outputs.databaseHost
output databaseName string = foundation.outputs.databaseName
output migrationJobName string = runtime.?outputs.migrationJobName ?? ''
output apiHost string = runtime.?outputs.apiHost ?? ''
output gatewayHost string = frontend.?outputs.gatewayHost ?? ''
