from datetime import datetime, timezone
import re
from typing import Any

from sqlalchemy.orm import Session

from app.models import (
    DepartmentModel,
    DocumentExtractionModel,
    KnowledgeDocumentModel,
    PolicyConflictModel,
    PolicyDecisionAuditModel,
    TenderModel,
    TenderPolicyMappingModel,
    TenderSpecificConditionModel,
)


def _now_label() -> str:
    return datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M IST')


def _safe_date(val: str) -> str:
    v = (val or '').strip()[:10]
    return v if len(v) == 10 and v[4] == '-' and v[7] == '-' else ''


def _matches_category(tender_cat: str, policy_cats: list[str]) -> bool:
    if not policy_cats:
        return True
    t_low = (tender_cat or '').lower()
    for pc in policy_cats:
        p_low = pc.lower().strip()
        if p_low in ('all', 'all categories', 'global', 'general'):
            return True
        if p_low == t_low or p_low in t_low or t_low in p_low:
            return True
    return False


def _evaluate_custom_rule(rule: dict[str, Any], tender: TenderModel, dept_name: str) -> tuple[bool, bool, str]:
    """Returns (matched, uncertain, label)."""
    field = str(rule.get('field') or '')
    op = str(rule.get('operator') or 'equals')
    val = str(rule.get('value') or '').strip()
    label = str(rule.get('label') or f'{field} {op} {val}')

    if field == 'procurementCategory':
        actual = (tender.procurement_category or tender.category or '').lower()
    elif field == 'procurementMethod':
        actual = (tender.procurement_method or '').lower()
    elif field == 'department':
        actual = dept_name.lower()
    elif field == 'jurisdiction':
        actual = (tender.location_jurisdiction or '').lower()
    elif field == 'specialCondition':
        actual = (tender.special_conditions_text or '').lower()
    elif field == 'estimatedValueCr':
        try:
            target = float(val)
            if op == 'gte':
                return (tender.estimated_value_cr >= target, False, label)
            if op == 'lte':
                return (tender.estimated_value_cr <= target, False, label)
            return (abs(tender.estimated_value_cr - target) < 0.01, False, label)
        except ValueError:
            return (True, False, label)
    else:
        return (True, False, label)

    v_low = val.lower()
    if op == 'equals':
        return (v_low == actual or v_low in actual, False, label)
    if op == 'not_equals':
        return (v_low != actual and v_low not in actual, False, label)
    if op == 'in':
        choices = [c.strip().lower() for c in v_low.split(',') if c.strip()]
        return (any(c == actual or c in actual for c in choices), False, label)
    if op == 'contains':
        return (v_low in actual, False, label)
    return (True, False, label)


def evaluate_policy_for_tender(
    tender: TenderModel,
    dept_name: str,
    policy: KnowledgeDocumentModel,
) -> dict[str, Any]:
    """
    Deterministic Policy Applicability Engine for a single (Tender, Policy) pair.
    Never applies unapproved drafts automatically; evaluates entity, category, department,
    method, value thresholds, effective dates, supersession, and tender special conditions.
    """
    app_meta = policy.applicability_json or {}
    pub_date = _safe_date(tender.publication_date) or '2026-12-10'
    eff_from = _safe_date(policy.effective_date)
    eff_to = _safe_date(policy.expiry_date)
    tender_cat = tender.procurement_category or tender.category
    special_low = (tender.special_conditions_text or '').lower()
    policy_text_low = f'{policy.name} {policy.rule_reference} {policy.summary} {app_meta.get("applicableConditions", "")}'.lower()

    matched: list[str] = []
    failed: list[str] = []

    # 1. Lifecycle & Supersession Check
    if policy.approval_status in ('Superseded', 'Retired', 'Archived') or (policy.superseded_by_ref or '').strip():
        sup_ref = policy.superseded_by_ref or ', '.join(app_meta.get('supersededRules', [])) or 'Newer Policy Version'
        failed.append(f'Lifecycle: {policy.approval_status} (Superseded by {sup_ref})')
        return {
            'applicabilityStatus': 'Overridden / Superseded',
            'systemSuggestedStatus': 'Overridden / Superseded',
            'reason': f'Policy version {policy.version} is {policy.approval_status}; superseded by {sup_ref}.',
            'matchedConditions': matched,
            'failedConditions': failed,
            'overrideReference': sup_ref,
        }

    if policy.approval_status == 'Expired' or (eff_to and eff_to < pub_date):
        failed.append(f'Effective To Date ({eff_to or policy.expiry_date}) expired before tender publication ({pub_date})')
        return {
            'applicabilityStatus': 'Overridden / Superseded',
            'systemSuggestedStatus': 'Overridden / Superseded',
            'reason': f'Policy expired on {eff_to or policy.expiry_date} prior to tender publication ({pub_date}).',
            'matchedConditions': matched,
            'failedConditions': failed,
            'overrideReference': 'Effective Window Expired',
        }

    if policy.approval_status not in ('Approved', 'Active'):
        failed.append(f'Approval Status is "{policy.approval_status}" (only Approved & Active policies apply)')
        return {
            'applicabilityStatus': 'Not Applicable',
            'systemSuggestedStatus': 'Not Applicable',
            'reason': f'Excluded: Policy is currently "{policy.approval_status}" and not yet Approved & Active.',
            'matchedConditions': matched,
            'failedConditions': failed,
            'overrideReference': '',
        }

    if eff_from and eff_from > pub_date:
        failed.append(f'Effective From Date ({eff_from}) is after tender publication ({pub_date})')
        return {
            'applicabilityStatus': 'Not Applicable',
            'systemSuggestedStatus': 'Not Applicable',
            'reason': f'Excluded: Policy takes effect on {eff_from}, after tender publication {pub_date}.',
            'matchedConditions': matched,
            'failedConditions': failed,
            'overrideReference': '',
        }
    matched.append(f'Lifecycle & Effective Window ({eff_from or "Active"} to {policy.expiry_date or "Ongoing"})')

    # 2. Entity Check
    entity = str(app_meta.get('applicableEntity') or 'Gujarat Energy Limited (All Entities)')
    if 'all' in entity.lower() or 'gujarat energy' in entity.lower() or 'gel' in entity.lower():
        matched.append(f'Entity: {entity}')
    else:
        failed.append(f'Entity mismatch ({entity})')
        return {
            'applicabilityStatus': 'Not Applicable',
            'systemSuggestedStatus': 'Not Applicable',
            'reason': f'Excluded: Restricted to entity "{entity}".',
            'matchedConditions': matched,
            'failedConditions': failed,
            'overrideReference': '',
        }

    # 3. Procurement Category Check (strictly prevents applying Civil rules to IT tenders & vice-versa)
    p_cats = policy.procurement_categories_json or []
    if not _matches_category(tender_cat, p_cats):
        failed.append(f'Category mismatch (Policy: {", ".join(p_cats)} vs Tender: {tender_cat})')
        return {
            'applicabilityStatus': 'Not Applicable',
            'systemSuggestedStatus': 'Not Applicable',
            'reason': f'Excluded: Policy applies only to {", ".join(p_cats)}, whereas tender is "{tender_cat}".',
            'matchedConditions': matched,
            'failedConditions': failed,
            'overrideReference': '',
        }
    matched.append(f'Category: {tender_cat}')

    # 4. Department Check
    p_dept = (policy.department or 'All Departments').strip()
    dept_tokens = [d.strip().lower() for d in p_dept.split(',') if d.strip()]
    if (
        p_dept.lower() not in ('all departments', 'all', '')
        and dept_name.lower() not in dept_tokens
        and p_dept.lower() != dept_name.lower()
    ):
        # In Special Procurement tenders, department-specific rules may still require confirmation if mentioned
        if tender_cat == 'Special Procurement' and p_dept.lower() in special_low:
            matched.append(f'Department Cross-Reference in Special Conditions ({p_dept})')
        else:
            failed.append(f'Department mismatch (Policy: {p_dept} vs Tender: {dept_name})')
            return {
                'applicabilityStatus': 'Not Applicable',
                'systemSuggestedStatus': 'Not Applicable',
                'reason': f'Excluded: Department-specific policy applies to {p_dept}, not {dept_name}.',
                'matchedConditions': matched,
                'failedConditions': failed,
                'overrideReference': '',
            }
    else:
        matched.append(f'Department: {p_dept}')

    # 5. Value Threshold Check
    min_v = policy.min_value_cr if policy.min_value_cr is not None else app_meta.get('minValueCr')
    max_v = policy.max_value_cr if policy.max_value_cr is not None else app_meta.get('maxValueCr')
    if min_v is not None and tender.estimated_value_cr < float(min_v):
        failed.append(f'Value below threshold (Tender INR {tender.estimated_value_cr:.2f} Cr < Min INR {float(min_v):.2f} Cr)')
        return {
            'applicabilityStatus': 'Not Applicable',
            'systemSuggestedStatus': 'Not Applicable',
            'reason': f'Excluded: Tender value INR {tender.estimated_value_cr:.2f} Cr is below policy minimum INR {float(min_v):.2f} Cr.',
            'matchedConditions': matched,
            'failedConditions': failed,
            'overrideReference': '',
        }
    if max_v is not None and tender.estimated_value_cr > float(max_v):
        failed.append(f'Value above threshold (Tender INR {tender.estimated_value_cr:.2f} Cr > Max INR {float(max_v):.2f} Cr)')
        return {
            'applicabilityStatus': 'Not Applicable',
            'systemSuggestedStatus': 'Not Applicable',
            'reason': f'Excluded: Tender value INR {tender.estimated_value_cr:.2f} Cr exceeds policy cap INR {float(max_v):.2f} Cr.',
            'matchedConditions': matched,
            'failedConditions': failed,
            'overrideReference': '',
        }
    if min_v is not None or max_v is not None:
        matched.append(f'Value Threshold: INR {min_v or 0:.1f}–{max_v or "∞"} Cr (Tender: INR {tender.estimated_value_cr:.2f} Cr)')

    # 6. Multiple Applicability Conditions Check
    custom_rules = app_meta.get('applicabilityRules') or []
    for r in custom_rules:
        ok, _unc, lbl = _evaluate_custom_rule(r, tender, dept_name)
        if ok:
            matched.append(f'Rule: {lbl}')
        else:
            failed.append(f'Rule failed: {lbl}')
            return {
                'applicabilityStatus': 'Not Applicable',
                'systemSuggestedStatus': 'Not Applicable',
                'reason': f'Excluded: Applicability condition not met ({lbl}).',
                'matchedConditions': matched,
                'failedConditions': failed,
                'overrideReference': '',
            }

    # 7. Procurement Method & Special Conditions / Exceptions -> Requires Confirmation
    p_method = str(app_meta.get('procurementMethod') or 'All Methods')
    t_method = tender.procurement_method or 'Open e-Tender'
    needs_confirmation_reasons: list[str] = []

    if p_method.lower() not in ('all methods', 'all', '') and t_method.lower() not in p_method.lower():
        if 'single source' in t_method.lower() or 'proprietary' in t_method.lower() or 'special' in tender_cat.lower():
            needs_confirmation_reasons.append(
                f'Procurement method "{t_method}" differs from standard "{p_method}"'
            )
        else:
            failed.append(f'Method mismatch (Policy: {p_method} vs Tender: {t_method})')
            return {
                'applicabilityStatus': 'Not Applicable',
                'systemSuggestedStatus': 'Not Applicable',
                'reason': f'Excluded: Policy applies only to {p_method}, whereas tender uses {t_method}.',
                'matchedConditions': matched,
                'failedConditions': failed,
                'overrideReference': '',
            }
    else:
        matched.append(f'Method: {t_method}')

    if app_meta.get('applicabilityStatus') == 'Applicability Requires Review':
        needs_confirmation_reasons.append('Policy is flagged by governance as requiring tender-by-tender applicability review')

    if special_low:
        if any(w in special_low for w in ('waiver', 'exempt', 'single-source', 'single source', 'relaxation', 'hybrid', 'deviation')):
            if any(k in policy_text_low for k in ('emd', 'bank', 'exempt', 'single', 'open tender', 'competitive', 'cyber', 'integrity')):
                needs_confirmation_reasons.append(
                    f'Tender special condition ("{tender.special_conditions_text[:110]}") requires human confirmation against {policy.rule_reference}'
                )

    if needs_confirmation_reasons:
        return {
            'applicabilityStatus': 'Requires Confirmation',
            'systemSuggestedStatus': 'Requires Confirmation',
            'reason': '; '.join(needs_confirmation_reasons),
            'matchedConditions': matched,
            'failedConditions': failed,
            'overrideReference': '',
        }

    return {
        'applicabilityStatus': 'Applicable',
        'systemSuggestedStatus': 'Applicable',
        'reason': f'Applicable: Matches {tender_cat}, {t_method}, INR {tender.estimated_value_cr:.2f} Cr, and effective window.',
        'matchedConditions': matched,
        'failedConditions': failed,
        'overrideReference': '',
    }


def sync_tender_policy_applicability(
    db: Session,
    tender: TenderModel,
    *,
    actor_name: str = 'Policy Applicability Engine',
    preserve_manual_overrides: bool = True,
    flag_revalidation_if_analyzed: bool = False,
) -> dict[str, Any]:
    """
    Evaluates the centralized Policy Library independently for `tender`, persists
    `TenderPolicyMappingModel` rows, and detects `PolicyConflictModel` items.
    """
    dept = db.query(DepartmentModel).filter(DepartmentModel.id == tender.department_id).first()
    dept_name = dept.name if dept else tender.department_id
    policies = db.query(KnowledgeDocumentModel).order_by(KnowledgeDocumentModel.id.asc()).all()

    existing_maps = {
        m.policy_id: m
        for m in db.query(TenderPolicyMappingModel).filter(TenderPolicyMappingModel.tender_id == tender.id).all()
    }
    changed_after_analysis = False

    evaluated_mappings: list[TenderPolicyMappingModel] = []
    for pol in policies:
        res = evaluate_policy_for_tender(tender, dept_name, pol)
        prev = existing_maps.get(pol.id)
        if prev:
            was_manual = bool(prev.last_reviewed_by)
            prev_status = prev.applicability_status
            prev.policy_name = pol.name
            prev.policy_category = pol.policy_category or pol.doc_type
            prev.policy_reference = pol.rule_reference
            prev.policy_version = pol.version
            prev.system_suggested_status = res['systemSuggestedStatus']
            prev.matched_conditions_json = res['matchedConditions']
            prev.failed_conditions_json = res['failedConditions']
            if not (preserve_manual_overrides and was_manual):
                if prev_status != res['applicabilityStatus']:
                    changed_after_analysis = True
                prev.applicability_status = res['applicabilityStatus']
                prev.reason = res['reason']
                prev.override_reference = res['overrideReference']
            evaluated_mappings.append(prev)
        else:
            row = TenderPolicyMappingModel(
                id=f'tpm-{tender.id}-{pol.id}',
                tender_id=tender.id,
                policy_id=pol.id,
                policy_name=pol.name,
                policy_category=pol.policy_category or pol.doc_type,
                policy_reference=pol.rule_reference,
                policy_version=pol.version,
                applicability_status=res['applicabilityStatus'],
                system_suggested_status=res['systemSuggestedStatus'],
                reason=res['reason'],
                matched_conditions_json=res['matchedConditions'],
                failed_conditions_json=res['failedConditions'],
                override_reference=res['overrideReference'],
            )
            db.add(row)
            evaluated_mappings.append(row)

    # Detect conflicts between tender special conditions and policies
    existing_conflicts = {
        c.id: c
        for c in db.query(PolicyConflictModel).filter(PolicyConflictModel.tender_id == tender.id).all()
    }
    special_low = (tender.special_conditions_text or '').lower()
    detected_conflict_ids: set[str] = set()

    for m in evaluated_mappings:
        pol = next((p for p in policies if p.id == m.policy_id), None)
        if not pol:
            continue
        p_low = f'{pol.name} {pol.rule_reference} {pol.summary}'.lower()

        # Conflict A: Tender requests EMD / BG waiver vs Mandatory Statutory GoG FD Bank GR
        if ('emd waiver' in special_low or 'waive emd' in special_low or 'exemption from bank guarantee' in special_low) and (
            'bank' in p_low or 'emd' in p_low
        ):
            cid = f'cnf-{tender.id}-emd-statutory'
            detected_conflict_ids.add(cid)
            if cid not in existing_conflicts:
                db.add(
                    PolicyConflictModel(
                        id=cid,
                        tender_id=tender.id,
                        conflict_type='Tender Exemption vs Mandatory Statutory Rule',
                        policy_id=pol.id,
                        policy_name=pol.name,
                        policy_reference=pol.rule_reference,
                        policy_source_ref=f'{pol.file_name} ({pol.version}, Effective {pol.effective_date})',
                        tender_clause_ref='Special Tender Conditions / ITB EMD Waiver Clause',
                        tender_source_ref=f'{tender.reference_no} — Special Conditions',
                        description=(
                            f'Tender specifies EMD/Bank Guarantee exemption ("{tender.special_conditions_text}"), '
                            f'which conflicts with mandatory statutory rule {pol.rule_reference}. AI cannot auto-grant statutory exemptions.'
                        ),
                        severity='Critical',
                        status='Requires Review',
                        assigned_reviewer='Ananya Joshi',
                    )
                )

        # Conflict B: Single-Source / Nomination vs Global Open Competitive Bidding Policy
        if ('single source' in (tender.procurement_method or '').lower() or 'single-source' in special_low or 'nomination' in special_low) and (
            'global procurement' in (pol.policy_category or '').lower() or 'transparency' in p_low
        ):
            cid = f'cnf-{tender.id}-single-source'
            detected_conflict_ids.add(cid)
            if cid not in existing_conflicts:
                db.add(
                    PolicyConflictModel(
                        id=cid,
                        tender_id=tender.id,
                        conflict_type='Procurement Method vs Global Competitive Policy',
                        policy_id=pol.id,
                        policy_name=pol.name,
                        policy_reference=pol.rule_reference,
                        policy_source_ref=f'{pol.file_name} ({pol.version}, Cl. 3.1 Open Tendering)',
                        tender_clause_ref='Tender Classification / Single-Source Justification',
                        tender_source_ref=f'{tender.reference_no} — Special Procurement Approval',
                        description=(
                            f'Tender uses {tender.procurement_method} whereas {pol.rule_reference} mandates open competitive e-tendering above threshold unless board-level PAC/exemption approval is recorded.'
                        ),
                        severity='Critical',
                        status='Requires Review',
                        assigned_reviewer='Ananya Joshi',
                    )
                )

        # Conflict C: Policy expires before tender closing date
        exp = _safe_date(pol.expiry_date)
        close_d = _safe_date(tender.submission_deadline)
        if m.applicability_status == 'Applicable' and exp and close_d and exp < close_d:
            cid = f'cnf-{tender.id}-exp-{pol.id}'
            detected_conflict_ids.add(cid)
            if cid not in existing_conflicts:
                db.add(
                    PolicyConflictModel(
                        id=cid,
                        tender_id=tender.id,
                        conflict_type='Policy Effective Window Expiry During Tender Lifecycle',
                        policy_id=pol.id,
                        policy_name=pol.name,
                        policy_reference=pol.rule_reference,
                        policy_source_ref=f'{pol.file_name} (Effective To: {exp})',
                        tender_clause_ref=f'Submission Deadline ({close_d})',
                        tender_source_ref=f'{tender.reference_no}',
                        description=(
                            f'Applicable policy {pol.rule_reference} expires on {exp} before tender closing date {close_d}. Confirm extension or superseding rule.'
                        ),
                        severity='Major',
                        status='Requires Review',
                        assigned_reviewer='Ananya Joshi',
                    )
                )

    if flag_revalidation_if_analyzed and tender.analysis_status in ('Completed', 'Review In Progress', 'Approved'):
        tender.analysis_needs_revalidation = True
    elif changed_after_analysis and tender.analysis_status in ('Completed', 'Review In Progress', 'Approved'):
        tender.analysis_needs_revalidation = True

    db.flush()
    return {'evaluated': len(evaluated_mappings), 'conflictsDetected': len(detected_conflict_ids)}


def extract_classification_and_conditions_from_tender_docs(
    db: Session,
    tender: TenderModel,
) -> dict[str, Any]:
    """
    Extracts structured TenderClassification hints & TenderSpecificCondition records
    from uploaded tender document extractions without polluting global policies.
    """
    pages_text: list[tuple[str, int, str]] = []
    for doc in tender.documents:
        ext = (
            db.query(DocumentExtractionModel)
            .filter(
                DocumentExtractionModel.owner_type == 'tender_doc',
                DocumentExtractionModel.owner_doc_id == doc.id,
                DocumentExtractionModel.version == doc.current_version,
            )
            .first()
        )
        if ext and ext.pages_json:
            for p in ext.pages_json:
                pages_text.append((doc.name, int(p.get('pageNumber') or 1), str(p.get('content') or '')))

    full_text = '\n'.join(t for _, _, t in pages_text)
    full_low = full_text.lower()

    # Classify category / type / method from extracted doc content
    suggested_cat = tender.procurement_category or 'General'
    suggested_type = tender.procurement_type or 'Goods'
    if any(k in full_low for k in ('civil works', 'rcc', 'foundation', 'pipeline laying', 'excavation', 'structural')):
        suggested_cat = 'Civil Works'
        suggested_type = 'Works'
    elif any(k in full_low for k in ('cloud', 'cybersecurity', 'soc 2', 'iso 27001', 'software', 'it service', 'sla')):
        suggested_cat = 'IT Services'
        suggested_type = 'Services'
    elif any(k in full_low for k in ('single source', 'proprietary', 'nomination', 'emd waiver')):
        suggested_cat = 'Special Procurement'

    extracted_conditions: list[dict[str, Any]] = []
    patterns = [
        ('Annual Turnover', r'(?:annual\s+turnover|financial\s+turnover)[^\n.]{0,120}(?:inr|rs\.?|crore|cr|lakh)[^\n.]{0,60}', 'BQC Financial Eligibility'),
        ('Project Experience', r'(?:similar\s+(?:work|experience|project|supply))[^\n.]{0,160}', 'BQC Technical Experience'),
        ('Certifications', r'(?:iso\s*27001|iso\s*9001|soc\s*2|cmmi|nabl|bis|mid\s*2014/32/eu)[^\n.]{0,140}', 'Technical Certifications'),
        ('EMD / Bid Security', r'(?:emd|bid\s+security|earnest\s+money)[^\n.]{0,140}', 'ITB EMD & Bid Security'),
        ('Delivery Timeline', r'(?:delivery|completion\s+period|timeline|within\s+\d+\s+(?:weeks|months|days))[^\n.]{0,120}', 'Delivery & Completion Schedule'),
    ]

    for doc_name, page_no, p_text in pages_text:
        for cat, pat, default_clause in patterns:
            m = re.search(pat, p_text, re.IGNORECASE)
            if m:
                snippet = ' '.join(m.group(0).split())[:220]
                if not any(c['category'] == cat and c['sourceDocName'] == doc_name for c in extracted_conditions):
                    extracted_conditions.append({
                        'requirementDescription': snippet,
                        'clauseReference': default_clause,
                        'pageNumber': page_no,
                        'category': cat,
                        'extractedValue': snippet[:120],
                        'evidence': snippet,
                        'sourceDocName': doc_name,
                    })

    existing_conds = db.query(TenderSpecificConditionModel).filter(TenderSpecificConditionModel.tender_id == tender.id).all()
    existing_keys = {(c.category, c.clause_reference) for c in existing_conds}
    added = 0
    ts_base = int(datetime.now(timezone.utc).timestamp() * 1000)
    for idx, item in enumerate(extracted_conditions):
        key = (item['category'], item['clauseReference'])
        if key not in existing_keys:
            db.add(
                TenderSpecificConditionModel(
                    id=f'tsc-{tender.id}-{ts_base % 100000}-{idx}',
                    tender_id=tender.id,
                    requirement_description=item['requirementDescription'],
                    clause_reference=item['clauseReference'],
                    page_number=item['pageNumber'],
                    category=item['category'],
                    extracted_value=item['extractedValue'],
                    evidence=item['evidence'],
                    source_doc_name=item['sourceDocName'],
                    verification_status='Extracted (Pending Verify)',
                    reviewer_comments='',
                )
            )
            added += 1

    db.flush()
    return {
        'suggestedProcurementCategory': suggested_cat,
        'suggestedProcurementType': suggested_type,
        'conditionsAdded': added,
    }


def record_policy_decision_audit(
    db: Session,
    *,
    tender_id: str,
    policy_id: str,
    policy_name: str,
    user_name: str,
    user_role: str,
    action: str,
    previous_status: str,
    new_status: str,
    reason: str,
) -> None:
    ts = int(datetime.now(timezone.utc).timestamp() * 1000)
    db.add(
        PolicyDecisionAuditModel(
            id=f'pda-{ts}-{abs(hash(policy_id + action)) % 10000}',
            tender_id=tender_id,
            policy_id=policy_id,
            policy_name=policy_name,
            user_name=user_name,
            user_role=user_role,
            timestamp=_now_label(),
            action=action,
            previous_status=previous_status,
            new_status=new_status,
            reason=reason,
        )
    )
