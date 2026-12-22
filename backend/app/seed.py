from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.models import DocumentChunkModel, KnowledgeDocumentModel, RoleModel, UserModel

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
        name='Rajeshwar Mehta',
        title='Super Administrator — Procurement Governance',
        email='superadmin@gujarat-energy.com',
        initials='RM',
        employee_code='GEL-1002',
        department_ids_json=[],
        role_ids_json=['role-super-admin'],
        status='active',
        org_wide_access=True,
        password_hash=hash_password('Admin@147852'),
    )
    db.add(super_user)
    db.commit()
