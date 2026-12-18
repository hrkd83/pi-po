using './main.bicep'
import { hasOneEntraCredential } from './main.bicep'

var environmentName = readEnvironmentVariable('AZURE_ENV_NAME')
var localSettings = loadJsonContent('../.local/${environmentName}/params.local.json')
var deployApps = localSettings.phase == 'apps'
var deployRuntime = deployApps || localSettings.phase == 'migration'
var identitySettings = union({ apiOidcIdentityId: '', apiOidcClientId: '' }, localSettings)
var useApiOidcIdentity = !empty(identitySettings.apiOidcIdentityId) || !empty(identitySettings.apiOidcClientId)
var clientSecret = deployApps ? readEnvironmentVariable('POCKET_ENTRA_CLIENT_SECRET', '') : ''
var clientPem = deployApps ? readEnvironmentVariable('POCKET_ENTRA_CLIENT_PEM', '') : ''

param configuration = localSettings
param dbAdministratorPassword = localSettings.phase == 'foundation' ? readEnvironmentVariable('POCKET_DB_ADMIN_PASSWORD', '') : ''
param databaseUrl = deployApps ? readEnvironmentVariable('POCKET_DATABASE_URL', '') : ''
param migrationDatabaseUrl = deployRuntime ? readEnvironmentVariable('POCKET_MIGRATION_DATABASE_URL', '') : ''
param entraClientSecret = deployApps && !hasOneEntraCredential(useApiOidcIdentity, !empty(clientPem), !empty(clientSecret))
  ? fail('Select exactly one Entra client credential for apps: managed identity, certificate or client secret.')
  : clientSecret
param entraClientPem = clientPem
param scimToken = deployApps ? readEnvironmentVariable('POCKET_SCIM_TOKEN', '') : ''

var apnsKeyPem = deployApps ? readEnvironmentVariable('POCKET_APNS_KEY_PEM', '') : ''
param apns = empty(apnsKeyPem) ? null : {
  environment: readEnvironmentVariable('POCKET_APNS_ENVIRONMENT', '')
  bundleId: readEnvironmentVariable('POCKET_APNS_BUNDLE_ID', '')
  teamId: readEnvironmentVariable('POCKET_APNS_TEAM_ID', '')
  keyId: readEnvironmentVariable('POCKET_APNS_KEY_ID', '')
  keyPem: apnsKeyPem
}
