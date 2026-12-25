from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, Response, UploadFile, status
from sqlalchemy.orm import Session, selectinload

from app.core.security import UserContext, get_current_user_ctx, record_security_or_workflow_audit, require_permission
from app.database import get_db
from app.models import (
    DepartmentModel,
    DocumentChunkModel,
    DocumentExtractionModel,
    KnowledgeActivityModel,
    KnowledgeApprovalModel,
    KnowledgeDocumentModel,
    KnowledgeVersionModel,
)
from app.schemas import (
    ApiActionResult,
    DocumentExtractionResponse,
    KnowledgeApplicabilityPayload,
    KnowledgeMetadataUpdatePayload,
    KnowledgeReviewPayload,
)
from app.services.background_worker import process_document_extraction_job
from app.services.blob_storage import blob_storage_service, sanitize_filename

router = APIRouter(prefix='/api/v1/knowledge', tags=['Knowledge Base'])

ALLOWED_EXTENSIONS = {'.pdf': 'PDF', '.docx': 'DOCX', '.doc': 'DOCX', '.xlsx': 'XLSX', '.xls': 'XLS'}


def _now_label() -> str:
    return datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M IST')


def _today_iso() -> str:
    return datetime.now(timezone.utc).strftime('%Y-%m-%d')


def _serialize_kb_doc(doc: KnowledgeDocumentModel) -> dict[str, Any]:
    return {
        'id': doc.id,
        'name': doc.name,
        'docType': doc.doc_type,
        'policyCategory': doc.policy_category or doc.doc_type,
        'issuingAuthority': doc.issuing_authority,
        'jurisdiction': doc.jurisdiction,
        'department': doc.department,
        'ruleReference': doc.rule_reference,
        'effectiveDate': doc.effective_date,
        'expiryDate': doc.expiry_date,
        'version': doc.version,
        'approvalStatus': doc.approval_status,
        'minValueCr': doc.min_value_cr,
        'maxValueCr': doc.max_value_cr,
        'supersedesPolicyRef': doc.supersedes_policy_ref,
        'supersededByRef': doc.superseded_by_ref,
        'processingStatus': doc.processing_status,
        'owner': doc.owner,
        'uploadedBy': doc.uploaded_by,
        'lastUpdated': doc.last_updated,
        'fileName': doc.file_name,
        'fileFormat': doc.file_format,
        'procurementCategories': doc.procurement_categories_json or [],
        'keywords': doc.keywords_json or [],
        'summary': doc.summary,
        'applicability': doc.applicability_json or {},
        'samplePages': doc.sample_pages_json or [],
        'storageMode': doc.storage_mode,
        'extractionMode': doc.extraction_mode,
        'blobUri': doc.blob_uri,
        'errorMessage': doc.error_message,
        'versions': [
            {
                'version': v.version,
                'date': v.date,
                'uploadedBy': v.uploaded_by,
                'notes': v.notes,
                'approvalStatus': v.approval_status,
                'effectiveDate': v.effective_date,
                'sampleContent': v.sample_content,
                'processingStatus': v.processing_status,
                'extractionMode': v.extraction_mode,
                'errorMessage': v.error_message,
            }
            for v in sorted(doc.versions, key=lambda x: x.id, reverse=True)
        ],
        'approvalHistory': [
            {
                'id': a.entry_id,
                'submittedBy': a.submitted_by,
                'reviewer': a.reviewer,
                'submissionDate': a.submission_date,
                'reviewDate': a.review_date,
                'decision': a.decision,
                'comments': a.comments,
                'status': a.status,
            }
            for a in sorted(doc.approval_history, key=lambda x: x.id, reverse=True)
        ],
        'activityHistory': [
            {
                'id': act.event_id,
                'timestamp': act.timestamp,
                'actor': act.actor,
                'action': act.action,
                'detail': act.detail,
            }
            for act in sorted(doc.activity_history, key=lambda x: x.id, reverse=True)
        ],
    }


def _resolve_dept_id(db: Session, dept_name: str, fallback_dept_ids: set[str]) -> str:
    if not dept_name or dept_name == 'All Departments':
        return next(iter(fallback_dept_ids), 'dept-proc')
    dept = db.query(DepartmentModel).filter(DepartmentModel.name == dept_name).first()
    return dept.id if dept else next(iter(fallback_dept_ids), 'dept-proc')


def _sync_kb_chunks_metadata(db: Session, doc: KnowledgeDocumentModel) -> None:
    """Propagates approval status, applicability, and effective dates to indexed RAG chunks."""
    dept_norm = (doc.department or '').strip().lower()
    if dept_norm in ('all departments', 'all', 'organization-wide', 'global', ''):
        dept_id = 'ALL'
    else:
        first_tok = (doc.department or '').split(',')[0].strip()
        dept = db.query(DepartmentModel).filter(
            (DepartmentModel.name.ilike(first_tok)) | (DepartmentModel.code.ilike(first_tok))
        ).first()
        dept_id = dept.id if dept else 'dept-proc'

    app_status = (doc.applicability_json or {}).get('applicabilityStatus', 'Applicable')
    db.query(DocumentChunkModel).filter(
        DocumentChunkModel.owner_type == 'kb_doc',
        DocumentChunkModel.owner_doc_id == doc.id,
        DocumentChunkModel.version == doc.version,
    ).update({
        'approval_status': doc.approval_status,
        'applicability_status': app_status,
        'effective_date': doc.effective_date,
        'expiry_date': doc.expiry_date,
        'department_id': dept_id,
        'department_name': doc.department,
        'document_name': doc.name,
        'rule_reference': doc.rule_reference,
    })


def _check_kb_dept_access(db: Session, ctx: UserContext, doc: KnowledgeDocumentModel) -> str:
    if doc.department == 'All Departments':
        return next(iter(ctx.accessible_department_ids), 'dept-proc')
    tokens = [t.strip() for t in doc.department.split(',') if t.strip()]
    depts = db.query(DepartmentModel).filter(DepartmentModel.name.in_(tokens)).all()
    if depts and not any(d.id in ctx.accessible_department_ids for d in depts):
        require_permission(db, ctx, 'kb-library', 'view', department_id=depts[0].id, resource_ref=doc.rule_reference)
    return next((d.id for d in depts if d.id in ctx.accessible_department_ids), next(iter(ctx.accessible_department_ids), 'dept-proc'))


def _load_kb_doc(db: Session, kb_id: str) -> KnowledgeDocumentModel:
    doc = (
        db.query(KnowledgeDocumentModel)
        .options(
            selectinload(KnowledgeDocumentModel.versions),
            selectinload(KnowledgeDocumentModel.approval_history),
            selectinload(KnowledgeDocumentModel.activity_history),
        )
        .filter(KnowledgeDocumentModel.id == kb_id)
        .first()
    )
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f'Knowledge document "{kb_id}" not found.')
    return doc


@router.get('')
def list_knowledge_docs(
    search: str = '',
    doc_type: str = 'ALL',
    department: str = 'ALL',
    approval_status: str = 'ALL',
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
):
    require_permission(db, ctx, 'kb-library', 'view', resource_ref='KB-LIBRARY')
    allowed_dept_names = {
        d.name
        for d in db.query(DepartmentModel).filter(DepartmentModel.id.in_(list(ctx.accessible_department_ids))).all()
    }
    allowed_dept_names.add('All Departments')

    all_docs = (
        db.query(KnowledgeDocumentModel)
        .options(
            selectinload(KnowledgeDocumentModel.versions),
            selectinload(KnowledgeDocumentModel.approval_history),
            selectinload(KnowledgeDocumentModel.activity_history),
        )
        .all()
    )
    docs = [
        d
        for d in all_docs
        if d.department == 'All Departments'
        or any(tok.strip() in allowed_dept_names for tok in (d.department or '').split(','))
    ]

    if doc_type != 'ALL':
        docs = [d for d in docs if d.doc_type == doc_type or d.policy_category == doc_type]
    if department != 'ALL':
        docs = [d for d in docs if department in [tok.strip() for tok in (d.department or '').split(',')] or d.department == department]
    if approval_status != 'ALL':
        docs = [d for d in docs if d.approval_status == approval_status]
    if search.strip():
        q = search.strip().lower()
        docs = [
            d
            for d in docs
            if q in d.name.lower()
            or q in d.rule_reference.lower()
            or q in d.issuing_authority.lower()
            or q in d.department.lower()
            or any(q in kw.lower() for kw in (d.keywords_json or []))
        ]

    return {'items': [_serialize_kb_doc(d) for d in docs], 'total': len(docs)}


@router.post('/upload', status_code=status.HTTP_201_CREATED)
async def upload_knowledge_document(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    name: str = Form(...),
    docType: str = Form(...),
    ruleReference: str = Form(...),
    issuingAuthority: str = Form(...),
    jurisdiction: str = Form(default='Corporate / Gujarat'),
    department: str = Form(default='All Departments'),
    effectiveDate: str = Form(default='2026-12-21'),
    expiryDate: str = Form(default='2027-12-31'),
    version: str = Form(default='v1.0'),
    owner: str = Form(default=''),
    summary: str = Form(default=''),
    procurementCategories: str = Form(default='All Procurement Categories'),
    keywords: str = Form(default=''),
    policyCategory: str = Form(default=''),
    minValueCr: str = Form(default=''),
    maxValueCr: str = Form(default=''),
    supersedesPolicyRef: str = Form(default=''),
    submitForApproval: bool = Form(default=False),
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
):
    dept_id = _resolve_dept_id(db, department, ctx.accessible_department_ids)
    require_permission(
        db,
        ctx,
        'kb-library',
        'create',
        department_id=None if department == 'All Departments' else dept_id,
        resource_ref=ruleReference,
    )

    filename = sanitize_filename(file.filename or 'kb_rule.pdf')
    ext = Path(filename).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f'Unsupported file type "{ext}". Allowed: PDF, DOCX, XLSX.',
        )
    file_format = ALLOWED_EXTENSIONS[ext]
    data = await file.read()
    if len(data) == 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail='Uploaded file is empty (0 bytes).')

    kb_id = f'kb-{int(datetime.now(timezone.utc).timestamp() * 1000)}'
    blob_key = f'kb/{kb_id}/{version}/{filename}'
    blob_res = blob_storage_service.upload_bytes(blob_key, data, content_type=file.content_type or 'application/octet-stream')
    now = _now_label()
    initial_approval = 'Submitted for Review' if submitForApproval else 'Draft'

    cats = [c.strip() for c in procurementCategories.split(',') if c.strip()] or ['All Procurement Categories']
    kws = [k.strip() for k in keywords.split(',') if k.strip()] or [docType, department]
    min_v = float(minValueCr) if minValueCr.strip() else None
    max_v = float(maxValueCr) if maxValueCr.strip() else None

    kb = KnowledgeDocumentModel(
        id=kb_id,
        name=name.strip(),
        doc_type=docType.strip(),
        policy_category=(policyCategory.strip() or docType.strip()),
        issuing_authority=issuingAuthority.strip(),
        jurisdiction=jurisdiction.strip(),
        department=department.strip(),
        rule_reference=ruleReference.strip(),
        effective_date=effectiveDate,
        expiry_date=expiryDate,
        version=version.strip(),
        approval_status=initial_approval,
        min_value_cr=min_v,
        max_value_cr=max_v,
        supersedes_policy_ref=supersedesPolicyRef.strip(),
        superseded_by_ref='',
        processing_status='Uploaded',
        owner=owner.strip() or ctx.user.name,
        uploaded_by=ctx.user.name,
        last_updated=now,
        file_name=filename,
        file_format=file_format,
        procurement_categories_json=cats,
        keywords_json=kws,
        summary=summary.strip() or f'Uploaded {name.strip()} ({ruleReference.strip()})',
        applicability_json={
            'applicableEntity': f'Gujarat Energy Limited — {department}',
            'procurementMethod': 'Open / Two-Bid e-Tendering',
            'applicableConditions': f'Applicable to {", ".join(cats)} effective {effectiveDate}.',
            'exemptionsOrExclusions': 'Verify applicability review upon approval.',
            'relatedRules': [],
            'supersededRules': [],
            'applicabilityStatus': 'Applicability Requires Review',
        },
        sample_pages_json=[{'pageNumber': 1, 'heading': 'Uploaded — Extraction Queued', 'content': 'Background extraction queued...'}],
        storage_mode=blob_res.storage_mode,
        extraction_mode='pending',
        blob_key=blob_res.blob_key,
        blob_uri=blob_res.blob_uri,
        sha256=blob_res.sha256,
    )
    db.add(kb)
    db.add(
        KnowledgeVersionModel(
            kb_doc_id=kb_id,
            version=version.strip(),
            date=_today_iso(),
            uploaded_by=ctx.user.name,
            notes='Initial Knowledge Library upload',
            approval_status=initial_approval,
            effective_date=effectiveDate,
            sample_content=summary.strip() or filename,
            blob_key=blob_res.blob_key,
            blob_uri=blob_res.blob_uri,
            processing_status='Uploaded',
            extraction_mode='pending',
        )
    )
    db.add(
        KnowledgeApprovalModel(
            entry_id=f'ap-{int(datetime.now(timezone.utc).timestamp() * 1000)}',
            kb_doc_id=kb_id,
            submitted_by=ctx.user.name,
            reviewer='Ananya Joshi',
            submission_date=_today_iso(),
            review_date='Pending',
            decision='Submitted for Review' if submitForApproval else 'Uploaded — Pending Review Submission',
            comments='Document file uploaded to Knowledge Library',
            status=initial_approval,
        )
    )
    db.add(
        KnowledgeActivityModel(
            event_id=f'ka-{int(datetime.now(timezone.utc).timestamp() * 1000)}',
            kb_doc_id=kb_id,
            timestamp=now,
            actor=ctx.user.name,
            action='Uploaded Knowledge Document',
            detail=f'Uploaded {filename} ({version}, {blob_res.size_label}); queued for document processing',
        )
    )
    db.add(
        DocumentExtractionModel(
            owner_type='kb_doc',
            owner_doc_id=kb_id,
            version=version.strip(),
            file_name=filename,
            file_format=file_format,
            status='Uploaded',
            storage_mode=blob_res.storage_mode,
            extraction_mode='pending',
            is_mock_extraction=True,
        )
    )
    record_security_or_workflow_audit(
        db, ctx, f'Uploaded KB Document ({name})', ruleReference, dept_id, 'New', initial_approval
    )
    db.commit()

    background_tasks.add_task(
        process_document_extraction_job,
        owner_type='kb_doc',
        owner_doc_id=kb_id,
        version=version.strip(),
        file_name=filename,
        file_format=file_format,
        blob_key=blob_res.blob_key,
        actor_name=ctx.user.name,
    )
    return _serialize_kb_doc(_load_kb_doc(db, kb_id))


@router.get('/{kb_id}')
def get_knowledge_doc(
    kb_id: str,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
):
    doc = _load_kb_doc(db, kb_id)
    _check_kb_dept_access(db, ctx, doc)
    require_permission(db, ctx, 'kb-library', 'view', resource_ref=doc.rule_reference)
    return _serialize_kb_doc(doc)


@router.patch('/{kb_id}/metadata')
def update_knowledge_metadata(
    kb_id: str,
    payload: KnowledgeMetadataUpdatePayload,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
):
    doc = _load_kb_doc(db, kb_id)
    dept_id = _check_kb_dept_access(db, ctx, doc)
    require_permission(db, ctx, 'kb-library', 'edit', department_id=None if doc.department == 'All Departments' else dept_id, resource_ref=doc.rule_reference)

    if payload.name is not None:
        doc.name = payload.name.strip()
    if payload.docType is not None:
        doc.doc_type = payload.docType.strip()
    if payload.policyCategory is not None:
        doc.policy_category = payload.policyCategory.strip()
    if payload.ruleReference is not None:
        doc.rule_reference = payload.ruleReference.strip()
    if payload.issuingAuthority is not None:
        doc.issuing_authority = payload.issuingAuthority.strip()
    if payload.jurisdiction is not None:
        doc.jurisdiction = payload.jurisdiction.strip()
    if payload.department is not None:
        doc.department = payload.department.strip()
    if payload.effectiveDate is not None:
        doc.effective_date = payload.effectiveDate
    if payload.expiryDate is not None:
        doc.expiry_date = payload.expiryDate
    if payload.owner is not None:
        doc.owner = payload.owner.strip()
    if payload.minValueCr is not None:
        doc.min_value_cr = payload.minValueCr
    if payload.maxValueCr is not None:
        doc.max_value_cr = payload.maxValueCr
    if payload.supersedesPolicyRef is not None:
        doc.supersedes_policy_ref = payload.supersedesPolicyRef.strip()
    if payload.supersededByRef is not None:
        doc.superseded_by_ref = payload.supersededByRef.strip()
    if payload.procurementCategories is not None:
        doc.procurement_categories_json = payload.procurementCategories
    if payload.keywords is not None:
        doc.keywords_json = payload.keywords
    if payload.summary is not None:
        doc.summary = payload.summary.strip()
    doc.last_updated = _now_label()

    db.add(
        KnowledgeActivityModel(
            event_id=f'ka-{int(datetime.now(timezone.utc).timestamp() * 1000)}',
            kb_doc_id=doc.id,
            timestamp=doc.last_updated,
            actor=ctx.user.name,
            action='Metadata Updated',
            detail='Updated metadata / effective dates in Knowledge Library',
        )
    )
    record_security_or_workflow_audit(db, ctx, f'Edited KB Metadata ({doc.name})', doc.rule_reference, dept_id, doc.approval_status, doc.approval_status)
    _sync_kb_chunks_metadata(db, doc)
    db.commit()
    return _serialize_kb_doc(_load_kb_doc(db, kb_id))


@router.patch('/{kb_id}/applicability')
def update_knowledge_applicability(
    kb_id: str,
    payload: KnowledgeApplicabilityPayload,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
):
    doc = _load_kb_doc(db, kb_id)
    dept_id = _check_kb_dept_access(db, ctx, doc)
    require_permission(db, ctx, 'kb-library', 'edit', department_id=None if doc.department == 'All Departments' else dept_id, resource_ref=doc.rule_reference)

    doc.applicability_json = {
        'applicableEntity': payload.applicableEntity,
        'procurementMethod': payload.procurementMethod,
        'minValueCr': payload.minValueCr,
        'maxValueCr': payload.maxValueCr,
        'applicableConditions': payload.applicableConditions,
        'applicabilityRules': payload.applicabilityRules,
        'exemptionsOrExclusions': payload.exemptionsOrExclusions,
        'relatedRules': payload.relatedRules,
        'supersededRules': payload.supersededRules,
        'supersedesPolicyRef': payload.supersedesPolicyRef or doc.supersedes_policy_ref,
        'supersededByRef': payload.supersededByRef or doc.superseded_by_ref,
        'applicabilityStatus': payload.applicabilityStatus,
    }
    if payload.minValueCr is not None:
        doc.min_value_cr = payload.minValueCr
    if payload.maxValueCr is not None:
        doc.max_value_cr = payload.maxValueCr
    if payload.supersedesPolicyRef is not None:
        doc.supersedes_policy_ref = payload.supersedesPolicyRef
    if payload.supersededByRef is not None:
        doc.superseded_by_ref = payload.supersededByRef
    if payload.expiryDate:
        doc.expiry_date = payload.expiryDate
    if payload.department:
        doc.department = payload.department
    if payload.jurisdiction:
        doc.jurisdiction = payload.jurisdiction
    if payload.issuingAuthority:
        doc.issuing_authority = payload.issuingAuthority
    if payload.effectiveDate:
        doc.effective_date = payload.effectiveDate
    if payload.procurementCategories:
        doc.procurement_categories_json = payload.procurementCategories
    doc.last_updated = _now_label()

    db.add(
        KnowledgeActivityModel(
            event_id=f'ka-{int(datetime.now(timezone.utc).timestamp() * 1000)}',
            kb_doc_id=doc.id,
            timestamp=doc.last_updated,
            actor=ctx.user.name,
            action='Applicability & Rule Mapping Updated',
            detail=f'Set applicability to {payload.applicabilityStatus} for {payload.applicableEntity}',
        )
    )
    record_security_or_workflow_audit(db, ctx, f'Updated KB Applicability ({doc.rule_reference})', doc.rule_reference, dept_id, doc.approval_status, payload.applicabilityStatus)
    _sync_kb_chunks_metadata(db, doc)
    db.commit()
    return _serialize_kb_doc(_load_kb_doc(db, kb_id))


@router.post('/{kb_id}/versions', status_code=status.HTTP_201_CREATED)
async def upload_knowledge_version(
    kb_id: str,
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    version: str = Form(...),
    effectiveDate: str = Form(...),
    notes: str = Form(default='Updated revision'),
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
):
    doc = _load_kb_doc(db, kb_id)
    dept_id = _check_kb_dept_access(db, ctx, doc)
    require_permission(db, ctx, 'kb-library', 'create', department_id=None if doc.department == 'All Departments' else dept_id, resource_ref=doc.rule_reference)

    if any(v.version == version.strip() for v in doc.versions):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f'Version "{version}" already exists for {doc.name}.')

    filename = sanitize_filename(file.filename or doc.file_name)
    ext = Path(filename).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f'Unsupported file type "{ext}".')
    file_format = ALLOWED_EXTENSIONS[ext]
    data = await file.read()
    if len(data) == 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail='Uploaded file is empty (0 bytes).')

    ver = version.strip()
    blob_key = f'kb/{kb_id}/{ver}/{filename}'
    blob_res = blob_storage_service.upload_bytes(blob_key, data, content_type=file.content_type or 'application/octet-stream')
    now = _now_label()
    prev_status = doc.approval_status

    # New version enters Uploaded -> Processing -> Under Review, preserving historical versions
    doc.version = ver
    doc.file_name = filename
    doc.file_format = file_format
    doc.effective_date = effectiveDate
    doc.approval_status = 'Under Review'
    doc.processing_status = 'Uploaded'
    doc.storage_mode = blob_res.storage_mode
    doc.extraction_mode = 'pending'
    doc.blob_key = blob_res.blob_key
    doc.blob_uri = blob_res.blob_uri
    doc.sha256 = blob_res.sha256
    doc.last_updated = now
    doc.error_message = None

    db.add(
        KnowledgeVersionModel(
            kb_doc_id=kb_id,
            version=ver,
            date=_today_iso(),
            uploaded_by=ctx.user.name,
            notes=notes,
            approval_status='Under Review',
            effective_date=effectiveDate,
            sample_content=notes,
            blob_key=blob_res.blob_key,
            blob_uri=blob_res.blob_uri,
            processing_status='Uploaded',
            extraction_mode='pending',
        )
    )
    db.add(
        KnowledgeApprovalModel(
            entry_id=f'ap-{int(datetime.now(timezone.utc).timestamp() * 1000)}',
            kb_doc_id=kb_id,
            submitted_by=ctx.user.name,
            reviewer='Ananya Joshi',
            submission_date=_today_iso(),
            review_date='Pending',
            decision='Submitted New Version for Approval',
            comments=f'{ver}: {notes}',
            status='Under Review',
        )
    )
    db.add(
        KnowledgeActivityModel(
            event_id=f'ka-{int(datetime.now(timezone.utc).timestamp() * 1000)}',
            kb_doc_id=kb_id,
            timestamp=now,
            actor=ctx.user.name,
            action=f'Uploaded New Version {ver}',
            detail=f'{filename} ({blob_res.size_label}) uploaded; previous versions retained',
        )
    )
    db.add(
        DocumentExtractionModel(
            owner_type='kb_doc',
            owner_doc_id=kb_id,
            version=ver,
            file_name=filename,
            file_format=file_format,
            status='Uploaded',
            storage_mode=blob_res.storage_mode,
            extraction_mode='pending',
            is_mock_extraction=True,
        )
    )
    record_security_or_workflow_audit(db, ctx, f'Uploaded KB Version {ver} ({doc.name})', doc.rule_reference, dept_id, prev_status, 'Under Review')
    db.commit()

    background_tasks.add_task(
        process_document_extraction_job,
        owner_type='kb_doc',
        owner_doc_id=kb_id,
        version=ver,
        file_name=filename,
        file_format=file_format,
        blob_key=blob_res.blob_key,
        actor_name=ctx.user.name,
    )
    return _serialize_kb_doc(_load_kb_doc(db, kb_id))


@router.post('/{kb_id}/submit')
def submit_knowledge_for_approval(
    kb_id: str,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
):
    doc = _load_kb_doc(db, kb_id)
    dept_id = _check_kb_dept_access(db, ctx, doc)
    require_permission(db, ctx, 'kb-library', 'edit', department_id=None if doc.department == 'All Departments' else dept_id, resource_ref=doc.rule_reference)

    prev = doc.approval_status
    doc.approval_status = 'Under Review'
    doc.last_updated = _now_label()
    db.add(
        KnowledgeApprovalModel(
            entry_id=f'ap-{int(datetime.now(timezone.utc).timestamp() * 1000)}',
            kb_doc_id=kb_id,
            submitted_by=ctx.user.name,
            reviewer='Ananya Joshi',
            submission_date=_today_iso(),
            review_date='Pending',
            decision='Submitted for Approval',
            comments='Submitted for governance review.',
            status='Under Review',
        )
    )
    db.add(
        KnowledgeActivityModel(
            event_id=f'ka-{int(datetime.now(timezone.utc).timestamp() * 1000)}',
            kb_doc_id=kb_id,
            timestamp=doc.last_updated,
            actor=ctx.user.name,
            action='Submitted for Approval',
            detail=f'{doc.version} submitted for approval',
        )
    )
    record_security_or_workflow_audit(db, ctx, f'Submitted KB Document ({doc.name})', doc.rule_reference, dept_id, prev, 'Under Review')
    _sync_kb_chunks_metadata(db, doc)
    db.commit()
    return _serialize_kb_doc(_load_kb_doc(db, kb_id))


@router.post('/{kb_id}/review')
def review_knowledge_document(
    kb_id: str,
    payload: KnowledgeReviewPayload,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
):
    doc = _load_kb_doc(db, kb_id)
    dept_id = _check_kb_dept_access(db, ctx, doc)
    action_needed = 'delete' if payload.decision in ('Retired', 'Superseded', 'Archived', 'Expired') else 'approve'
    require_permission(db, ctx, 'kb-library', action_needed, department_id=None if doc.department == 'All Departments' else dept_id, resource_ref=doc.rule_reference)

    prev = doc.approval_status
    doc.approval_status = payload.decision
    doc.last_updated = _now_label()
    if payload.decision in ('Retired', 'Superseded', 'Archived', 'Expired'):
        app_map = dict(doc.applicability_json or {})
        app_map['applicabilityStatus'] = 'Not Applicable'
        doc.applicability_json = app_map

    for ver in doc.versions:
        if ver.version == doc.version:
            ver.approval_status = payload.decision

    db.add(
        KnowledgeApprovalModel(
            entry_id=f'ap-{int(datetime.now(timezone.utc).timestamp() * 1000)}',
            kb_doc_id=kb_id,
            submitted_by=doc.uploaded_by,
            reviewer=ctx.user.name,
            submission_date=_today_iso(),
            review_date=_today_iso(),
            decision=payload.decision,
            comments=payload.comments.strip() or f'Marked {payload.decision} by {ctx.user.name}',
            status=payload.decision,
        )
    )
    db.add(
        KnowledgeActivityModel(
            event_id=f'ka-{int(datetime.now(timezone.utc).timestamp() * 1000)}',
            kb_doc_id=kb_id,
            timestamp=doc.last_updated,
            actor=ctx.user.name,
            action=f'KB Document {payload.decision}',
            detail=payload.comments.strip() or f'Version {doc.version} marked {payload.decision}',
        )
    )
    record_security_or_workflow_audit(db, ctx, f'{payload.decision} KB Document ({doc.name})', doc.rule_reference, dept_id, prev, payload.decision)
    _sync_kb_chunks_metadata(db, doc)
    db.commit()
    return _serialize_kb_doc(_load_kb_doc(db, kb_id))


@router.get('/{kb_id}/extraction', response_model=DocumentExtractionResponse)
def get_knowledge_doc_extraction(
    kb_id: str,
    version: str | None = None,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
):
    doc = _load_kb_doc(db, kb_id)
    _check_kb_dept_access(db, ctx, doc)
    require_permission(db, ctx, 'kb-library', 'view', resource_ref=doc.rule_reference)

    target_ver = version or doc.version
    ext = (
        db.query(DocumentExtractionModel)
        .filter(
            DocumentExtractionModel.owner_type == 'kb_doc',
            DocumentExtractionModel.owner_doc_id == kb_id,
            DocumentExtractionModel.version == target_ver,
        )
        .first()
    )
    if not ext:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Extraction record not found for KB version.')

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


@router.get('/{kb_id}/download')
def download_knowledge_document(
    kb_id: str,
    version: str | None = None,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
):
    doc = _load_kb_doc(db, kb_id)
    _check_kb_dept_access(db, ctx, doc)
    require_permission(db, ctx, 'kb-library', 'view', resource_ref=doc.rule_reference)

    target_blob = doc.blob_key
    if version:
        ver_rec = (
            db.query(KnowledgeVersionModel)
            .filter(KnowledgeVersionModel.kb_doc_id == kb_id, KnowledgeVersionModel.version == version)
            .first()
        )
        if ver_rec and ver_rec.blob_key:
            target_blob = ver_rec.blob_key

    if target_blob:
        try:
            raw = blob_storage_service.read_bytes(target_blob)
            fmt = (doc.file_format or '').upper()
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
                headers={'Content-Disposition': f'inline; filename="{doc.file_name}"'},
            )
        except FileNotFoundError:
            pass

    manifest = f'GEL Knowledge Library Record (Seeded Reference)\nTitle: {doc.name}\nRule: {doc.rule_reference}\nVersion: {version or doc.version}\nSummary: {doc.summary}\n'
    return Response(
        content=manifest.encode('utf-8'),
        media_type='text/plain',
        headers={'Content-Disposition': f'attachment; filename="{doc.file_name}.manifest.txt"'},
    )
