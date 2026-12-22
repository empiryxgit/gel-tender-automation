from sqlalchemy.orm import Session

from app.models import RoleModel, UserModel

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
    """
    if db.query(UserModel).count() > 0:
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
        email='r.mehta@gujarat-energy.com',
        initials='RM',
        employee_code='GEL-1002',
        department_ids_json=[],
        role_ids_json=['role-super-admin'],
        status='active',
        org_wide_access=True,
    )
    db.add(super_user)
    db.commit()
