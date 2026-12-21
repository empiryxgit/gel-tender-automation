# Gujarat Energy Limited — Tender Compliance Assistant
# Platform & Environment Parameter Configuration Guide

This single reference document lists every configuration parameter required across **Neon**, **Microsoft Azure** (Blob Storage, Document Intelligence, OpenAI, Entra ID, Container Apps, Key Vault, Container Registry), **Docker Compose**, and **Grafana / Prometheus** monitoring for the Tender Compliance Assistant.

Source-of-truth definitions:
- Backend settings loader: [config.py](backend/app/config.py)
- Production env template: [.env.production.example](.env.production.example)
- Azure IaC blueprint: [main.bicep](infra/azure/main.bicep)
- Container staging stack: [docker-compose.yml](docker-compose.yml)

---

## How Minimal-Input Azure Bicep Works (Create-or-Update Mode)

In [infra/azure/main.bicep](infra/azure/main.bicep), **all Azure-native resources use fixed deterministic names and are created or updated automatically by Bicep** (`az deployment group create`). You do **not** need to manually create Storage, Document Intelligence, OpenAI keys, or RBAC role assignments in the Azure Portal:

- **What Bicep creates/updates & wires automatically:** Azure Storage (`st<env><suffix>`) + Blob Container, Azure AI Document Intelligence (`cog-gel-di-<env>-<suffix>`), Azure OpenAI (`aoai-gel-<env>-<suffix>` + `gpt-4o` & `text-embedding-3-small`), Azure Container Registry, Azure Key Vault, Managed Identity + `Key Vault Secrets User` / `AcrPull` RBAC, and Container Apps (`backend`, `worker`, `frontend`) with all Azure endpoints and `listKeys()` pushed straight to Key Vault.
- **What ONLY you provide to Bicep:** `databaseUrl` (from Neon, external to Azure) and `entraClientId` (from Entra App Registration; `entraTenantId` defaults automatically to `subscription().tenantId`).

---

## Quick Platform Summary Matrix

| Platform / Service | Purpose in Application | Key Parameters / Secrets |
|---|---|---|
| **Neon PostgreSQL + `pgvector`** | Primary operational database (`tenders`, `audit_logs`, `department_tasks`, etc.) and vector embeddings store (`document_chunks`) | `DATABASE_URL` (`database-url` in Key Vault) |
| **Azure Blob Storage** | Durable object storage for original tender PDFs/DOCX/XLSX, Knowledge Base files, and bidder envelopes | `AZURE_STORAGE_CONNECTION_STRING` (or `AZURE_STORAGE_ACCOUNT_URL` + `AZURE_STORAGE_SAS_TOKEN`), `AZURE_STORAGE_CONTAINER_NAME` |
| **Azure AI Document Intelligence** | Native text extraction, scanned PDF OCR, and structured BOQ/table extraction | `AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT`, `AZURE_DOCUMENT_INTELLIGENCE_KEY` |
| **Azure OpenAI Service** | Vector embeddings (`1536` dims) and grounded `Urja Samvaad` chat completions | `AZURE_OPENAI_ENDPOINT`, `AZURE_OPENAI_API_KEY`, `AZURE_OPENAI_API_VERSION`, `AZURE_OPENAI_CHAT_DEPLOYMENT`, `AZURE_OPENAI_EMBEDDING_DEPLOYMENT`, `AZURE_OPENAI_EMBEDDING_DIMENSIONS` |
| **Microsoft Entra ID** | Enterprise SSO & RS256 JWKS Bearer token authentication | `ENTRA_VALIDATION_ENABLED`, `AZURE_ENTRA_TENANT_ID`, `AZURE_ENTRA_CLIENT_ID` |
| **Azure Key Vault & ACR & Container Apps** | Managed secrets, container image registry, hosting & scaling for Frontend, Backend, and Worker | `location`, `environment`, `suffix`, `imageTag` in [main.bicep](infra/azure/main.bicep) |
| **Backend & Worker Runtime** | Server host/port, CORS policy, structured JSON logging, worker polling & metrics port | `APP_ENV`, `API_HOST`, `API_PORT`, `CORS_ORIGINS`, `LOG_FORMAT`, `WORKER_POLL_INTERVAL_SEC`, `WORKER_METRICS_PORT` |
| **Docker Compose & Grafana** | Local staging Postgres password and Grafana operator credentials | `POSTGRES_PASSWORD`, `GRAFANA_ADMIN_USER`, `GRAFANA_ADMIN_PASSWORD` |

---

## 1. Neon (Serverless PostgreSQL + `pgvector`)

**Where to set / obtain in Neon Console:**
1. Create a **Neon Project** (PostgreSQL 16+) in a region closest to Azure India Central.
2. Open **Connection Details**, select **Pooled connection** (recommended for Container Apps / multi-worker FastAPI), and copy the connection string with `sslmode=require`.
3. Ensure `pgvector` extension creation is allowed — on startup, [database.py](backend/app/database.py) automatically executes `CREATE EXTENSION IF NOT EXISTS vector` when `DATABASE_URL` starts with `postgres`.

| Env Variable | Bicep Parameter | Key Vault Secret | Default / Fallback | Description |
|---|---|---|---|---|
| `DATABASE_URL` | `databaseUrl` | `database-url` | Empty (`sqlite:///.../gel_compliance_dev.db`) | Format: `postgresql+psycopg://<USER>:<PASSWORD>@<NEON_HOST>/<DB_NAME>?sslmode=require` |

---

## 2. Azure Blob Storage

**Where to set / obtain in Azure Portal:**
1. Open **Storage accounts → Create** (Standard LRS/GRS, TLS 1.2+, Private or Firewalled in production).
2. Under **Data storage → Containers**, create container `gel-tender-documents`.
3. Under **Security + networking → Access keys**, copy **Connection string** (recommended), **or** generate an account/container SAS token under **Shared access signature**.

| Env Variable | Bicep Parameter | Key Vault Secret | Default / Fallback | Description |
|---|---|---|---|---|
| `AZURE_STORAGE_CONNECTION_STRING` | `azureStorageConnectionString` | `azure-storage-connection-string` | Empty (uses `backend/.local_blob_storage`) | Full Azure Storage account connection string (preferred). |
| `AZURE_STORAGE_ACCOUNT_URL` | — | — | Empty | Optional alternative to connection string: `https://<STORAGE_ACCOUNT>.blob.core.windows.net` |
| `AZURE_STORAGE_SAS_TOKEN` | — | — | Empty | Optional SAS token paired with `AZURE_STORAGE_ACCOUNT_URL` (requires read/write/create). |
| `AZURE_STORAGE_CONTAINER_NAME` | — | — | `gel-tender-documents` | Blob container name storing tender, KB, and bidder documents. |

---

## 3. Azure AI Document Intelligence

**Where to set / obtain in Azure Portal:**
1. Open **Azure AI services → Document Intelligence → Create** (`S0` tier for production PDFs/OCR).
2. Go to **Resource Management → Keys and Endpoint**.
3. Copy **Endpoint** and **KEY 1**.

| Env Variable | Bicep Parameter | Key Vault Secret | Default / Fallback | Description |
|---|---|---|---|---|
| `AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT` | `azureDocIntelEndpoint` | — | Empty | Example: `https://<DOC_INTEL_RESOURCE>.cognitiveservices.azure.com/` |
| `AZURE_DOCUMENT_INTELLIGENCE_KEY` | `azureDocIntelKey` | `azure-doc-intel-key` | Empty (`mock_fallback_parser`: `pypdf`/`docx`/`openpyxl` without OCR) | API Key for `prebuilt-layout` / `prebuilt-read` extraction and scanned PDF OCR. |

---

## 4. Azure OpenAI Service (`Urja Samvaad` RAG & Embeddings)

**Where to set / obtain in Azure AI Foundry / Azure OpenAI Studio:**
1. Create an **Azure OpenAI** resource in Azure Portal.
2. Open **Azure OpenAI Studio → Deployments** and deploy:
   - **Chat Completion Model** (e.g., `gpt-4o`)
   - **Embedding Model** (e.g., `text-embedding-3-small` with output dimensions `1536`)
3. Copy **Endpoint** and **Key 1** from **Azure Portal → Keys and Endpoint**, along with exact deployment names.

| Env Variable | Bicep Parameter | Key Vault Secret | Default / Fallback | Description |
|---|---|---|---|---|
| `AZURE_OPENAI_ENDPOINT` | `azureOpenAiEndpoint` | — | Empty | Example: `https://<AOAI_RESOURCE>.openai.azure.com/` |
| `AZURE_OPENAI_API_KEY` | `azureOpenAiApiKey` | `azure-openai-api-key` | Empty (RAG returns HTTP `503 unconfigured`) | Azure OpenAI API Key. |
| `AZURE_OPENAI_API_VERSION` | — | — | `2024-10-21` | REST API version used by `AzureChatOpenAI` and `AzureOpenAIEmbeddings`. |
| `AZURE_OPENAI_CHAT_DEPLOYMENT` | `azureOpenAiChatDeployment` | — (Bicep default `gpt-4o`) | Empty | Exact deployment name of the chat model. |
| `AZURE_OPENAI_EMBEDDING_DEPLOYMENT` | `azureOpenAiEmbeddingDeployment` | — (Bicep default `text-embedding-3-small`) | Empty | Exact deployment name of the embedding model. |
| `AZURE_OPENAI_EMBEDDING_DIMENSIONS` | — | — | `1536` | Must match `Vector(1536)` column definition in [models.py](backend/app/models.py). |

---

## 5. Microsoft Entra ID (Authentication & JWT Verification)

**Where to set / obtain in Microsoft Entra Admin Center:**
1. Go to **Microsoft Entra ID → App registrations → New registration**.
2. Register the Tender Compliance Assistant app, configure **Authentication** redirect URIs (`https://<frontendFqdn>`), and ensure ID/Access tokens include `preferred_username` / `email` / `upn`.
3. From **Overview**, copy **Directory (tenant) ID** and **Application (client) ID**.

| Env Variable | Bicep Parameter | Key Vault Secret | Default / Fallback | Description |
|---|---|---|---|---|
| `ENTRA_VALIDATION_ENABLED` | Set `'true'` in `main.bicep` | — | `false` (dev `X-User-Id` mode) | Must be `true` in production; enforces `Authorization: Bearer <JWT>`. |
| `AZURE_ENTRA_TENANT_ID` | `entraTenantId` | — | Empty | Tenant GUID used for issuer (`https://login.microsoftonline.com/<tenant>/v2.0`) and JWKS key lookup. |
| `AZURE_ENTRA_CLIENT_ID` | `entraClientId` | — | Empty | Application (Client) GUID validated as the expected JWT `aud` claim. |
| `JWT_PUBLIC_KEY_PEM` | — | — | Empty | Optional RSA public key PEM override for isolated CI/test validation (leave empty in production). |
| `JWT_TEST_SECRET` | — | — | Empty | Optional HS256 secret for isolated local tests only (never set in production). |

---

## 6. Azure Infrastructure, Backend & Worker Runtime

**Where to set:** Azure deployment CLI parameters for [main.bicep](infra/azure/main.bicep), `backend/.env` for local runs, or Container App environment variables.

| Parameter | Platform / File | Default Value | Description |
|---|---|---|---|
| `location` | Azure Bicep | `centralindia` | Target Azure region for ACR, Key Vault, Log Analytics, and Container Apps. |
| `environment` | Azure Bicep | `prod` (`staging` \| `prod`) | Resource naming and environment prefix. |
| `suffix` | Azure Bicep | `gelrag01` | Globally unique suffix for ACR (`acr<env><suffix>`) and Key Vault (`kv-gel-<env>-<suffix>`). |
| `imageTag` | Azure Bicep | `v2.0.0` | Container image tag pulled from Azure Container Registry. |
| `APP_ENV` | Backend & Worker Env | `development` | Set to `production` or `staging` in deployed containers. |
| `API_HOST` | Backend Env | `127.0.0.1` | Set to `0.0.0.0` inside Docker / Azure Container Apps. |
| `API_PORT` | Backend Env | `8000` | FastAPI listen port (serves API, `/api/v1/health/*`, and `/metrics`). |
| `CORS_ORIGINS` | Backend Env | `http://localhost:5173,http://127.0.0.1:5173` | Comma-separated allowed origins (set to `https://<frontendFqdn>` in production). |
| `LOG_FORMAT` | Backend & Worker Env | `json` | Emits structured JSON logs compatible with Loki / Promtail / Azure Log Analytics. |
| `WORKER_POLL_INTERVAL_SEC` | Worker Env | `2.0` | Polling interval in seconds for queued `Uploaded` extraction jobs in [worker.py](backend/app/worker.py). |
| `WORKER_METRICS_PORT` | Worker Env | `8001` | Prometheus `/metrics` & `/health` port exposed by the standalone worker container. |

---

## 7. Local Docker Compose & Grafana Monitoring

**Where to set:** Root `.env` alongside [docker-compose.yml](docker-compose.yml) when running containerized staging locally (`docker compose up -d --build`).

| Parameter | Service(s) | Default (Local Only) | Description |
|---|---|---|---|
| `POSTGRES_PASSWORD` | `postgres`, `backend`, `worker` | `change_me_local_only` | Password for containerized `pgvector/pgvector:pg16` database `gel_compliance`. |
| `GRAFANA_ADMIN_USER` | `grafana` | `gel_ops` | Grafana operator login username (`http://localhost:3000`). |
| `GRAFANA_ADMIN_PASSWORD` | `grafana` | `change_me_grafana` | Grafana operator login password (override before shared staging). |

---

## 8. Azure Key Vault RBAC Checklist (Production Go-Live)

> **Zero Manual Key Copy:** Once [main.bicep](infra/azure/main.bicep) runs, Azure endpoints & keys are populated inside Azure Key Vault (`kv-gel-<env>-<suffix>`) automatically, and `Key Vault Secrets User` + `AcrPull` RBAC roles are granted to `id-gel-apps-<env>-<suffix>`. Only `databaseUrl` (Neon) and `entraClientId` (Entra ID App Registration) are external inputs.
