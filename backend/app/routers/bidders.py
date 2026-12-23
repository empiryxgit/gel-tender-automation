from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, HTTPException, UploadFile, status
from sqlalchemy.orm import Session, selectinload

from app.config import get_settings
from app.core.security import (
    UserContext,
    can_perform,
    get_current_user_ctx,
    record_security_or_workflow_audit,
    require_permission,
)
from app.database import SessionLocal, get_db
from app.models import (
    BidderCriterionModel,
    BidderDocumentModel,
    BidderSubmissionModel,
    DocumentExtractionModel,
    TenderActivityModel,
    TenderModel,
)
from app.schemas import BidderCriterionUpdatePayload, BidderHumanDecisionPayload
from app.services.bidder_evaluator import (
    build_tender_requirement_matrix,
    evaluate_bidder_submission,
)
from app.services.blob_storage import blob_storage_service, sanitize_filename
from app.services.doc_extractor import ExtractionProcessingError, extract_document_content

router = APIRouter(prefix='/api/v1/bidders', tags=['Bidder Compliance Evaluation'])

ALLOWED_EXT = {'.pdf': 'PDF', '.docx': 'DOCX', '.doc': 'DOCX', '.xlsx': 'XLSX', '.xls': 'XLS'}


def _now_label() -> str:
    return datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M IST')


def _require_any_bidder_view(db: Session, ctx: UserContext, department_id: str | None = None) -> None:
    matched = next(
        (
            m
            for m in ('bidder-list', 'bidder-submissions', 'bidder-evaluation-matrix', 'bidder-comparison')
            if can_perform(ctx, m, 'view')
        ),
        'bidder-list',
    )
    require_permission(db, ctx, matched, 'view', department_id)


def _serialize_bidder(b: BidderSubmissionModel, *, include_financial_lock_info: bool = True) -> dict[str, Any]:
    """Serializes Envelope-I evaluation data cleanly WITHOUT leaking Envelope-II financial figures."""
    env1_docs = [d for d in (b.documents or []) if d.envelope_type == 'Envelope-I']
    env2_docs = [d for d in (b.documents or []) if d.envelope_type == 'Envelope-II']
    return {
        'id': b.id,
        'tenderId': b.tender_id,
        'bidderName': b.bidder_name,
        'vendorCode': b.vendor_code,
        'submittedAt': b.submitted_at,
        'fileName': b.file_name,
        'overallCompliancePct': b.overall_compliance_pct,
        'evaluationStatus': b.evaluation_status,
        'analysisMode': b.analysis_mode,
        'isAzureAiUsed': b.is_azure_ai_used,
        'missingDocuments': b.missing_documents_json or [],
        'technicalDeviations': b.technical_deviations_json or [],
        'humanCommitteeNotes': b.human_committee_notes,
        'hasEnvelopeIIUploaded': len(env2_docs) > 0 or bool(b.financial_bid_data_json),
        'documents': [
            {
                'id': d.id,
                'name': d.name,
                'envelopeType': d.envelope_type,
                'format': d.format,
                'size': d.size,
                'uploadedAt': d.uploaded_at,
                'uploadedBy': d.uploaded_by,
                'pages': d.pages,
                'processingStatus': d.processing_status,
                'storageMode': d.storage_mode,
                'extractionMode': d.extraction_mode,
                'errorMessage': d.error_message,
            }
            # Strictly keep financial doc metadata masked unless explicitly permitted via /financial endpoint
            for d in env1_docs
        ],
        'envelopeIIFileCount': len(env2_docs) if include_financial_lock_info else 0,
        'criteria': [
            {
                'id': c.id,
                'criterionName': c.criterion_name,
                'requirement': c.requirement,
                'applicablePolicyRef': c.applicable_policy_ref,
                'tenderClause': c.tender_clause,
                'submittedInfo': c.submitted_info,
                'extractedValue': c.extracted_value,
                'evidenceRef': c.evidence_ref,
                'sourceDocId': c.source_doc_id,
                'pageNumber': c.page_number,
                'status': c.status,
                'explanation': c.explanation,
                'confidenceScore': c.confidence_score,
                'reviewerDecision': c.reviewer_decision,
                'reviewerComment': c.reviewer_comment,
                'comments': c.comments_json or [],
            }
            for c in sorted(b.criteria or [], key=lambda x: x.id)
        ],
    }


@router.get('/requirement-matrix/{tender_id}')
def get_tender_requirement_matrix(
    tender_id: str,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    tender = (
        db.query(TenderModel)
        .options(selectinload(TenderModel.documents))
        .filter(TenderModel.id == tender_id)
        .first()
    )
    if not tender:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f'Tender "{tender_id}" not found.')
    _require_any_bidder_view(db, ctx, tender.department_id)
    matrix = build_tender_requirement_matrix(db, tender)
    return {
        'tenderId': tender.id,
        'tenderReferenceNo': tender.reference_no,
        'criteriaCount': len(matrix),
        'items': matrix,
    }


@router.get('')
def list_scoped_bidders(
    tender_id: str | None = None,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    _require_any_bidder_view(db, ctx)

    tenders_q = db.query(TenderModel)
    if not ctx.user.org_wide_access:
        tenders_q = tenders_q.filter(TenderModel.department_id.in_(list(ctx.accessible_department_ids)))
    allowed_ids = [t.id for t in tenders_q.all()]

    if tender_id:
        if tender_id not in allowed_ids:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail='Access Denied: Tender outside department scope.')
        allowed_ids = [tender_id]

    if not allowed_ids:
        return {'items': [], 'total': 0}

    rows = (
        db.query(BidderSubmissionModel)
        .options(selectinload(BidderSubmissionModel.documents), selectinload(BidderSubmissionModel.criteria))
        .filter(BidderSubmissionModel.tender_id.in_(allowed_ids))
        .order_by(BidderSubmissionModel.created_at.desc())
        .all()
    )
    return {'items': [_serialize_bidder(b) for b in rows], 'total': len(rows)}


def _index_bidder_doc_bg(doc_id: str) -> None:
    from app.services.rag_service import index_document_into_pgvector

    db = SessionLocal()
    try:
        index_document_into_pgvector(db, owner_type='bidder_doc', owner_doc_id=doc_id, version='v1.0')
    except Exception:
        pass
    finally:
        db.close()


@router.post('/upload', status_code=status.HTTP_201_CREATED)
async def upload_bidder_submission(
    background_tasks: BackgroundTasks,
    tender_id: str = Form(...),
    bidder_name: str = Form(...),
    envelope_type: str = Form('Envelope-I'),
    bidder_id: str | None = Form(None),
    file: UploadFile = File(...),
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    tender = (
        db.query(TenderModel)
        .options(selectinload(TenderModel.documents))
        .filter(TenderModel.id == tender_id)
        .first()
    )
    if not tender:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f'Tender "{tender_id}" not found.')

    can_create = can_perform(ctx, 'bidder-submissions', 'create') or can_perform(ctx, 'bidder-list', 'create')
    if not can_create:
        require_permission(db, ctx, 'bidder-submissions', 'create', tender.department_id)
    require_permission(db, ctx, 'bidder-submissions' if can_perform(ctx, 'bidder-submissions', 'create') else 'bidder-list', 'create', tender.department_id)

    if envelope_type not in ('Envelope-I', 'Envelope-II'):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail='envelope_type must be "Envelope-I" or "Envelope-II".')

    safe_name = sanitize_filename(file.filename or 'bid_package.pdf')
    ext = Path(safe_name).suffix.lower()
    if ext not in ALLOWED_EXT:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f'Unsupported file extension "{ext}". Allowed: PDF, DOCX, XLSX.',
        )
    file_format = ALLOWED_EXT[ext]
    data = await file.read()
    if not data:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail='Uploaded bidder file is empty.')

    ts_ms = int(datetime.now(timezone.utc).timestamp() * 1000)
    now_str = _now_label()

    bidder: BidderSubmissionModel | None = None
    if bidder_id:
        bidder = (
            db.query(BidderSubmissionModel)
            .filter(BidderSubmissionModel.id == bidder_id, BidderSubmissionModel.tender_id == tender.id)
            .first()
        )
    if not bidder:
        bidder_id = f'bid-{ts_ms}'
        vcode = f'VND-GEL-{ts_ms % 10000}'
        bidder = BidderSubmissionModel(
            id=bidder_id,
            tender_id=tender.id,
            bidder_name=bidder_name.strip(),
            vendor_code=vcode,
            submitted_at=now_str,
            file_name=safe_name,
            overall_compliance_pct=0,
            evaluation_status='Under Human Review',
        )
        db.add(bidder)
        db.flush()

    doc_id = f'bdoc-{ts_ms}'
    blob_key = f'bidders/{tender.id}/{bidder.id}/{envelope_type}/{doc_id}_{safe_name}'
    stored = blob_storage_service.upload_bytes(blob_key, data, file.content_type or 'application/octet-stream')
    kb_size = max(1, round(len(data) / 1024))
    size_label = f'{kb_size} KB'

    # Run extraction cleanly
    try:
        ext_res = extract_document_content(data, safe_name, file_format)
        proc_status = 'Processed'
        ext_mode = ext_res.extraction_mode
        page_cnt = ext_res.page_count
        err_msg = None
        db.add(DocumentExtractionModel(
            owner_type='bidder_doc',
            owner_doc_id=doc_id,
            version='v1.0',
            file_name=safe_name,
            file_format=file_format,
            status='Processed',
            storage_mode=stored.storage_mode,
            extraction_mode=ext_res.extraction_mode,
            is_mock_extraction=ext_res.is_mock_extraction,
            ocr_required_detected=ext_res.ocr_required_detected,
            page_count=ext_res.page_count,
            table_count=len(ext_res.tables),
            summary_text=ext_res.summary_text,
            pages_json=ext_res.pages,
            tables_json=ext_res.tables,
        ))
    except ExtractionProcessingError as exc:
        proc_status = 'Failed'
        ext_mode = 'error'
        page_cnt = 0
        err_msg = str(exc)

    db.add(BidderDocumentModel(
        id=doc_id,
        bidder_id=bidder.id,
        tender_id=tender.id,
        envelope_type=envelope_type,
        name=safe_name,
        format=file_format,
        size=size_label,
        size_bytes=len(data),
        uploaded_at=now_str,
        uploaded_by=ctx.user.name,
        pages=page_cnt,
        processing_status=proc_status,
        storage_mode=stored.storage_mode,
        extraction_mode=ext_mode,
        blob_key=stored.blob_key,
        blob_uri=stored.blob_uri,
        sha256=stored.sha256,
        error_message=err_msg,
    ))
    db.flush()

    if proc_status == 'Failed':
        db.commit()
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=err_msg or 'Bidder document extraction failed.')

    evaluate_bidder_submission(db, bidder_id=bidder.id, actor_name=ctx.user.name)

    db.add(TenderActivityModel(
        event_id=f'act-bid-{ts_ms}',
        tender_id=tender.id,
        timestamp=now_str,
        actor=ctx.user.name,
        action=f'Uploaded {envelope_type} Bidder Document',
        detail=f'{bidder.bidder_name}: extracted {safe_name} ({page_cnt}p, {envelope_type}) and mapped 13 requirements.',
    ))
    record_security_or_workflow_audit(
        db,
        ctx,
        action=f'Uploaded & Evaluated Bidder ({bidder.bidder_name} · {envelope_type})',
        tender_ref=tender.reference_no,
        department_id=tender.department_id,
        previous_status='Pending',
        new_status=bidder.evaluation_status,
        category='workflow',
    )
    db.commit()

    if get_settings().rag_integration_ready:
        background_tasks.add_task(_index_bidder_doc_bg, doc_id)

    refreshed = (
        db.query(BidderSubmissionModel)
        .options(selectinload(BidderSubmissionModel.documents), selectinload(BidderSubmissionModel.criteria))
        .filter(BidderSubmissionModel.id == bidder.id)
        .first()
    )
    return {'bidder': _serialize_bidder(refreshed), 'advisoryNotice': 'AI NEVER automatically disqualifies any bidder; human committee review required.'}


@router.post('/{bidder_id}/evaluate')
def reevaluate_bidder(
    bidder_id: str,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    bidder = db.query(BidderSubmissionModel).filter(BidderSubmissionModel.id == bidder_id).first()
    if not bidder:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f'Bidder "{bidder_id}" not found.')
    tender = db.query(TenderModel).filter(TenderModel.id == bidder.tender_id).first()
    if not tender:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Parent tender not found.')
    require_permission(db, ctx, 'bidder-evaluation-matrix', 'edit', tender.department_id)

    evaluate_bidder_submission(db, bidder_id=bidder.id, actor_name=ctx.user.name)
    refreshed = (
        db.query(BidderSubmissionModel)
        .options(selectinload(BidderSubmissionModel.documents), selectinload(BidderSubmissionModel.criteria))
        .filter(BidderSubmissionModel.id == bidder.id)
        .first()
    )
    return {'bidder': _serialize_bidder(refreshed)}


@router.patch('/{bidder_id}/criteria/{criterion_id}')
def update_bidder_criterion(
    bidder_id: str,
    criterion_id: str,
    payload: BidderCriterionUpdatePayload,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    bidder = (
        db.query(BidderSubmissionModel)
        .options(selectinload(BidderSubmissionModel.documents), selectinload(BidderSubmissionModel.criteria))
        .filter(BidderSubmissionModel.id == bidder_id)
        .first()
    )
    if not bidder:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f'Bidder "{bidder_id}" not found.')
    tender = db.query(TenderModel).filter(TenderModel.id == bidder.tender_id).first()
    if not tender:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Parent tender not found.')

    needs_approve = payload.reviewerDecision in ('Verified Pass', 'Accepted Exemption')
    require_permission(db, ctx, 'bidder-evaluation-matrix', 'approve' if needs_approve else 'edit', tender.department_id)

    crit = next((c for c in bidder.criteria if c.id == criterion_id), None)
    if not crit:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f'Criterion "{criterion_id}" not found.')

    prev_dec = crit.reviewer_decision
    if payload.reviewerDecision is not None:
        crit.reviewer_decision = payload.reviewerDecision
        if payload.status is None:
            if payload.reviewerDecision == 'Verified Pass':
                crit.status = 'Pass'
            elif payload.reviewerDecision == 'Clarification Sent':
                crit.status = 'Clarification Required'
            elif payload.reviewerDecision == 'Accepted Exemption':
                crit.status = 'Exemption Claimed'
    if payload.status is not None:
        crit.status = payload.status
    if payload.reviewerComment is not None:
        crit.reviewer_comment = payload.reviewerComment
        if payload.reviewerComment.strip():
            c_list = list(crit.comments_json or [])
            c_list.append({
                'id': f'bc-c-{int(datetime.now(timezone.utc).timestamp() * 1000)}',
                'author': ctx.user.name,
                'role': ctx.role_names[0] if ctx.role_names else 'Reviewer',
                'timestamp': _now_label(),
                'text': payload.reviewerComment.strip(),
            })
            crit.comments_json = c_list

    db.flush()
    pass_na = sum(1 for c in bidder.criteria if c.status in ('Pass', 'Not Applicable'))
    bidder.overall_compliance_pct = round((pass_na / len(bidder.criteria)) * 100) if bidder.criteria else 0
    if bidder.evaluation_status != 'Approved':
        bidder.evaluation_status = 'Under Human Review'

    record_security_or_workflow_audit(
        db,
        ctx,
        action=f'Reviewed Criterion ({crit.criterion_name} — {bidder.bidder_name})',
        tender_ref=tender.reference_no,
        department_id=tender.department_id,
        previous_status=prev_dec,
        new_status=crit.reviewer_decision,
        category='workflow',
    )
    db.commit()
    db.refresh(bidder)
    return {'bidder': _serialize_bidder(bidder)}


@router.post('/{bidder_id}/human-decision')
def commit_human_committee_decision(
    bidder_id: str,
    payload: BidderHumanDecisionPayload,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    bidder = (
        db.query(BidderSubmissionModel)
        .options(selectinload(BidderSubmissionModel.documents), selectinload(BidderSubmissionModel.criteria))
        .filter(BidderSubmissionModel.id == bidder_id)
        .first()
    )
    if not bidder:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f'Bidder "{bidder_id}" not found.')
    tender = db.query(TenderModel).filter(TenderModel.id == bidder.tender_id).first()
    if not tender:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Parent tender not found.')

    needed = 'approve' if payload.evaluationStatus == 'Approved' else 'edit'
    require_permission(db, ctx, 'bidder-evaluation-matrix', needed, tender.department_id)

    prev = bidder.evaluation_status
    bidder.evaluation_status = payload.evaluationStatus
    bidder.human_committee_notes = payload.committeeNotes.strip()
    db.add(TenderActivityModel(
        event_id=f'act-hc-{int(datetime.now(timezone.utc).timestamp() * 1000)}',
        tender_id=tender.id,
        timestamp=_now_label(),
        actor=ctx.user.name,
        action=f'Human Committee Decision: {payload.evaluationStatus}',
        detail=f'{bidder.bidder_name}: {payload.committeeNotes.strip() or payload.evaluationStatus}',
    ))
    record_security_or_workflow_audit(
        db,
        ctx,
        action=f'Human Bidder Decision ({bidder.bidder_name} -> {payload.evaluationStatus})',
        tender_ref=tender.reference_no,
        department_id=tender.department_id,
        previous_status=prev,
        new_status=payload.evaluationStatus,
        category='workflow',
    )
    db.commit()
    db.refresh(bidder)
    return {'bidder': _serialize_bidder(refreshed_or(db, bidder.id))}


def refreshed_or(db: Session, bidder_id: str) -> BidderSubmissionModel:
    return (
        db.query(BidderSubmissionModel)
        .options(selectinload(BidderSubmissionModel.documents), selectinload(BidderSubmissionModel.criteria))
        .filter(BidderSubmissionModel.id == bidder_id)
        .first()
    )


@router.get('/{bidder_id}/documents/{doc_id}/extraction')
def get_bidder_document_extraction(
    bidder_id: str,
    doc_id: str,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    bidder = db.query(BidderSubmissionModel).filter(BidderSubmissionModel.id == bidder_id).first()
    if not bidder:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Bidder not found.')
    tender = db.query(TenderModel).filter(TenderModel.id == bidder.tender_id).first()
    if not tender:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Parent tender not found.')
    _require_any_bidder_view(db, ctx, tender.department_id)

    doc = db.query(BidderDocumentModel).filter(BidderDocumentModel.id == doc_id, BidderDocumentModel.bidder_id == bidder_id).first()
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Bidder document not found.')

    if doc.envelope_type == 'Envelope-II' and not can_perform(ctx, 'bidder-evaluation-matrix', 'approve'):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail='Access Denied: Envelope-II Financial Bid document extraction is restricted until Envelope-I Committee Approval.',
        )

    ext = (
        db.query(DocumentExtractionModel)
        .filter(DocumentExtractionModel.owner_type == 'bidder_doc', DocumentExtractionModel.owner_doc_id == doc_id)
        .order_by(DocumentExtractionModel.id.desc())
        .first()
    )
    if not ext:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Extraction record not found.')

    return {
        'ownerType': ext.owner_type,
        'ownerDocId': ext.owner_doc_id,
        'version': ext.version,
        'fileName': ext.file_name,
        'fileFormat': ext.file_format,
        'status': ext.status,
        'storageMode': ext.storage_mode,
        'extractionMode': ext.extraction_mode,
        'isMockExtraction': ext.is_mock_extraction,
        'ocrRequiredDetected': ext.ocr_required_detected,
        'pageCount': ext.page_count,
        'tableCount': ext.table_count,
        'summaryText': ext.summary_text,
        'pages': ext.pages_json or [],
        'tables': ext.tables_json or [],
    }


@router.get('/financial/{tender_id}')
def get_financial_envelope_comparison(
    tender_id: str,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """
    Two-Envelope Security Enforcement:
    Envelope-II financial qualification & BOQ price summaries are ONLY exposed if:
      1. Caller is within authorized department scope AND holds `bidder-evaluation-matrix` `approve` permission, OR
      2. Caller holds `bidder-comparison` `view` AND ALL bidders in the tender have been Human-Approved in Envelope-I.
    Otherwise HTTP 403 Sealed.
    """
    tender = db.query(TenderModel).filter(TenderModel.id == tender_id).first()
    if not tender:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Tender not found.')
    require_permission(db, ctx, 'bidder-comparison' if can_perform(ctx, 'bidder-comparison', 'view') else 'bidder-evaluation-matrix', 'view', tender.department_id)

    bidders = (
        db.query(BidderSubmissionModel)
        .options(selectinload(BidderSubmissionModel.documents), selectinload(BidderSubmissionModel.criteria))
        .filter(BidderSubmissionModel.tender_id == tender_id)
        .all()
    )
    has_approve = can_perform(ctx, 'bidder-evaluation-matrix', 'approve')
    all_env1_approved = bool(bidders) and all(b.evaluation_status == 'Approved' for b in bidders)

    if not has_approve and not all_env1_approved:
        record_security_or_workflow_audit(
            db,
            ctx,
            action='Blocked Premature Envelope-II Financial Bid Access',
            tender_ref=tender.reference_no,
            department_id=tender.department_id,
            previous_status='Envelope-I In Review',
            new_status='HTTP 403 Sealed',
            category='security',
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail='Access Denied: Envelope-II Financial Bids remain sealed until Envelope-I Technical Evaluation is Approved or opened by Financial Approver.',
        )

    items = []
    for b in bidders:
        env2_docs = [d.name for d in (b.documents or []) if d.envelope_type == 'Envelope-II']
        fin_crit = [c for c in (b.criteria or []) if c.criterion_name in ('Financial Turnover', 'EMD / Bid Security')]
        items.append({
            'bidderId': b.id,
            'bidderName': b.bidder_name,
            'vendorCode': b.vendor_code,
            'envelopeIStatus': b.evaluation_status,
            'financialEnvelopeDocs': env2_docs,
            'financialBidSummary': b.financial_bid_data_json or {'envelopeStatus': 'Sealed (No Envelope-II file uploaded yet)'},
            'financialEligibilityChecks': [
                {
                    'criterionName': c.criterion_name,
                    'status': c.status,
                    'extractedValue': c.extracted_value,
                    'submittedInfo': c.submitted_info,
                    'reviewerDecision': c.reviewer_decision,
                }
                for c in fin_crit
            ],
        })

    record_security_or_workflow_audit(
        db,
        ctx,
        action='Opened Sensitive Envelope-II Financial Bid Comparison',
        tender_ref=tender.reference_no,
        department_id=tender.department_id,
        previous_status='Envelope-II Sealed',
        new_status='Authorized Financial View',
        category='security',
    )
    db.commit()

    return {
        'tenderId': tender.id,
        'tenderReferenceNo': tender.reference_no,
        'envelopeIIUnlocked': True,
        'unlockReason': 'Committee Approver Authority' if has_approve else 'All Envelope-I Submissions Approved',
        'items': items,
    }


@router.delete('/{bidder_id}')
def delete_bidder_submission(
    bidder_id: str,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    bidder = db.query(BidderSubmissionModel).filter(BidderSubmissionModel.id == bidder_id).first()
    if not bidder:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Bidder not found.')
    tender = db.query(TenderModel).filter(TenderModel.id == bidder.tender_id).first()
    if not tender:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Parent tender not found.')
    require_permission(db, ctx, 'bidder-list', 'delete', tender.department_id)

    bname = bidder.bidder_name
    db.delete(bidder)
    record_security_or_workflow_audit(
        db,
        ctx,
        action=f'Deleted Bidder Submission ({bname})',
        tender_ref=tender.reference_no,
        department_id=tender.department_id,
        previous_status=bidder.evaluation_status,
        new_status='Deleted',
        category='workflow',
    )
    db.commit()
    return {'ok': True, 'message': f'Deleted bidder "{bname}".'}
