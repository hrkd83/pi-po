// Disposable iPhone pilot only. Deploy the job, run the migration, then enable the apps.
targetScope = 'resourceGroup'

param location string = resourceGroup().location
@description('Optional resource ID of an existing Consumption-capable Container Apps environment in this region. Use for existing private DNS and routing.')
param existingEnvironmentId string = ''
param deployApps bool = false
@description('Existing ACR login server without scheme or path.')
param registryServer string
@description('Existing user-assigned identity with pull permission. Only used without registryToken.')
param registryIdentityId string = ''
@secure()
type RegistryToken = {
  @minLength(1)
  username: string
  @minLength(1)
  password: string
}
@description('Temporary ACR token scoped to the four image repositories. Takes precedence over registryIdentityId.')
param registryToken RegistryToken?
@description('Each value is the repository and immutable digest, without the ACR login server.')
param images {
  gateway: string
  registration: string
  web: string
  api: string
}

param publicHostname string
@description('Existing certificate resource ID in this Container Apps environment. Bind after DNS verification.')
param customDomainCertificateId string = ''
param entraTenantId string
param entraClientId string
param entraAdminObjectIds string
@minLength(1)
param iosAppIds string
@description('Application PostgreSQL URI. Use a certificate-matching FQDN, the direct database port (5432 on Azure), and sslmode=verify-full.')
@secure()
@minLength(1)
param databaseUrl string
@description('Separate migration PostgreSQL URI for the same database, with direct TLS and sslmode=verify-full.')
@secure()
@minLength(1)
param migrationDatabaseUrl string
@description('Optional migration-only bootstrap. Set to provision the pilot runtime password and the first Entra administrator.')
@secure()
param pilotRuntimePassword string = ''
@description('Optional provider CA in PEM format. Leave empty for the OS trust store.')
param postgresRootCertificate string = ''
@description('Registered X.509 PEM and matching unencrypted RSA private key combined in one file. Preserve line breaks.')
@secure()
@minLength(1)
param entraClientPem string
@secure()
param scimToken string = ''

@secure()
type pushConfiguration = {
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

@description('Omit to keep APNs disabled. keyPem is the entire .p8 file including line breaks.')
param apns pushConfiguration?

var prefix = 'pocket-pilot'
var identity = registryToken != null ? { type: 'None' } : empty(registryIdentityId) ? fail('Provide registryToken or registryIdentityId.') : {
  type: 'UserAssigned'
  userAssignedIdentities: {
    '${registryIdentityId}': {}
  }
}
var registries = registryToken == null ? [{ server: registryServer, identity: registryIdentityId }] : [
  { server: registryServer, username: registryToken!.username, passwordSecretRef: 'registry-password' }
]
var registrySecrets = registryToken == null ? [] : [{ name: 'registry-password', value: registryToken!.password }]
var operatorId = trim(first(split(entraAdminObjectIds, ',')))
var bootstrapEnv = empty(pilotRuntimePassword) ? [] : [
  { name: 'ENTRA_TENANT_ID', value: entraTenantId }
  { name: 'POCKET_PILOT_OPERATOR_ID', value: empty(operatorId) || empty(entraTenantId) ? fail('Pilot bootstrap requires an Entra tenant and operator.') : operatorId }
  { name: 'POCKET_PILOT_RUNTIME_PASSWORD', secretRef: 'pilot-runtime-password' }
]
var resources = { cpu: json('0.25'), memory: '0.5Gi' }
var scale = { minReplicas: 0, maxReplicas: 1 }
var apiImage = '${registryServer}/${images.api}'
var useProviderCA = !empty(postgresRootCertificate)
var caSecret = useProviderCA ? [{ name: 'pg-ca', value: postgresRootCertificate }] : []
var caVolume = useProviderCA ? [secretVolume('pg-ca', 'root.crt')] : []
var caMount = useProviderCA ? [{ volumeName: 'pg-ca', mountPath: '/run/pg-ca' }] : []
var pgEnv = [
  { name: 'DATABASE_URL', secretRef: 'database-url' }
  { name: 'PGSSLMODE', value: 'verify-full' }
  { name: 'PGSSLROOTCERT', value: useProviderCA ? '/run/pg-ca/root.crt' : '/etc/ssl/certs/ca-certificates.crt' }
]
var pushEnv = [
  { name: 'APNS_ENABLED', value: apns == null ? 'false' : 'true' }
  { name: 'APNS_ENVIRONMENT', value: apns.?environment ?? 'sandbox' }
  { name: 'APNS_BUNDLE_ID', value: apns.?bundleId ?? '' }
]

func secretVolume(secretName string, fileName string) object => {
  name: secretName
  storageType: 'Secret'
  secrets: [{ secretRef: secretName, path: fileName }]
}

func probes(port int, live string, ready string) array => [
  { type: 'Startup', httpGet: { path: live, port: port }, periodSeconds: 3, failureThreshold: 40 }
  { type: 'Liveness', httpGet: { path: live, port: port }, periodSeconds: 30 }
  { type: 'Readiness', httpGet: { path: ready, port: port }, periodSeconds: 10, timeoutSeconds: 5 }
]

resource environment 'Microsoft.App/managedEnvironments@2025-01-01' = if (empty(existingEnvironmentId)) {
  name: '${prefix}-apps'
  location: location
  properties: {
    workloadProfiles: [{ name: 'Consumption', workloadProfileType: 'Consumption' }]
  }
}

var environmentId = empty(existingEnvironmentId) ? environment!.id : existingEnvironmentId

resource migration 'Microsoft.App/jobs@2025-01-01' = {
  name: '${prefix}-migrate'
  location: location
  identity: identity
  properties: {
    environmentId: environmentId
    workloadProfileName: 'Consumption'
    configuration: {
      triggerType: 'Manual'
      replicaTimeout: 600
      replicaRetryLimit: 0
      manualTriggerConfig: { parallelism: 1, replicaCompletionCount: 1 }
      registries: registries
      secrets: concat(registrySecrets, caSecret, [{ name: 'database-url', value: migrationDatabaseUrl }],
        empty(pilotRuntimePassword) ? [] : [{ name: 'pilot-runtime-password', value: pilotRuntimePassword }])
    }
    template: {
      volumes: caVolume
      containers: [
        {
          name: 'migrate'
          image: apiImage
          command: ['python', '-m', 'pocket.migrate']
          env: concat(pgEnv, bootstrapEnv)
          volumeMounts: caMount
          resources: resources
        }
      ]
    }
  }
}

resource api 'Microsoft.App/containerApps@2025-01-01' = if (deployApps) {
  name: '${prefix}-api'
  location: location
  identity: identity
  properties: {
    environmentId: environmentId
    workloadProfileName: 'Consumption'
    configuration: {
      activeRevisionsMode: 'Single'
      registries: registries
      ingress: { external: false, targetPort: 3000, transport: 'auto', allowInsecure: false }
      secrets: concat(registrySecrets, caSecret, [
        { name: 'database-url', value: databaseUrl }
        { name: 'entra-pem', value: entraClientPem }
      ], empty(scimToken) ? [] : [{ name: 'scim-token', value: scimToken }],
        apns == null ? [] : [{ name: 'apns-key', value: apns!.keyPem }])
    }
    template: {
      scale: scale
      volumes: concat(caVolume, [secretVolume('entra-pem', 'client.pem')], apns == null ? [] : [secretVolume('apns-key', 'key.p8')])
      containers: [
        {
          name: 'api'
          image: apiImage
          env: concat(pgEnv, pushEnv, [
            { name: 'PORT', value: '3000' }
            { name: 'PG_POOL_MAX', value: '4' }
            { name: 'DEMO_MODE', value: 'false' }
            { name: 'POCKET_MOBILE_PREVIEW', value: 'false' }
            { name: 'PUBLIC_ORIGIN', value: 'https://${publicHostname}' }
            { name: 'WEBAUTHN_RP_ID', value: publicHostname }
            { name: 'IOS_APP_IDS', value: iosAppIds }
            { name: 'ENTRA_TENANT_ID', value: entraTenantId }
            { name: 'ENTRA_CLIENT_ID', value: entraClientId }
            { name: 'ENTRA_ADMIN_OBJECT_IDS', value: entraAdminObjectIds }
            { name: 'ENTRA_CLIENT_PEM_FILE', value: '/run/entra/client.pem' }
          ], empty(scimToken) ? [] : [{ name: 'SCIM_TOKEN', secretRef: 'scim-token' }])
          volumeMounts: concat(caMount, [{ volumeName: 'entra-pem', mountPath: '/run/entra' }])
          resources: resources
          probes: probes(3000, '/health/live', '/health/ready')
        }
        {
          name: 'worker'
          image: apiImage
          command: ['python', '-m', 'pocket.worker']
          env: concat(pgEnv, pushEnv, [
            { name: 'PG_POOL_MAX', value: '2' }
          ], apns == null ? [] : [
            { name: 'APNS_KEY_ID', value: apns!.keyId }
            { name: 'APNS_TEAM_ID', value: apns!.teamId }
            { name: 'APNS_KEY_FILE', value: '/run/apns/key.p8' }
          ])
          volumeMounts: concat(caMount, apns == null ? [] : [{ volumeName: 'apns-key', mountPath: '/run/apns' }])
          resources: resources
        }
      ]
    }
  }
}

var sites = [
  { name: 'registration', image: images.registration, path: '/setup/' }
  { name: 'web', image: images.web, path: '/admin/' }
]
resource sitesApps 'Microsoft.App/containerApps@2025-01-01' = [for site in sites: if (deployApps) {
  name: '${prefix}-${site.name}'
  location: location
  identity: identity
  properties: {
    environmentId: environmentId
    workloadProfileName: 'Consumption'
    configuration: {
      activeRevisionsMode: 'Single'
      registries: registries
      secrets: registrySecrets
      ingress: { external: false, targetPort: 8080, transport: 'auto', allowInsecure: false }
    }
    template: {
      scale: scale
      containers: [
        {
          name: site.name
          image: '${registryServer}/${site.image}'
          resources: resources
          probes: probes(8080, site.path, site.path)
        }
      ]
    }
  }
}]

// Apple can fetch the association while the API and database are unavailable.
// Use the same IDs and paths as the FastAPI response in non-pilot environments.
var appIds = filter(map(split(iosAppIds, ','), id => trim(id)), id => !empty(id))
var appleAssociation = {
  webcredentials: { apps: appIds }
  applinks: {
    details: [
      {
        appIDs: appIds
        components: map(['/', '/notices/*', '/groups', '/groups/*', '/enroll'], path => { '/': path })
      }
    ]
  }
}

// Use the existing gateway image. The pilot terminates HTTPS again at each internal ingress.
var startGateway = '''
set -eu
template=/etc/nginx/templates/default.conf.template
test -s /etc/ssl/certs/ca-certificates.crt
grep -Fq 'proxy_set_header Host $proxy_host;' "$template"
grep -Fq 'proxy_http_version 1.1;' "$template"
grep -Fxq 'server {' "$template"
printf '%s' "$PILOT_AASA" > /etc/nginx/pilot-aasa.json
printf '%s' "$PILOT_ENROLL_HTML" > /etc/nginx/pilot-enroll.html
printf '%s' "$PILOT_LINK_ROUTES" > /etc/nginx/pilot-links.conf
chmod 644 /etc/nginx/pilot-aasa.json /etc/nginx/pilot-enroll.html
sed -i '/^server {$/r /etc/nginx/pilot-links.conf' "$template"
sed -i -e 's|proxy_pass http://|proxy_pass https://|g' \
  -e 's|proxy_http_version 1.1;|proxy_http_version 1.1; proxy_ssl_server_name on; proxy_ssl_name $proxy_host; proxy_ssl_verify on; proxy_ssl_verify_depth 5; proxy_ssl_trusted_certificate /etc/ssl/certs/ca-certificates.crt;|' "$template"
if grep -Fq 'proxy_pass http://' "$template"; then exit 1; fi
exec /docker-entrypoint.sh nginx -g 'daemon off;'
'''

resource gateway 'Microsoft.App/containerApps@2025-01-01' = if (deployApps) {
  name: '${prefix}-gateway'
  location: location
  identity: identity
  properties: {
    environmentId: environmentId
    workloadProfileName: 'Consumption'
    configuration: {
      activeRevisionsMode: 'Single'
      registries: registries
      secrets: registrySecrets
      ingress: {
        external: true
        targetPort: 8080
        transport: 'auto'
        allowInsecure: false
        customDomains: empty(customDomainCertificateId) ? [] : [
          { name: publicHostname, certificateId: customDomainCertificateId, bindingType: 'SniEnabled' }
        ]
      }
    }
    template: {
      scale: scale
      containers: [
        {
          name: 'gateway'
          image: '${registryServer}/${images.gateway}'
          command: ['/bin/sh', '-c', startGateway]
          env: [
            { name: 'POCKET_API_UPSTREAM', value: api!.properties.configuration.ingress.fqdn }
            { name: 'PILOT_AASA', value: empty(appIds) ? fail('The iPhone pilot needs an iOS App ID.') : string(appleAssociation) }
            { name: 'PILOT_ENROLL_HTML', value: loadTextContent('../nginx/pilot-enroll.html') }
            { name: 'PILOT_LINK_ROUTES', value: loadTextContent('../nginx/pilot-links.conf') }
            { name: 'POCKET_REGISTRATION_UPSTREAM', value: sitesApps[0]!.properties.configuration.ingress.fqdn }
            { name: 'POCKET_WEB_UPSTREAM', value: sitesApps[1]!.properties.configuration.ingress.fqdn }
          ]
          resources: resources
          probes: probes(8080, '/_pocket/gateway-health', '/_pocket/gateway-health')
        }
      ]
    }
  }
}

output migrationJobName string = migration.name
output gatewayHost string = gateway.?properties.?configuration.?ingress.?fqdn ?? ''
output environmentName string = last(split(environmentId, '/'))
