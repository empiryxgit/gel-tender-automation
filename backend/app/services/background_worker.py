from datetime import datetime, timezone
import time

from app.config import get_settings
from app.core.logging_config import logger
from app.database import SessionLocal
from app.models import (
    DocumentExtractionModel,
    KnowledgeActivityModel,
    KnowledgeDocumentModel,
    KnowledgeVersionModel,
    TenderActivityModel,
    TenderDocumentModel,
    TenderDocumentVersionModel,
    TenderModel,
)
from app.services.blob_storage import blob_storage_service
from app.services.doc_extractor import ExtractionProcessingError, extract_document_content
from app.services.metrics import (
    BACKGROUND_JOBS_IN_PROGRESS,
    BACKGROUND_JOBS_TOTAL,
    BACKGROUND_JOB_DURATION_SECONDS,
    DOCUMENT_PROCESSING_FAILURES_TOTAL,
)
from app.services.rag_service import index_document_into_pgvector


def _now_label() -> str:
    return datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M IST')


def process_document_extraction_job(
    owner_type: str,
    owner_doc_id: str,
    version: str,
    file_name: str,
    file_format: str,
    blob_key: str,
    actor_name: str,
    parent_tender_id: str | None = None,
) -> None:
    """
    Background worker stage:
    Blob Storage Read -> Document Extraction -> Metadata & Pages/Tables -> Database -> Status Update.
    """
    db = SessionLocal()
    t0 = time.perf_counter()
    BACKGROUND_JOBS_IN_PROGRESS.inc()
    try:
        extraction = (
            db.query(DocumentExtractionModel)
            .filter(
                DocumentExtractionModel.owner_type == owner_type,
                DocumentExtractionModel.owner_doc_id == owner_doc_id,
                DocumentExtractionModel.version == version,
            )
            .first()
        )
        if not extraction:
            return

        # Step 1: Transition to Processing
        extraction.status = 'Processing'
        _sync_parent_status(db, owner_type, owner_doc_id, version, status='Processing')
        db.commit()

        # Step 2: Fetch binary bytes from Blob Storage (Azure Blob or Local Fallback)
        raw_bytes = blob_storage_service.read_bytes(blob_key)

        # Step 3: Execute Azure AI Document Intelligence or explicit Fallback Parser
        result = extract_document_content(raw_bytes, file_name, file_format)

        # Step 4: Persist extracted pages, BOQ tables & metadata
        extraction.status = 'Processed'
        extraction.extraction_mode = result.extraction_mode
        extraction.is_mock_extraction = result.is_mock_extraction
        extraction.ocr_required_detected = result.ocr_required_detected
        extraction.page_count = result.page_count
        extraction.table_count = len(result.tables)
        extraction.summary_text = result.summary_text
        extraction.pages_json = result.pages
        extraction.tables_json = result.tables
        extraction.error_message = None

        _sync_parent_status(
            db,
            owner_type,
            owner_doc_id,
            version,
            status='Processed',
            page_count=result.page_count,
            extraction_mode=result.extraction_mode,
            pages_preview=result.pages[:5],
            parent_tender_id=parent_tender_id,
            actor_name=actor_name,
            file_name=file_name,
            summary_text=result.summary_text,
        )
        db.commit()

        # Step 5: Automatically chunk + embed into Neon pgvector ONLY if real Azure OpenAI + Neon configured
        if get_settings().rag_integration_ready:
            index_document_into_pgvector(
                db,
                owner_type=owner_type,
                owner_doc_id=owner_doc_id,
                version=version,
            )

        BACKGROUND_JOBS_TOTAL.labels(owner_type=owner_type, status='Processed').inc()
        BACKGROUND_JOB_DURATION_SECONDS.labels(owner_type=owner_type).observe(time.perf_counter() - t0)
        logger.info(
            'Background extraction job completed',
            extra={'event_type': 'background_job', 'worker_job': f'{owner_type}:{owner_doc_id}:{version}'},
        )

    except (ExtractionProcessingError, FileNotFoundError, Exception) as exc:
        err_msg = str(exc)
        BACKGROUND_JOBS_TOTAL.labels(owner_type=owner_type, status='Failed').inc()
        BACKGROUND_JOB_DURATION_SECONDS.labels(owner_type=owner_type).observe(time.perf_counter() - t0)
        DOCUMENT_PROCESSING_FAILURES_TOTAL.labels(owner_type=owner_type, reason=type(exc).__name__).inc()
        logger.error(
            f'Background extraction job failed: {err_msg}',
            extra={'event_type': 'document_processing_failure', 'worker_job': f'{owner_type}:{owner_doc_id}:{version}'},
        )
        extraction = (
            db.query(DocumentExtractionModel)
            .filter(
                DocumentExtractionModel.owner_type == owner_type,
                DocumentExtractionModel.owner_doc_id == owner_doc_id,
                DocumentExtractionModel.version == version,
            )
            .first()
        )
        if extraction:
            extraction.status = 'Failed'
            extraction.error_message = err_msg
        _sync_parent_status(
            db,
            owner_type,
            owner_doc_id,
            version,
            status='Failed',
            error_message=err_msg,
            parent_tender_id=parent_tender_id,
            actor_name=actor_name,
            file_name=file_name,
        )
        db.commit()
    finally:
        BACKGROUND_JOBS_IN_PROGRESS.dec()
        db.close()


def _sync_parent_status(
    db,
    owner_type: str,
    owner_doc_id: str,
    version: str,
    status: str,
    page_count: int | None = None,
    extraction_mode: str | None = None,
    error_message: str | None = None,
    pages_preview: list | None = None,
    parent_tender_id: str | None = None,
    actor_name: str = 'Background Worker',
    file_name: str = '',
    summary_text: str = '',
) -> None:
    if owner_type == 'tender_doc':
        doc = db.query(TenderDocumentModel).filter(TenderDocumentModel.id == owner_doc_id).first()
        if doc:
            doc.processing_status = status
            doc.error_message = error_message
            if page_count is not None:
                doc.pages = page_count
            if extraction_mode is not None:
                doc.extraction_mode = extraction_mode
        ver = (
            db.query(TenderDocumentVersionModel)
            .filter(
                TenderDocumentVersionModel.document_id == owner_doc_id,
                TenderDocumentVersionModel.version == version,
            )
            .first()
        )
        if ver:
            ver.processing_status = status
            ver.error_message = error_message
            if page_count is not None:
                ver.page_count = page_count
            if extraction_mode is not None:
                ver.extraction_mode = extraction_mode

        if status in ('Processed', 'Failed') and parent_tender_id:
            tender = db.query(TenderModel).filter(TenderModel.id == parent_tender_id).first()
            if tender:
                tender.last_updated = _now_label()
                if status == 'Processed':
                    tender.document_status = 'Complete'
                    detail = f'{file_name} ({version}) extracted ({page_count}p) via {extraction_mode}. {summary_text}'
                    action = 'Document Extraction Completed'
                else:
                    detail = f'{file_name} ({version}) extraction failed: {error_message}'
                    action = 'Document Extraction Failed'
                db.add(
                    TenderActivityModel(
                        event_id=f'act-{int(datetime.now(timezone.utc).timestamp() * 1000)}',
                        tender_id=parent_tender_id,
                        timestamp=_now_label(),
                        actor=actor_name,
                        action=action,
                        detail=detail,
                    )
                )

    elif owner_type == 'kb_doc':
        kb = db.query(KnowledgeDocumentModel).filter(KnowledgeDocumentModel.id == owner_doc_id).first()
        if kb:
            kb.processing_status = status
            kb.error_message = error_message
            if extraction_mode is not None:
                kb.extraction_mode = extraction_mode
            if status == 'Processed' and pages_preview:
                kb.sample_pages_json = pages_preview
            if status == 'Processed' and kb.approval_status in ('Uploaded', 'Processing'):
                kb.approval_status = 'Under Review'
            kb.last_updated = _now_label()

        ver = (
            db.query(KnowledgeVersionModel)
            .filter(
                KnowledgeVersionModel.kb_doc_id == owner_doc_id,
                KnowledgeVersionModel.version == version,
            )
            .first()
        )
        if ver:
            ver.processing_status = status
            ver.error_message = error_message
            if extraction_mode is not None:
                ver.extraction_mode = extraction_mode
            if status == 'Processed' and pages_preview:
                ver.sample_content = pages_preview[0].get('content', '')[:500]
            if status == 'Processed' and ver.approval_status in ('Uploaded', 'Processing'):
                ver.approval_status = 'Under Review'

        if status in ('Processed', 'Failed'):
            db.add(
                KnowledgeActivityModel(
                    event_id=f'ka-{int(datetime.now(timezone.utc).timestamp() * 1000)}',
                    kb_doc_id=owner_doc_id,
                    timestamp=_now_label(),
                    actor='Document Intelligence Worker',
                    action='KB Extraction Completed' if status == 'Processed' else 'KB Extraction Failed',
                    detail=(
                        f'Extracted {page_count}p for {file_name} ({version}) via {extraction_mode}.'
                        if status == 'Processed'
                        else f'Extraction error on {file_name}: {error_message}'
                    ),
                )
            )
