"""
Standalone Background Worker entrypoint for Azure Container Apps / Docker Compose.
Polls queued `DocumentExtractionModel(status='Uploaded')` jobs from PostgreSQL/SQLite,
runs extraction + chunking + pgvector indexing, and serves Prometheus `/metrics` & `/health`
on `WORKER_METRICS_PORT` (default 8001).
"""
from http.server import BaseHTTPRequestHandler, HTTPServer
import signal
import threading
import time

from app.config import get_settings
from app.core.logging_config import logger
from app.database import (
    Base,
    SessionLocal,
    engine,
    ensure_pgvector_extension,
    ensure_schema_columns,
    startup_migration_lock,
)
from app.models import (
    DocumentExtractionModel,
    KnowledgeVersionModel,
    TenderDocumentModel,
    TenderDocumentVersionModel,
)
from app.services.background_worker import process_document_extraction_job
from app.services.metrics import render_prometheus_metrics

_STOP_EVENT = threading.Event()


class _WorkerMetricsHandler(BaseHTTPRequestHandler):
    def do_GET(self):  # noqa: N802
        if self.path == '/metrics':
            payload, content_type = render_prometheus_metrics(service_name='worker')
            self.send_response(200)
            self.send_header('Content-Type', content_type)
            self.end_headers()
            self.wfile.write(payload)
        elif self.path in ('/health', '/health/live', '/health/ready'):
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.end_headers()
            self.wfile.write(b'{"status":"ok","service":"gel-compliance-worker"}')
        else:
            self.send_response(404)
            self.end_headers()

    def log_message(self, format, *args):  # noqa: A002
        return


def _start_metrics_server(port: int) -> HTTPServer:
    server = HTTPServer(('0.0.0.0', port), _WorkerMetricsHandler)
    t = threading.Thread(target=server.serve_forever, daemon=True)
    t.start()
    return server


def run_worker_once() -> int:
    """Processes pending Uploaded extraction rows once; returns count processed."""
    db = SessionLocal()
    jobs: list[dict] = []
    try:
        pending = (
            db.query(DocumentExtractionModel)
            .filter(DocumentExtractionModel.status == 'Uploaded')
            .order_by(DocumentExtractionModel.id.asc())
            .limit(10)
            .all()
        )
        for ext in pending:
            blob_key = ''
            parent_tender_id = None
            actor_name = 'GEL Document Worker'
            if ext.owner_type == 'tender_doc':
                ver = (
                    db.query(TenderDocumentVersionModel)
                    .filter(
                        TenderDocumentVersionModel.document_id == ext.owner_doc_id,
                        TenderDocumentVersionModel.version == ext.version,
                    )
                    .first()
                )
                doc = db.query(TenderDocumentModel).filter(TenderDocumentModel.id == ext.owner_doc_id).first()
                blob_key = (ver.blob_key if ver else '') or (doc.blob_key if doc else '')
                parent_tender_id = doc.tender_id if doc else None
                actor_name = ver.uploaded_by if ver else actor_name
            elif ext.owner_type == 'kb_doc':
                ver = (
                    db.query(KnowledgeVersionModel)
                    .filter(
                        KnowledgeVersionModel.kb_doc_id == ext.owner_doc_id,
                        KnowledgeVersionModel.version == ext.version,
                    )
                    .first()
                )
                blob_key = ver.blob_key if ver else ''
                actor_name = ver.uploaded_by if ver else actor_name

            if blob_key:
                jobs.append({
                    'owner_type': ext.owner_type,
                    'owner_doc_id': ext.owner_doc_id,
                    'version': ext.version,
                    'file_name': ext.file_name,
                    'file_format': ext.file_format,
                    'blob_key': blob_key,
                    'actor_name': actor_name,
                    'parent_tender_id': parent_tender_id,
                })
    finally:
        db.close()

    for job in jobs:
        process_document_extraction_job(**job)
    return len(jobs)


def main() -> None:
    settings = get_settings()
    with startup_migration_lock():
        ensure_pgvector_extension()
        Base.metadata.create_all(bind=engine)
        ensure_schema_columns()

    def _handle_sig(_signum, _frame):
        _STOP_EVENT.set()

    signal.signal(signal.SIGTERM, _handle_sig)
    signal.signal(signal.SIGINT, _handle_sig)

    server = _start_metrics_server(settings.worker_metrics_port)
    logger.info(
        f'GEL background document worker started (metrics port {settings.worker_metrics_port})',
        extra={'event_type': 'worker_startup'},
    )
    try:
        while not _STOP_EVENT.is_set():
            try:
                processed = run_worker_once()
                if processed:
                    logger.info(
                        f'Worker processed {processed} extraction job(s)',
                        extra={'event_type': 'worker_poll'},
                    )
            except Exception as exc:
                logger.error(f'Worker loop error: {exc}', extra={'event_type': 'worker_error'})
            _STOP_EVENT.wait(settings.worker_poll_interval_sec)
    finally:
        server.shutdown()


if __name__ == '__main__':
    main()
