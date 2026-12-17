param location string
param prefix string
param environmentId string
param environmentDomain string
param registryServer string
param registryIdentityId string
param gatewayImageDigest string
param registrationImageDigest string
param webImageDigest string
param gatewayImageRepository string
param registrationImageRepository string
param webImageRepository string
param gatewayLiveRevisionName string
param registrationLiveRevisionName string
param webLiveRevisionName string
param publicHostname string
param customDomainCertificateId string

func revisionTraffic(liveRevisionName string) array => empty(liveRevisionName) ? [
  { latestRevision: true, weight: 100 }
] : [
  { revisionName: liveRevisionName, weight: 100 }
]

var pullIdentity = {
  type: 'UserAssigned'
  userAssignedIdentities: {
    '${registryIdentityId}': {}
  }
}
var registries = [{ server: registryServer, identity: registryIdentityId }]
var sites = [
  {
    name: 'registration'
    repository: registrationImageRepository
    digest: registrationImageDigest
    liveRevisionName: registrationLiveRevisionName
    probePath: '/setup/'
  }
  {
    name: 'web'
    repository: webImageRepository
    digest: webImageDigest
    liveRevisionName: webLiveRevisionName
    probePath: '/admin/'
  }
]

resource webApps 'Microsoft.App/containerApps@2025-01-01' = [for site in sites: if (!empty(site.digest)) {
  name: '${prefix}-${site.name}'
  location: location
  identity: pullIdentity
  properties: {
    environmentId: environmentId
    workloadProfileName: 'Consumption'
    configuration: {
      activeRevisionsMode: 'Multiple'
      registries: registries
      ingress: {
        external: false
        targetPort: 8080
        transport: 'auto'
        allowInsecure: true
        traffic: revisionTraffic(site.liveRevisionName)
      }
    }
    template: {
      containers: [
        {
          name: site.name
          image: '${registryServer}/${site.repository}@${site.digest}'
          resources: {
            cpu: json('0.25')
            memory: '0.5Gi'
          }
          probes: [
            {
              type: 'Liveness'
              httpGet: { path: site.probePath, port: 8080 }
              periodSeconds: 20
            }
            {
              type: 'Readiness'
              httpGet: { path: site.probePath, port: 8080 }
              periodSeconds: 10
            }
            {
              type: 'Startup'
              httpGet: { path: site.probePath, port: 8080 }
              periodSeconds: 3
              failureThreshold: 30
            }
          ]
        }
      ]
      scale: {
        minReplicas: 1
        maxReplicas: 4
      }
    }
  }
}]

resource gateway 'Microsoft.App/containerApps@2025-01-01' = if (!empty(gatewayImageDigest)) {
  name: '${prefix}-gateway'
  location: location
  identity: pullIdentity
  properties: {
    environmentId: environmentId
    workloadProfileName: 'Consumption'
    configuration: {
      activeRevisionsMode: 'Multiple'
      registries: registries
      ingress: {
        external: true
        targetPort: 8080
        transport: 'auto'
        allowInsecure: false
        customDomains: empty(customDomainCertificateId) ? [] : [
          {
            name: publicHostname
            certificateId: customDomainCertificateId
            bindingType: 'SniEnabled'
          }
        ]
        traffic: revisionTraffic(gatewayLiveRevisionName)
      }
    }
    template: {
      containers: [
        {
          name: 'gateway'
          image: '${registryServer}/${gatewayImageRepository}@${gatewayImageDigest}'
          env: [
            { name: 'POCKET_API_UPSTREAM', value: '${prefix}-api.internal.${environmentDomain}' }
            { name: 'POCKET_REGISTRATION_UPSTREAM', value: '${prefix}-registration.internal.${environmentDomain}' }
            { name: 'POCKET_WEB_UPSTREAM', value: '${prefix}-web.internal.${environmentDomain}' }
          ]
          resources: {
            cpu: json('0.25')
            memory: '0.5Gi'
          }
          probes: [
            {
              type: 'Liveness'
              httpGet: { path: '/_pocket/gateway-health', port: 8080 }
              periodSeconds: 20
            }
            {
              type: 'Readiness'
              httpGet: { path: '/_pocket/gateway-health', port: 8080 }
              periodSeconds: 10
            }
            {
              type: 'Startup'
              httpGet: { path: '/_pocket/gateway-health', port: 8080 }
              periodSeconds: 3
              failureThreshold: 30
            }
          ]
        }
      ]
      scale: {
        minReplicas: 1
        maxReplicas: 4
      }
    }
  }
}

output gatewayHost string = gateway.?properties.?configuration.?ingress.?fqdn ?? ''
