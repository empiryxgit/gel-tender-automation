import csv
from datetime import datetime, timezone
from io import StringIO
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Response, status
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
    AuditLogModel,
    BidderSubmissionModel,
    ComplianceFindingModel,
    DepartmentModel,
    DepartmentTaskModel,
    TenderActivityModel,
    TenderModel,
)
from app.schemas import (
    AuditExportPayload,
    DepartmentEscalatePayload,
    TaskCreatePayload,
    TaskReassignPayload,
    TaskRemarkPayload,
    TaskStatusUpdatePayload,
    TenderAssignDepartmentPayload,
)
from app.services.dashboard_service import (
    compute_database_dashboard_summary,
    serialize_audit_log,
    serialize_task,
)

router = APIRouter(tags=['Dashboards, Department Workflow & Reports'])


def _now_label() -> str:
    return datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M IST')


def _today_iso() -> str:
    return datetime.now(timezone.utc).strftime('%Y-%m-%d')


def _require_any_perm(
    db: Session,
    ctx: UserContext,
    menus: tuple[str, ...],
    action: str,
    department_id: str | None = None,
) -> str:
    matched = next((m for m in menus if can_perform(ctx, m, action)), None)
    require_permission(db, ctx, matched or menus[0], action, department_id)
    return matched or menus[0]


# ============================================================================
# DASHBOARDS & DATABASE PROGRESS CALCULATION
# ============================================================================

@router.get('/api/v1/workflow/dashboard')
def get_dashboard_summary(
    department_id: str = 'ALL',
    today_override: str | None = None,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    dept_check = None if department_id == 'ALL' else department_id
    _require_any_perm(
        db,
        ctx,
        ('management-dashboard', 'department-dashboard', 'dept-overview'),
        'view',
        dept_check,
    )
    if department_id != 'ALL' and not ctx.user.org_wide_access and department_id not in ctx.accessible_department_ids:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f'Access Denied: Department "{department_id}" is outside your authorized scope.',
        )
    return compute_database_dashboard_summary(db, ctx, department_id, today_override)


# ============================================================================
# DEPARTMENT TASKS, ESCALATIONS & TENDER DEPARTMENT ASSIGNMENT
# ============================================================================

@router.get('/api/v1/workflow/tasks')
def list_department_tasks(
    department_id: str = 'ALL',
    today_override: str | None = None,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    dept_check = None if department_id == 'ALL' else department_id
    _require_any_perm(
        db,
        ctx,
        ('dept-tasks', 'dept-overview', 'department-dashboard', 'management-dashboard'),
        'view',
        dept_check,
    )
    q = db.query(DepartmentTaskModel)
    if not ctx.user.org_wide_access:
        q = q.filter(DepartmentTaskModel.department_id.in_(list(ctx.accessible_department_ids)))
    if department_id != 'ALL':
        q = q.filter(DepartmentTaskModel.department_id == department_id)
    rows = q.order_by(DepartmentTaskModel.created_at.desc()).all()
    return {'items': [serialize_task(t, today_override) for t in rows], 'total': len(rows)}


@router.post('/api/v1/workflow/tasks', status_code=status.HTTP_201_CREATED)
def create_department_task(
    payload: TaskCreatePayload,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    dept = db.query(DepartmentModel).filter(DepartmentModel.id == payload.departmentId).first()
    if not dept:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f'Department "{payload.departmentId}" not found.')
    tender = db.query(TenderModel).filter(TenderModel.id == payload.tenderId).first()
    if not tender:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f'Tender "{payload.tenderId}" not found.')

    _require_any_perm(db, ctx, ('dept-tasks', 'management-dashboard'), 'create', payload.departmentId)

    ts_ms = int(datetime.now(timezone.utc).timestamp() * 1000)
    count = db.query(DepartmentTaskModel).count() + 1
    task_ref = f'TSK-2026-{count:03d}-{ts_ms % 100}'
    now_str = _now_label()
    task = DepartmentTaskModel(
        id=f'tsk-{ts_ms}',
        task_ref=task_ref,
        tender_id=tender.id,
        department_id=payload.departmentId,
        title=payload.title.strip(),
        assignee=payload.assignee.strip(),
        assigned_date=_today_iso(),
        due_date=payload.dueDate,
        status='Pending',
        priority=payload.priority,
        remarks_json=[],
        history_json=[
            {
                'id': f'th-{ts_ms}',
                'timestamp': now_str,
                'actor': ctx.user.name,
                'action': 'Task Assigned',
                'detail': f'Assigned {task_ref} to {payload.assignee.strip()} ({payload.priority} priority, due {payload.dueDate}).',
            }
        ],
    )
    db.add(task)
    db.add(TenderActivityModel(
        event_id=f'act-tsk-{ts_ms}',
        tender_id=tender.id,
        timestamp=now_str,
        actor=ctx.user.name,
        action=f'Assigned Task {task_ref}',
        detail=f'{payload.title.strip()} -> {payload.assignee.strip()} (Due {payload.dueDate})',
    ))
    record_security_or_workflow_audit(
        db,
        ctx,
        action=f'Assigned Task {task_ref} to {payload.assignee.strip()}',
        tender_ref=tender.reference_no,
        department_id=payload.departmentId,
        previous_status='Unassigned',
        new_status='Pending',
        category='workflow',
    )
    db.commit()
    db.refresh(task)
    return {'task': serialize_task(task)}


@router.patch('/api/v1/workflow/tasks/{task_id}/status')
def update_department_task_status(
    task_id: str,
    payload: TaskStatusUpdatePayload,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    task = db.query(DepartmentTaskModel).filter(DepartmentTaskModel.id == task_id).first()
    if not task:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Task not found.')
    _require_any_perm(db, ctx, ('dept-tasks', 'management-dashboard'), 'edit', task.department_id)

    tender = db.query(TenderModel).filter(TenderModel.id == task.tender_id).first()
    prev = task.status
    task.status = payload.status
    now_str = _now_label()
    hist = list(task.history_json or [])
    hist.insert(0, {
        'id': f'th-{int(datetime.now(timezone.utc).timestamp() * 1000)}',
        'timestamp': now_str,
        'actor': ctx.user.name,
        'action': f'Status Changed: {prev} -> {payload.status}',
        'detail': f'Task status updated by {ctx.user.name}',
    })
    task.history_json = hist

    # If overdue/escalated task is Completed, check if tender overdue_review should clear
    if payload.status == 'Completed' and tender:
        remaining_overdue = (
            db.query(DepartmentTaskModel)
            .filter(
                DepartmentTaskModel.tender_id == tender.id,
                DepartmentTaskModel.id != task.id,
                DepartmentTaskModel.status != 'Completed',
            )
            .count()
        )
        if remaining_overdue == 0:
            tender.overdue_review = False

    record_security_or_workflow_audit(
        db,
        ctx,
        action=f'Updated Task {task.task_ref} Status',
        tender_ref=tender.reference_no if tender else task.tender_id,
        department_id=task.department_id,
        previous_status=prev,
        new_status=payload.status,
        category='workflow',
    )
    db.commit()
    db.refresh(task)
    return {'task': serialize_task(task)}


@router.patch('/api/v1/workflow/tasks/{task_id}/reassign')
def reassign_department_task(
    task_id: str,
    payload: TaskReassignPayload,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    task = db.query(DepartmentTaskModel).filter(DepartmentTaskModel.id == task_id).first()
    if not task:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Task not found.')
    _require_any_perm(db, ctx, ('dept-tasks', 'management-dashboard'), 'edit', task.department_id)

    prev = task.assignee
    task.assignee = payload.newAssignee.strip()
    hist = list(task.history_json or [])
    hist.insert(0, {
        'id': f'th-{int(datetime.now(timezone.utc).timestamp() * 1000)}',
        'timestamp': _now_label(),
        'actor': ctx.user.name,
        'action': f'Reassigned: {prev} -> {task.assignee}',
        'detail': payload.reason.strip() or f'Workload balanced by {ctx.user.name}',
    })
    task.history_json = hist

    tender = db.query(TenderModel).filter(TenderModel.id == task.tender_id).first()
    record_security_or_workflow_audit(
        db,
        ctx,
        action=f'Reassigned Task {task.task_ref}',
        tender_ref=tender.reference_no if tender else task.tender_id,
        department_id=task.department_id,
        previous_status=prev,
        new_status=task.assignee,
        category='workflow',
    )
    db.commit()
    db.refresh(task)
    return {'task': serialize_task(task)}


@router.post('/api/v1/workflow/tasks/{task_id}/remarks')
def add_task_remark(
    task_id: str,
    payload: TaskRemarkPayload,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    task = db.query(DepartmentTaskModel).filter(DepartmentTaskModel.id == task_id).first()
    if not task:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Task not found.')
    _require_any_perm(db, ctx, ('dept-tasks', 'management-dashboard'), 'edit', task.department_id)

    rems = list(task.remarks_json or [])
    rems.append({
        'id': f'tr-{int(datetime.now(timezone.utc).timestamp() * 1000)}',
        'author': ctx.user.name,
        'timestamp': _now_label(),
        'text': payload.text.strip(),
    })
    task.remarks_json = rems
    db.commit()
    db.refresh(task)
    return {'task': serialize_task(task)}


@router.delete('/api/v1/workflow/tasks/{task_id}')
def delete_department_task(
    task_id: str,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    task = db.query(DepartmentTaskModel).filter(DepartmentTaskModel.id == task_id).first()
    if not task:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Task not found.')
    require_permission(db, ctx, 'dept-tasks', 'delete', task.department_id)

    tref = task.task_ref
    dept_id = task.department_id
    db.delete(task)
    record_security_or_workflow_audit(
        db,
        ctx,
        action=f'Deleted Task {tref}',
        tender_ref=tref,
        department_id=dept_id,
        previous_status=task.status,
        new_status='Deleted',
        category='workflow',
    )
    db.commit()
    return {'ok': True}


@router.post('/api/v1/workflow/departments/{department_id}/escalate', status_code=status.HTTP_201_CREATED)
def escalate_department_issue(
    department_id: str,
    payload: DepartmentEscalatePayload,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    dept = db.query(DepartmentModel).filter(DepartmentModel.id == department_id).first()
    if not dept:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Department not found.')
    _require_any_perm(
        db,
        ctx,
        ('management-dashboard', 'dept-tasks', 'department-dashboard'),
        'create' if can_perform(ctx, 'management-dashboard', 'create') or can_perform(ctx, 'dept-tasks', 'create') else 'edit',
        department_id,
    )

    tender = (
        db.query(TenderModel).filter(TenderModel.id == payload.tenderId).first()
        if payload.tenderId
        else db.query(TenderModel).filter(TenderModel.department_id == department_id).first()
    )
    if not tender:
        tender = db.query(TenderModel).first()
    if not tender:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='No tender available to anchor escalation.')

    ts_ms = int(datetime.now(timezone.utc).timestamp() * 1000)
    task_ref = f'ESC-2026-{ts_ms % 10000}'
    now_str = _now_label()
    esc_task = DepartmentTaskModel(
        id=f'tsk-esc-{ts_ms}',
        task_ref=task_ref,
        tender_id=tender.id,
        department_id=department_id,
        title=f'ESCALATION ({dept.code}): {payload.reason.strip()}',
        assignee=dept.head_name,
        assigned_date=_today_iso(),
        due_date=_today_iso(),
        status='Escalated',
        priority='Urgent',
        remarks_json=[],
        history_json=[
            {
                'id': f'th-{ts_ms}',
                'timestamp': now_str,
                'actor': ctx.user.name,
                'action': 'Escalated Issue',
                'detail': payload.reason.strip(),
            }
        ],
    )
    db.add(esc_task)
    tender.overdue_review = True
    record_security_or_workflow_audit(
        db,
        ctx,
        action=f'Escalated Issue in {dept.name} ({payload.reason.strip()[:90]})',
        tender_ref=tender.reference_no,
        department_id=department_id,
        previous_status='Active',
        new_status='Escalated',
        category='workflow',
    )
    db.commit()
    db.refresh(esc_task)
    return {'task': serialize_task(esc_task)}


@router.patch('/api/v1/workflow/tenders/{tender_id}/assign')
def assign_tender_to_department(
    tender_id: str,
    payload: TenderAssignDepartmentPayload,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """
    Reassigns an existing tender to a target department and/or responsible officer.
    Used in Management/Department workflow so database progress recalculates immediately.
    """
    tender = db.query(TenderModel).filter(TenderModel.id == tender_id).first()
    if not tender:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Tender not found.')
    target_dept = db.query(DepartmentModel).filter(DepartmentModel.id == payload.departmentId).first()
    if not target_dept:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Target department not found.')

    _require_any_perm(
        db,
        ctx,
        ('tender-list', 'dept-tasks', 'management-dashboard'),
        'edit' if can_perform(ctx, 'tender-list', 'edit') or can_perform(ctx, 'dept-tasks', 'edit') else 'create',
        tender.department_id,
    )
    if not ctx.user.org_wide_access and payload.departmentId not in ctx.accessible_department_ids:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f'Access Denied: Target department "{target_dept.name}" is outside your department scope.',
        )

    prev_dept_id = tender.department_id
    prev_dept = db.query(DepartmentModel).filter(DepartmentModel.id == prev_dept_id).first()
    tender.department_id = target_dept.id
    if payload.assignedOfficer and payload.assignedOfficer.strip():
        tender.assigned_officer = payload.assignedOfficer.strip()
    now_str = _now_label()
    tender.last_updated = now_str

    db.add(TenderActivityModel(
        event_id=f'act-asg-{int(datetime.now(timezone.utc).timestamp() * 1000)}',
        tender_id=tender.id,
        timestamp=now_str,
        actor=ctx.user.name,
        action='Tender Assigned to Department',
        detail=f'Transferred from {prev_dept.name if prev_dept else prev_dept_id} to {target_dept.name} (Officer: {tender.assigned_officer}). {payload.note.strip()}',
    ))
    record_security_or_workflow_audit(
        db,
        ctx,
        action=f'Assigned Tender {tender.reference_no} to {target_dept.name}',
        tender_ref=tender.reference_no,
        department_id=target_dept.id,
        previous_status=prev_dept.name if prev_dept else prev_dept_id,
        new_status=target_dept.name,
        category='workflow',
    )
    db.commit()
    return {
        'tenderId': tender.id,
        'referenceNo': tender.reference_no,
        'departmentId': tender.department_id,
        'departmentName': target_dept.name,
        'assignedOfficer': tender.assigned_officer,
    }


@router.get('/api/v1/workflow/audit-logs')
def list_workflow_audit_logs(
    department_id: str = 'ALL',
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    _require_any_perm(
        db,
        ctx,
        ('report-audit', 'admin-audit', 'management-dashboard', 'department-dashboard'),
        'view',
        None if department_id == 'ALL' else department_id,
    )
    q = db.query(AuditLogModel)
    if not ctx.user.org_wide_access:
        q = q.filter(AuditLogModel.department_id.in_(list(ctx.accessible_department_ids)))
    if department_id != 'ALL':
        q = q.filter(AuditLogModel.department_id == department_id)
    rows = q.order_by(AuditLogModel.created_at.desc()).limit(250).all()
    return {'items': [serialize_audit_log(r) for r in rows], 'total': len(rows)}


@router.post('/api/v1/workflow/audit-logs/export')
def record_report_export_event(
    payload: AuditExportPayload,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    record_security_or_workflow_audit(
        db,
        ctx,
        action=f'Exported {payload.reportName}',
        tender_ref=payload.tenderRef,
        department_id=payload.departmentId,
        previous_status='Previewed',
        new_status='Exported',
        category='workflow',
    )
    db.commit()
    return {'ok': True}


# ============================================================================
# DATABASE-BACKED REPORTS ENDPOINT (JSON PREVIEW + CSV EXPORT)
# ============================================================================

@router.get('/api/v1/reports/{report_type}')
def generate_report(
    report_type: str,
    department_id: str = 'ALL',
    tender_id: str = 'ALL',
    status_filter: str = 'ALL',
    format: str = 'json',
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
):
    menu_map = {
        'compliance': ('report-compliance', 'Tender Compliance Report'),
        'bidder': ('report-bidder', 'Bidder Evaluation Report'),
        'department': ('report-department', 'Department Progress Report'),
        'review-history': ('review-history', 'Review History Report'),
        'audit': ('report-audit', 'Audit Activity Report'),
    }
    if report_type not in menu_map:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f'Unknown report type "{report_type}".')

    menu_id, report_title = menu_map[report_type]
    needed_action = 'export' if format == 'csv' else 'view'
    dept_check = None if department_id == 'ALL' else department_id
    require_permission(db, ctx, menu_id, needed_action, dept_check)

    if department_id != 'ALL' and not ctx.user.org_wide_access and department_id not in ctx.accessible_department_ids:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail='Access Denied: Department outside authorized scope.')

    all_depts = {d.id: d for d in db.query(DepartmentModel).all()}
    tenders_q = db.query(TenderModel)
    if not ctx.user.org_wide_access:
        tenders_q = tenders_q.filter(TenderModel.department_id.in_(list(ctx.accessible_department_ids)))
    if department_id != 'ALL':
        tenders_q = tenders_q.filter(TenderModel.department_id == department_id)
    if tender_id != 'ALL':
        tenders_q = tenders_q.filter(TenderModel.id == tender_id)
    tenders = tenders_q.all()
    tender_map = {t.id: t for t in tenders}
    tender_ids = list(tender_map.keys())

    headers: list[str] = []
    rows: list[list[str]] = []

    if report_type == 'compliance':
        headers = ['Tender Ref', 'Department', 'Last Updated', 'Findings (Crit/Total)', 'Human Review Progress', 'Analysis Status']
        all_f = db.query(ComplianceFindingModel).filter(ComplianceFindingModel.tender_id.in_(tender_ids)).all() if tender_ids else []
        for t in tenders:
            if status_filter == 'Completed' and t.analysis_status not in ('Completed', 'Approved'):
                continue
            if status_filter == 'Pending' and t.analysis_status in ('Completed', 'Approved'):
                continue
            tf = [f for f in all_f if f.tender_id == t.id]
            crit = sum(1 for f in tf if f.severity == 'Critical' and f.reviewer_status not in ('Rejected', 'Closed'))
            closed = sum(1 for f in tf if f.reviewer_status in ('Accepted', 'Rejected', 'Closed'))
            dname = all_depts[t.department_id].name if t.department_id in all_depts else t.department_id
            rows.append([
                t.reference_no,
                dname,
                t.last_updated,
                f'{crit} Critical / {len(tf)} Total',
                f'{closed}/{len(tf)} closed' if tf else 'Awaiting Scan',
                t.analysis_status,
            ])

    elif report_type == 'bidder':
        headers = ['Tender Ref', 'Bidder Name', 'Readiness %', 'Missing Evidence', 'Deviations', 'Envelope-I Status']
        bidders = db.query(BidderSubmissionModel).filter(BidderSubmissionModel.tender_id.in_(tender_ids)).all() if tender_ids else []
        for b in bidders:
            if status_filter == 'Completed' and b.evaluation_status != 'Approved':
                continue
            if status_filter == 'Pending' and b.evaluation_status == 'Approved':
                continue
            tref = tender_map[b.tender_id].reference_no if b.tender_id in tender_map else b.tender_id
            rows.append([
                tref,
                b.bidder_name,
                f'{b.overall_compliance_pct}%',
                f'{len(b.missing_documents_json or [])} missing',
                f'{len(b.technical_deviations_json or [])} deviation(s)',
                b.evaluation_status,
            ])

    elif report_type == 'department':
        headers = ['Department', 'Total Tenders', 'Completed Analysis', 'Bidder Eval %', 'Pending Reviews', 'Critical Findings', 'Overdue Tasks', 'Overall Completion %']
        dash = compute_database_dashboard_summary(db, ctx, department_id)
        for dp in dash['departmentProgress']:
            rows.append([
                dp['name'],
                str(dp['totalTenders']),
                f'{dp["completedAnalyses"]} ({dp["analysisProgressPct"]}%)',
                f'{dp["bidderEvaluationPct"]}%',
                str(dp['pendingReviews']),
                str(dp['criticalFindings']),
                str(dp['overdueTasks']),
                f'{dp["overallCompletionPct"]}%',
            ])

    elif report_type == 'review-history':
        headers = ['Finding ID', 'Tender Ref', 'Category', 'Severity', 'Assigned Reviewer', 'Reviewer Status', 'Remarks']
        all_f = db.query(ComplianceFindingModel).filter(ComplianceFindingModel.tender_id.in_(tender_ids)).all() if tender_ids else []
        for f in all_f:
            tref = tender_map[f.tender_id].reference_no if f.tender_id in tender_map else f.tender_id
            rows.append([
                f.id,
                tref,
                f.category,
                f.severity,
                f.assigned_reviewer,
                f.reviewer_status,
                f.reviewer_remarks or '-',
            ])

    else:  # audit
        headers = ['Timestamp', 'User', 'Role', 'Action', 'Tender Ref', 'Department', 'Status Transition']
        aud_q = db.query(AuditLogModel)
        if not ctx.user.org_wide_access:
            aud_q = aud_q.filter(AuditLogModel.department_id.in_(list(ctx.accessible_department_ids)))
        if department_id != 'ALL':
            aud_q = aud_q.filter(AuditLogModel.department_id == department_id)
        if tender_id != 'ALL' and tender_id in tender_map:
            aud_q = aud_q.filter(AuditLogModel.tender_ref == tender_map[tender_id].reference_no)
        for a in aud_q.order_by(AuditLogModel.created_at.desc()).limit(250).all():
            rows.append([
                a.timestamp,
                a.user_name,
                a.role_label,
                a.action,
                a.tender_ref,
                a.department_name,
                f'{a.previous_status} -> {a.new_status}',
            ])

    if format == 'csv':
        buf = StringIO()
        writer = csv.writer(buf)
        writer.writerow([report_title, f'Generated By: {ctx.user.name}', f'Timestamp: {_now_label()}'])
        writer.writerow([])
        writer.writerow(headers)
        writer.writerows(rows)

        record_security_or_workflow_audit(
            db,
            ctx,
            action=f'Exported {report_title} (CSV)',
            tender_ref=tender_id if tender_id != 'ALL' else 'SCOPED-EXPORT',
            department_id=department_id if department_id != 'ALL' else next(iter(ctx.accessible_department_ids), 'dept-proc'),
            previous_status='Report Ready',
            new_status='CSV Downloaded',
            category='workflow',
        )
        db.commit()

        fname = f'GEL_{report_type}_report.csv'
        return Response(
            content=buf.getvalue(),
            media_type='text/csv; charset=utf-8',
            headers={'Content-Disposition': f'attachment; filename="{fname}"'},
        )

    return {
        'reportType': report_type,
        'reportTitle': report_title,
        'calculationBasis': 'database_workflow_states',
        'generatedAt': _now_label(),
        'headers': headers,
        'rows': rows,
        'rowCount': len(rows),
    }
