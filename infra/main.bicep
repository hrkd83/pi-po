targetScope = 'subscription'

import { SizingEnvironment } from 'modules/capacity.bicep'
import { PushConfiguration } from 'modules/container-apps/runtime.bicep'
import { NetworkConfiguration } from 'modules/network/network.bicep'

@sealed()
type DeploymentConfiguration = {
  '$schema': string?
  '$comment': string?
  schemaVersion: 1 | 2
  configFile: '../infra/config/dev.json' | '../infra/config/stg.json' | '../infra/config/prod.json'
  subscriptionId: string
  @minLength(1)
  @maxLength(12)
  productName: string?
  @minLength(1)
  @maxLength(4)
  environmentName: string?
  network: NetworkConfiguration?
  resourceGroupName: string?
  location: string
  phase: 'foundation' | 'gateway' | 'migration' | 'apps'
  addressSpace: string?
  containerSubnetPrefix: string?
  databaseSubnetPrefix: string?
  prefix: string?
  environmentId: string?
  environmentDomain: string?
  registryServer: string?
  registryIdentityId: string?
  apiOidcIdentityId: string?
  apiOidcClientId: string?
  gatewayImageDigest: string?
  imageDigest: string?
  registrationImageDigest: string?
  webImageDigest: string?
  imageRepository: string?
  gatewayImageRepository: string?
  registrationImageRepository: string?
  webImageRepository: string?
  liveRevisionName: string?
  gatewayLiveRevisionName: string?
  registrationLiveRevisionName: string?
  webLiveRevisionName: string?
  publicHostname: string?
  customDomainCertificateId: string?
  entraTenantId: string?
  entraClientId: string?
  entraAdminObjectIds: string?
  webauthnOrigins: string?
  iosAppIds: string?
  androidAppPackage: string?
  androidSha256Fingerprints: string?
}

param configuration DeploymentConfiguration
@secure()
param dbAdministratorPassword string = ''
@secure()
param databaseUrl string = ''
@secure()
param migrationDatabaseUrl string = ''
@secure()
param entraClientSecret string = ''
@secure()
param entraClientPem string = ''
@secure()
param scimToken string = ''
param apns PushConfiguration?

func required(value string?, name string) string => empty(value) ? fail('Set ${name} for this phase.') : value!
func digest(value string?, name string) string => startsWith(value ?? '', 'sha256:') && length(value ?? '') == 71 ? value! : fail('Set a sha256 image digest for ${name}.')

@export()
func hasOneEntraCredential(hasIdentity bool, hasPem bool, hasSecret bool) bool => hasIdentity ? !hasPem && !hasSecret : hasPem != hasSecret

var isFoundation = configuration.phase == 'foundation'
var deployApps = configuration.phase == 'apps'
var deployRuntime = configuration.phase == 'migration' || deployApps
var profiles = {
  '../infra/config/dev.json': 'dev'
  '../infra/config/stg.json': 'stg'
  '../infra/config/prod.json': 'prod'
}
var profile SizingEnvironment = profiles[configuration.configFile]
var managedGroup = configuration.schemaVersion == 2
var environmentName = managedGroup ? required(configuration.?environmentName, 'environmentName') : profile
var foundationPrefix = managedGroup
  ? '${environmentName}-${required(configuration.?productName, 'productName')}'
  : 'pocket-${profile}'
// Version 1's optional prefix only applied to workloads; its foundation kept the profile-based names.
var prefix = managedGroup ? foundationPrefix : (configuration.?prefix ?? foundationPrefix)
var location = required(configuration.location, 'location')
var targetGroupName = managedGroup ? 'rg-${foundationPrefix}-svc' : required(configuration.?resourceGroupName, 'resourceGroupName')
var groupName = toLower(configuration.subscriptionId) == toLower(subscription().subscriptionId)
  ? targetGroupName
  : fail('The selected subscription differs from params.local.json.')
var apiOidcIdentityId = configuration.?apiOidcIdentityId ?? ''
var apiOidcClientId = configuration.?apiOidcClientId ?? ''
var useApiOidcIdentity = !empty(apiOidcIdentityId) || !empty(apiOidcClientId)

resource expectedApiIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' existing = {
  name: 'id-${prefix}-api-oidc'
  scope: resourceGroup(groupName)
}
var registryIdentityId = toLower(configuration.?registryIdentityId ?? '') == toLower(expectedApiIdentity.id)
  ? fail('The API OIDC identity cannot be used as registryIdentityId.')
  : configuration.?registryIdentityId

resource appGroup 'Microsoft.Resources/resourceGroups@2024-03-01' = if (managedGroup && isFoundation) {
  name: groupName
  location: location
}

module foundation 'modules/foundation.bicep' = if (isFoundation) {
  name: '${foundationPrefix}-foundation'
  scope: resourceGroup(groupName)
  dependsOn: [appGroup]
  params: {
    environment: profile
    nameEnvironment: environmentName
    prefix: foundationPrefix
    location: location
    legacySubnets: !managedGroup
    networkConfig: managedGroup ? (configuration.?network ?? fail('Set network for foundation.')) : {
      addressSpaces: [required(configuration.?addressSpace, 'addressSpace')]
      subnetPrefixes: {
        containers: required(configuration.?containerSubnetPrefix, 'containerSubnetPrefix')
        postgres: required(configuration.?databaseSubnetPrefix, 'databaseSubnetPrefix')
      }
    }
    dbAdministratorPassword: empty(dbAdministratorPassword) ? fail('Set POCKET_DB_ADMIN_PASSWORD for foundation.') : dbAdministratorPassword
  }
}

module apiOidcIdentity 'modules/services/api-oidc-identity.bicep' = if (managedGroup && isFoundation) {
  name: '${foundationPrefix}-api-oidc-identity'
  scope: resourceGroup(groupName)
  dependsOn: [appGroup]
  params: {
    prefix: foundationPrefix
    location: location
  }
}

module frontend 'modules/container-apps/frontend.bicep' = if (!isFoundation) {
  name: '${prefix}-frontend'
  scope: resourceGroup(groupName)
  params: {
    location: location
    prefix: prefix
    sizingEnvironment: profile
    environmentId: required(configuration.?environmentId, 'environmentId')
    environmentDomain: required(configuration.?environmentDomain, 'environmentDomain')
    registryServer: required(configuration.?registryServer, 'registryServer')
    registryIdentityId: required(registryIdentityId, 'registryIdentityId')
    gatewayImageDigest: digest(configuration.?gatewayImageDigest, 'gatewayImageDigest')
    registrationImageDigest: deployApps ? digest(configuration.?registrationImageDigest, 'registrationImageDigest') : ''
    webImageDigest: deployApps ? digest(configuration.?webImageDigest, 'webImageDigest') : ''
    gatewayImageRepository: configuration.?gatewayImageRepository ?? 'pocket-gateway'
    registrationImageRepository: configuration.?registrationImageRepository ?? 'pocket-registration'
    webImageRepository: configuration.?webImageRepository ?? 'pocket-web'
    gatewayLiveRevisionName: configuration.?gatewayLiveRevisionName ?? ''
    registrationLiveRevisionName: configuration.?registrationLiveRevisionName ?? ''
    webLiveRevisionName: configuration.?webLiveRevisionName ?? ''
    publicHostname: configuration.?publicHostname ?? ''
    customDomainCertificateId: configuration.?customDomainCertificateId ?? ''
  }
}

module runtime 'modules/container-apps/runtime.bicep' = if (deployRuntime) {
  name: '${prefix}-runtime'
  scope: resourceGroup(groupName)
  params: {
    location: location
    prefix: prefix
    sizingEnvironment: profile
    environmentId: required(configuration.?environmentId, 'environmentId')
    registryServer: required(configuration.?registryServer, 'registryServer')
    registryIdentityId: required(registryIdentityId, 'registryIdentityId')
    apiOidcIdentity: !deployApps || !useApiOidcIdentity ? null : {
      id: toLower(apiOidcIdentityId) == toLower(expectedApiIdentity.id)
        ? apiOidcIdentityId
        : fail('Set apiOidcIdentityId to the dedicated API OIDC identity in the service resource group.')
      clientId: !empty(apiOidcClientId) && toLower(apiOidcClientId) != toLower(configuration.?entraClientId ?? '')
        ? apiOidcClientId
        : fail('Set apiOidcClientId to the client ID of the dedicated API OIDC identity.')
    }
    repository: configuration.?imageRepository ?? 'pocket'
    imageDigest: digest(configuration.?imageDigest, 'imageDigest')
    deployApi: deployApps
    deployWorker: deployApps
    liveRevisionName: configuration.?liveRevisionName ?? ''
    publicHostname: deployApps ? required(configuration.?publicHostname, 'publicHostname') : ''
    entraTenantId: deployApps ? required(configuration.?entraTenantId, 'entraTenantId') : ''
    entraClientId: deployApps ? required(configuration.?entraClientId, 'entraClientId') : ''
    entraAdminObjectIds: configuration.?entraAdminObjectIds ?? ''
    webauthnOrigins: configuration.?webauthnOrigins ?? ''
    iosAppIds: configuration.?iosAppIds ?? ''
    androidAppPackage: configuration.?androidAppPackage ?? ''
    androidSha256Fingerprints: configuration.?androidSha256Fingerprints ?? ''
    migrationDatabaseUrl: empty(migrationDatabaseUrl) ? fail('Set POCKET_MIGRATION_DATABASE_URL for migration and apps.') : migrationDatabaseUrl
    databaseUrl: deployApps && empty(databaseUrl) ? fail('Set POCKET_DATABASE_URL for apps.') : databaseUrl
    entraClientSecret: deployApps && !hasOneEntraCredential(useApiOidcIdentity, !empty(entraClientPem), !empty(entraClientSecret))
      ? fail('Select exactly one Entra client credential for apps: managed identity, certificate or client secret.')
      : entraClientSecret
    entraClientPem: entraClientPem
    scimToken: scimToken
    apns: apns
  }
}

output PIPO_CONTAINER_ENVIRONMENT_ID string = isFoundation ? foundation!.outputs.containerEnvironmentId : (configuration.?environmentId ?? '')
output PIPO_CONTAINER_ENVIRONMENT_DOMAIN string = isFoundation ? foundation!.outputs.containerEnvironmentDomain : (configuration.?environmentDomain ?? '')
output PIPO_REGISTRY_IDENTITY_ID string = isFoundation ? foundation!.outputs.registryIdentityId : (configuration.?registryIdentityId ?? '')
output PIPO_API_OIDC_IDENTITY_ID string = apiOidcIdentity.?outputs.resourceId ?? ''
output PIPO_API_OIDC_CLIENT_ID string = apiOidcIdentity.?outputs.clientId ?? ''
output PIPO_API_OIDC_PRINCIPAL_ID string = apiOidcIdentity.?outputs.principalId ?? ''
output PIPO_REGISTRY_SERVER string = isFoundation ? foundation!.outputs.registryServer : (configuration.?registryServer ?? '')
output PIPO_REGISTRY_NAME string = foundation.?outputs.registryName ?? ''
output PIPO_DATABASE_HOST string = foundation.?outputs.databaseHost ?? ''
output PIPO_DATABASE_NAME string = foundation.?outputs.databaseName ?? ''
output PIPO_GATEWAY_HOST string = frontend.?outputs.gatewayHost ?? ''
output PIPO_MIGRATION_JOB_NAME string = runtime.?outputs.migrationJobName ?? ''
