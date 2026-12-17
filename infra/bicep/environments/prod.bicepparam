using '../main.bicep'

var apnsKeyPem = readEnvironmentVariable('POCKET_APNS_KEY_PEM', '')

param environment = 'prod'
param location = 'japaneast'
param addressSpace = '10.81.0.0/16'
param containerSubnetPrefix = '10.81.0.0/24'
param databaseSubnetPrefix = '10.81.1.0/26'
param postgresSku = 'Standard_D2ds_v5'
param postgresTier = 'GeneralPurpose'
param registrySku = 'Standard'
param dbAdministratorPassword = readEnvironmentVariable('POCKET_DB_ADMIN_PASSWORD')
param imageDigest = readEnvironmentVariable('POCKET_IMAGE_DIGEST', '')
param deployApi = bool(readEnvironmentVariable('POCKET_DEPLOY_API', 'false'))
param deployWorker = bool(readEnvironmentVariable('POCKET_DEPLOY_WORKER', 'false'))
param gatewayImageDigest = readEnvironmentVariable('POCKET_GATEWAY_IMAGE_DIGEST', '')
param registrationImageDigest = readEnvironmentVariable('POCKET_REGISTRATION_IMAGE_DIGEST', '')
param webImageDigest = readEnvironmentVariable('POCKET_WEB_IMAGE_DIGEST', '')
param gatewayLiveRevisionName = readEnvironmentVariable('POCKET_GATEWAY_LIVE_REVISION', '')
param registrationLiveRevisionName = readEnvironmentVariable('POCKET_REGISTRATION_LIVE_REVISION', '')
param webLiveRevisionName = readEnvironmentVariable('POCKET_WEB_LIVE_REVISION', '')
param publicHostname = readEnvironmentVariable('POCKET_PUBLIC_HOSTNAME', '')
param customDomainCertificateId = readEnvironmentVariable('POCKET_CUSTOM_DOMAIN_CERTIFICATE_ID', '')
param entraTenantId = readEnvironmentVariable('POCKET_ENTRA_TENANT_ID', '')
param entraClientId = readEnvironmentVariable('POCKET_ENTRA_CLIENT_ID', '')
param entraAdminObjectIds = readEnvironmentVariable('POCKET_ENTRA_ADMIN_OBJECT_IDS', '')
param databaseUrl = readEnvironmentVariable('POCKET_DATABASE_URL', '')
param migrationDatabaseUrl = readEnvironmentVariable('POCKET_MIGRATION_DATABASE_URL', '')
param entraClientSecret = readEnvironmentVariable('POCKET_ENTRA_CLIENT_SECRET', '')
param entraClientPem = readEnvironmentVariable('POCKET_ENTRA_CLIENT_PEM', '')
param iosAppIds = readEnvironmentVariable('POCKET_IOS_APP_IDS', '')
param apns = empty(apnsKeyPem) ? null : {
  environment: readEnvironmentVariable('POCKET_APNS_ENVIRONMENT', '')
  bundleId: readEnvironmentVariable('POCKET_APNS_BUNDLE_ID', '')
  teamId: readEnvironmentVariable('POCKET_APNS_TEAM_ID', '')
  keyId: readEnvironmentVariable('POCKET_APNS_KEY_ID', '')
  keyPem: apnsKeyPem
}
param scimToken = readEnvironmentVariable('POCKET_SCIM_TOKEN', '')
