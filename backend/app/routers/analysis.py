from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session, selectinload

from app.config import get_settings
from app.core.security import (
    UserContext,
    can_perform,
    get_current_user_ctx,
    record_security_or_workflow_audit,
    require_permission,
)
from app.database import get_db
from app.models import (
    AnalysisRunModel,
    ComplianceFindingModel,
    DepartmentModel,
    TenderActivityModel,
    TenderModel,
)
from app.schemas import (
    FindingCommentPayload,
    FindingReviewUpdatePayload,
    RunAnalysisPayload,
)
from app.services.compliance_analyzer import (
    build_dimension_summary,
    execute_tender_compliance_analysis,
    serialize_finding,
    serialize_run,
)

router = APIRouter(prefix='/api/v1/analysis', tags=['Tender Compliance Analysis'])


def _now_label() -> str:
    return datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M IST')


def _require_any_menu_action(
    db: Session,
    ctx: UserContext,
    menus: tuple[str, ...],
    action: str,
    department_id: str | None = None,
) -> None:
    matched_menu = next((m for m in menus if can_perform(ctx, m, action)), None)
    require_permission(db, ctx, matched_menu or menus[0], action, department_id)


def _require_any_analysis_view(db: Session, ctx: UserContext, department_id: str | None = None) -> None:
    _require_any_menu_action(
        db,
        ctx,
        ('analysis-overview', 'analysis-findings', 'analysis-rules', 'analysis-history', 'tender-list'),
        'view',
        department_id,
    )


@router.get('/findings')
def list_scoped_findings(
    tender_id: str | None = None,
    severity: str = 'ALL',
    status_filter: str = 'ALL',
    reviewer_status: str = 'ALL',
    category: str = 'ALL',
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    _require_any_analysis_view(db, ctx)

    tenders_q = db.query(TenderModel)
    if not ctx.user.org_wide_access:
        tenders_q = tenders_q.filter(TenderModel.department_id.in_(list(ctx.accessible_department_ids)))
    allowed_tenders = {t.id: t for t in tenders_q.all()}

    q = db.query(ComplianceFindingModel)
    if tender_id:
        if tender_id not in allowed_tenders:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail='Access Denied: Tender outside your authorized department scope.',
            )
        q = q.filter(ComplianceFindingModel.tender_id == tender_id)
    elif allowed_tenders:
        q = q.filter(ComplianceFindingModel.tender_id.in_(list(allowed_tenders.keys())))
    else:
        return {'items': [], 'total': 0}

    if severity != 'ALL':
        q = q.filter(ComplianceFindingModel.severity == severity)
    if status_filter != 'ALL':
        q = q.filter(ComplianceFindingModel.status == status_filter)
    if reviewer_status != 'ALL':
        q = q.filter(ComplianceFindingModel.reviewer_status == reviewer_status)
    if category != 'ALL':
        q = q.filter(ComplianceFindingModel.category == category)

    rows = q.order_by(ComplianceFindingModel.id.asc()).all()
    return {'items': [serialize_finding(r) for r in rows], 'total': len(rows)}


@router.get('/tenders/{tender_id}')
def get_tender_analysis_workspace(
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

    _require_any_analysis_view(db, ctx, tender.department_id)

    findings = (
        db.query(ComplianceFindingModel)
        .filter(ComplianceFindingModel.tender_id == tender.id)
        .order_by(ComplianceFindingModel.id.asc())
        .all()
    )
    runs = (
        db.query(AnalysisRunModel)
        .filter(AnalysisRunModel.tender_id == tender.id)
        .order_by(AnalysisRunModel.created_at.desc())
        .all()
    )
    settings = get_settings()
    latest_run = runs[0] if runs else None
    mode = latest_run.analysis_mode if latest_run else (
        'azure_openai' if settings.azure_openai_configured else 'deterministic_rule_engine'
    )

    return {
        'tenderId': tender.id,
        'tenderReferenceNo': tender.reference_no,
        'analysisStatus': tender.analysis_status,
        'azureAiConfigured': settings.azure_openai_configured,
        'analysisMode': mode,
        'advisoryDisclaimer': (
            'Advisory Compliance Output: Automated checks highlight potential document gaps and rule considerations '
            'with source page references. Final procurement decisions remain strictly with authorized GEL officers.'
        ),
        'dimensionSummary': build_dimension_summary(findings),
        'findings': [serialize_finding(f) for f in findings],
        'runs': [serialize_run(r) for r in runs],
    }


@router.post('/tenders/{tender_id}/run')
def run_tender_compliance_analysis(
    tender_id: str,
    payload: RunAnalysisPayload | None = None,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    tender = db.query(TenderModel).filter(TenderModel.id == tender_id).first()
    if not tender:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f'Tender "{tender_id}" not found.')

    require_permission(db, ctx, 'analysis-overview', 'create', tender.department_id)

    prev_status = tender.analysis_status
    req = payload or RunAnalysisPayload()
    result = execute_tender_compliance_analysis(
        db,
        tender_id=tender.id,
        actor_name=ctx.user.name,
        selected_doc_ids=req.selectedDocIds,
        selected_categories=req.selectedCategories,
        reanalyze_note=req.reanalyzeNote,
    )

    scope_desc = (
        f'Selected sections ({", ".join(result["run"]["selectedSections"])})'
        if req.selectedDocIds or req.selectedCategories
        else 'Full tender package'
    )
    ts = _now_label()
    db.add(TenderActivityModel(
        event_id=f'act-ana-{int(datetime.now(timezone.utc).timestamp())}',
        tender_id=tender.id,
        timestamp=ts,
        actor=ctx.user.name,
        action='Compliance Analysis Executed',
        detail=f'{result["run"]["version"]} · {scope_desc} ({result["analysisMode"]})',
    ))
    record_security_or_workflow_audit(
        db,
        ctx,
        action=f'Executed {scope_desc} Compliance Analysis ({result["analysisMode"]})',
        tender_ref=tender.reference_no,
        department_id=tender.department_id,
        previous_status=prev_status,
        new_status=result['analysisStatus'],
        category='workflow',
    )
    db.commit()
    return result


@router.patch('/findings/{finding_id}/review')
def update_finding_review(
    finding_id: str,
    payload: FindingReviewUpdatePayload,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    finding = db.query(ComplianceFindingModel).filter(ComplianceFindingModel.id == finding_id).first()
    if not finding:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f'Finding "{finding_id}" not found.')
    tender = db.query(TenderModel).filter(TenderModel.id == finding.tender_id).first()
    if not tender:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Parent tender not found.')

    needs_approve = payload.reviewerStatus in ('Accepted', 'Rejected', 'Closed')
    action_needed = 'approve' if needs_approve else 'edit'
    _require_any_menu_action(
        db,
        ctx,
        ('analysis-findings', 'review-pending', 'review-approval'),
        action_needed,
        tender.department_id,
    )

    prev_review = finding.reviewer_status
    if payload.reviewerStatus is not None:
        finding.reviewer_status = payload.reviewerStatus
        if payload.reviewerStatus in ('Rejected', 'Closed'):
            finding.status = 'Pass'
        elif payload.reviewerStatus == 'Accepted':
            finding.status = 'Issue'
        else:
            finding.status = 'Review'

    if payload.reviewerRemarks is not None:
        finding.reviewer_remarks = payload.reviewerRemarks
    if payload.assignedReviewer is not None:
        finding.assigned_reviewer = payload.assignedReviewer
    if payload.description is not None:
        finding.description = payload.description
    if payload.suggestedCorrection is not None:
        finding.suggested_correction = payload.suggestedCorrection

    db.flush()

    all_findings = db.query(ComplianceFindingModel).filter(ComplianceFindingModel.tender_id == tender.id).all()
    if all_findings and all(f.reviewer_status in ('Accepted', 'Rejected', 'Closed') for f in all_findings):
        tender.analysis_status = 'Approved'
        tender.overdue_review = False
        db.add(TenderActivityModel(
            event_id=f'act-rev-{int(datetime.now(timezone.utc).timestamp())}',
            tender_id=tender.id,
            timestamp=_now_label(),
            actor=ctx.user.name,
            action='Human Review Completed',
            detail='All compliance findings reviewed and closed by authorized GEL officers.',
        ))
    tender.last_updated = _now_label()

    record_security_or_workflow_audit(
        db,
        ctx,
        action=f'Updated Finding {finding.id} Review',
        tender_ref=tender.reference_no,
        department_id=tender.department_id,
        previous_status=prev_review,
        new_status=finding.reviewer_status,
        category='workflow',
    )
    db.commit()
    db.refresh(finding)
    return {
        'finding': serialize_finding(finding),
        'tenderAnalysisStatus': tender.analysis_status,
    }


@router.post('/findings/{finding_id}/comments')
def add_finding_comment(
    finding_id: str,
    payload: FindingCommentPayload,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    finding = db.query(ComplianceFindingModel).filter(ComplianceFindingModel.id == finding_id).first()
    if not finding:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f'Finding "{finding_id}" not found.')
    tender = db.query(TenderModel).filter(TenderModel.id == finding.tender_id).first()
    if not tender:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Parent tender not found.')

    _require_any_menu_action(
        db,
        ctx,
        ('analysis-findings', 'review-pending', 'review-approval'),
        'edit',
        tender.department_id,
    )

    role_label = ctx.role_names[0] if ctx.role_names else 'Reviewer'
    new_comment = {
        'id': f'fc-{int(datetime.now(timezone.utc).timestamp())}',
        'author': ctx.user.name,
        'role': role_label,
        'timestamp': _now_label(),
        'text': payload.text.strip(),
    }
    comments = list(finding.comments_json or [])
    comments.append(new_comment)
    finding.comments_json = comments

    db.add(TenderActivityModel(
        event_id=f'act-fc-{int(datetime.now(timezone.utc).timestamp())}',
        tender_id=tender.id,
        timestamp=_now_label(),
        actor=ctx.user.name,
        action=f'Commented on {finding.id}',
        detail=payload.text.strip()[:160],
    ))
    db.commit()
    db.refresh(finding)
    return {'finding': serialize_finding(finding)}


@router.get('/history')
def list_analysis_history(
    tender_id: str | None = None,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    _require_any_analysis_view(db, ctx)

    tenders_q = db.query(TenderModel)
    if not ctx.user.org_wide_access:
        tenders_q = tenders_q.filter(TenderModel.department_id.in_(list(ctx.accessible_department_ids)))
    allowed_ids = [t.id for t in tenders_q.all()]
    if tender_id:
        if tender_id not in allowed_ids:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail='Access Denied for requested tender.')
        allowed_ids = [tender_id]

    if not allowed_ids:
        return {'items': []}

    runs = (
        db.query(AnalysisRunModel)
        .filter(AnalysisRunModel.tender_id.in_(allowed_ids))
        .order_by(AnalysisRunModel.created_at.desc())
        .all()
    )
    return {'items': [serialize_run(r) for r in runs]}


@router.get('/history/{run_id}')
def get_analysis_run_snapshot(
    run_id: str,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    run = db.query(AnalysisRunModel).filter(AnalysisRunModel.id == run_id).first()
    if not run:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f'Analysis run "{run_id}" not found.')
    tender = db.query(TenderModel).filter(TenderModel.id == run.tender_id).first()
    if not tender:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Parent tender not found.')

    _require_any_analysis_view(db, ctx, tender.department_id)
    data = serialize_run(run)
    data['findingsSnapshot'] = run.findings_snapshot_json or []
    return data
