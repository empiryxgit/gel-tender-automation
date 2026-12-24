@description('Primary Azure region for Container Apps, Storage, Key Vault, ACR, and Document Intelligence')
param location string = 'centralindia'

@description('Azure OpenAI region (eastus has verified Standard quota for gpt-4o and text-embedding-3-small)')
param openAiLocation string = 'eastus'

@description('Environment prefix (staging or prod)')
@allowed(['staging', 'prod'])
param environment string = 'prod'

@description('Fixed unique suffix for deterministic resource naming (re-running updates existing resources)')
param suffix string = 'gelrag01'

@secure()
@description('REQUIRED (External - Neon): Neon PostgreSQL + pgvector connection string')
param databaseUrl string

@description('OPTIONAL (Microsoft Entra ID): Entra Application Client ID (auto-disables Entra enforcement only if left blank)')
param entraClientId string = ''

@description('Microsoft Entra Tenant ID (defaults automatically to current Azure subscription tenant)')
param entraTenantId string = subscription().tenantId

@description('Azure OpenAI Chat Deployment Name (created automatically in Bicep)')
param azureOpenAiChatDeployment string = 'gpt-4o'

@description('Azure OpenAI Embedding Deployment Name (created automatically in Bicep)')
param azureOpenAiEmbeddingDeployment string = 'text-embedding-3-small'

@description('Blob Container Name for GEL Tender, KB & Bidder documents')
param storageContainerName string = 'gel-tender-documents'

@description('Container image tag deployed from Azure Container Registry')
param imageTag string = 'v2.0.0'

@description('Deploy Container Apps (set false on initial bootstrap before ACR images are pushed, then true)')
param deployContainerApps bool = true

@secure()
@description('Grafana admin password (stored in Key Vault; override via GRAFANA_ADMIN_PASSWORD secret if desired)')
param grafanaAdminPassword string = 'GelOps@2026!'

@description('Expose Prometheus UI externally (true allows direct browser access; set false for internal-only)')
param exposePrometheusExternally bool = true

// Fixed deterministic Azure resource names:
// Re-running `az deployment group create` updates these existing resources rather than recreating them.
var rawStorageName = toLower('st${environment}${suffix}')
var storageAccountName = take(rawStorageName, 24)
var acrName = toLower(take('acr${environment}${suffix}', 50))
var kvName = take('kv-gel-${environment}-${suffix}', 24)
var identityName = 'id-gel-apps-${environment}-${suffix}'
var docIntelName = 'cog-gel-di-${environment}-${suffix}'
var openAiName = 'aoai-gel-${environment}-${suffix}'
var logWsName = 'law-gel-${environment}-${suffix}'
var caeName = 'cae-gel-${environment}-${suffix}'
var backendAppName = 'ca-gel-backend-${environment}'
var workerAppName = 'ca-gel-worker-${environment}'
var frontendAppName = 'ca-gel-frontend-${environment}'
var prometheusAppName = 'ca-gel-prometheus-${environment}'
var grafanaAppName = 'ca-gel-grafana-${environment}'

// Built-in Azure RBAC Role Definition IDs
var keyVaultSecretsUserRoleId = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '4633458b-17de-408a-b874-0445c86b69e6')
var acrPullRoleId = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '7f951dda-4ed3-4680-a7ca-43fe172d538d')

// ---------------------------------------------------------------------------
// 1. Fixed User-Assigned Managed Identity (eliminates first-deploy RBAC races)
// ---------------------------------------------------------------------------
resource appIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: identityName
  location: location
}

// ---------------------------------------------------------------------------
// 2. Azure Blob Storage Account & Container (auto-provisioned + updated)
// ---------------------------------------------------------------------------
resource storageAccount 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  name: storageAccountName
  location: location
  sku: {
    name: 'Standard_LRS'
  }
  kind: 'StorageV2'
  properties: {
    minimumTlsVersion: 'TLS1_2'
    allowBlobPublicAccess: false
    supportsHttpsTrafficOnly: true
  }
}

resource blobService 'Microsoft.Storage/storageAccounts/blobServices@2023-05-01' = {
  parent: storageAccount
  name: 'default'
}

resource storageContainer 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  parent: blobService
  name: storageContainerName
  properties: {
    publicAccess: 'None'
  }
}

// ---------------------------------------------------------------------------
// 3. Azure AI Document Intelligence (auto-provisioned + updated)
// ---------------------------------------------------------------------------
resource docIntel 'Microsoft.CognitiveServices/accounts@2023-05-01' = {
  name: docIntelName
  location: location
  kind: 'FormRecognizer'
  sku: {
    name: 'S0'
  }
  properties: {
    customSubDomainName: docIntelName
    publicNetworkAccess: 'Enabled'
  }
}

// ---------------------------------------------------------------------------
// 4. Azure OpenAI Service + Chat/Embedding Deployments (auto-provisioned)
// ---------------------------------------------------------------------------
resource openAi 'Microsoft.CognitiveServices/accounts@2023-05-01' = {
  name: openAiName
  location: openAiLocation
  kind: 'OpenAI'
  sku: {
    name: 'S0'
  }
  properties: {
    customSubDomainName: openAiName
    publicNetworkAccess: 'Enabled'
  }
}

resource openAiChatModel 'Microsoft.CognitiveServices/accounts/deployments@2023-05-01' = {
  parent: openAi
  name: azureOpenAiChatDeployment
  sku: {
    name: 'Standard'
    capacity: 30
  }
  properties: {
    model: {
      format: 'OpenAI'
      name: 'gpt-4o'
      version: '2024-11-20'
    }
  }
}

resource openAiEmbedModel 'Microsoft.CognitiveServices/accounts/deployments@2023-05-01' = {
  parent: openAi
  name: azureOpenAiEmbeddingDeployment
  dependsOn: [openAiChatModel]
  sku: {
    name: 'Standard'
    capacity: 30
  }
  properties: {
    model: {
      format: 'OpenAI'
      name: 'text-embedding-3-small'
      version: '1'
    }
  }
}

// ---------------------------------------------------------------------------
// 5. Azure Container Registry & Key Vault (all Azure keys written automatically)
// ---------------------------------------------------------------------------
resource acr 'Microsoft.ContainerRegistry/registries@2023-07-01' = {
  name: acrName
  location: location
  sku: {
    name: 'Standard'
  }
  properties: {
    adminUserEnabled: false
  }
}

resource logAnalytics 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: logWsName
  location: location
  properties: {
    sku: {
      name: 'PerGB2018'
    }
    retentionInDays: 90
  }
}

resource keyVault 'Microsoft.KeyVault/vaults@2023-07-01' = {
  name: kvName
  location: location
  properties: {
    tenantId: subscription().tenantId
    enableRbacAuthorization: true
    enableSoftDelete: true
    sku: {
      family: 'A'
      name: 'standard'
    }
  }
}

// External secret provided once by operator (Neon PostgreSQL)
resource secretDbUrl 'Microsoft.KeyVault/vaults/secrets@2023-07-01' = {
  parent: keyVault
  name: 'database-url'
  properties: {
    value: databaseUrl
  }
}

// Auto-generated / rotated Azure credentials pushed directly into Key Vault by Bicep
resource secretStorageConn 'Microsoft.KeyVault/vaults/secrets@2023-07-01' = {
  parent: keyVault
  name: 'azure-storage-connection-string'
  properties: {
    value: 'DefaultEndpointsProtocol=https;AccountName=${storageAccount.name};AccountKey=${storageAccount.listKeys().keys[0].value};EndpointSuffix=${az.environment().suffixes.storage}'
  }
}

resource secretDocIntelKey 'Microsoft.KeyVault/vaults/secrets@2023-07-01' = {
  parent: keyVault
  name: 'azure-doc-intel-key'
  properties: {
    value: docIntel.listKeys().key1
  }
}

resource secretAoaiKey 'Microsoft.KeyVault/vaults/secrets@2023-07-01' = {
  parent: keyVault
  name: 'azure-openai-api-key'
  properties: {
    value: openAi.listKeys().key1
  }
}

resource secretGrafanaPassword 'Microsoft.KeyVault/vaults/secrets@2023-07-01' = {
  parent: keyVault
  name: 'grafana-admin-password'
  properties: {
    value: grafanaAdminPassword
  }
}

// ---------------------------------------------------------------------------
// 6. Declarative RBAC Assignments (Key Vault Secrets User + AcrPull)
// ---------------------------------------------------------------------------
resource kvSecretsUserRole 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(keyVault.id, appIdentity.id, keyVaultSecretsUserRoleId)
  scope: keyVault
  properties: {
    roleDefinitionId: keyVaultSecretsUserRoleId
    principalId: appIdentity.properties.principalId
    principalType: 'ServicePrincipal'
  }
}

resource acrPullRole 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(acr.id, appIdentity.id, acrPullRoleId)
  scope: acr
  properties: {
    roleDefinitionId: acrPullRoleId
    principalId: appIdentity.properties.principalId
    principalType: 'ServicePrincipal'
  }
}

// ---------------------------------------------------------------------------
// 7. Azure Container Apps Environment & Services
// ---------------------------------------------------------------------------
resource cae 'Microsoft.App/managedEnvironments@2024-03-01' = {
  name: caeName
  location: location
  properties: {
    appLogsConfiguration: {
      destination: 'log-analytics'
      logAnalyticsConfiguration: {
        customerId: logAnalytics.properties.customerId
        sharedKey: logAnalytics.listKeys().primarySharedKey
      }
    }
  }
}

resource backendApp 'Microsoft.App/containerApps@2024-03-01' = if (deployContainerApps) {
  name: backendAppName
  location: location
  dependsOn: [
    kvSecretsUserRole
    acrPullRole
    storageContainer
    openAiEmbedModel
  ]
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: {
      '${appIdentity.id}': {}
    }
  }
  properties: {
    managedEnvironmentId: cae.id
    configuration: {
      ingress: {
        external: false
        targetPort: 8000
        allowInsecure: true
      }
      registries: [
        {
          server: acr.properties.loginServer
          identity: appIdentity.id
        }
      ]
      secrets: [
        {
          name: 'database-url'
          keyVaultUrl: secretDbUrl.properties.secretUri
          identity: appIdentity.id
        }
        {
          name: 'aoai-key'
          keyVaultUrl: secretAoaiKey.properties.secretUri
          identity: appIdentity.id
        }
        {
          name: 'doc-intel-key'
          keyVaultUrl: secretDocIntelKey.properties.secretUri
          identity: appIdentity.id
        }
        {
          name: 'storage-conn'
          keyVaultUrl: secretStorageConn.properties.secretUri
          identity: appIdentity.id
        }
      ]
    }
    template: {
      containers: [
        {
          name: 'gel-backend'
          image: '${acr.properties.loginServer}/gel-compliance-backend:${imageTag}'
          resources: {
            cpu: json('1.0')
            memory: '2Gi'
          }
          env: [
            { name: 'APP_ENV', value: environment }
            { name: 'API_HOST', value: '0.0.0.0' }
            { name: 'API_PORT', value: '8000' }
            { name: 'CORS_ORIGINS', value: 'https://${frontendAppName}.${cae.properties.defaultDomain},http://localhost:5173' }
            { name: 'LOG_FORMAT', value: 'json' }
            { name: 'DATABASE_URL', secretRef: 'database-url' }
            { name: 'AZURE_STORAGE_CONTAINER_NAME', value: storageContainerName }
            { name: 'AZURE_STORAGE_CONNECTION_STRING', secretRef: 'storage-conn' }
            { name: 'AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT', value: docIntel.properties.endpoint }
            { name: 'AZURE_DOCUMENT_INTELLIGENCE_KEY', secretRef: 'doc-intel-key' }
            { name: 'AZURE_OPENAI_ENDPOINT', value: openAi.properties.endpoint }
            { name: 'AZURE_OPENAI_API_KEY', secretRef: 'aoai-key' }
            { name: 'AZURE_OPENAI_CHAT_DEPLOYMENT', value: azureOpenAiChatDeployment }
            { name: 'AZURE_OPENAI_EMBEDDING_DEPLOYMENT', value: azureOpenAiEmbeddingDeployment }
            { name: 'ENTRA_VALIDATION_ENABLED', value: !empty(entraClientId) ? 'true' : 'false' }
            { name: 'AZURE_ENTRA_TENANT_ID', value: entraTenantId }
            { name: 'AZURE_ENTRA_CLIENT_ID', value: entraClientId }
          ]
          probes: [
            {
              type: 'Startup'
              httpGet: { path: '/api/v1/health/live', port: 8000 }
              initialDelaySeconds: 2
              periodSeconds: 5
              timeoutSeconds: 5
              failureThreshold: 12
            }
            {
              type: 'Liveness'
              httpGet: { path: '/api/v1/health/live', port: 8000 }
              initialDelaySeconds: 10
              periodSeconds: 30
              timeoutSeconds: 5
              failureThreshold: 3
            }
            {
              type: 'Readiness'
              httpGet: { path: '/api/v1/health/ready', port: 8000 }
              initialDelaySeconds: 3
              periodSeconds: 15
              timeoutSeconds: 10
              failureThreshold: 4
            }
          ]
        }
      ]
      scale: {
        minReplicas: 2
        maxReplicas: 6
      }
    }
  }
}

resource workerApp 'Microsoft.App/containerApps@2024-03-01' = if (deployContainerApps) {
  name: workerAppName
  location: location
  dependsOn: [
    kvSecretsUserRole
    acrPullRole
    storageContainer
    openAiEmbedModel
  ]
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: {
      '${appIdentity.id}': {}
    }
  }
  properties: {
    managedEnvironmentId: cae.id
    configuration: {
      ingress: {
        external: false
        targetPort: 8001
        allowInsecure: true
      }
      registries: [
        {
          server: acr.properties.loginServer
          identity: appIdentity.id
        }
      ]
      secrets: [
        {
          name: 'database-url'
          keyVaultUrl: secretDbUrl.properties.secretUri
          identity: appIdentity.id
        }
        {
          name: 'aoai-key'
          keyVaultUrl: secretAoaiKey.properties.secretUri
          identity: appIdentity.id
        }
        {
          name: 'doc-intel-key'
          keyVaultUrl: secretDocIntelKey.properties.secretUri
          identity: appIdentity.id
        }
        {
          name: 'storage-conn'
          keyVaultUrl: secretStorageConn.properties.secretUri
          identity: appIdentity.id
        }
      ]
    }
    template: {
      containers: [
        {
          name: 'gel-worker'
          image: '${acr.properties.loginServer}/gel-compliance-worker:${imageTag}'
          resources: {
            cpu: json('1.0')
            memory: '2Gi'
          }
          env: [
            { name: 'APP_ENV', value: environment }
            { name: 'LOG_FORMAT', value: 'json' }
            { name: 'DATABASE_URL', secretRef: 'database-url' }
            { name: 'AZURE_STORAGE_CONTAINER_NAME', value: storageContainerName }
            { name: 'AZURE_STORAGE_CONNECTION_STRING', secretRef: 'storage-conn' }
            { name: 'AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT', value: docIntel.properties.endpoint }
            { name: 'AZURE_DOCUMENT_INTELLIGENCE_KEY', secretRef: 'doc-intel-key' }
            { name: 'AZURE_OPENAI_ENDPOINT', value: openAi.properties.endpoint }
            { name: 'AZURE_OPENAI_API_KEY', secretRef: 'aoai-key' }
            { name: 'AZURE_OPENAI_CHAT_DEPLOYMENT', value: azureOpenAiChatDeployment }
            { name: 'AZURE_OPENAI_EMBEDDING_DEPLOYMENT', value: azureOpenAiEmbeddingDeployment }
          ]
          probes: [
            {
              type: 'Liveness'
              httpGet: { path: '/health', port: 8001 }
              initialDelaySeconds: 10
              periodSeconds: 30
              timeoutSeconds: 5
              failureThreshold: 3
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

resource frontendApp 'Microsoft.App/containerApps@2024-03-01' = if (deployContainerApps) {
  name: frontendAppName
  location: location
  dependsOn: [
    acrPullRole
    backendApp
  ]
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: {
      '${appIdentity.id}': {}
    }
  }
  properties: {
    managedEnvironmentId: cae.id
    configuration: {
      ingress: {
        external: true
        targetPort: 80
      }
      registries: [
        {
          server: acr.properties.loginServer
          identity: appIdentity.id
        }
      ]
    }
    template: {
      containers: [
        {
          name: 'gel-frontend'
          image: '${acr.properties.loginServer}/gel-compliance-frontend:${imageTag}'
          resources: {
            cpu: json('0.5')
            memory: '1Gi'
          }
          env: [
            { name: 'BACKEND_UPSTREAM', value: 'http://${backendAppName}' }
          ]
          probes: [
            {
              type: 'Liveness'
              httpGet: { path: '/healthz', port: 80 }
              periodSeconds: 30
            }
          ]
        }
      ]
      scale: {
        minReplicas: 2
        maxReplicas: 5
      }
    }
  }
}

// ---------------------------------------------------------------------------
// 8. Observability Stack Inside Container Apps Environment (Prometheus + Grafana)
// ---------------------------------------------------------------------------
resource prometheusApp 'Microsoft.App/containerApps@2024-03-01' = if (deployContainerApps) {
  name: prometheusAppName
  location: location
  dependsOn: [
    acrPullRole
    backendApp
    workerApp
  ]
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: {
      '${appIdentity.id}': {}
    }
  }
  properties: {
    managedEnvironmentId: cae.id
    configuration: {
      ingress: {
        external: exposePrometheusExternally
        targetPort: 9090
        allowInsecure: true
      }
      registries: [
        {
          server: acr.properties.loginServer
          identity: appIdentity.id
        }
      ]
    }
    template: {
      containers: [
        {
          name: 'gel-prometheus'
          image: '${acr.properties.loginServer}/gel-compliance-prometheus:${imageTag}'
          resources: {
            cpu: json('0.5')
            memory: '1Gi'
          }
          probes: [
            {
              type: 'Liveness'
              httpGet: { path: '/-/healthy', port: 9090 }
              initialDelaySeconds: 10
              periodSeconds: 30
              timeoutSeconds: 5
              failureThreshold: 3
            }
            {
              type: 'Readiness'
              httpGet: { path: '/-/ready', port: 9090 }
              initialDelaySeconds: 5
              periodSeconds: 15
              timeoutSeconds: 5
              failureThreshold: 4
            }
          ]
        }
      ]
      scale: {
        minReplicas: 1
        maxReplicas: 1
      }
    }
  }
}

resource grafanaApp 'Microsoft.App/containerApps@2024-03-01' = if (deployContainerApps) {
  name: grafanaAppName
  location: location
  dependsOn: [
    kvSecretsUserRole
    acrPullRole
    prometheusApp
  ]
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: {
      '${appIdentity.id}': {}
    }
  }
  properties: {
    managedEnvironmentId: cae.id
    configuration: {
      ingress: {
        external: true
        targetPort: 3000
      }
      registries: [
        {
          server: acr.properties.loginServer
          identity: appIdentity.id
        }
      ]
      secrets: [
        {
          name: 'grafana-admin-password'
          keyVaultUrl: secretGrafanaPassword.properties.secretUri
          identity: appIdentity.id
        }
      ]
    }
    template: {
      containers: [
        {
          name: 'gel-grafana'
          image: '${acr.properties.loginServer}/gel-compliance-grafana:${imageTag}'
          resources: {
            cpu: json('0.5')
            memory: '1Gi'
          }
          env: [
            { name: 'GF_SECURITY_ADMIN_USER', value: 'gel_ops' }
            { name: 'GF_SECURITY_ADMIN_PASSWORD', secretRef: 'grafana-admin-password' }
            { name: 'GF_USERS_ALLOW_SIGN_UP', value: 'false' }
            { name: 'GF_SERVER_ROOT_URL', value: 'https://${grafanaAppName}.${cae.properties.defaultDomain}' }
            { name: 'PROMETHEUS_URL', value: 'http://${prometheusAppName}' }
          ]
          probes: [
            {
              type: 'Liveness'
              httpGet: { path: '/api/health', port: 3000 }
              initialDelaySeconds: 15
              periodSeconds: 30
              timeoutSeconds: 5
              failureThreshold: 3
            }
            {
              type: 'Readiness'
              httpGet: { path: '/api/health', port: 3000 }
              initialDelaySeconds: 10
              periodSeconds: 15
              timeoutSeconds: 5
              failureThreshold: 4
            }
          ]
        }
      ]
      scale: {
        minReplicas: 1
        maxReplicas: 1
      }
    }
  }
}

output frontendFqdn string = deployContainerApps ? (frontendApp.?properties.?configuration.?ingress.?fqdn ?? '') : ''
output grafanaFqdn string = deployContainerApps ? (grafanaApp.?properties.?configuration.?ingress.?fqdn ?? '') : ''
output prometheusInternalFqdn string = deployContainerApps ? (prometheusApp.?properties.?configuration.?ingress.?fqdn ?? '') : ''
output acrLoginServer string = acr.properties.loginServer
output keyVaultUri string = keyVault.properties.vaultUri
output storageAccountName string = storageAccount.name
output docIntelEndpoint string = docIntel.properties.endpoint
output openAiEndpoint string = openAi.properties.endpoint
output managedIdentityClientId string = appIdentity.properties.clientId
