# GEL Tender Compliance Assistant — Phase 2 & Phase 3 Backend (FastAPI + Neon pgvector + Azure OpenAI)

## Implemented Architecture
- **Web API:** FastAPI (`app/main.py`, `app/routers/tenders.py`, `app/routers/knowledge.py`, `app/routers/rag.py`)
- **Database & Vector Store:** SQLAlchemy 2.0 + `pgvector` (`app/models.py`, `DocumentChunkModel` with `Vector(1536)`) targeting **Neon PostgreSQL** (`DATABASE_URL=postgresql+psycopg://...`). Automatically runs `CREATE EXTENSION IF NOT EXISTS vector` on startup when `DATABASE_URL` points to PostgreSQL. Falls back to local SQLite (`gel_compliance_dev.db`) when `DATABASE_URL` is unset, and advertises `database_mode: "sqlite_local_dev_fallback"` and `neon_pgvector_configured: false` via `/api/v1/system/integrations`.
- **Blob Storage (`app/services/blob_storage.py`):** Uses `azure-storage-blob` when `AZURE_STORAGE_CONNECTION_STRING` or `AZURE_STORAGE_ACCOUNT_URL + AZURE_STORAGE_SAS_TOKEN` is configured. Otherwise stores binaries in `backend/.local_blob_storage/` labeled `storage_mode: "mock_local_fallback"`.
- **Document Extraction & Background Worker (`app/services/doc_extractor.py`, `app/services/background_worker.py`):**
  - Pipeline: `Upload -> Blob Storage -> Background Processing -> Extraction -> Metadata -> Database -> Status Update -> Auto pgvector Indexing (when configured)`.
  - Uses `azure-ai-documentintelligence` (`prebuilt-layout`) when `AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT` and `AZURE_DOCUMENT_INTELLIGENCE_KEY` are configured.
  - Otherwise runs an explicitly labeled fallback parser (`extraction_mode: "mock_fallback_parser"`, `is_mock_extraction: true`) using `pypdf`, `python-docx`, and `openpyxl`.
- **Phase 3 RAG & 9-Layer AI Guardrails (`app/services/chunker.py`, `app/services/guardrails.py`, `app/services/rag_service.py`, `app/routers/rag.py`):**
  - Chunking (`RecursiveCharacterTextSplitter`, 900/150 overlap) preserving page numbers, clause/section headings, version, department, approval, applicability, and effective/expiry dates.
  - `AzureOpenAIEmbeddingAdapter` & `AzureOpenAIChatAdapter` integrated with Neon `pgvector` cosine distance search.
  - Enforces strict credential honesty gate (`HTTP 503`, `rag_integration_ready: false`) whenever Neon `pgvector` or Azure OpenAI credentials are missing.
  - Guardrails: prompt injection blocking, untrusted document sanitization, RBAC + department isolation, approved-only + applicability + effective/expiry date filtering, strict citation validation, confidence scoring, insufficient-evidence refusal, and sensitive-data redaction.
- **RBAC & Department Enforcement (`app/core/security.py`):** Enforces per-submenu action permissions (`view`, `create`, `edit`, `delete`, `approve`, `export`) and department isolation (`HTTP 403`) on every Tender, Knowledge Base, and RAG endpoint, logging denials to `audit_logs`.

## Setup Instructions (Production Credentials)
1. Copy `backend/.env.example` to `backend/.env`.
2. Set Neon PostgreSQL + `pgvector` connection string:
   ```
   DATABASE_URL=postgresql+psycopg://user:password@ep-xxx.neon.tech/neondb?sslmode=require
   ```
3. Set Azure Blob Storage:
   ```
   AZURE_STORAGE_CONNECTION_STRING=DefaultEndpointsProtocol=https;AccountName=...;AccountKey=...;EndpointSuffix=core.windows.net
   AZURE_STORAGE_CONTAINER_NAME=gel-tender-documents
   ```
4. Set Azure AI Document Intelligence:
   ```
   AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT=https://<your-resource>.cognitiveservices.azure.com/
   AZURE_DOCUMENT_INTELLIGENCE_KEY=<your-key>
   ```
5. Set Azure OpenAI (Chat + Embeddings):
   ```
   AZURE_OPENAI_ENDPOINT=https://<your-resource>.openai.azure.com/
   AZURE_OPENAI_API_KEY=<your-key>
   AZURE_OPENAI_API_VERSION=2024-10-21
   AZURE_OPENAI_CHAT_DEPLOYMENT=<your-chat-deployment>
   AZURE_OPENAI_EMBEDDING_DEPLOYMENT=<your-embedding-deployment>
   AZURE_OPENAI_EMBEDDING_DIMENSIONS=1536
   ```

## Local Run & Verification
```powershell
cd backend
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```
Run backend integration tests:
```powershell
.\.venv\Scripts\python.exe -m pytest -v
```
