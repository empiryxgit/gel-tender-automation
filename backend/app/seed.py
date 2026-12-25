from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.models import (
    AuditLogModel,
    DepartmentModel,
    DepartmentTaskModel,
    DocumentChunkModel,
    DocumentExtractionModel,
    KnowledgeActivityModel,
    KnowledgeApprovalModel,
    KnowledgeDocumentModel,
    KnowledgeVersionModel,
    RoleModel,
    TenderActivityModel,
    TenderDocumentModel,
    TenderDocumentVersionModel,
    TenderModel,
    UserModel,
)

LEGACY_DUMMY_USER_IDS = {
    'usr-senior',
    'usr-dept-civil',
    'usr-po-civil',
    'usr-po-it',
    'usr-rev',
    'usr-aud',
}
LEGACY_DUMMY_ROLE_IDS = {
    'role-senior-officer',
    'role-dept-head',
    'role-procurement-officer',
    'role-reviewer',
    'role-auditor',
}
LEGACY_DUMMY_DEPT_IDS = {
    'dept-civil',
    'dept-elec',
    'dept-fin',
    'dept-it',
    'dept-proc',
}

ALL_MENU_PERMISSIONS = [
    {'menuId': 'management-dashboard', 'actions': ['view', 'create', 'export']},
    {'menuId': 'dept-overview', 'actions': ['view', 'export']},
    {'menuId': 'dept-members', 'actions': ['view', 'edit']},
    {'menuId': 'dept-tasks', 'actions': ['view', 'create', 'edit', 'delete']},
    {'menuId': 'kb-library', 'actions': ['view', 'create', 'edit', 'delete', 'approve', 'export']},
    {'menuId': 'tender-list', 'actions': ['view', 'create', 'edit', 'delete', 'export']},
    {'menuId': 'analysis-overview', 'actions': ['view', 'create', 'export']},
    {'menuId': 'analysis-findings', 'actions': ['view', 'edit', 'approve', 'export']},
    {'menuId': 'analysis-rules', 'actions': ['view', 'export']},
    {'menuId': 'analysis-history', 'actions': ['view', 'export']},
    {'menuId': 'bidder-list', 'actions': ['view', 'create', 'delete', 'export']},
    {'menuId': 'bidder-submissions', 'actions': ['view', 'create', 'edit', 'delete']},
    {'menuId': 'bidder-evaluation-matrix', 'actions': ['view', 'edit', 'approve', 'export']},
    {'menuId': 'bidder-comparison', 'actions': ['view', 'export']},
    {'menuId': 'review-pending', 'actions': ['view', 'edit', 'approve', 'export']},
    {'menuId': 'review-approval', 'actions': ['view', 'edit', 'approve', 'export']},
    {'menuId': 'review-history', 'actions': ['view', 'export']},
    {'menuId': 'report-compliance', 'actions': ['view', 'export']},
    {'menuId': 'report-bidder', 'actions': ['view', 'export']},
    {'menuId': 'report-department', 'actions': ['view', 'export']},
    {'menuId': 'report-audit', 'actions': ['view', 'export']},
    {'menuId': 'ai-chat', 'actions': ['view', 'create', 'export']},
    {'menuId': 'ai-history', 'actions': ['view', 'delete', 'export']},
    {'menuId': 'admin-departments', 'actions': ['view', 'create', 'edit', 'delete']},
    {'menuId': 'admin-users', 'actions': ['view', 'create', 'edit', 'delete']},
    {'menuId': 'admin-roles', 'actions': ['view', 'create', 'edit', 'delete']},
    {'menuId': 'admin-permissions', 'actions': ['view', 'edit']},
    {'menuId': 'admin-access-mapping', 'actions': ['view', 'edit']},
    {'menuId': 'admin-audit', 'actions': ['view', 'export']},
]


def seed_database(db: Session) -> None:
    """
    Seeds strictly the Super Administrator role and user account with zero dummy
    departments, policies, tenders, bidders, findings, or tasks.
    Ensures superadmin@gujarat-energy.com and its password hash exist even when
    upgrading a pre-existing database.
    """
    if db.query(UserModel).count() > 0:
        existing_super = db.query(UserModel).filter(UserModel.id == 'usr-super').first()
        if existing_super:
            changed = False
            if existing_super.name == 'Rajeshwar Mehta':
                existing_super.name = 'Kunal Badhwar'
                existing_super.initials = 'KB'
                changed = True
            if existing_super.email in ('r.mehta@gujarat-energy.com', ''):
                conflict = (
                    db.query(UserModel)
                    .filter(UserModel.email.ilike('superadmin@gujarat-energy.com'), UserModel.id != 'usr-super')
                    .first()
                )
                if not conflict:
                    existing_super.email = 'superadmin@gujarat-energy.com'
                    changed = True
            if not existing_super.password_hash:
                existing_super.password_hash = hash_password('Admin@147852')
                changed = True
            if changed:
                db.commit()
        # Self-heal any KB chunks whose parent KB doc was already Approved/Active before chunk status sync
        stale_chunks = (
            db.query(DocumentChunkModel, KnowledgeDocumentModel)
            .join(
                KnowledgeDocumentModel,
                (DocumentChunkModel.owner_type == 'kb_doc')
                & (DocumentChunkModel.owner_doc_id == KnowledgeDocumentModel.id)
                & (DocumentChunkModel.version == KnowledgeDocumentModel.version),
            )
            .filter(DocumentChunkModel.approval_status != KnowledgeDocumentModel.approval_status)
            .all()
        )
        if stale_chunks:
            for ch, kdoc in stale_chunks:
                ch.approval_status = kdoc.approval_status
                ch.applicability_status = (kdoc.applicability_json or {}).get('applicabilityStatus', 'Applicable')
                ch.effective_date = kdoc.effective_date
                ch.expiry_date = kdoc.expiry_date
            db.commit()

        # Self-heal legacy "Azure DI " headings and "Rajeshwar Mehta" author strings in existing records
        cleaned_legacy = False
        for ch in db.query(DocumentChunkModel).filter(DocumentChunkModel.section_heading.ilike('Azure DI%')).all():
            ch.section_heading = ch.section_heading.replace('Azure DI ', '', 1)
            cleaned_legacy = True
        for ext in db.query(DocumentExtractionModel).all():
            ext_changed = False
            next_pages = []
            for p in ext.pages_json or []:
                h = str(p.get('heading', ''))
                if h.startswith('Azure DI '):
                    p = {**p, 'heading': h.replace('Azure DI ', '', 1)}
                    ext_changed = True
                next_pages.append(p)
            next_tables = []
            for t in ext.tables_json or []:
                tl = str(t.get('title', ''))
                if tl.startswith('Azure DI '):
                    t = {**t, 'title': tl.replace('Azure DI ', '', 1)}
                    ext_changed = True
                next_tables.append(t)
            if ext_changed:
                ext.pages_json = next_pages
                ext.tables_json = next_tables
                cleaned_legacy = True
        for kdoc in db.query(KnowledgeDocumentModel).all():
            if kdoc.uploaded_by == 'Rajeshwar Mehta':
                kdoc.uploaded_by = 'Kunal Badhwar'
                cleaned_legacy = True
            if kdoc.owner == 'Rajeshwar Mehta':
                kdoc.owner = 'Kunal Badhwar'
                cleaned_legacy = True
            sp = kdoc.sample_pages_json or []
            if any(str(p.get('heading', '')).startswith('Azure DI ') for p in sp):
                kdoc.sample_pages_json = [
                    {**p, 'heading': str(p.get('heading', '')).replace('Azure DI ', '', 1)} for p in sp
                ]
                cleaned_legacy = True
        for kv in db.query(KnowledgeVersionModel).filter(KnowledgeVersionModel.uploaded_by == 'Rajeshwar Mehta').all():
            kv.uploaded_by = 'Kunal Badhwar'
            cleaned_legacy = True
        for ka in db.query(KnowledgeApprovalModel).all():
            if ka.submitted_by == 'Rajeshwar Mehta':
                ka.submitted_by = 'Kunal Badhwar'
                cleaned_legacy = True
            if ka.reviewer == 'Rajeshwar Mehta':
                ka.reviewer = 'Kunal Badhwar'
                cleaned_legacy = True
        for kact in db.query(KnowledgeActivityModel).filter(KnowledgeActivityModel.actor == 'Rajeshwar Mehta').all():
            kact.actor = 'Kunal Badhwar'
            cleaned_legacy = True
        for tnd in db.query(TenderModel).filter(TenderModel.assigned_officer == 'Rajeshwar Mehta').all():
            tnd.assigned_officer = 'Kunal Badhwar'
            cleaned_legacy = True
        for tdoc in db.query(TenderDocumentModel).filter(TenderDocumentModel.uploaded_by == 'Rajeshwar Mehta').all():
            tdoc.uploaded_by = 'Kunal Badhwar'
            cleaned_legacy = True
        for tdv in db.query(TenderDocumentVersionModel).filter(TenderDocumentVersionModel.uploaded_by == 'Rajeshwar Mehta').all():
            tdv.uploaded_by = 'Kunal Badhwar'
            cleaned_legacy = True
        for tact in db.query(TenderActivityModel).filter(TenderActivityModel.actor == 'Rajeshwar Mehta').all():
            tact.actor = 'Kunal Badhwar'
            cleaned_legacy = True
        for aud in db.query(AuditLogModel).filter(AuditLogModel.user_name == 'Rajeshwar Mehta').all():
            aud.user_name = 'Kunal Badhwar'
            cleaned_legacy = True
        if cleaned_legacy:
            db.commit()

        # On PostgreSQL (production), purge any legacy dummy RBAC rows that old browser caches re-synced
        if db.bind is not None and db.bind.dialect.name == 'postgresql':
            removed_any = False
            if db.query(UserModel).filter(UserModel.id.in_(LEGACY_DUMMY_USER_IDS)).delete(synchronize_session=False):
                removed_any = True
            if db.query(RoleModel).filter(RoleModel.id.in_(LEGACY_DUMMY_ROLE_IDS)).delete(synchronize_session=False):
                removed_any = True
            for dept in db.query(DepartmentModel).filter(DepartmentModel.id.in_(LEGACY_DUMMY_DEPT_IDS)).all():
                has_tender = db.query(TenderModel.id).filter(TenderModel.department_id == dept.id).first() is not None
                has_task = db.query(DepartmentTaskModel.id).filter(DepartmentTaskModel.department_id == dept.id).first() is not None
                if not has_tender and not has_task:
                    db.delete(dept)
                    removed_any = True
            if removed_any:
                db.commit()
        return

    super_role = RoleModel(
        id='role-super-admin',
        name='Super Administrator',
        description='Full organization-wide access including Administration, Policy Library configuration, Role & Permission Management, and User Access Preview.',
        is_system_default=True,
        permissions_json=[p for p in ALL_MENU_PERMISSIONS if p['menuId'] != 'department-dashboard'],
    )
    db.add(super_role)

    super_user = UserModel(
        id='usr-super',
        name='Kunal Badhwar',
        title='Super Administrator — Procurement Governance',
        email='superadmin@gujarat-energy.com',
        initials='KB',
        employee_code='GEL-1002',
        department_ids_json=[],
        role_ids_json=['role-super-admin'],
        status='active',
        org_wide_access=True,
        password_hash=hash_password('Admin@147852'),
    )
    db.add(super_user)
    db.commit()
