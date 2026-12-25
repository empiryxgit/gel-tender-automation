from dataclasses import dataclass
import hashlib
from pathlib import Path
import re

from app.config import get_settings


@dataclass
class BlobUploadResult:
    storage_mode: str  # 'azure_blob' | 'mock_local_fallback'
    blob_key: str
    blob_uri: str
    sha256: str
    size_bytes: int
    size_label: str


def format_size(num_bytes: int) -> str:
    if num_bytes >= 1024 * 1024:
        return f'{num_bytes / (1024 * 1024):.2f} MB'
    if num_bytes >= 1024:
        return f'{max(1, round(num_bytes / 1024))} KB'
    return f'{num_bytes} B'


def sanitize_filename(name: str) -> str:
    cleaned = re.sub(r'[^A-Za-z0-9._-]+', '_', name).strip('._')
    return cleaned or 'uploaded_document'


class BlobStorageService:
    """
    Uses Azure Blob Storage when AZURE_STORAGE_CONNECTION_STRING (or account URL + SAS)
    is configured; otherwise stores binary files inside `backend/.local_blob_storage`
    with explicit `mock_local_fallback` labelling.
    """

    def __init__(self) -> None:
        self.settings = get_settings()

    def _get_azure_container_client(self):
        from azure.storage.blob import BlobServiceClient  # type: ignore

        if self.settings.azure_storage_connection_string.strip():
            service = BlobServiceClient.from_connection_string(
                self.settings.azure_storage_connection_string.strip()
            )
        else:
            account_url = self.settings.azure_storage_account_url.strip()
            sas = self.settings.azure_storage_sas_token.strip()
            cred = sas if sas else None
            service = BlobServiceClient(account_url=account_url, credential=cred)

        container = service.get_container_client(self.settings.azure_storage_container_name)
        try:
            container.create_container()
        except Exception:
            pass
        return container

    def upload_bytes(self, blob_key: str, data: bytes, content_type: str = 'application/octet-stream') -> BlobUploadResult:
        sha256 = hashlib.sha256(data).hexdigest()
        size_bytes = len(data)
        size_label = format_size(size_bytes)

        if self.settings.azure_blob_configured:
            container = self._get_azure_container_client()
            blob_client = container.get_blob_client(blob_key)
            blob_client.upload_blob(data, overwrite=True, content_type=content_type)
            return BlobUploadResult(
                storage_mode='azure_blob',
                blob_key=blob_key,
                blob_uri=blob_client.url,
                sha256=sha256,
                size_bytes=size_bytes,
                size_label=size_label,
            )

        # Explicit mock local fallback
        target = self.settings.local_blob_dir / blob_key
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
        return BlobUploadResult(
            storage_mode='mock_local_fallback',
            blob_key=blob_key,
            blob_uri=f'mock-blob://local/{blob_key}',
            sha256=sha256,
            size_bytes=size_bytes,
            size_label=size_label,
        )

    def read_bytes(self, blob_key: str) -> bytes:
        if not blob_key:
            raise FileNotFoundError('No blob key recorded for this document.')

        if self.settings.azure_blob_configured:
            container = self._get_azure_container_client()
            blob_client = container.get_blob_client(blob_key)
            try:
                return blob_client.download_blob().readall()
            except Exception as exc:
                raise FileNotFoundError(f'Blob not found or unreadable at {blob_key}: {exc}') from exc

        target = self.settings.local_blob_dir / blob_key
        if not target.exists():
            raise FileNotFoundError(f'Local fallback blob not found at {blob_key}')
        return target.read_bytes()


blob_storage_service = BlobStorageService()
