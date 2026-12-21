from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_ROOT = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(BACKEND_ROOT / '.env'),
        env_file_encoding='utf-8',
        extra='ignore',
    )

    app_env: str = 'development'
    api_host: str = '127.0.0.1'
    api_port: int = 8000
    cors_origins: str = 'http://localhost:5173,http://127.0.0.1:5173'

    # Database: Neon PostgreSQL + pgvector URL or empty for local SQLite fallback
    database_url: str = ''

    # Azure Blob Storage
    azure_storage_connection_string: str = ''
    azure_storage_account_url: str = ''
    azure_storage_sas_token: str = ''
    azure_storage_container_name: str = 'gel-tender-documents'

    # Azure AI Document Intelligence
    azure_document_intelligence_endpoint: str = ''
    azure_document_intelligence_key: str = ''

    # Azure OpenAI (Embeddings + Chat Generation)
    azure_openai_endpoint: str = ''
    azure_openai_api_key: str = ''
    azure_openai_api_version: str = '2024-10-21'
    azure_openai_chat_deployment: str = ''
    azure_openai_embedding_deployment: str = ''
    azure_openai_embedding_dimensions: int = 1536

    # Auth transition & Microsoft Entra ID OIDC / JWT verification
    entra_validation_enabled: bool = False
    azure_entra_tenant_id: str = ''
    azure_entra_client_id: str = ''
    jwt_public_key_pem: str = ''
    jwt_test_secret: str = ''

    # Observability & Worker configuration
    log_format: str = 'json'
    worker_poll_interval_sec: float = 2.0
    worker_metrics_port: int = 8001

    # Local fallback directory for blob bytes when Azure credentials are absent
    local_blob_dir: Path = BACKEND_ROOT / '.local_blob_storage'
    local_sqlite_path: Path = BACKEND_ROOT / 'gel_compliance_dev.db'

    @property
    def effective_database_url(self) -> str:
        url = self.database_url.strip()
        if url:
            if url.startswith('postgresql://'):
                return url.replace('postgresql://', 'postgresql+psycopg://', 1)
            return url
        return f'sqlite:///{self.local_sqlite_path.as_posix()}'

    @property
    def database_mode(self) -> Literal['postgresql', 'sqlite_local_dev_fallback']:
        url = self.database_url.strip().lower()
        if url.startswith('postgres'):
            return 'postgresql'
        return 'sqlite_local_dev_fallback'

    @property
    def neon_pgvector_configured(self) -> bool:
        return self.database_mode == 'postgresql'

    @property
    def azure_blob_configured(self) -> bool:
        return bool(
            self.azure_storage_connection_string.strip()
            or (self.azure_storage_account_url.strip() and self.azure_storage_sas_token.strip())
        )

    @property
    def blob_storage_mode(self) -> Literal['azure_blob', 'mock_local_fallback']:
        return 'azure_blob' if self.azure_blob_configured else 'mock_local_fallback'

    @property
    def doc_intel_configured(self) -> bool:
        return bool(
            self.azure_document_intelligence_endpoint.strip()
            and self.azure_document_intelligence_key.strip()
        )

    @property
    def extraction_mode(self) -> Literal['azure_document_intelligence', 'mock_fallback_parser']:
        return 'azure_document_intelligence' if self.doc_intel_configured else 'mock_fallback_parser'

    @property
    def azure_openai_configured(self) -> bool:
        return bool(
            self.azure_openai_endpoint.strip()
            and self.azure_openai_api_key.strip()
            and self.azure_openai_chat_deployment.strip()
            and self.azure_openai_embedding_deployment.strip()
        )

    @property
    def rag_integration_ready(self) -> bool:
        return self.neon_pgvector_configured and self.azure_openai_configured

    @property
    def missing_rag_credentials(self) -> list[str]:
        missing: list[str] = []
        if not self.neon_pgvector_configured:
            missing.append('DATABASE_URL (Neon PostgreSQL + pgvector)')
        if not self.azure_openai_endpoint.strip():
            missing.append('AZURE_OPENAI_ENDPOINT')
        if not self.azure_openai_api_key.strip():
            missing.append('AZURE_OPENAI_API_KEY')
        if not self.azure_openai_chat_deployment.strip():
            missing.append('AZURE_OPENAI_CHAT_DEPLOYMENT')
        if not self.azure_openai_embedding_deployment.strip():
            missing.append('AZURE_OPENAI_EMBEDDING_DEPLOYMENT')
        return missing

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(',') if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
