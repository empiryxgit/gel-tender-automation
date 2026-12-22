from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.security import (
    UserContext,
    can_perform,
    get_current_user_ctx,
    record_security_or_workflow_audit,
    require_permission,
)
from app.database import get_db
from app.models import (
    KnowledgeDocumentModel,
    PolicyConflictModel,
    PolicyDecisionAuditModel,
    TenderActivityModel,
    TenderModel,
    TenderPolicyMappingModel,
    TenderSpecificConditionModel,
)
from app.schemas import (
    PolicyConflictDecisionPayload,
    PolicyMappingDecisionPayload,
    TenderClassificationUpdatePayload,
    TenderSpecificConditionCreatePayload,
    TenderSpecificConditionUpdatePayload,
)
from app.services.policy_engine import (
    extract_classification_and_conditions_from_tender_docs,
    record_policy_decision_audit,
    sync_tender_policy_applicability,
)

router = APIRouter(tags=['Policy Library & Tender Applicability'])


def _now_label() -> str:
    return datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M IST')


def serialize_mapping(m: TenderPolicyMappingModel) -> dict[str, Any]:
    return {
        'id': m.id,
        'tenderId': m.tender_id,
        'policyId': m.policy_id,
        'policyName': m.policy_name,
        'policyCategory': m.policy_category,
        'policyReference': m.policy_reference,
        'policyVersion': m.policy_version,
        'applicabilityStatus': m.applicability_status,
        'systemSuggestedStatus': m.system_suggested_status,
        'reason': m.reason,
        'matchedConditions': m.matched_conditions_json or [],
        'failedConditions': m.failed_conditions_json or [],
        'overrideReference': m.override_reference,
        'lastReviewedBy': m.last_reviewed_by,
        'lastReviewedAt': m.last_reviewed_at,
        'reviewerComments': m.reviewer_comments,
    }


def serialize_condition(c: TenderSpecificConditionModel) -> dict[str, Any]:
    return {
        'id': c.id,
        'tenderId': c.tender_id,
        'requirementDescription': c.requirement_description,
        'clauseReference': c.clause_reference,
        'pageNumber': c.page_number,
        'category': c.category,
        'extractedValue': c.extracted_value,
        'evidence': c.evidence,
        'sourceDocName': c.source_doc_name,
        'verificationStatus': c.verification_status,
        'reviewerComments': c.reviewer_comments,
    }


def serialize_conflict(cf: PolicyConflictModel) -> dict[str, Any]:
    return {
        'id': cf.id,
        'tenderId': cf.tender_id,
        'conflictType': cf.conflict_type,
        'policyId': cf.policy_id,
        'policyName': cf.policy_name,
        'policyReference': cf.policy_reference,
        'policySourceRef': cf.policy_source_ref,
        'tenderClauseRef': cf.tender_clause_ref,
        'tenderSourceRef': cf.tender_source_ref,
        'description': cf.description,
        'severity': cf.severity,
        'status': cf.status,
        'assignedReviewer': cf.assigned_reviewer,
        'resolutionJustification': cf.resolution_justification,
        'resolvedBy': cf.resolved_by,
        'resolvedAt': cf.resolved_at,
    }


def serialize_decision_audit(a: PolicyDecisionAuditModel) -> dict[str, Any]:
    return {
        'id': a.id,
        'tenderId': a.tender_id,
        'policyId': a.policy_id,
        'policyName': a.policy_name,
        'userName': a.user_name,
        'userRole': a.user_role,
        'timestamp': a.timestamp,
        'action': a.action,
        'previousStatus': a.previous_status,
        'newStatus': a.new_status,
        'reason': a.reason,
    }


@router.get('/api/v1/policies/dashboard')
def get_policy_library_dashboard(
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    require_permission(db, ctx, 'kb-library', 'view')
    policies = db.query(KnowledgeDocumentModel).all()
    pending_mappings = (
        db.query(TenderPolicyMappingModel)
        .filter(TenderPolicyMappingModel.applicability_status == 'Requires Confirmation')
        .count()
    )
    open_conflicts = (
        db.query(PolicyConflictModel)
        .filter(PolicyConflictModel.status.in_(['Requires Review', 'Assigned', 'Escalated']))
        .count()
    )
    return {
        'totalPolicies': len(policies),
        'activePolicies': sum(1 for p in policies if p.approval_status in ('Active', 'Approved')),
        'draftPolicies': sum(1 for p in policies if p.approval_status in ('Draft', 'Uploaded', 'Processing')),
        'pendingApprovalPolicies': sum(
            1 for p in policies if p.approval_status in ('Submitted for Review', 'Under Review', 'Clarification Requested')
        ),
        'expiredOrSupersededPolicies': sum(
            1 for p in policies if p.approval_status in ('Superseded', 'Expired', 'Archived', 'Retired')
        ),
        'requiringApplicabilityReview': pending_mappings + open_conflicts,
    }


@router.get('/api/v1/tenders/{tender_id}/policies')
def get_tender_policy_applicability(
    tender_id: str,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    tender = db.query(TenderModel).filter(TenderModel.id == tender_id).first()
    if not tender:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f'Tender "{tender_id}" not found.')
    require_permission(db, ctx, 'tender-list', 'view', tender.department_id)

    mappings = db.query(TenderPolicyMappingModel).filter(TenderPolicyMappingModel.tender_id == tender_id).all()
    if not mappings and db.query(KnowledgeDocumentModel).count() > 0:
        sync_tender_policy_applicability(db, tender, preserve_manual_overrides=True)
        db.commit()
        mappings = db.query(TenderPolicyMappingModel).filter(TenderPolicyMappingModel.tender_id == tender_id).all()

    conditions = db.query(TenderSpecificConditionModel).filter(TenderSpecificConditionModel.tender_id == tender_id).all()
    conflicts = db.query(PolicyConflictModel).filter(PolicyConflictModel.tender_id == tender_id).all()
    audits = (
        db.query(PolicyDecisionAuditModel)
        .filter(PolicyDecisionAuditModel.tender_id == tender_id)
        .order_by(PolicyDecisionAuditModel.created_at.desc())
        .all()
    )

    return {
        'tenderId': tender.id,
        'mappings': [serialize_mapping(m) for m in mappings],
        'tenderConditions': [serialize_condition(c) for c in conditions],
        'conflicts': [serialize_conflict(cf) for cf in conflicts],
        'decisionAudits': [serialize_decision_audit(a) for a in audits],
        'summary': {
            'totalEvaluated': len(mappings),
            'applicable': sum(1 for m in mappings if m.applicability_status == 'Applicable'),
            'notApplicable': sum(1 for m in mappings if m.applicability_status == 'Not Applicable'),
            'requiresConfirmation': sum(1 for m in mappings if m.applicability_status == 'Requires Confirmation'),
            'overriddenOrSuperseded': sum(1 for m in mappings if m.applicability_status == 'Overridden / Superseded'),
            'conflicts': len(conflicts),
            'openConflicts': sum(1 for cf in conflicts if cf.status in ('Requires Review', 'Assigned', 'Escalated')),
            'tenderConditionsCount': len(conditions),
        },
    }


@router.patch('/api/v1/tenders/{tender_id}/classification')
def update_tender_classification(
    tender_id: str,
    payload: TenderClassificationUpdatePayload,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    tender = db.query(TenderModel).filter(TenderModel.id == tender_id).first()
    if not tender:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f'Tender "{tender_id}" not found.')
    require_permission(db, ctx, 'tender-list', 'edit', tender.department_id)

    prev_cat = tender.procurement_category
    if payload.procurementCategory is not None:
        tender.procurement_category = payload.procurementCategory
        tender.category = payload.procurementCategory
    if payload.procurementType is not None:
        tender.procurement_type = payload.procurementType
    if payload.procurementMethod is not None:
        tender.procurement_method = payload.procurementMethod
    if payload.estimatedValueCr is not None:
        tender.estimated_value_cr = payload.estimatedValueCr
    if payload.publicationDate is not None:
        tender.publication_date = payload.publicationDate
    if payload.submissionDeadline is not None:
        tender.submission_deadline = payload.submissionDeadline
    if payload.locationJurisdiction is not None:
        tender.location_jurisdiction = payload.locationJurisdiction
    if payload.specialConditionsText is not None:
        tender.special_conditions_text = payload.specialConditionsText
    if payload.classificationConfirmed is not None:
        tender.classification_confirmed = payload.classificationConfirmed
    tender.last_updated = _now_label()

    was_analyzed = tender.analysis_status in ('Completed', 'Review In Progress', 'Approved')
    sync_res = sync_tender_policy_applicability(
        db,
        tender,
        actor_name=ctx.user.name,
        preserve_manual_overrides=True,
        flag_revalidation_if_analyzed=was_analyzed,
    )

    db.add(
        TenderActivityModel(
            event_id=f'act-cls-{int(datetime.now(timezone.utc).timestamp() * 1000)}',
            tender_id=tender.id,
            timestamp=_now_label(),
            actor=ctx.user.name,
            action='Updated Tender Classification & Evaluated Policies',
            detail=f'Category: {tender.procurement_category}, Method: {tender.procurement_method}, Value: INR {tender.estimated_value_cr:.2f} Cr. Re-evaluated {sync_res["evaluated"]} policies.',
        )
    )
    record_security_or_workflow_audit(
        db,
        ctx,
        f'Updated Tender Classification ({tender.reference_no})',
        tender.reference_no,
        tender.department_id,
        prev_cat,
        tender.procurement_category,
    )
    db.commit()
    return {'ok': True, 'analysisNeedsRevalidation': tender.analysis_needs_revalidation, **sync_res}


@router.post('/api/v1/tenders/{tender_id}/classification/extract')
def extract_tender_classification_and_conditions(
    tender_id: str,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    tender = db.query(TenderModel).filter(TenderModel.id == tender_id).first()
    if not tender:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f'Tender "{tender_id}" not found.')
    require_permission(db, ctx, 'tender-list', 'edit', tender.department_id)

    ext = extract_classification_and_conditions_from_tender_docs(db, tender)
    db.add(
        TenderActivityModel(
            event_id=f'act-extcond-{int(datetime.now(timezone.utc).timestamp() * 1000)}',
            tender_id=tender.id,
            timestamp=_now_label(),
            actor=ctx.user.name,
            action='Extracted Classification & Tender-Specific Conditions',
            detail=f'Suggested Category: {ext["suggestedProcurementCategory"]}; extracted {ext["conditionsAdded"]} tender-specific requirement(s).',
        )
    )
    db.commit()
    return {'ok': True, **ext}


@router.post('/api/v1/tenders/{tender_id}/policies/evaluate')
def reevaluate_tender_policies(
    tender_id: str,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    tender = db.query(TenderModel).filter(TenderModel.id == tender_id).first()
    if not tender:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f'Tender "{tender_id}" not found.')
    if not (can_perform(ctx, 'tender-list', 'edit') or can_perform(ctx, 'analysis-overview', 'create') or can_perform(ctx, 'review-pending', 'approve')):
        require_permission(db, ctx, 'tender-list', 'edit', tender.department_id)

    sync_res = sync_tender_policy_applicability(
        db, tender, actor_name=ctx.user.name, preserve_manual_overrides=True, flag_revalidation_if_analyzed=False
    )
    db.commit()
    return {'ok': True, **sync_res}


@router.patch('/api/v1/tenders/{tender_id}/policies/{mapping_id}')
def decide_policy_applicability(
    tender_id: str,
    mapping_id: str,
    payload: PolicyMappingDecisionPayload,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    tender = db.query(TenderModel).filter(TenderModel.id == tender_id).first()
    if not tender:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Tender not found.')

    # Reviewing/confirming/overriding applicability requires approve OR review/edit permission (Auditor 403)
    if payload.applicabilityStatus in ('Applicable', 'Not Applicable', 'Overridden / Superseded'):
        if not (can_perform(ctx, 'review-pending', 'approve') or can_perform(ctx, 'kb-library', 'approve') or can_perform(ctx, 'dept-overview', 'export') and can_perform(ctx, 'tender-list', 'edit')):
            require_permission(db, ctx, 'review-pending', 'approve', tender.department_id)
    else:
        if not (can_perform(ctx, 'tender-list', 'edit') or can_perform(ctx, 'review-pending', 'edit')):
            require_permission(db, ctx, 'tender-list', 'edit', tender.department_id)

    if tender.department_id not in ctx.accessible_department_ids and not ctx.user.org_wide_access:
        require_permission(db, ctx, 'tender-list', 'view', tender.department_id)

    m = (
        db.query(TenderPolicyMappingModel)
        .filter(TenderPolicyMappingModel.id == mapping_id, TenderPolicyMappingModel.tender_id == tender_id)
        .first()
    )
    if not m:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Policy applicability mapping not found.')

    prev_status = m.applicability_status
    m.applicability_status = payload.applicabilityStatus
    m.reason = payload.reason.strip()
    if payload.overrideReference:
        m.override_reference = payload.overrideReference.strip()
    m.last_reviewed_by = ctx.user.name
    m.last_reviewed_at = _now_label()
    m.reviewer_comments = payload.reviewerComments.strip() or payload.reason.strip()

    if prev_status != payload.applicabilityStatus and tender.analysis_status in ('Completed', 'Review In Progress', 'Approved'):
        tender.analysis_needs_revalidation = True

    role_label = ctx.role_names[0] if ctx.role_names else 'Authorized Officer'
    record_policy_decision_audit(
        db,
        tender_id=tender.id,
        policy_id=m.policy_id,
        policy_name=m.policy_name,
        user_name=ctx.user.name,
        user_role=role_label,
        action=f'Manual Policy Decision -> {payload.applicabilityStatus}',
        previous_status=prev_status,
        new_status=payload.applicabilityStatus,
        reason=payload.reason.strip(),
    )
    db.add(
        TenderActivityModel(
            event_id=f'act-pol-{int(datetime.now(timezone.utc).timestamp() * 1000)}',
            tender_id=tender.id,
            timestamp=_now_label(),
            actor=ctx.user.name,
            action=f'Policy Applicability Updated ({m.policy_reference})',
            detail=f'{m.policy_name}: {prev_status} -> {payload.applicabilityStatus}. Reason: {payload.reason.strip()}',
        )
    )
    record_security_or_workflow_audit(
        db,
        ctx,
        f'Policy Applicability {m.policy_reference} -> {payload.applicabilityStatus}',
        tender.reference_no,
        tender.department_id,
        prev_status,
        payload.applicabilityStatus,
    )
    db.commit()
    return {'ok': True, 'mapping': serialize_mapping(m), 'analysisNeedsRevalidation': tender.analysis_needs_revalidation}


@router.post('/api/v1/tenders/{tender_id}/conditions', status_code=status.HTTP_201_CREATED)
def add_tender_specific_condition(
    tender_id: str,
    payload: TenderSpecificConditionCreatePayload,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    tender = db.query(TenderModel).filter(TenderModel.id == tender_id).first()
    if not tender:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Tender not found.')
    require_permission(db, ctx, 'tender-list', 'edit', tender.department_id)

    ts = int(datetime.now(timezone.utc).timestamp() * 1000)
    cond = TenderSpecificConditionModel(
        id=f'tsc-{tender_id}-{ts}',
        tender_id=tender_id,
        requirement_description=payload.requirementDescription.strip(),
        clause_reference=payload.clauseReference.strip(),
        page_number=payload.pageNumber,
        category=payload.category,
        extracted_value=payload.extractedValue.strip(),
        evidence=payload.evidence.strip(),
        source_doc_name=payload.sourceDocName.strip() or (tender.documents[0].name if tender.documents else tender.reference_no),
        verification_status='Extracted (Pending Verify)',
        reviewer_comments='',
    )
    db.add(cond)
    db.commit()
    return {'ok': True, 'condition': serialize_condition(cond)}


@router.patch('/api/v1/tenders/{tender_id}/conditions/{cond_id}')
def update_tender_specific_condition(
    tender_id: str,
    cond_id: str,
    payload: TenderSpecificConditionUpdatePayload,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    tender = db.query(TenderModel).filter(TenderModel.id == tender_id).first()
    if not tender:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Tender not found.')
    if not (can_perform(ctx, 'tender-list', 'edit') or can_perform(ctx, 'review-pending', 'edit') or can_perform(ctx, 'review-pending', 'approve')):
        require_permission(db, ctx, 'tender-list', 'edit', tender.department_id)

    cond = (
        db.query(TenderSpecificConditionModel)
        .filter(TenderSpecificConditionModel.id == cond_id, TenderSpecificConditionModel.tender_id == tender_id)
        .first()
    )
    if not cond:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Tender-specific condition not found.')

    if payload.verificationStatus is not None:
        cond.verification_status = payload.verificationStatus
    if payload.reviewerComments is not None:
        cond.reviewer_comments = payload.reviewerComments
    if payload.extractedValue is not None:
        cond.extracted_value = payload.extractedValue
    db.commit()
    return {'ok': True, 'condition': serialize_condition(cond)}


@router.patch('/api/v1/tenders/{tender_id}/conflicts/{conflict_id}')
def resolve_policy_conflict(
    tender_id: str,
    conflict_id: str,
    payload: PolicyConflictDecisionPayload,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    tender = db.query(TenderModel).filter(TenderModel.id == tender_id).first()
    if not tender:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Tender not found.')

    if payload.status in ('Resolved - Policy Enforced', 'Resolved - Authorized Exception'):
        require_permission(db, ctx, 'review-pending', 'approve', tender.department_id)
    else:
        if not (can_perform(ctx, 'review-pending', 'edit') or can_perform(ctx, 'tender-list', 'edit')):
            require_permission(db, ctx, 'review-pending', 'edit', tender.department_id)

    cf = (
        db.query(PolicyConflictModel)
        .filter(PolicyConflictModel.id == conflict_id, PolicyConflictModel.tender_id == tender_id)
        .first()
    )
    if not cf:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Policy conflict not found.')

    prev_status = cf.status
    cf.status = payload.status
    if payload.assignedReviewer:
        cf.assigned_reviewer = payload.assignedReviewer
    if payload.resolutionJustification:
        cf.resolution_justification = payload.resolutionJustification.strip()
    if payload.status in ('Resolved - Policy Enforced', 'Resolved - Authorized Exception'):
        cf.resolved_by = ctx.user.name
        cf.resolved_at = _now_label()

    role_label = ctx.role_names[0] if ctx.role_names else 'Reviewer'
    record_policy_decision_audit(
        db,
        tender_id=tender.id,
        policy_id=cf.policy_id or cf.id,
        policy_name=cf.policy_name,
        user_name=ctx.user.name,
        user_role=role_label,
        action=f'Policy Conflict Decision -> {payload.status}',
        previous_status=prev_status,
        new_status=payload.status,
        reason=payload.resolutionJustification or 'Conflict updated',
    )
    record_security_or_workflow_audit(
        db,
        ctx,
        f'Policy Conflict ({cf.policy_reference}) -> {payload.status}',
        tender.reference_no,
        tender.department_id,
        prev_status,
        payload.status,
    )
    db.commit()
    return {'ok': True, 'conflict': serialize_conflict(cf)}
