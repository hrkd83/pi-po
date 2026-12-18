import { SizingEnvironment, sizingProfiles } from '../capacity.bicep'

@export()
@secure()
type PushConfiguration = {
  @minLength(10)
  @maxLength(10)
  teamId: string
  @minLength(10)
  @maxLength(10)
  keyId: string
  @minLength(1)
  bundleId: string
  environment: 'sandbox' | 'production'
  @minLength(1)
  keyPem: string
}

param sizingEnvironment SizingEnvironment = 'dev'
param location string
param prefix string
param environmentId string
param registryServer string
param registryIdentityId string
param apiOidcIdentity {
  id: string
  clientId: string
}?
param repository string
@minLength(71)
@maxLength(71)
param imageDigest string
param deployApi bool
param deployWorker bool
param liveRevisionName string
param publicHostname string
param entraTenantId string
param entraClientId string
param entraAdminObjectIds string
param webauthnOrigins string
param iosAppIds string
param androidAppPackage string
param androidSha256Fingerprints string
@secure()
param databaseUrl string
@secure()
@minLength(1)
param migrationDatabaseUrl string
@secure()
param entraClientSecret string
@secure()
param entraClientPem string = ''
param apns PushConfiguration?
@secure()
param scimToken string

var sizing = sizingProfiles[sizingEnvironment]
var image = '${registryServer}/${repository}@${imageDigest}'
var pullIdentity = {
  type: 'UserAssigned'
  userAssignedIdentities: {
    '${registryIdentityId}': {}
  }
}
var registries = [
  {
    server: registryServer
    identity: registryIdentityId
  }
]
var databaseSecret = [
  {
    name: 'database-url'
    value: databaseUrl
  }
]
var databaseEnv = [
  {
    name: 'DATABASE_URL'
    secretRef: 'database-url'
  }
  {
    name: 'PGSSLROOTCERT'
    value: '/etc/ssl/certs/ca-certificates.crt'
  }
]
func secretVolume(secretName string, fileName string) object => {
  name: secretName
  storageType: 'Secret'
  secrets: [{ secretRef: secretName, path: fileName }]
}

var pushEnv = apns == null ? [] : [
  { name: 'APNS_ENABLED', value: 'true' }
  { name: 'APNS_ENVIRONMENT', value: apns!.environment }
  { name: 'APNS_BUNDLE_ID', value: apns!.bundleId }
]
var apiSecrets = concat(
  databaseSecret,
  empty(entraClientSecret) ? [] : [{ name: 'entra-client-secret', value: entraClientSecret }],
  empty(entraClientPem) ? [] : [{ name: 'entra-pem', value: entraClientPem }],
  empty(scimToken) ? [] : [{ name: 'scim-token', value: scimToken }]
)
var apiEnv = concat(
  databaseEnv,
  pushEnv,
  [
    { name: 'PORT', value: '3000' }
    { name: 'DEMO_MODE', value: 'false' }
    { name: 'POCKET_MOBILE_PREVIEW', value: 'false' }
    { name: 'PUBLIC_ORIGIN', value: 'https://${publicHostname}' }
    { name: 'WEBAUTHN_RP_ID', value: publicHostname }
    { name: 'WEBAUTHN_ORIGINS', value: webauthnOrigins }
    { name: 'ENTRA_TENANT_ID', value: entraTenantId }
    { name: 'ENTRA_CLIENT_ID', value: entraClientId }
    { name: 'ENTRA_ADMIN_OBJECT_IDS', value: entraAdminObjectIds }
    { name: 'IOS_APP_IDS', value: iosAppIds }
    { name: 'ANDROID_APP_PACKAGE', value: androidAppPackage }
    { name: 'ANDROID_SHA256_FINGERPRINTS', value: androidSha256Fingerprints }
  ],
  empty(entraClientSecret) ? [] : [{ name: 'ENTRA_CLIENT_SECRET', secretRef: 'entra-client-secret' }],
  empty(entraClientPem) ? [] : [{ name: 'ENTRA_CLIENT_PEM_FILE', value: '/run/entra/client.pem' }],
  apiOidcIdentity == null ? [] : [{ name: 'ENTRA_MANAGED_IDENTITY_CLIENT_ID', value: apiOidcIdentity!.clientId }],
  empty(scimToken) ? [] : [{ name: 'SCIM_TOKEN', secretRef: 'scim-token' }]
)

resource migration 'Microsoft.App/jobs@2025-01-01' = {
  name: '${prefix}-migrate'
  location: location
  identity: pullIdentity
  properties: {
    environmentId: environmentId
    workloadProfileName: 'Consumption'
    configuration: {
      triggerType: 'Manual'
      replicaTimeout: 600
      replicaRetryLimit: 0
      manualTriggerConfig: {
        parallelism: 1
        replicaCompletionCount: 1
      }
      registries: registries
      secrets: [
        {
          name: 'migration-database-url'
          value: migrationDatabaseUrl
        }
      ]
    }
    template: {
      containers: [
        {
          name: 'migrate'
          image: image
          command: ['python', '-m', 'pocket.migrate']
          env: [
            {
              name: 'DATABASE_URL'
              secretRef: 'migration-database-url'
            }
            {
              name: 'PGSSLROOTCERT'
              value: '/etc/ssl/certs/ca-certificates.crt'
            }
          ]
          resources: sizing.migrationResources
        }
      ]
    }
  }
}

resource api 'Microsoft.App/containerApps@2025-01-01' = if (deployApi) {
  name: '${prefix}-api'
  location: location
  identity: apiOidcIdentity == null ? pullIdentity : union(pullIdentity, {
    userAssignedIdentities: { '${apiOidcIdentity!.id}': {} }
  })
  properties: {
    environmentId: environmentId
    workloadProfileName: 'Consumption'
    configuration: {
      activeRevisionsMode: 'Multiple'
      registries: registries
      secrets: apiSecrets
      ingress: {
        external: false
        targetPort: 3000
        transport: 'auto'
        allowInsecure: true
        traffic: empty(liveRevisionName) ? [
          { latestRevision: true, weight: 100 }
        ] : [
          { revisionName: liveRevisionName, weight: 100 }
        ]
      }
    }
    template: {
      volumes: empty(entraClientPem) ? [] : [secretVolume('entra-pem', 'client.pem')]
      containers: [
        {
          name: 'api'
          image: image
          env: apiEnv
          volumeMounts: empty(entraClientPem) ? [] : [{ volumeName: 'entra-pem', mountPath: '/run/entra' }]
          resources: sizing.apiResources
          probes: [
            {
              type: 'Liveness'
              httpGet: { path: '/health/live', port: 3000 }
              periodSeconds: 20
            }
            {
              type: 'Readiness'
              httpGet: { path: '/health/ready', port: 3000 }
              periodSeconds: 10
            }
            {
              type: 'Startup'
              httpGet: { path: '/health/live', port: 3000 }
              periodSeconds: 3
              failureThreshold: 30
            }
          ]
        }
      ]
      scale: sizing.httpScale
    }
  }
}

resource worker 'Microsoft.App/containerApps@2025-01-01' = if (deployWorker) {
  name: '${prefix}-worker'
  location: location
  identity: pullIdentity
  properties: {
    environmentId: environmentId
    workloadProfileName: 'Consumption'
    configuration: {
      activeRevisionsMode: 'Single'
      registries: registries
      secrets: concat(databaseSecret, apns == null ? [] : [{ name: 'apns-key', value: apns!.keyPem }])
    }
    template: {
      volumes: apns == null ? [] : [secretVolume('apns-key', 'key.p8')]
      containers: [
        {
          name: 'worker'
          image: image
          command: ['python', '-m', 'pocket.worker']
          env: concat(databaseEnv, pushEnv, apns == null ? [] : [
            { name: 'APNS_KEY_ID', value: apns!.keyId }
            { name: 'APNS_TEAM_ID', value: apns!.teamId }
            { name: 'APNS_KEY_FILE', value: '/run/apns/key.p8' }
          ])
          volumeMounts: apns == null ? [] : [{ volumeName: 'apns-key', mountPath: '/run/apns' }]
          resources: sizing.workerResources
        }
      ]
      scale: sizing.workerScale
    }
  }
}

output migrationJobName string = migration.name
output apiHost string = api.?properties.?configuration.?ingress.?fqdn ?? ''
