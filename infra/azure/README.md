# Gujarat Energy Limited — Azure Container Apps Deployment Guide

> **Notice:** Paid Azure resources are **NOT provisioned automatically**. Run these commands only after explicit customer infrastructure & budget approval.

## 1. Zero-Copy-Paste Azure Provisioning (Create-or-Update via Fixed Names)
[main.bicep](main.bicep) uses **fixed deterministic Azure resource names** (`acrprodgelrag01`, `kv-gel-prod-gelrag01`, `stprodgelrag01`, `cog-gel-di-prod-gelrag01`, `aoai-gel-prod-gelrag01`, `ca-gel-backend-prod`, etc.) and Azure's incremental deployment semantics:
- **If a resource does not exist**, Azure creates it and automatically extracts its endpoints & keys (`listKeys()`) directly into Key Vault (`kv-gel-prod-gelrag01`) and Container App environment variables.
- **If the resource already exists**, Azure updates it in-place rather than failing or duplicating resources.
- **RBAC (`Key Vault Secrets User` + `AcrPull`)** is automatically bound via User-Assigned Managed Identity (`id-gel-apps-prod-gelrag01`) before Container Apps start.

**You only need to provide non-Azure / Entra parameters:**
1. `databaseUrl`: Neon PostgreSQL + `pgvector` connection string
2. `entraClientId`: Microsoft Entra App Registration Client ID (optional on initial staging; automatically enables `ENTRA_VALIDATION_ENABLED=true` when provided; `entraTenantId` defaults to `subscription().tenantId`)

## 2. Build & Push Container Images to Azure Container Registry (ACR)
```bash
ACR_NAME=acrprodgelrag01
TAG=v2.0.0

az acr login --name $ACR_NAME

docker build -f Dockerfile.frontend -t $ACR_NAME.azurecr.io/gel-compliance-frontend:$TAG .
docker build -f backend/Dockerfile.backend -t $ACR_NAME.azurecr.io/gel-compliance-backend:$TAG ./backend
docker build -f backend/Dockerfile.worker -t $ACR_NAME.azurecr.io/gel-compliance-worker:$TAG ./backend

docker push $ACR_NAME.azurecr.io/gel-compliance-frontend:$TAG
docker push $ACR_NAME.azurecr.io/gel-compliance-backend:$TAG
docker push $ACR_NAME.azurecr.io/gel-compliance-worker:$TAG
```

## 3. Preview (`what-if`) & Create/Update All Azure Services
```bash
az group create --name rg-gel-compliance-prod --location centralindia

az deployment group what-if \
  --resource-group rg-gel-compliance-prod \
  --template-file infra/azure/main.bicep \
  --parameters databaseUrl="$DATABASE_URL" \
               entraClientId="$AZURE_ENTRA_CLIENT_ID"
```
Once `what-if` is reviewed and approved, replace `what-if` with `create` to provision or update the entire Azure stack in a single command.

## 5. GitHub Actions Automated CI/CD (`.github/workflows/ci-cd.yml`)

Pushing to `main` triggers [ci-cd.yml](../../.github/workflows/ci-cd.yml), which runs `npm run build` + `pytest -v`, builds and pushes all 3 container images to `acrprodgelrag01.azurecr.io`, updates Key Vault / Azure resources via Bicep, deploys `ca-gel-backend-prod`, `ca-gel-worker-prod`, and `ca-gel-frontend-prod`, and verifies `/healthz` + `/api/v1/health/ready`.

Configure these **GitHub Repository Secrets** (**Settings → Secrets and variables → Actions**):

| Secret Name | Value / Source |
|---|---|
| `AZURE_CLIENT_ID` | App Registration / User-Assigned Managed Identity Client ID with GitHub OIDC Federated Credential + `Contributor` & `User Access Administrator` on `rg-gel-compliance-prod` |
| `AZURE_TENANT_ID` | `b599db86-1b71-4006-b769-9e3e3ed134e0` |
| `AZURE_SUBSCRIPTION_ID` | `28b183c0-0538-4286-b8d3-252f735d6161` |
| `NEON_DATABASE_URL` | Your Neon PostgreSQL + `pgvector` URL (`postgresql://...?sslmode=require`) |
| `AZURE_ENTRA_CLIENT_ID` | *(Optional)* GEL Entra ID App Client ID for end-user SSO (`ENTRA_VALIDATION_ENABLED=true` when set) |

### OIDC Federated Credential Setup (One-Time Azure CLI)
```bash
az ad app create --display-name "github-gel-compliance-cicd"
# Add federated credential for repo <ORG>/<REPO> branch main, assign Contributor + AcrPush + Role Based Access Control Administrator on rg-gel-compliance-prod
```
```bash
cp .env.production.example .env.local
docker compose up -d --build
```
Endpoints:
- Frontend (Nginx): `http://localhost:8080`
- FastAPI Backend API & Readiness: `http://localhost:8000/api/v1/health/ready`
- Backend Prometheus Metrics: `http://localhost:8000/metrics`
- Worker Metrics: `http://localhost:8001/metrics`
- Prometheus UI & Alerts: `http://localhost:9090`
- Grafana Dashboards (`gel_ops`): `http://localhost:3000`
- Loki Logs API: `http://localhost:3100/ready`

## 6. Azure Container Apps Observability (`ca-gel-prometheus-prod` + `ca-gel-grafana-prod`)

Prometheus and Grafana are deployed as Container Apps inside `cae-gel-prod-gelrag01` without paid Azure Managed Grafana/Prometheus add-ons:
- `ca-gel-prometheus-prod` (external HTTPS ingress on port `9090`, toggleable via `exposePrometheusExternally`) scrapes `http://ca-gel-backend-prod/metrics` and `http://ca-gel-worker-prod/metrics` using [prometheus.azure.yml](../../monitoring/prometheus/prometheus.azure.yml) and [alerts.yml](../../monitoring/prometheus/alerts.yml).
- `ca-gel-grafana-prod` (external HTTPS ingress on port `3000`, `grafanaFqdn` Bicep output) connects internally to `http://ca-gel-prometheus-prod` and pre-loads the **Gujarat Energy — Tender Compliance Assistant Operations & AI Observability** dashboard plus Prometheus Explore.
- Grafana credentials: username `gel_ops`, password stored in Key Vault `kv-gel-prod-gelrag01` secret `grafana-admin-password` (override via optional GitHub secret `GRAFANA_ADMIN_PASSWORD`).
- Container stdout JSON logs remain searchable in Azure Log Analytics Workspace `law-gel-prod-gelrag01`.
