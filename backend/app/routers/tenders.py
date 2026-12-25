from datetime import datetime, timezone
from pathlib import Path
from typing import Any
import uuid

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, Response, UploadFile, status
from sqlalchemy.orm import Session, selectinload

from app.core.security import UserContext, get_current_user_ctx, record_security_or_workflow_audit, require_permission
from app.database import get_db
from app.models import (
    DepartmentModel,
    DocumentExtractionModel,
    PolicyConflictModel,
    PolicyDecisionAuditModel,
    TenderActivityModel,
    TenderDocumentModel,
    TenderDocumentVersionModel,
    TenderModel,
    TenderPolicyMappingModel,
    TenderSpecificConditionModel,
)
from app.routers.policy_applicability import (
    serialize_condition,
    serialize_conflict,
    serialize_decision_audit,
    serialize_mapping,
)
from app.schemas import (
    ApiActionResult,
    DocumentExtractionResponse,
    TenderCommentPayload,
    TenderMetadataUpdatePayload,
    TenderRegisterPayload,
)
from app.services.background_worker import process_document_extraction_job
from app.services.blob_storage import blob_storage_service, sanitize_filename
from app.services.policy_engine import sync_tender_policy_applicability

router = APIRouter(prefix='/api/v1/tenders', tags=['Tender Management'])

ALLOWED_EXTENSIONS = {'.pdf': 'PDF', '.docx': 'DOCX', '.doc': 'DOCX', '.xlsx': 'XLSX', '.xls': 'XLS'}


def _now_label() -> str:
    return datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M IST')


def _serialize_tender(t: TenderModel, db: Session | None = None) -> dict[str, Any]:
    mappings = (
        db.query(TenderPolicyMappingModel).filter(TenderPolicyMappingModel.tender_id == t.id).all()
        if db is not None
        else []
    )
    conditions = (
        db.query(TenderSpecificConditionModel).filter(TenderSpecificConditionModel.tender_id == t.id).all()
        if db is not None
        else []
    )
    conflicts = (
        db.query(PolicyConflictModel).filter(PolicyConflictModel.tender_id == t.id).all()
        if db is not None
        else []
    )
    audits = (
        db.query(PolicyDecisionAuditModel)
        .filter(PolicyDecisionAuditModel.tender_id == t.id)
        .order_by(PolicyDecisionAuditModel.created_at.desc())
        .all()
        if db is not None
        else []
    )
    return {
        'id': t.id,
        'referenceNo': t.reference_no,
        'title': t.title,
        'departmentId': t.department_id,
        'category': t.category,
        'procurementCategory': t.procurement_category,
        'procurementType': t.procurement_type,
        'procurementMethod': t.procurement_method,
        'estimatedValueCr': t.estimated_value_cr,
        'publicationDate': t.publication_date,
        'submissionDeadline': t.submission_deadline,
        'locationJurisdiction': t.location_jurisdiction,
        'specialConditionsText': t.special_conditions_text,
        'classificationConfirmed': t.classification_confirmed,
        'analysisNeedsRevalidation': t.analysis_needs_revalidation,
        'documentStatus': t.document_status,
        'analysisStatus': t.analysis_status,
        'assignedOfficer': t.assigned_officer,
        'lastUpdated': t.last_updated,
        'overdueReview': t.overdue_review,
        'ruleReferences': t.rule_references_json or [],
        'comments': t.comments_json or [],
        'policyMappings': [serialize_mapping(m) for m in mappings],
        'tenderConditions': [serialize_condition(c) for c in conditions],
        'policyConflicts': [serialize_conflict(cf) for cf in conflicts],
        'policyDecisionAudits': [serialize_decision_audit(a) for a in audits],
        'documents': [
            {
                'id': d.id,
                'name': d.name,
                'format': d.format,
                'size': d.size,
                'uploadedAt': d.uploaded_at,
                'uploadedBy': d.uploaded_by,
                'pages': d.pages,
                'currentVersion': d.current_version,
                'processingStatus': d.processing_status,
                'storageMode': d.storage_mode,
                'extractionMode': d.extraction_mode,
                'blobUri': d.blob_uri,
                'sha256': d.sha256,
                'errorMessage': d.error_message,
                'versions': [
                    {
                        'version': v.version,
                        'uploadedAt': v.uploaded_at,
                        'uploadedBy': v.uploaded_by,
                        'notes': v.notes,
                        'size': v.size,
                        'processingStatus': v.processing_status,
                        'storageMode': v.storage_mode,
                        'extractionMode': v.extraction_mode,
                        'pageCount': v.page_count,
                        'errorMessage': v.error_message,
                    }
                    for v in sorted(d.versions, key=lambda x: x.id, reverse=True)
                ],
            }
            for d in t.documents
        ],
        'activityHistory': [
            {
                'id': a.event_id,
                'timestamp': a.timestamp,
                'actor': a.actor,
                'action': a.action,
                'detail': a.detail,
            }
            for a in sorted(t.activity_items, key=lambda x: x.id, reverse=True)
        ],
    }


def _load_tender(db: Session, tender_id: str) -> TenderModel:
    tender = (
        db.query(TenderModel)
        .options(
            selectinload(TenderModel.documents).selectinload(TenderDocumentModel.versions),
            selectinload(TenderModel.activity_items),
        )
        .filter(TenderModel.id == tender_id)
        .first()
    )
    if not tender:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f'Tender "{tender_id}" not found.')
    return tender


@router.get('')
def list_tenders(
    search: str = '',
    department_id: str = 'ALL',
    doc_status: str = 'ALL',
    analysis_status: str = 'ALL',
    officer: str = 'ALL',
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
):
    require_permission(db, ctx, 'tender-list', 'view', resource_ref='TENDER-LIST')
    if department_id != 'ALL' and department_id not in ctx.accessible_department_ids:
        require_permission(db, ctx, 'tender-list', 'view', department_id=department_id, resource_ref='TENDER-LIST')

    query = (
        db.query(TenderModel)
        .options(
            selectinload(TenderModel.documents).selectinload(TenderDocumentModel.versions),
            selectinload(TenderModel.activity_items),
        )
        .filter(TenderModel.department_id.in_(list(ctx.accessible_department_ids)))
    )
    if department_id != 'ALL':
        query = query.filter(TenderModel.department_id == department_id)
    if doc_status != 'ALL':
        query = query.filter(TenderModel.document_status == doc_status)
    if analysis_status != 'ALL':
        query = query.filter(TenderModel.analysis_status == analysis_status)
    if officer != 'ALL':
        query = query.filter(TenderModel.assigned_officer == officer)

    tenders = query.order_by(TenderModel.created_at.desc()).all()
    if search.strip():
        q = search.strip().lower()
        tenders = [
            t
            for t in tenders
            if q in t.reference_no.lower() or q in t.title.lower() or q in t.assigned_officer.lower()
        ]
    return {'items': [_serialize_tender(t, db) for t in tenders], 'total': len(tenders)}


@router.post('', status_code=status.HTTP_201_CREATED)
def register_tender(
    payload: TenderRegisterPayload,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
):
    require_permission(db, ctx, 'tender-list', 'create', department_id=payload.departmentId, resource_ref=payload.referenceNo)
    existing = db.query(TenderModel).filter(TenderModel.reference_no == payload.referenceNo.strip()).first()
    if existing:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f'Tender reference "{payload.referenceNo}" already exists.')
    dept = db.query(DepartmentModel).filter(DepartmentModel.id == payload.departmentId).first()
    if not dept:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f'Invalid departmentId "{payload.departmentId}".')

    tid = f'tnd-{int(datetime.now(timezone.utc).timestamp() * 1000)}'
    now = _now_label()
    tender = TenderModel(
        id=tid,
        reference_no=payload.referenceNo.strip(),
        title=payload.title.strip(),
        department_id=payload.departmentId,
        category=payload.category.strip(),
        procurement_category=payload.procurementCategory.strip(),
        procurement_type=payload.procurementType.strip(),
        procurement_method=payload.procurementMethod.strip(),
        estimated_value_cr=payload.estimatedValueCr,
        publication_date=payload.publicationDate,
        submission_deadline=payload.submissionDeadline,
        location_jurisdiction=payload.locationJurisdiction.strip(),
        special_conditions_text=payload.specialConditionsText.strip(),
        classification_confirmed=True,
        analysis_needs_revalidation=False,
        document_status='Draft Intake',
        analysis_status='Not Started',
        assigned_officer=payload.assignedOfficer.strip(),
        last_updated=now,
        overdue_review=False,
        rule_references_json=[],
        comments_json=[],
    )
    db.add(tender)
    db.flush()
    sync_tender_policy_applicability(db, tender, actor_name=ctx.user.name, preserve_manual_overrides=False)
    db.add(
        TenderActivityModel(
            event_id=f'act-{int(datetime.now(timezone.utc).timestamp() * 1000)}',
            tender_id=tid,
            timestamp=now,
            actor=ctx.user.name,
            action='Existing Tender Registered',
            detail='Added existing tender package via backend API for compliance intake',
        )
    )
    record_security_or_workflow_audit(
        db, ctx, f'Registered Existing Tender ({tender.reference_no})', tender.reference_no,
        tender.department_id, 'New Intake', 'Draft Intake',
    )
    db.commit()
    return _serialize_tender(_load_tender(db, tid), db)


@router.get('/{tender_id}')
def get_tender_detail(
    tender_id: str,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
):
    tender = _load_tender(db, tender_id)
    require_permission(db, ctx, 'tender-list', 'view', department_id=tender.department_id, resource_ref=tender.reference_no)
    return _serialize_tender(tender, db)


@router.patch('/{tender_id}')
def update_tender_metadata(
    tender_id: str,
    payload: TenderMetadataUpdatePayload,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
):
    tender = _load_tender(db, tender_id)
    require_permission(db, ctx, 'tender-list', 'edit', department_id=tender.department_id, resource_ref=tender.reference_no)

    prev_status = tender.document_status
    classification_changed = False
    if payload.category is not None:
        tender.category = payload.category
    if payload.procurementCategory is not None and payload.procurementCategory != tender.procurement_category:
        tender.procurement_category = payload.procurementCategory
        classification_changed = True
    if payload.procurementType is not None and payload.procurementType != tender.procurement_type:
        tender.procurement_type = payload.procurementType
        classification_changed = True
    if payload.procurementMethod is not None and payload.procurement_method != payload.procurementMethod:
        tender.procurement_method = payload.procurementMethod
        classification_changed = True
    if payload.estimatedValueCr is not None and abs(payload.estimatedValueCr - tender.estimated_value_cr) > 1e-6:
        tender.estimated_value_cr = payload.estimatedValueCr
        classification_changed = True
    if payload.publicationDate is not None and payload.publicationDate != tender.publication_date:
        tender.publication_date = payload.publicationDate
        classification_changed = True
    if payload.locationJurisdiction is not None and payload.locationJurisdiction != tender.location_jurisdiction:
        tender.location_jurisdiction = payload.locationJurisdiction
        classification_changed = True
    if payload.specialConditionsText is not None and payload.specialConditionsText != tender.special_conditions_text:
        tender.special_conditions_text = payload.specialConditionsText
        classification_changed = True
    if payload.assignedOfficer is not None:
        tender.assigned_officer = payload.assignedOfficer
    if payload.submissionDeadline is not None:
        tender.submission_deadline = payload.submissionDeadline
    if payload.documentStatus is not None:
        tender.document_status = payload.documentStatus
    if payload.analysisStatus is not None:
        tender.analysis_status = payload.analysisStatus
    tender.last_updated = _now_label()

    if classification_changed:
        sync_tender_policy_applicability(
            db,
            tender,
            actor_name=ctx.user.name,
            preserve_manual_overrides=True,
            flag_revalidation_if_analyzed=(tender.analysis_status in ('Completed', 'Review In Progress', 'Approved')),
        )

    db.add(
        TenderActivityModel(
            event_id=f'act-{int(datetime.now(timezone.utc).timestamp() * 1000)}',
            tender_id=tender.id,
            timestamp=_now_label(),
            actor=ctx.user.name,
            action='Metadata Updated',
            detail=f'Updated metadata fields (Doc Status: {tender.document_status}, Officer: {tender.assigned_officer})',
        )
    )
    record_security_or_workflow_audit(
        db, ctx, f'Updated Tender Metadata ({tender.reference_no})', tender.reference_no,
        tender.department_id, prev_status, tender.document_status,
    )
    db.commit()
    return _serialize_tender(_load_tender(db, tender.id), db)


@router.delete('/{tender_id}', response_model=ApiActionResult)
def delete_tender(
    tender_id: str,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
):
    tender = _load_tender(db, tender_id)
    require_permission(db, ctx, 'tender-list', 'delete', department_id=tender.department_id, resource_ref=tender.reference_no)
    ref = tender.reference_no
    dept_id = tender.department_id
    status_prev = tender.analysis_status
    db.delete(tender)
    record_security_or_workflow_audit(db, ctx, f'Deleted Tender Record ({ref})', ref, dept_id, status_prev, 'Deleted')
    db.commit()
    return ApiActionResult(message=f'Deleted tender {ref}.')


@router.post('/{tender_id}/documents', status_code=status.HTTP_201_CREATED)
async def upload_tender_document(
    tender_id: str,
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    notes: str = Form(default='Uploaded tender package document'),
    doc_id: str | None = Form(default=None),
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
):
    tender = _load_tender(db, tender_id)
    require_permission(db, ctx, 'tender-list', 'create', department_id=tender.department_id, resource_ref=tender.reference_no)

    filename = sanitize_filename(file.filename or 'tender_document.pdf')
    ext = Path(filename).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f'Unsupported file type "{ext}". Allowed formats: PDF, DOCX, XLSX.',
        )
    file_format = ALLOWED_EXTENSIONS[ext]
    data = await file.read()
    if len(data) == 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail='Uploaded file is empty (0 bytes).')

    now = _now_label()

    # Locate existing doc by explicit doc_id or matching filename for auto-versioning
    existing_doc = None
    if doc_id:
        existing_doc = (
            db.query(TenderDocumentModel)
            .filter(TenderDocumentModel.id == doc_id, TenderDocumentModel.tender_id == tender_id)
            .first()
        )
    if not existing_doc:
        existing_doc = (
            db.query(TenderDocumentModel)
            .filter(TenderDocumentModel.tender_id == tender_id, TenderDocumentModel.name == filename)
            .first()
        )

    if existing_doc:
        target_doc_id = existing_doc.id
        next_num = len(existing_doc.versions) + 1
        version = f'v{next_num}.0'
    else:
        target_doc_id = f'doc-{int(datetime.now(timezone.utc).timestamp() * 1000)}-{uuid.uuid4().hex[:6]}'
        version = 'v1.0'

    blob_key = f'tenders/{tender_id}/{target_doc_id}/{version}/{filename}'
    blob_res = blob_storage_service.upload_bytes(blob_key, data, content_type=file.content_type or 'application/octet-stream')

    if existing_doc:
        existing_doc.size = blob_res.size_label
        existing_doc.size_bytes = blob_res.size_bytes
        existing_doc.uploaded_at = now
        existing_doc.uploaded_by = ctx.user.name
        existing_doc.current_version = version
        existing_doc.processing_status = 'Uploaded'
        existing_doc.storage_mode = blob_res.storage_mode
        existing_doc.blob_key = blob_res.blob_key
        existing_doc.blob_uri = blob_res.blob_uri
        existing_doc.sha256 = blob_res.sha256
        existing_doc.error_message = None
    else:
        existing_doc = TenderDocumentModel(
            id=target_doc_id,
            tender_id=tender_id,
            name=filename,
            format=file_format,
            size=blob_res.size_label,
            size_bytes=blob_res.size_bytes,
            uploaded_at=now,
            uploaded_by=ctx.user.name,
            pages=0,
            current_version=version,
            processing_status='Uploaded',
            storage_mode=blob_res.storage_mode,
            extraction_mode='pending',
            blob_key=blob_res.blob_key,
            blob_uri=blob_res.blob_uri,
            sha256=blob_res.sha256,
        )
        db.add(existing_doc)

    db.add(
        TenderDocumentVersionModel(
            document_id=target_doc_id,
            version=version,
            uploaded_at=now,
            uploaded_by=ctx.user.name,
            notes=notes,
            size=blob_res.size_label,
            processing_status='Uploaded',
            storage_mode=blob_res.storage_mode,
            extraction_mode='pending',
            blob_key=blob_res.blob_key,
            blob_uri=blob_res.blob_uri,
            sha256=blob_res.sha256,
            page_count=0,
        )
    )
    db.add(
        DocumentExtractionModel(
            owner_type='tender_doc',
            owner_doc_id=target_doc_id,
            version=version,
            file_name=filename,
            file_format=file_format,
            status='Uploaded',
            storage_mode=blob_res.storage_mode,
            extraction_mode='pending',
            is_mock_extraction=True,
        )
    )

    tender.last_updated = now
    tender.document_status = 'Pending Supplements'
    db.add(
        TenderActivityModel(
            event_id=f'act-{int(datetime.now(timezone.utc).timestamp() * 1000)}-{uuid.uuid4().hex[:6]}',
            tender_id=tender_id,
            timestamp=now,
            actor=ctx.user.name,
            action='Document Uploaded (Queued Processing)',
            detail=f'Uploaded {filename} ({version}, {blob_res.size_label}); queued for document processing',
        )
    )
    record_security_or_workflow_audit(
        db, ctx, f'Uploaded Tender Document ({filename} {version})', tender.reference_no,
        tender.department_id, 'Intake', 'Uploaded -> Processing',
    )
    db.commit()

    background_tasks.add_task(
        process_document_extraction_job,
        owner_type='tender_doc',
        owner_doc_id=target_doc_id,
        version=version,
        file_name=filename,
        file_format=file_format,
        blob_key=blob_res.blob_key,
        actor_name=ctx.user.name,
        parent_tender_id=tender_id,
    )

    return {
        'documentId': target_doc_id,
        'version': version,
        'processingStatus': 'Uploaded',
        'storageMode': blob_res.storage_mode,
        'tender': _serialize_tender(_load_tender(db, tender_id), db),
    }


@router.post('/{tender_id}/documents/{doc_id}/versions', status_code=status.HTTP_201_CREATED)
async def upload_tender_document_version(
    tender_id: str,
    doc_id: str,
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    notes: str = Form(default='Revised document version'),
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
):
    return await upload_tender_document(
        tender_id=tender_id,
        background_tasks=background_tasks,
        file=file,
        notes=notes,
        doc_id=doc_id,
        ctx=ctx,
        db=db,
    )


@router.get('/{tender_id}/documents/{doc_id}/extraction', response_model=DocumentExtractionResponse)
def get_tender_document_extraction(
    tender_id: str,
    doc_id: str,
    version: str | None = None,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
):
    tender = _load_tender(db, tender_id)
    require_permission(db, ctx, 'tender-list', 'view', department_id=tender.department_id, resource_ref=tender.reference_no)

    doc = db.query(TenderDocumentModel).filter(TenderDocumentModel.id == doc_id, TenderDocumentModel.tender_id == tender_id).first()
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Document not found.')

    target_ver = version or doc.current_version
    ext = (
        db.query(DocumentExtractionModel)
        .filter(
            DocumentExtractionModel.owner_type == 'tender_doc',
            DocumentExtractionModel.owner_doc_id == doc_id,
            DocumentExtractionModel.version == target_ver,
        )
        .first()
    )
    if not ext:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Extraction record not found for document version.')

    return DocumentExtractionResponse(
        ownerType=ext.owner_type,
        ownerDocId=ext.owner_doc_id,
        version=ext.version,
        fileName=ext.file_name,
        fileFormat=ext.file_format,
        status=ext.status,
        storageMode=ext.storage_mode,
        extractionMode=ext.extraction_mode,
        isMockExtraction=ext.is_mock_extraction,
        ocrRequiredDetected=ext.ocr_required_detected,
        pageCount=ext.page_count,
        tableCount=ext.table_count,
        summaryText=ext.summary_text,
        pages=ext.pages_json or [],
        tables=ext.tables_json or [],
        errorMessage=ext.error_message,
        blobUri=doc.blob_uri,
    )


@router.get('/{tender_id}/documents/{doc_id}/download')
def download_tender_document(
    tender_id: str,
    doc_id: str,
    version: str | None = None,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
):
    tender = _load_tender(db, tender_id)
    require_permission(db, ctx, 'tender-list', 'view', department_id=tender.department_id, resource_ref=tender.reference_no)

    doc = db.query(TenderDocumentModel).filter(TenderDocumentModel.id == doc_id, TenderDocumentModel.tender_id == tender_id).first()
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Document not found.')

    target_blob_key = doc.blob_key
    if version:
        ver_rec = (
            db.query(TenderDocumentVersionModel)
            .filter(TenderDocumentVersionModel.document_id == doc_id, TenderDocumentVersionModel.version == version)
            .first()
        )
        if ver_rec and ver_rec.blob_key:
            target_blob_key = ver_rec.blob_key

    if target_blob_key:
        try:
            raw = blob_storage_service.read_bytes(target_blob_key)
            fmt = (doc.format or '').upper()
            media = (
                'application/pdf'
                if fmt == 'PDF'
                else 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
                if fmt == 'DOCX'
                else 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
                if fmt == 'XLSX'
                else 'application/octet-stream'
            )
            return Response(
                content=raw,
                media_type=media,
                headers={'Content-Disposition': f'inline; filename="{doc.name}"'},
            )
        except FileNotFoundError:
            pass

    # Fallback text manifest for seeded Phase 1 items whose original binaries weren't uploaded via API
    manifest = f'GEL Tender Document Record (Seeded Reference)\nTender: {tender.reference_no}\nDocument: {doc.name}\nVersion: {version or doc.current_version}\n'
    return Response(
        content=manifest.encode('utf-8'),
        media_type='text/plain',
        headers={'Content-Disposition': f'attachment; filename="{doc.name}.manifest.txt"'},
    )


@router.delete('/{tender_id}/documents/{doc_id}', response_model=ApiActionResult)
def delete_tender_document(
    tender_id: str,
    doc_id: str,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
):
    tender = _load_tender(db, tender_id)
    require_permission(db, ctx, 'tender-list', 'delete', department_id=tender.department_id, resource_ref=tender.reference_no)

    doc = db.query(TenderDocumentModel).filter(TenderDocumentModel.id == doc_id, TenderDocumentModel.tender_id == tender_id).first()
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Document not found.')
    doc_name = doc.name
    db.delete(doc)
    db.add(
        TenderActivityModel(
            event_id=f'act-{int(datetime.now(timezone.utc).timestamp() * 1000)}-{uuid.uuid4().hex[:6]}',
            tender_id=tender_id,
            timestamp=_now_label(),
            actor=ctx.user.name,
            action='Document Removed',
            detail=f'Removed document {doc_name}',
        )
    )
    record_security_or_workflow_audit(
        db, ctx, f'Removed Document ({doc_name})', tender.reference_no,
        tender.department_id, 'Present', 'Removed',
    )
    db.commit()
    return ApiActionResult(message=f'Removed document {doc_name}.')


@router.post('/{tender_id}/comments', response_model=ApiActionResult)
def add_tender_comment(
    tender_id: str,
    payload: TenderCommentPayload,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
):
    tender = _load_tender(db, tender_id)
    require_permission(db, ctx, 'tender-list', 'edit', department_id=tender.department_id, resource_ref=tender.reference_no)
    comments = list(tender.comments_json or [])
    comments.insert(
        0,
        {
            'id': f'c-{int(datetime.now(timezone.utc).timestamp() * 1000)}',
            'author': ctx.user.name,
            'role': ', '.join(ctx.role_names),
            'timestamp': _now_label(),
            'message': payload.message.strip(),
        },
    )
    tender.comments_json = comments
    tender.last_updated = _now_label()
    db.commit()
    return ApiActionResult(message='Comment recorded.', data={'comments': comments})


@router.get('/{tender_id}/activity')
def get_tender_activity(
    tender_id: str,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
):
    tender = _load_tender(db, tender_id)
    require_permission(db, ctx, 'tender-list', 'view', department_id=tender.department_id, resource_ref=tender.reference_no)
    return {
        'tenderId': tender.id,
        'referenceNo': tender.reference_no,
        'items': [
            {
                'id': a.event_id,
                'timestamp': a.timestamp,
                'actor': a.actor,
                'action': a.action,
                'detail': a.detail,
            }
            for a in sorted(tender.activity_items, key=lambda x: x.id, reverse=True)
        ],
    }
