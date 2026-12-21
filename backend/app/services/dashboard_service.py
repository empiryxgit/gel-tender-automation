from datetime import datetime, timezone
from typing import Any

from sqlalchemy.orm import Session

from app.core.security import UserContext
from app.models import (
    AuditLogModel,
    BidderSubmissionModel,
    ComplianceFindingModel,
    DepartmentModel,
    DepartmentTaskModel,
    TenderModel,
)


def _today_iso() -> str:
    return datetime.now(timezone.utc).strftime('%Y-%m-%d')


def is_task_overdue(task: DepartmentTaskModel, today_iso: str | None = None) -> bool:
    """Strictly checks database task status & calendar due_date; no AI estimates."""
    if task.status == 'Completed':
        return False
    if task.status == 'Escalated':
        return True
    ref_today = today_iso or _today_iso()
    due = (task.due_date or '').strip()[:10]
    if len(due) == 10 and due < ref_today:
        return True
    return False


def serialize_task(task: DepartmentTaskModel, today_iso: str | None = None) -> dict[str, Any]:
    return {
        'id': task.id,
        'taskRef': task.task_ref,
        'tenderId': task.tender_id,
        'departmentId': task.department_id,
        'title': task.title,
        'assignee': task.assignee,
        'assignedDate': task.assigned_date,
        'dueDate': task.due_date,
        'status': task.status,
        'priority': task.priority,
        'isOverdue': is_task_overdue(task, today_iso),
        'remarks': task.remarks_json or [],
        'history': task.history_json or [],
    }


def serialize_audit_log(entry: AuditLogModel) -> dict[str, Any]:
    return {
        'id': entry.id,
        'user': entry.user_name,
        'roleLabel': entry.role_label,
        'action': entry.action,
        'tenderRef': entry.tender_ref,
        'departmentId': entry.department_id,
        'departmentName': entry.department_name,
        'timestamp': entry.timestamp,
        'previousStatus': entry.previous_status,
        'newStatus': entry.new_status,
        'category': entry.category,
    }


def compute_database_dashboard_summary(
    db: Session,
    ctx: UserContext,
    department_id: str = 'ALL',
    today_override: str | None = None,
) -> dict[str, Any]:
    """
    Computes organization & department compliance KPIs directly from database workflow tables
    (tenders, compliance_findings, bidder_submissions, department_tasks, audit_logs).
    Zero AI-generated estimates are used.
    """
    today = today_override or _today_iso()
    all_depts = db.query(DepartmentModel).order_by(DepartmentModel.code.asc()).all()
    if ctx.user.org_wide_access:
        scoped_depts = all_depts
    else:
        scoped_depts = [d for d in all_depts if d.id in ctx.accessible_department_ids]

    if department_id != 'ALL':
        target_depts = [d for d in scoped_depts if d.id == department_id]
    else:
        target_depts = scoped_depts

    target_dept_ids = {d.id for d in target_depts}

    tenders = (
        db.query(TenderModel)
        .filter(TenderModel.department_id.in_(list(target_dept_ids)))
        .all()
        if target_dept_ids
        else []
    )
    tender_ids = {t.id for t in tenders}

    findings = (
        db.query(ComplianceFindingModel)
        .filter(ComplianceFindingModel.tender_id.in_(list(tender_ids)))
        .all()
        if tender_ids
        else []
    )
    bidders = (
        db.query(BidderSubmissionModel)
        .filter(BidderSubmissionModel.tender_id.in_(list(tender_ids)))
        .all()
        if tender_ids
        else []
    )
    tasks = (
        db.query(DepartmentTaskModel)
        .filter(DepartmentTaskModel.department_id.in_(list(target_dept_ids)))
        .order_by(DepartmentTaskModel.created_at.desc())
        .all()
        if target_dept_ids
        else []
    )

    dept_progress: list[dict[str, Any]] = []
    for d in target_depts:
        d_tenders = [t for t in tenders if t.department_id == d.id]
        d_tids = {t.id for t in d_tenders}
        d_findings = [f for f in findings if f.tender_id in d_tids]
        d_bidders = [b for b in bidders if b.tender_id in d_tids]
        d_tasks = [tk for tk in tasks if tk.department_id == d.id]

        t_count = len(d_tenders)
        completed_analyses = sum(
            1 for t in d_tenders if t.analysis_status in ('Completed', 'Review In Progress', 'Approved')
        )
        in_prog_analyses = sum(
            1 for t in d_tenders if t.analysis_status in ('Analyzing', 'Review In Progress')
        )
        analysis_pct = round((completed_analyses / t_count) * 100) if t_count > 0 else 0

        b_total = len(d_bidders)
        b_approved = sum(1 for b in d_bidders if b.evaluation_status == 'Approved')
        b_evaluated_or_review = sum(
            1 for b in d_bidders if b.evaluation_status in ('Approved', 'Under Human Review')
        )
        bidder_pct = (
            round(((b_approved * 1.0 + (b_evaluated_or_review - b_approved) * 0.6) / b_total) * 100)
            if b_total > 0
            else 0
        )

        f_pending = sum(
            1
            for f in d_findings
            if f.reviewer_status in ('Pending Review', 'Further Review', 'Clarification Requested')
        )
        f_closed = sum(
            1 for f in d_findings if f.reviewer_status in ('Accepted', 'Rejected', 'Closed')
        )
        review_pct = round((f_closed / len(d_findings)) * 100) if d_findings else analysis_pct

        f_critical = sum(
            1 for f in d_findings if f.severity == 'Critical' and f.reviewer_status not in ('Rejected', 'Closed')
        )

        t_overdue = sum(1 for tk in d_tasks if is_task_overdue(tk, today))
        t_open = sum(1 for tk in d_tasks if tk.status != 'Completed')
        t_done = sum(1 for tk in d_tasks if tk.status == 'Completed')
        task_pct = round((t_done / len(d_tasks)) * 100) if d_tasks else 100 if t_count == 0 else 50

        overall_pct = (
            round(analysis_pct * 0.35 + bidder_pct * 0.25 + review_pct * 0.25 + task_pct * 0.15)
            if t_count > 0
            else 0
        )
        last_act = max((t.last_updated for t in d_tenders), default='No activity yet')

        dept_progress.append({
            'departmentId': d.id,
            'code': d.code,
            'name': d.name,
            'headName': d.head_name,
            'active': d.active,
            'totalTenders': t_count,
            'completedAnalyses': completed_analyses,
            'analysisInProgress': in_prog_analyses,
            'analysisProgressPct': analysis_pct,
            'totalBidders': b_total,
            'approvedBidders': b_approved,
            'bidderEvaluationPct': min(100, bidder_pct),
            'pendingReviews': f_pending,
            'criticalFindings': f_critical,
            'overdueTasks': t_overdue,
            'openTasks': t_open,
            'completedTasks': t_done,
            'overallCompletionPct': min(100, overall_pct),
            'lastActivity': last_act,
        })

    # Organization / Scoped Headline Totals (strictly calculated from DB rows)
    total_tenders = len(tenders)
    active_tenders = sum(1 for t in tenders if t.analysis_status != 'Approved')
    analysis_completed_cnt = sum(
        1 for t in tenders if t.analysis_status in ('Completed', 'Review In Progress', 'Approved')
    )
    analysis_in_prog_cnt = sum(
        1 for t in tenders if t.analysis_status in ('Not Started', 'Analyzing', 'Review In Progress')
    )
    analysis_completion_pct = round((analysis_completed_cnt / total_tenders) * 100) if total_tenders else 0

    bidders_total = len(bidders)
    bidders_approved = sum(1 for b in bidders if b.evaluation_status == 'Approved')
    bidder_eval_pct = round((bidders_approved / bidders_total) * 100) if bidders_total else 0
    pending_bidder_eval = sum(1 for b in bidders if b.evaluation_status != 'Approved')

    pending_reviews_total = sum(dp['pendingReviews'] for dp in dept_progress)
    critical_findings_total = sum(dp['criticalFindings'] for dp in dept_progress)
    overdue_tasks_total = sum(dp['overdueTasks'] for dp in dept_progress)

    # Officer Workload strictly aggregated from Tenders + Tasks + Findings
    officer_map: dict[str, dict[str, Any]] = {}

    def _ensure_off(name: str, dept_id: str) -> dict[str, Any]:
        if name not in officer_map:
            d_obj = next((x for x in all_depts if x.id == dept_id), None)
            officer_map[name] = {
                'officer': name,
                'departmentName': d_obj.name if d_obj else dept_id,
                'tenders': 0,
                'openTasks': 0,
                'pendingReviews': 0,
            }
        return officer_map[name]

    for t in tenders:
        _ensure_off(t.assigned_officer, t.department_id)['tenders'] += 1
    for tk in tasks:
        if tk.status != 'Completed':
            _ensure_off(tk.assignee, tk.department_id)['openTasks'] += 1
    tender_dept_map = {t.id: t.department_id for t in tenders}
    for f in findings:
        if f.reviewer_status in ('Pending Review', 'Further Review', 'Clarification Requested'):
            _ensure_off(f.assigned_reviewer, tender_dept_map.get(f.tender_id, 'dept-proc'))['pendingReviews'] += 1

    return {
        'calculationBasis': 'database_workflow_states',
        'asOfDate': today,
        'kpis': {
            'totalDepartments': len(scoped_depts),
            'activeDepartments': sum(1 for d in scoped_depts if d.active),
            'totalTenders': total_tenders,
            'activeTenders': active_tenders,
            'analysisCompleted': analysis_completed_cnt,
            'analysisInProgress': analysis_in_prog_cnt,
            'analysisCompletionPct': analysis_completion_pct,
            'bidderEvaluationsCompleted': bidders_approved,
            'totalBidders': bidders_total,
            'bidderEvaluationCompletionPct': bidder_eval_pct,
            'pendingBidderEvaluations': pending_bidder_eval,
            'pendingReviews': pending_reviews_total,
            'criticalFindings': critical_findings_total,
            'overdueTasks': overdue_tasks_total,
            'openTasks': sum(dp['openTasks'] for dp in dept_progress),
        },
        'departmentProgress': dept_progress,
        'officerWorkload': list(officer_map.values()),
        'tasks': [serialize_task(tk, today) for tk in tasks],
    }
