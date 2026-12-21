from sqlalchemy.orm import Session

from app.models import (
    AnalysisRunModel,
    AuditLogModel,
    BidderCriterionModel,
    BidderDocumentModel,
    BidderSubmissionModel,
    ComplianceFindingModel,
    DepartmentModel,
    DepartmentTaskModel,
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


def seed_test_fixtures(db: Session) -> None:
    if db.query(DepartmentModel).count() > 0:
        return

    departments = [
        DepartmentModel(id='dept-proc', code='PROC', name='Procurement', head_name='Manish Thakkar', head_id='usr-dept-elec', active=True),
        DepartmentModel(id='dept-mech', code='MECH', name='Mechanical', head_name='Prakash Pandya', head_id='usr-dept-mech', active=True),
        DepartmentModel(id='dept-elec', code='ELEC', name='Electrical', head_name='Devendra Solanki', head_id='usr-dept-elec', active=True),
        DepartmentModel(id='dept-proj', code='PROJ', name='Projects', head_name='Sandeep Patel', head_id='usr-dept-proj', active=True),
        DepartmentModel(id='dept-fin', code='FIN', name='Finance', head_name='Ashok Chavda', head_id='usr-dept-fin', active=True),
    ]
    db.add_all(departments)

    roles = [
        RoleModel(
            id='role-super-admin',
            name='Super Administrator',
            description='Full organization-wide access including Administration, Role & Permission Management, and User Access Preview.',
            is_system_default=True,
            permissions_json=ALL_MENU_PERMISSIONS,
        ),
        RoleModel(
            id='role-senior-officer',
            name='Senior Officer / Superior',
            description='Management dashboard and cross-department monitoring across assigned supervised departments.',
            is_system_default=True,
            permissions_json=[
                {'menuId': 'management-dashboard', 'actions': ['view', 'create', 'export']},
                {'menuId': 'department-dashboard', 'actions': ['view', 'export']},
                {'menuId': 'dept-overview', 'actions': ['view', 'export']},
                {'menuId': 'dept-members', 'actions': ['view']},
                {'menuId': 'dept-tasks', 'actions': ['view', 'create', 'edit']},
                {'menuId': 'tender-list', 'actions': ['view', 'export']},
                {'menuId': 'analysis-overview', 'actions': ['view', 'export']},
                {'menuId': 'analysis-findings', 'actions': ['view', 'approve', 'export']},
                {'menuId': 'analysis-rules', 'actions': ['view']},
                {'menuId': 'analysis-history', 'actions': ['view']},
                {'menuId': 'bidder-list', 'actions': ['view', 'export']},
                {'menuId': 'bidder-evaluation-matrix', 'actions': ['view', 'approve', 'export']},
                {'menuId': 'bidder-comparison', 'actions': ['view', 'export']},
                {'menuId': 'review-pending', 'actions': ['view', 'approve']},
                {'menuId': 'review-approval', 'actions': ['view', 'approve', 'export']},
                {'menuId': 'review-history', 'actions': ['view', 'export']},
                {'menuId': 'kb-library', 'actions': ['view', 'export']},
                {'menuId': 'ai-chat', 'actions': ['view', 'create']},
                {'menuId': 'ai-history', 'actions': ['view']},
                {'menuId': 'report-compliance', 'actions': ['view', 'export']},
                {'menuId': 'report-bidder', 'actions': ['view', 'export']},
                {'menuId': 'report-department', 'actions': ['view', 'export']},
                {'menuId': 'report-audit', 'actions': ['view', 'export']},
            ],
        ),
        RoleModel(
            id='role-dept-head',
            name='Department Head',
            description='Department dashboard, assigned department tenders, team task assignments, and departmental reporting.',
            is_system_default=True,
            permissions_json=[
                {'menuId': 'department-dashboard', 'actions': ['view', 'export']},
                {'menuId': 'dept-overview', 'actions': ['view', 'export']},
                {'menuId': 'dept-members', 'actions': ['view', 'edit']},
                {'menuId': 'dept-tasks', 'actions': ['view', 'create', 'edit', 'delete']},
                {'menuId': 'tender-list', 'actions': ['view', 'create', 'edit', 'export']},
                {'menuId': 'analysis-overview', 'actions': ['view', 'create', 'export']},
                {'menuId': 'analysis-findings', 'actions': ['view', 'edit', 'export']},
                {'menuId': 'analysis-rules', 'actions': ['view']},
                {'menuId': 'analysis-history', 'actions': ['view']},
                {'menuId': 'bidder-list', 'actions': ['view', 'export']},
                {'menuId': 'bidder-submissions', 'actions': ['view']},
                {'menuId': 'bidder-evaluation-matrix', 'actions': ['view', 'edit', 'export']},
                {'menuId': 'bidder-comparison', 'actions': ['view', 'export']},
                {'menuId': 'review-pending', 'actions': ['view', 'edit']},
                {'menuId': 'review-history', 'actions': ['view']},
                {'menuId': 'kb-library', 'actions': ['view', 'create', 'edit', 'export']},
                {'menuId': 'ai-chat', 'actions': ['view', 'create']},
                {'menuId': 'ai-history', 'actions': ['view']},
                {'menuId': 'report-compliance', 'actions': ['view', 'export']},
                {'menuId': 'report-bidder', 'actions': ['view', 'export']},
                {'menuId': 'report-department', 'actions': ['view', 'export']},
            ],
        ),
        RoleModel(
            id='role-procurement-officer',
            name='Procurement Officer / Evaluator',
            description='Assigned department tenders, document uploads, analysis, and bidder evaluation.',
            is_system_default=True,
            permissions_json=[
                {'menuId': 'department-dashboard', 'actions': ['view']},
                {'menuId': 'dept-overview', 'actions': ['view']},
                {'menuId': 'dept-tasks', 'actions': ['view', 'edit']},
                {'menuId': 'tender-list', 'actions': ['view', 'create', 'edit', 'export']},
                {'menuId': 'analysis-overview', 'actions': ['view', 'create', 'export']},
                {'menuId': 'analysis-findings', 'actions': ['view', 'edit']},
                {'menuId': 'analysis-rules', 'actions': ['view']},
                {'menuId': 'analysis-history', 'actions': ['view']},
                {'menuId': 'bidder-list', 'actions': ['view', 'create', 'export']},
                {'menuId': 'bidder-submissions', 'actions': ['view', 'create', 'edit']},
                {'menuId': 'bidder-evaluation-matrix', 'actions': ['view', 'edit', 'export']},
                {'menuId': 'bidder-comparison', 'actions': ['view', 'export']},
                {'menuId': 'kb-library', 'actions': ['view', 'create', 'edit']},
                {'menuId': 'ai-chat', 'actions': ['view', 'create']},
                {'menuId': 'ai-history', 'actions': ['view']},
                {'menuId': 'report-compliance', 'actions': ['view', 'export']},
                {'menuId': 'report-bidder', 'actions': ['view', 'export']},
            ],
        ),
        RoleModel(
            id='role-reviewer',
            name='Reviewer / Approver',
            description='Assigned review tasks, finding verification, KB approval, and compliance reporting.',
            is_system_default=True,
            permissions_json=[
                {'menuId': 'department-dashboard', 'actions': ['view']},
                {'menuId': 'tender-list', 'actions': ['view']},
                {'menuId': 'analysis-overview', 'actions': ['view']},
                {'menuId': 'analysis-findings', 'actions': ['view', 'edit', 'approve', 'export']},
                {'menuId': 'analysis-rules', 'actions': ['view']},
                {'menuId': 'analysis-history', 'actions': ['view']},
                {'menuId': 'bidder-list', 'actions': ['view']},
                {'menuId': 'bidder-evaluation-matrix', 'actions': ['view', 'edit', 'approve', 'export']},
                {'menuId': 'review-pending', 'actions': ['view', 'edit', 'approve', 'export']},
                {'menuId': 'review-approval', 'actions': ['view', 'edit', 'approve', 'export']},
                {'menuId': 'review-history', 'actions': ['view', 'export']},
                {'menuId': 'kb-library', 'actions': ['view', 'edit', 'approve', 'export']},
                {'menuId': 'ai-chat', 'actions': ['view', 'create']},
                {'menuId': 'report-compliance', 'actions': ['view', 'export']},
            ],
        ),
        RoleModel(
            id='role-auditor',
            name='Auditor / Read-only User',
            description='Strict view-only access to authorized department compliance records and audit trails.',
            is_system_default=True,
            permissions_json=[
                {'menuId': 'department-dashboard', 'actions': ['view']},
                {'menuId': 'tender-list', 'actions': ['view']},
                {'menuId': 'analysis-overview', 'actions': ['view']},
                {'menuId': 'analysis-findings', 'actions': ['view']},
                {'menuId': 'analysis-rules', 'actions': ['view']},
                {'menuId': 'analysis-history', 'actions': ['view']},
                {'menuId': 'bidder-list', 'actions': ['view']},
                {'menuId': 'bidder-evaluation-matrix', 'actions': ['view']},
                {'menuId': 'bidder-comparison', 'actions': ['view']},
                {'menuId': 'review-pending', 'actions': ['view']},
                {'menuId': 'review-history', 'actions': ['view']},
                {'menuId': 'kb-library', 'actions': ['view']},
                {'menuId': 'report-compliance', 'actions': ['view', 'export']},
                {'menuId': 'report-bidder', 'actions': ['view']},
                {'menuId': 'report-department', 'actions': ['view']},
                {'menuId': 'report-audit', 'actions': ['view', 'export']},
            ],
        ),
    ]
    db.add_all(roles)

    users = [
        UserModel(
            id='usr-super', name='Rajeshwar Mehta', title='Super Administrator — Procurement Governance',
            email='r.mehta@gujarat-energy.com', initials='RM', employee_code='GEL-1002',
            department_ids_json=['dept-elec', 'dept-mech', 'dept-proj', 'dept-proc', 'dept-fin'],
            role_ids_json=['role-super-admin'], status='active', org_wide_access=True,
        ),
        UserModel(
            id='usr-senior', name='Dr. Kavita Deshmukh', title='Senior Officer – Organization Oversight',
            email='k.deshmukh@gujarat-energy.com', initials='KD', employee_code='GEL-1018',
            department_ids_json=['dept-elec', 'dept-mech', 'dept-proj', 'dept-proc'],
            role_ids_json=['role-senior-officer'], status='active', org_wide_access=False,
        ),
        UserModel(
            id='usr-dept-elec', name='Devendra Solanki', title='Department Head – C&I Metering & Electrical',
            email='d.solanki@gujarat-energy.com', initials='DS', employee_code='GEL-1108',
            department_ids_json=['dept-elec', 'dept-proc'],
            role_ids_json=['role-dept-head'], status='active', org_wide_access=False,
        ),
        UserModel(
            id='usr-po-elec', name='Pooja Nair', title='Procurement Officer – C&I Meters (e-Tender 373449)',
            email='p.nair@gujarat-energy.com', initials='PN', employee_code='GEL-1345',
            department_ids_json=['dept-elec', 'dept-proc'],
            role_ids_json=['role-procurement-officer'], status='active', org_wide_access=False,
        ),
        UserModel(
            id='usr-po-mech', name='Rituja Kulkarni', title='Procurement Officer – Mechanical (RPD RC 369047)',
            email='r.kulkarni@gujarat-energy.com', initials='RK', employee_code='GEL-1389',
            department_ids_json=['dept-mech'],
            role_ids_json=['role-procurement-officer'], status='active', org_wide_access=False,
        ),
        UserModel(
            id='usr-rev-proj', name='Ananya Joshi', title='Reviewer – Technical & Commercial Compliance',
            email='a.joshi@gujarat-energy.com', initials='AJ', employee_code='GEL-1204',
            department_ids_json=['dept-proj', 'dept-proc', 'dept-mech'],
            role_ids_json=['role-reviewer'], status='active', org_wide_access=False,
        ),
        UserModel(
            id='usr-aud-fin', name='Vikramaditya Rao', title='Auditor – Finance & GoG Compliance',
            email='v.rao@gujarat-energy.com', initials='VR', employee_code='GEL-1091',
            department_ids_json=['dept-fin', 'dept-proc', 'dept-mech'],
            role_ids_json=['role-auditor'], status='active', org_wide_access=False,
        ),
    ]
    db.add_all(users)

    # Seed Real Tenders (373449 & 369047)
    t373 = TenderModel(
        id='tnd-373449',
        reference_no='GEL/C&I-METER/373449',
        title='Supply of Various Sizes of Commercial & Industrial (C&I) Gas Meter with Integral Corrected Volume Across GEL Locations of Gujarat & Punjab',
        department_id='dept-proc',
        category='C&I Metering & Volume Correctors (e-Tender 373449)',
        estimated_value_cr=1.85,
        submission_deadline='2026-12-28',
        document_status='Complete',
        analysis_status='Review In Progress',
        assigned_officer='Pooja Nair',
        last_updated='2026-12-18 14:20',
        overdue_review=True,
        rule_references_json=['EN 1359 / MID 2014/32/EU', 'GoG FD GR 01/04/2026 (Approved Banks)', 'Legal Metrology (W&M) Act India'],
        comments_json=[
            {
                'id': 'c-373449-1',
                'author': 'Ananya Joshi',
                'role': 'Reviewer / Approver',
                'timestamp': '2026-12-18 11:45',
                'message': 'BQC Note 2(i) allows G2.5–G40 past supply whereas TS excludes G1.6 and SOR stops at G25.',
            }
        ],
    )
    t369 = TenderModel(
        id='tnd-369047',
        reference_no='GEL/RPD-METER/369047',
        title='Rate Contract for Supply of Various Sizes of RPD Meter & Associated Spares Along with Repair and Testing Services (Gujarat, MH, DNH, Punjab, Haryana, MP & Rajasthan)',
        department_id='dept-mech',
        category='Mechanical — RPD Metering Rate Contract (e-Tender 369047)',
        estimated_value_cr=14.6,
        submission_deadline='2027-01-09',
        document_status='Complete',
        analysis_status='Review In Progress',
        assigned_officer='Rituja Kulkarni',
        last_updated='2026-12-18 13:45',
        overdue_review=True,
        rule_references_json=['EN 12480 / MID 2014/32/EU', 'GoG FD GR 01/04/2026 (Approved Banks)', 'Legal Metrology (W&M) Act India'],
        comments_json=[
            {
                'id': 'c-369047-1',
                'author': 'Ananya Joshi',
                'role': 'Reviewer / Approver',
                'timestamp': '2026-12-18 13:45',
                'message': 'Retire legacy Section-ll-D-STC (GGL-2025 header) so bidders rely strictly on Section V - R1.',
            }
        ],
    )
    db.add_all([t373, t369])
    db.flush()

    t373_docs = [
        ('doc-373449-itb', 'Section I-ITB-Meters with corrected volume.pdf', 'PDF', '402 KB', 412115, 14, 'e-Tender 373449 ITB — Zero Deviation & Gandhinagar Infocity submission rules'),
        ('doc-373449-bqc', 'Section ll-A-BQC-Meters with corrected volume.pdf', 'PDF', '983 KB', 1006981, 14, 'GEL/TS/I&M/SUPPLY/METER WITH CORRECTED VOL/BQC (Annexures 1A, 1B, 3, 4, 5)'),
        ('doc-373449-ts', 'Section ll-B-TS-Meters with corrected volume.pdf', 'PDF', '977 KB', 1000630, 15, 'Technical Specifications (G6–G25 excluding G1.6, EN 1359 / EN 17526, integral EVC)'),
        ('doc-373449-sor', 'Section III-SOR-Meters with corrected volume.pdf', 'PDF', '118 KB', 121236, 1, 'SOR items: G6 (2 EA), G10 (4 EA), G16 (6 EA), G25 (3 EA)'),
        ('doc-373449-stc', 'Section V-STC-Meters with corrected volume.pdf', 'PDF', '196 KB', 200253, 4, '10% CPBG (18-mo warranty + 3-mo claim), 15-wd QAP/GAD, 10-wk delivery, 30-day payment'),
        ('doc-373449-notif', 'Important Notification.pdf', 'PDF', '173 KB', 176996, 2, '3 MB n-Procure upload cap, Kotak A/C 08792560000040 & WebEx pre-bid notice'),
        ('doc-373449-banks', 'Approved List of Bank-2026.pdf', 'PDF', '1.4 MB', 1438271, 3, 'GoG Finance Dept GR 01/04/2026 (Nationalized + 43 Private/Co-op Banks)'),
    ]
    for did, name, fmt, sz, szb, pages, notes in t373_docs:
        db.add(TenderDocumentModel(
            id=did, tender_id='tnd-373449', name=name, format=fmt, size=sz, size_bytes=szb,
            uploaded_at='2026-12-11 10:00', uploaded_by='Pooja Nair', pages=pages, current_version='v1.0',
            processing_status='Processed', storage_mode='seeded_reference', extraction_mode='seeded_reference',
        ))
        db.add(TenderDocumentVersionModel(
            document_id=did, version='v1.0', uploaded_at='2026-12-11 10:00', uploaded_by='Pooja Nair',
            notes=notes, size=sz, processing_status='Processed', storage_mode='seeded_reference',
            extraction_mode='seeded_reference', page_count=pages,
        ))
        db.add(DocumentExtractionModel(
            owner_type='tender_doc', owner_doc_id=did, version='v1.0', file_name=name, file_format=fmt,
            status='Processed', storage_mode='seeded_reference', extraction_mode='seeded_reference',
            is_mock_extraction=True, ocr_required_detected=False, page_count=pages,
            table_count=1 if 'SOR' in name else 0,
            summary_text=f'Pre-indexed Phase 1 NIT package document ({pages}p): {notes}',
            pages_json=[
                {'pageNumber': 1, 'heading': f'{name} — Section Summary', 'content': notes, 'isScannedFallback': False},
                {'pageNumber': min(pages, 3), 'heading': 'Extracted Key Clauses (Seeded NIT Baseline)', 'content': f'Verified clauses from {name} indexed into GEL/C&I-METER/373449.', 'isScannedFallback': False},
            ],
            tables_json=(
                [{'tableIndex': 1, 'pageNumber': 1, 'title': 'e-Tender 373449 SOR Schedule', 'headers': ['SOR Item', 'Meter Size', 'Qty', 'UOM'], 'rows': [['10', 'G6 C&I Meter + EVC', '2', 'EA'], ['20', 'G10 C&I Meter + EVC', '4', 'EA'], ['30', 'G16 C&I Meter + EVC', '6', 'EA'], ['40', 'G25 C&I Meter + EVC', '3', 'EA']]}]
                if 'SOR' in name else []
            ),
        ))

    t369_docs = [
        ('doc-369047-itb', 'Section-I-Instructions To Bidders (ITB)-RPD Meters.pdf', 'PDF', '431 KB', 441033, 17, 'e-Tender 369047 ITB — INR 5,62,620 cumulative EMD across 11 optional SORs'),
        ('doc-369047-bqc', 'Section-ll-A-BQC-RPD Meters.pdf', 'PDF', '1001 KB', 1024869, 13, 'GEL/TS/I&M/SUPPLY/RPD METER/BQC (43/27/22 Nos., Note 9 excludes PoCs, Annx-4)'),
        ('doc-369047-stc-r1', 'Section V - STC - RPD Meters - R1.pdf', 'PDF', '221 KB', 226018, 5, 'Revised R1 STC: Part A (18-mo RC, 5% CBG+5% PBG) & Part B (5-yr Service, 10% CPBG)'),
        ('doc-369047-sor-all', 'Section-III-SOR1-to-SOR11-RPD METER (G16–G650).pdf', 'PDF', '2.4 MB', 2508000, 11, 'Consolidated SOR1..SOR11 schedules totaling INR 5,62,620 EMD'),
        ('doc-369047-techq', 'Technical Queries- RPD Meter-369047.pdf', 'PDF', '88 KB', 89553, 2, 'Extends lead time to 14 wks; Twin Version (G160/G400) & 241mm+spacer (G650) allowed'),
    ]
    for did, name, fmt, sz, szb, pages, notes in t369_docs:
        db.add(TenderDocumentModel(
            id=did, tender_id='tnd-369047', name=name, format=fmt, size=sz, size_bytes=szb,
            uploaded_at='2026-12-10 11:00', uploaded_by='Rituja Kulkarni', pages=pages, current_version='v1.0',
            processing_status='Processed', storage_mode='seeded_reference', extraction_mode='seeded_reference',
        ))
        db.add(TenderDocumentVersionModel(
            document_id=did, version='v1.0', uploaded_at='2026-12-10 11:00', uploaded_by='Rituja Kulkarni',
            notes=notes, size=sz, processing_status='Processed', storage_mode='seeded_reference',
            extraction_mode='seeded_reference', page_count=pages,
        ))
        db.add(DocumentExtractionModel(
            owner_type='tender_doc', owner_doc_id=did, version='v1.0', file_name=name, file_format=fmt,
            status='Processed', storage_mode='seeded_reference', extraction_mode='seeded_reference',
            is_mock_extraction=True, ocr_required_detected=False, page_count=pages,
            table_count=1 if 'SOR' in name else 0,
            summary_text=f'Pre-indexed Phase 1 NIT package document ({pages}p): {notes}',
            pages_json=[
                {'pageNumber': 1, 'heading': f'{name} — Section Summary', 'content': notes, 'isScannedFallback': False},
            ],
            tables_json=(
                [{'tableIndex': 1, 'pageNumber': 1, 'title': 'e-Tender 369047 Optional SOR EMD Breakdown', 'headers': ['SOR', 'Meter Size', 'EMD (INR)'], 'rows': [['SOR-1', 'G16-171MM', '1,41,700'], ['SOR-2', 'G25-171MM', '1,41,700'], ['SOR-10', 'G650-260MM', '43,570'], ['SOR-11', 'G650-450MM', '25,850']]}]
                if 'SOR' in name else []
            ),
        ))

    db.add_all([
        TenderActivityModel(event_id='a-373-1', tender_id='tnd-373449', timestamp='2026-12-18 14:20', actor='Ananya Joshi', action='Reviewed Finding', detail='Accepted FND-373449-01 (BQC size range vs TS/SOR scope)'),
        TenderActivityModel(event_id='a-373-2', tender_id='tnd-373449', timestamp='2026-12-11 10:30', actor='Pooja Nair', action='Tender Registered', detail='Imported e-Tender 373449 NIT package'),
        TenderActivityModel(event_id='a-369-1', tender_id='tnd-369047', timestamp='2026-12-18 13:45', actor='Rituja Kulkarni', action='Uploaded Bidder Submissions', detail='Added RMG Messtechnik India & Astra CGD packages'),
        TenderActivityModel(event_id='a-369-2', tender_id='tnd-369047', timestamp='2026-12-10 11:25', actor='Rituja Kulkarni', action='Tender Registered', detail='Imported e-Tender 369047 RPD Rate Contract NIT package'),
    ])

    # Seed Knowledge Base documents (aligned with the 8 NIT-derived records)
    kb_seed = [
        (
            'kb-1', 'GoG Finance Dept. Approved List of Banks for BG / EMD (FY 2026–27)', 'Government Circular',
            'Finance Department, Government of Gujarat', 'State / Gujarat Public Undertakings (GEL)', 'Finance',
            'FD/MSM/e-file/4/2025/2712/D.M.O.', '2026-04-01', '2027-03-31', 'v2026.1', 'Approved',
            'Ashok Chavda', 'Pooja Nair', '2026-12-11 10:25', 'Approved List of Bank-2026.pdf', 'PDF',
            ['C&I Metering & Volume Correctors', 'Mechanical — RPD Metering Rate Contract', 'All GEL Goods & Works Tenders'],
            ['Bank Guarantee', 'EMD', 'CPBG', 'CBG', 'PBG', 'Approved Bank', 'HDFC', 'ICICI', 'SBI', 'Kotak Mahindra'],
            'Official Government of Gujarat Finance Department GR dated 01/04/2026 authorizing Nationalized Banks (permanent) and 43 specified Private/Co-operative/Foreign Banks (valid up to 31/03/2027).',
            {'applicableEntity': 'All GEL Tenders Requiring EMD, CBG, PBG or CPBG (373449 & 369047)', 'procurementMethod': 'Open / Limited e-Tenders & Rate Contracts', 'applicableConditions': 'Private/Co-op BGs valid only if listed in GR 01/04/2026 through 31/03/2027.', 'exemptionsOrExclusions': 'MSE EMD exemptions strictly per policy.', 'relatedRules': ['GEL-GTC-STC-R1-2026'], 'supersededRules': ['FD-GR-2025-BANKS'], 'applicabilityStatus': 'Applicable'},
            [{'pageNumber': 1, 'heading': 'GR. No. FD/MSM/e-file/4/2025/2712/D.M.O. (Dated 01/04/2026)', 'content': 'All Public Sector / Nationalized Banks permanently acceptable; 43 Private/Co-op Banks valid up to 31/03/2027.'}],
        ),
        (
            'kb-2', 'BQC & Technical Standard — C&I Gas Meters with Corrected Volume (373449)', 'Procurement Rule',
            'GEL Technical Services (I&M)', 'Gujarat & Punjab CGD Operating Areas', 'Procurement',
            'GEL/TS/I&M/SUPPLY/METER WITH CORRECTED VOL/BQC', '2026-11-01', '2027-10-31', 'v1.0', 'Approved',
            'Devendra Solanki', 'Pooja Nair', '2026-12-11 10:08', 'Section ll-A-BQC-Meters with corrected volume.pdf', 'PDF',
            ['C&I Metering & Volume Correctors'],
            ['BQC', 'EN 1359', 'EN 17526', 'MID Module B', 'MID Module D', 'W&M', 'Annexure-1A', 'Annexure-3', 'Annexure-5'],
            'OEM/ASP qualification, 7-year past supply counts (>=1 order of 4 / 2 of 3 / 3 of 2 Nos.), MID 2014/32/EU Module B+D, Legal Metrology W&M approval, and 5-year spares.',
            {'applicableEntity': 'e-Tender 373449 & C&I Diaphragm / Thermal Mass Meter Procurements', 'procurementMethod': 'Two-Bid e-Tendering (n-Procure)', 'applicableConditions': 'Applies to G6, G10, G16 & G25 C&I Gas Meters with integral EVC.', 'exemptionsOrExclusions': 'RPD meters >= G16 covered under RPD BQC.', 'relatedRules': ['GEL-GTC-STC-R1-2026'], 'supersededRules': [], 'applicabilityStatus': 'Applicable'},
            [{'pageNumber': 1, 'heading': 'Clause 1–4 — OEM/ASP, Past Supply, MID B+D & W&M', 'content': 'Valid MID 2014/32/EU Module B & D certificates and Indian Legal Metrology W&M approval (or Annexure-3 proof) required.'}],
        ),
        (
            'kb-3', 'BQC & SOW Standard — RPD Meters, Spares & NABL Repair Services (369047)', 'Procurement Rule',
            'GEL Technical Services (I&M — Mechanical)', 'Gujarat, MH, DNH, Punjab, Haryana, MP & Rajasthan GAs', 'Mechanical',
            'GEL/TS/I&M/SUPPLY/RPD METER/BQC', '2026-10-15', '2028-04-15', 'v1.0', 'Approved',
            'Prakash Pandya', 'Rituja Kulkarni', '2026-12-10 11:10', 'Section-ll-A-BQC-RPD Meters.pdf', 'PDF',
            ['Mechanical — RPD Metering Rate Contract'],
            ['RPD', 'EN 12480', 'MID Module B', 'Note 9', 'PoC Exclusion', 'NABL', 'MPE'],
            'RPD Meter (G16–G650) qualification (>=43 / >=27 / >=22 Nos.), strict Note 9 Trial/PoC exclusion, EN 12480 + MID B/D, and NABL prover calibration SOW.',
            {'applicableEntity': 'e-Tender 369047 (11 Optional SORs: SOR-1 to SOR-11)', 'procurementMethod': 'Rate Contract + eReverse Auction (Annexure RA)', 'applicableConditions': 'Trial Orders / PoCs excluded under Note 9; requires Annexure-4 Excel mapping.', 'exemptionsOrExclusions': 'Diaphragm & Thermal Mass meters <= G25.', 'relatedRules': ['GEL-GTC-STC-R1-2026'], 'supersededRules': [], 'applicabilityStatus': 'Applicable'},
            [{'pageNumber': 1, 'heading': 'BQC Cl.2 & Note 9 — Qualifying Quantities', 'content': '1 order >=43 Nos., 2 >=27 Nos., or 3 >=22 Nos. Commercial supplies only; Trial/PoC orders excluded.'}],
        ),
        (
            'kb-4', 'GEL General Terms (GTC) & Special Terms (STC R1) — Goods & Rate Contracts', 'Internal Policy',
            'Gujarat Energy Limited — Corporate Contracts & Materials', 'Corporate / Infocity Gandhinagar', 'All Departments',
            'GEL-GTC-STC-R1-2026', '2026-10-01', '2027-09-30', 'v2.0', 'Approved',
            'Manish Thakkar', 'Devendra Solanki', '2026-12-14 15:25', 'Section V - STC - RPD Meters - R1.pdf', 'PDF',
            ['C&I Metering & Volume Correctors', 'Mechanical — RPD Metering Rate Contract'],
            ['GTC', 'STC R1', 'CBG', 'PBG', 'CPBG', 'QAP', 'GAD', 'TPIA'],
            'Governs Goods & Rate Contracts: C&I 10% CPBG (18-mo + 3-mo claim, 15-wd QAP/GAD) and RPD R1 Part A (5% CBG+5% PBG) & Part B (10% CPBG, 5-yr repair).',
            {'applicableEntity': 'Gujarat Energy Limited Goods & RC Tenders', 'procurementMethod': 'Supply & 18-Month Rate Contracts', 'applicableConditions': 'Section V - R1 supersedes legacy Section II-D 2025 draft.', 'exemptionsOrExclusions': 'Legacy 7-day QAP drafts excluded.', 'relatedRules': ['FD/MSM/e-file/4/2025/2712/D.M.O.'], 'supersededRules': ['GGL-Tech. Services-2025-9-143241'], 'applicabilityStatus': 'Applicable'},
            [{'pageNumber': 1, 'heading': 'Section V R1 — CBG/PBG/CPBG & Delivery Terms', 'content': 'Defines 18-mo RC Part A security (5% CBG + 5% PBG) and Part B spares/repair (10% CPBG).'}],
        ),
        (
            'kb-5', 'GEL Standard Bid Forms, Declarations & Zero-Deviation Formats (F-1 to F-4 & Annx A–C)', 'Standard Tender Template',
            'GEL Corporate Procurement & Materials', 'Corporate / n-Procure Portal', 'All Departments',
            'GEL-FORMS-F1-F4-2026', '2026-11-01', '2027-10-31', 'v1.0', 'Approved',
            'Kunalsinh Chauhan', 'Pooja Nair', '2026-12-11 10:20', 'Section VI-Forms and Formats-Meters with corrected volume.pdf', 'PDF',
            ['C&I Metering & Volume Correctors', 'Mechanical — RPD Metering Rate Contract'],
            ['Form F-1', 'Form F-2', 'Form F-3', 'Form F-4', 'Zero Deviation', 'Annexure-A'],
            'Section VI statutory forms: F-1 Bidder Info, F-2 Unconditional Acceptance & Zero Deviation, F-3 Litigation Disclosure, F-4 Conflict of Interest, Annexure-A/B/C.',
            {'applicableEntity': 'All Bidders in e-Tender 373449 & 369047', 'procurementMethod': 'Online e-Tendering Envelope-I Submissions', 'applicableConditions': 'F-1 to F-4 must be digitally signed.', 'exemptionsOrExclusions': 'None.', 'relatedRules': ['GEL-GTC-STC-R1-2026'], 'supersededRules': [], 'applicabilityStatus': 'Applicable'},
            [{'pageNumber': 1, 'heading': 'Forms F-1..F-4 & Bank Guarantee Proformas', 'content': 'Standard legal declarations and BG proformas anchored to Gandhinagar HQ.'}],
        ),
        (
            'kb-6', 'n-Procure E-Tendering Upload (3 MB Limit), EMD-BG & WebEx Pre-Bid Checklist', 'Approved Checklist',
            'GEL Materials & E-Procurement Desk', 'Gujarat Energy Portal (n-Procure)', 'Procurement',
            'GEL-NPROCURE-CHK-2026', '2026-12-01', '2027-11-30', 'v1.0', 'Approved',
            'Pooja Nair', 'Pooja Nair', '2026-12-11 10:26', 'Important Notification.pdf', 'PDF',
            ['C&I Metering & Volume Correctors', 'Mechanical — RPD Metering Rate Contract'],
            ['n-Procure', '3 MB', 'Kotak Mahindra', 'WebEx', '2515 357 1076'],
            'Operational checklist: 3 MB max single PDF on n-Procure, hard-copy EMD-BG delivery at Gandhinagar Infocity, Kotak A/C RTGS, WebEx Pre-Bid.',
            {'applicableEntity': 'All Evaluators & Bidders Using GEL n-Procure Portal', 'procurementMethod': 'Online Two-Envelope e-Tendering', 'applicableConditions': 'Files > 3 MB must be split into numbered parts.', 'exemptionsOrExclusions': 'None.', 'relatedRules': ['FD/MSM/e-file/4/2025/2712/D.M.O.'], 'supersededRules': [], 'applicabilityStatus': 'Applicable'},
            [{'pageNumber': 1, 'heading': 'Portal 3 MB Cap & Infocity Desk', 'content': 'Max single file upload size on n-Procure is 3 MB; physical BG delivered to Office 4 & 5, IT Tower-2.'}],
        ),
        (
            'kb-7', 'Technical & Commercial Query Amendments — RPD 369047 & W&M / Zero-Deviation Standard', 'Amendment / Notification',
            'GEL Technical Services & Materials (I&M)', 'Corporate / Multi-State GAs', 'Mechanical',
            'GEL-TQ-CQ-369047-2026', '2026-12-16', '2028-06-30', 'v1.2', 'Under Review',
            'Prakash Pandya', 'Rituja Kulkarni', '2026-12-16 14:10', 'Technical Queries- RPD Meter-369047.pdf', 'PDF',
            ['Mechanical — RPD Metering Rate Contract', 'C&I Metering & Volume Correctors'],
            ['Technical Queries', 'Commercial Queries', '14 weeks', 'Twin Version', 'spacer', 'Annexure RA'],
            '14-week RPD lead time, India TPI scope, Twin Version (G160/G400), 241mm+spacer (G650), eReverse Auction Annexure RA, and W&M Annexure-3 alignment.',
            {'applicableEntity': 'e-Tender 369047 & C&I BQC Cl.4 Alignment', 'procurementMethod': 'Pre-Bid Clarifications & eReverse Auction', 'applicableConditions': 'Awaiting Reviewer approval before overriding baseline 12-week wording.', 'exemptionsOrExclusions': 'Does not override Note 9 PoC exclusion.', 'relatedRules': ['GEL/TS/I&M/SUPPLY/RPD METER/BQC'], 'supersededRules': [], 'applicabilityStatus': 'Applicability Requires Review'},
            [{'pageNumber': 1, 'heading': 'Technical Queries (GEL-Tech. Services-2026-12-201780)', 'content': 'Delivery extended 12->14 weeks; India TPI; Twin Version & 241mm+spacer allowed.'}],
        ),
        (
            'kb-8', 'Superseded Draft STC — RPD Meters (Legacy GGL-2025-9-143241)', 'Standard Tender Template',
            'GEL Technical Services (Legacy GGL Series)', 'Historical Archive Only', 'Mechanical',
            'GGL-Tech. Services-2025-9-143241', '2025-09-01', '2026-10-01', 'v0.9', 'Retired',
            'Prakash Pandya', 'Rituja Kulkarni', '2026-12-14 15:20', 'Section-ll-D-STC-RPD Meters.pdf', 'PDF',
            ['Mechanical — RPD Metering Rate Contract'],
            ['legacy', 'GGL', 'superseded', 'Section II-D', 'retired'],
            'Retired September 2025 STC draft superseded by Section V - STC - RPD Meters - R1.pdf.',
            {'applicableEntity': 'Retired Draft Only', 'procurementMethod': 'Archived Reference', 'applicableConditions': 'Triggers FND-369047-01 if cited over Section V R1.', 'exemptionsOrExclusions': 'Excluded from active RAG matching.', 'relatedRules': ['GEL-GTC-STC-R1-2026'], 'supersededRules': [], 'applicabilityStatus': 'Not Applicable'},
            [{'pageNumber': 1, 'heading': 'RETIRED DRAFT', 'content': 'Superseded by Section V - STC - RPD Meters - R1.pdf.'}],
        ),
    ]

    for (
        kid, name, dtype, auth, juris, dept, ref, eff, exp, ver, app_status, owner, uploader, upd, fname, ffmt,
        cats, kws, summary, app_obj, pages
    ) in kb_seed:
        db.add(KnowledgeDocumentModel(
            id=kid, name=name, doc_type=dtype, issuing_authority=auth, jurisdiction=juris,
            department=dept, rule_reference=ref, effective_date=eff, expiry_date=exp, version=ver,
            approval_status=app_status, processing_status='Processed', owner=owner, uploaded_by=uploader,
            last_updated=upd, file_name=fname, file_format=ffmt, procurement_categories_json=cats,
            keywords_json=kws, summary=summary, applicability_json=app_obj, sample_pages_json=pages,
            storage_mode='seeded_reference', extraction_mode='seeded_reference',
        ))
        db.add(KnowledgeVersionModel(
            kb_doc_id=kid, version=ver, date=eff, uploaded_by=uploader,
            notes=f'Seeded NIT baseline ({fname})', approval_status=app_status, effective_date=eff,
            sample_content=pages[0]['content'], processing_status='Processed', extraction_mode='seeded_reference',
        ))
        db.add(KnowledgeApprovalModel(
            entry_id=f'ap-{kid}', kb_doc_id=kid, submitted_by=uploader, reviewer='Ananya Joshi',
            submission_date=eff, review_date='Pending' if app_status == 'Under Review' else eff,
            decision=app_status, comments=summary, status=app_status,
        ))
        db.add(KnowledgeActivityModel(
            event_id=f'ka-{kid}', kb_doc_id=kid, timestamp=upd, actor=uploader,
            action=f'Status: {app_status}', detail=f'Seeded {fname} ({ver}) into Knowledge Library',
        ))
        db.add(DocumentExtractionModel(
            owner_type='kb_doc', owner_doc_id=kid, version=ver, file_name=fname, file_format=ffmt,
            status='Processed', storage_mode='seeded_reference', extraction_mode='seeded_reference',
            is_mock_extraction=True, ocr_required_detected=False, page_count=len(pages), table_count=0,
            summary_text=summary, pages_json=pages, tables_json=[],
        ))

    # Seed Phase 4 Compliance Findings & Analysis Run History matching Phase 1 baseline
    db.flush()
    seed_findings = [
        ComplianceFindingModel(
            id='FND-373449-01', tender_id='tnd-373449', run_id='run-373449-2',
            document_id='doc-373449-bqc', document_ref='Section ll-A-BQC-Meters with corrected volume.pdf',
            category='Clause Consistency', severity='Critical', status='Issue', page_number=3,
            clause_number='BQC Note 2(i) vs TS / SOR-1',
            description='BQC Note 2(i) accepts past supply experience for "any size between G2.5 to G40", whereas Section II-B TS excludes G1.6 and Section III SOR procures only G6, G10, G16 & G25.',
            explanation='Range discrepancy across BQC eligibility vs TS/SOR procured meter sizes creates bid evaluation ambiguity if a vendor submits G4 or G40 track records.',
            supporting_evidence='Section II-A BQC Cl.2 Note 2(i) (p.3): "Supply of any size between G2.5 to G40 with corrected volume" vs Section III SOR: G6 (2 EA), G10 (4 EA), G16 (6 EA), G25 (3 EA).',
            applicable_rule_ref='GEL/TS/I&M/SUPPLY/METER WITH CORRECTED VOL/BQC', applicable_kb_id='kb-2',
            suggested_correction='Confirm via Pre-Bid Clarification whether G4/G40 experience remains qualifying for G6–G25 SOR items or strictly restrict BQC Note 2(i) to G6–G25.',
            confidence_score=97, reviewer_status='Accepted', assigned_reviewer='Ananya Joshi',
            reviewer_remarks='Confirmed valid harmonization check ahead of bid evaluation.',
            is_ai_generated=True, analysis_source='seeded_baseline',
            comments_json=[{'id': 'fc-373449-1', 'author': 'Ananya Joshi', 'role': 'Reviewer / Approver', 'timestamp': '2026-12-18 14:15', 'text': 'Accepted. Clarify G4/G40 eligibility interpretation with I&M Engineering.'}],
        ),
        ComplianceFindingModel(
            id='FND-373449-02', tender_id='tnd-373449', run_id='run-373449-2',
            document_id='doc-373449-bqc', document_ref='Section ll-A-BQC-Meters with corrected volume.pdf',
            category='Procurement Rule Compliance', severity='Critical', status='Issue', page_number=5,
            clause_number='BQC Cl.4 vs ITB Cl.10.1',
            description='BQC Cl.4 allows Legal Metrology (W&M) application receipt (Annexure-3) at bid stage with approval due post-award, creating ambiguity against ITB Cl.10.1 Zero Deviation rule.',
            explanation='Zero-deviation rules require strict adherence unless explicitly exempted; conditional W&M undertakings should be cross-referenced to prevent bidder disqualification disputes.',
            supporting_evidence='BQC Cl.4 (p.5): "If W&M model approval is under process, submit Annexure-3 application proof." ITB Cl.10.1 (p.6): "No technical or commercial deviation shall be accepted."',
            applicable_rule_ref='GEL-FORMS-F1-F4-2026', applicable_kb_id='kb-5',
            suggested_correction='Explicitly carve out BQC Cl.4 Annexure-3 conditional W&M undertaking in ITB Cl.10.1 as an acceptable non-deviation submission.',
            confidence_score=95, reviewer_status='Pending Review', assigned_reviewer='Ananya Joshi',
            reviewer_remarks='', is_ai_generated=True, analysis_source='seeded_baseline', comments_json=[],
        ),
        ComplianceFindingModel(
            id='FND-373449-03', tender_id='tnd-373449', run_id='run-373449-2',
            document_id='doc-373449-notif', document_ref='Important Notification.pdf',
            category='Document Completeness', severity='Major', status='Review', page_number=1,
            clause_number='n-Procure Upload & Kotak A/C Notice',
            description='n-Procure enforces a strict 3 MB single-file upload limit while Annexure-5 BQC Excel mapping must accompany multi-page EN 1359/MID test reports.',
            explanation='Bidders submitting bundled high-resolution test reports may hit the portal 3 MB ceiling unless instructed how to split files.',
            supporting_evidence='Important Notification.pdf (p.1–2): "Maximum single PDF upload size on n-Procure is 3 MB; physical EMD-BG / DD to be submitted at Gandhinagar Info city Office No. 4 & 5."',
            applicable_rule_ref='GEL-NPROCURE-CHK-2026', applicable_kb_id='kb-6',
            suggested_correction='Publish split-file upload checklist alongside Annexure-5 Excel workbook so bidders do not fail portal upload or omit MID D dossiers.',
            confidence_score=94, reviewer_status='Clarification Requested', assigned_reviewer='Ananya Joshi',
            reviewer_remarks='Requested Buyer to confirm split-PDF naming convention.',
            is_ai_generated=True, analysis_source='seeded_baseline', comments_json=[],
        ),
        ComplianceFindingModel(
            id='FND-373449-04', tender_id='tnd-373449', run_id='run-373449-2',
            document_id='doc-373449-stc', document_ref='Section V-STC-Meters with corrected volume.pdf',
            category='Formatting & Structure', severity='Minor', status='Review', page_number=2,
            clause_number='STC Cl.5 vs Approved Bank GR',
            description='STC Cl.5 mandates 10% CPBG valid for 18 months warranty + 3 months claim period without explicitly referencing the revised GoG FD Approved Bank List effective 01/04/2026.',
            explanation='Cross-referencing the current Finance Department GR ensures bidders do not issue CPBG from unapproved private/cooperative banks.',
            supporting_evidence='STC Cl.5 (p.2) defines 10% CPBG tenure; Approved List of Bank-2026.pdf permits Nationalized + 43 Private/Co-op Banks only up to 31/03/2027.',
            applicable_rule_ref='FD/MSM/e-file/4/2025/2712/D.M.O.', applicable_kb_id='kb-1',
            suggested_correction='Cross-reference GR No. FD/MSM/e-file/4/2025/2712/D.M.O. (01/04/2026) directly inside STC Cl.5 Bank Guarantee clause.',
            confidence_score=91, reviewer_status='Pending Review', assigned_reviewer='Pooja Nair',
            reviewer_remarks='', is_ai_generated=True, analysis_source='seeded_baseline', comments_json=[],
        ),
        ComplianceFindingModel(
            id='FND-369047-01', tender_id='tnd-369047', run_id='run-369047-2',
            document_id='doc-369047-stc-r1', document_ref='Section V - STC - RPD Meters - R1.pdf',
            category='Clause Consistency', severity='Critical', status='Issue', page_number=1,
            clause_number='Sec II-D (2025) vs Sec V STC R1',
            description='Tender package retains legacy Section II-D 2025 draft references (GGL-Tech. Services-2025-9-143241 & 7-day QAP) alongside revised "Section V - STC - R1".',
            explanation='Co-existence of a retired draft STC creates conflicting CBG/PBG/QAP terms.',
            supporting_evidence='Sec II-D header: "GGL-Tech. Services-2025-9-143241" vs Section V - R1 Part A (5% CBG + 5% PBG, 18-mo RC) & Part B (10% CPBG, 5-yr spares/service).',
            applicable_rule_ref='GEL-GTC-STC-R1-2026', applicable_kb_id='kb-4',
            suggested_correction='Archive Section-ll-D-STC-RPD Meters.pdf and confirm via Addendum that Section V - STC - RPD Meters - R1 solely governs the Rate Contract.',
            confidence_score=99, reviewer_status='Pending Review', assigned_reviewer='Ananya Joshi',
            reviewer_remarks='', is_ai_generated=True, analysis_source='seeded_baseline', comments_json=[],
        ),
        ComplianceFindingModel(
            id='FND-369047-02', tender_id='tnd-369047', run_id='run-369047-2',
            document_id='doc-369047-techq', document_ref='Technical Queries- RPD Meter-369047.pdf',
            category='Contradictory Dates & Amounts', severity='Critical', status='Issue', page_number=1,
            clause_number='TQ #1–#3 vs Sec V R1 & SOR 6–11',
            description='Technical Query reply extends delivery lead time from 12 to 14 weeks and permits Twin Version / 241mm+spacer for G160/G400/G650, diverging from baseline TS/STC text.',
            explanation='Clarification delivery lead time (14 weeks) contradicts baseline STC delivery wording (12 weeks) unless consolidated into a revised TS/STC addendum.',
            supporting_evidence='Technical Queries p.1–2: Delivery revised to 14 weeks; G160 (171mm) / G400 (241mm) Twin Version & G650 (260mm/450mm) 241mm body + spacer accepted.',
            applicable_rule_ref='GEL/TS/I&M/SUPPLY/RPD METER/BQC', applicable_kb_id='kb-3',
            suggested_correction='Merge all three Technical Query concessions (including 14-week delivery and India TPI) into Revised Technical Specification Rev-1.',
            confidence_score=96, reviewer_status='Further Review', assigned_reviewer='Ananya Joshi',
            reviewer_remarks='', is_ai_generated=True, analysis_source='seeded_baseline', comments_json=[],
        ),
        ComplianceFindingModel(
            id='FND-369047-03', tender_id='tnd-369047', run_id='run-369047-2',
            document_id='doc-369047-itb', document_ref='Section-I-Instructions To Bidders (ITB)-RPD Meters.pdf',
            category='Evaluation Methodology', severity='Major', status='Review', page_number=6,
            clause_number='ITB SOR-1 to SOR-11 EMD & Annexure RA',
            description='Total INR 5,62,620 EMD is split across 11 optional SORs (SOR-1: INR 1,41,700 to SOR-11: INR 25,850) with eReverse Auction (Annexure RA); per-SOR EMD matching needs evaluator verification.',
            explanation='Bidders participating in subsets of SOR-1 to SOR-11 require per-SOR itemized EMD validation prior to enabling eReverse Auction access.',
            supporting_evidence='ITB p.6: Total INR 5,62,620 EMD across SOR-1..11; itemized EMD calculation required if bidder quotes partial SORs.',
            applicable_rule_ref='GEL-GTC-STC-R1-2026', applicable_kb_id='kb-4',
            suggested_correction='Enforce per-SOR EMD reconciliation sheet during commercial scrutiny prior to enabling Annexure RA eReverse Auction access.',
            confidence_score=94, reviewer_status='Pending Review', assigned_reviewer='Rituja Kulkarni',
            reviewer_remarks='', is_ai_generated=True, analysis_source='seeded_baseline', comments_json=[],
        ),
        ComplianceFindingModel(
            id='FND-369047-04', tender_id='tnd-369047', run_id='run-369047-2',
            document_id='doc-369047-bqc', document_ref='Section-ll-A-BQC-RPD Meters.pdf',
            category='Eligibility Criteria', severity='Minor', status='Review', page_number=4,
            clause_number='BQC Note 9 & Annexure-4',
            description='BQC Note 9 strictly disqualifies Trial Orders / Proof-of-Concept supplies toward the 43 / 27 / 22 Nos. RPD meter track record requirement.',
            explanation='Evaluators must verify submitted commercial utility POs against Note 9 PoC exclusion.',
            supporting_evidence='Section-II-A BQC Cl.2 Note 9 (p.4): "Trial orders / PoCs shall not be considered for qualifying quantity." Annexure-4 Excel sheet is mandatory.',
            applicable_rule_ref='GEL/TS/I&M/SUPPLY/RPD METER/BQC', applicable_kb_id='kb-3',
            suggested_correction='Cross-verify bidder PO copies & completion certificates in Annexure-4 explicitly against commercial/utility supply status.',
            confidence_score=93, reviewer_status='Pending Review', assigned_reviewer='Ananya Joshi',
            reviewer_remarks='', is_ai_generated=True, analysis_source='seeded_baseline', comments_json=[],
        ),
    ]
    db.add_all(seed_findings)

    db.add_all([
        AnalysisRunModel(
            id='run-373449-2', tender_id='tnd-373449', version='Run v2.0 (Latest)', initiated_by='Pooja Nair',
            started_at='2026-12-18 14:15 IST', completed_at='2026-12-18 14:17 IST', status='Completed',
            analysis_mode='seeded_baseline', is_azure_ai_used=False, scope_type='full_tender',
            selected_sections_json=['All Sections & Categories'], findings_count=4, critical_count=2,
            pass_count=0, review_count=2, issue_count=2,
            summary='Cross-checked NIT ZIP PDFs (ITB, BQC, TS, SOR, GTC, STC, Forms, Important Notification, Approved Bank List 2026).',
            dimension_summary_json=[], findings_snapshot_json=[], is_latest=True,
        ),
        AnalysisRunModel(
            id='run-373449-1', tender_id='tnd-373449', version='Run v1.0 (Historical)', initiated_by='Devendra Solanki',
            started_at='2026-12-11 11:00 IST', completed_at='2026-12-11 11:02 IST', status='Superseded',
            analysis_mode='seeded_baseline', is_azure_ai_used=False, scope_type='full_tender',
            selected_sections_json=['All Sections & Categories'], findings_count=5, critical_count=2,
            pass_count=0, review_count=3, issue_count=2,
            summary='Initial NIT upload scan prior to pre-bid WebEx clarification logging.',
            dimension_summary_json=[], findings_snapshot_json=[], is_latest=False,
        ),
        AnalysisRunModel(
            id='run-369047-2', tender_id='tnd-369047', version='Run v2.0 (Latest)', initiated_by='Rituja Kulkarni',
            started_at='2026-12-18 13:30 IST', completed_at='2026-12-18 13:33 IST', status='Completed',
            analysis_mode='seeded_baseline', is_azure_ai_used=False, scope_type='full_tender',
            selected_sections_json=['All Sections & Categories'], findings_count=4, critical_count=2,
            pass_count=0, review_count=2, issue_count=2,
            summary='Scanned RPD NIT PDFs (SOR-1..11, R1 STC vs Legacy Section II-D, Commercial & Technical Query clarifications, Bank GR 2026).',
            dimension_summary_json=[], findings_snapshot_json=[], is_latest=True,
        ),
        AnalysisRunModel(
            id='run-369047-1', tender_id='tnd-369047', version='Run v1.0 (Historical)', initiated_by='Prakash Pandya',
            started_at='2026-12-10 12:15 IST', completed_at='2026-12-10 12:17 IST', status='Superseded',
            analysis_mode='seeded_baseline', is_azure_ai_used=False, scope_type='full_tender',
            selected_sections_json=['All Sections & Categories'], findings_count=6, critical_count=3,
            pass_count=0, review_count=3, issue_count=3,
            summary='Baseline RPD Rate Contract scan prior to uploading Commercial & Technical Query clarifications.',
            dimension_summary_json=[], findings_snapshot_json=[], is_latest=False,
        ),
    ])

    # Seed Phase 5 Bidders (13-point matrix + segregated Envelope-I / Envelope-II docs)
    db.flush()

    def _mk_13_criteria(
        bid_id: str,
        doc_id: str,
        doc_name: str,
        *,
        turnover_val: str,
        turnover_status: str,
        exp_val: str,
        exp_status: str,
        cert_val: str,
        cert_status: str,
        emd_val: str,
        emd_status: str,
        dev_val: str,
        dev_status: str,
        jv_status: str = 'Not Applicable',
    ) -> list[BidderCriterionModel]:
        rows = [
            ('Company Registration', 'Valid Certificate of Incorporation / ROC / LLP Registration.', 'ITB Cl.2.1', f'ROC Certificate of Incorporation verified for {bid_id}.', 'CIN U31900GJ2012PTC069811', 2, 'Pass', 'Legal corporate registration matches DSC entity.', 96, 'Verified Pass'),
            ('Authorized Signatory', 'Board Resolution / POA authorizing DSC signatory & Form F-1.', 'Form F-1 & POA', 'Notarized Board Resolution + digitally signed Form F-1 enclosed.', 'Board Resolution + DSC Verified', 4, 'Pass', 'Authorized signatory authority confirmed.', 95, 'Verified Pass'),
            ('Financial Turnover', 'Minimum annual audited financial turnover per BQC.', 'BQC Financial', f'Audited Balance Sheet & CA Certificate showing annual turnover: {turnover_val}.', turnover_val, 8, turnover_status, f'Turnover check assessed against tender threshold: {turnover_status}.', 96, 'Verified Pass' if turnover_status == 'Pass' else 'Pending'),
            ('Similar Experience', 'Past commercial supply POs & customer completion certificates.', 'BQC Cl.2', f'Executed PO record submitted: {exp_val}.', exp_val, 11, exp_status, f'Similar experience mapped against BQC qualifying count: {exp_status}.', 94, 'Verified Pass' if exp_status == 'Pass' else 'Flagged for Committee'),
            ('Technical Qualifications', 'OEM (Annx-1A) / ASP (Annx-1B) manufacturing capability.', 'BQC Cl.1 (Annx-1A/1B)', 'OEM Manufacturing Plant & QAP ISO facilities submitted on Annexure-1A.', 'OEM (Annexure-1A)', 6, 'Pass', 'OEM status verified.', 93, 'Verified Pass'),
            ('Certifications', 'ISO 9001, EN 1359/12480, MID Module B+D & W&M / NABL approvals.', 'BQC Cl.3–4', f'Certification dossier: {cert_val}.', cert_val, 15, cert_status, f'Certification compliance status: {cert_status}.', 91, 'Clarification Sent' if cert_status == 'Clarification Required' else 'Pending'),
            ('GST & Statutory Documents', 'Valid GSTIN, PAN, and PF / ESIC registration copies.', 'ITB Statutory', 'Active Gujarat GSTIN 24AAACI4421H1Z9 & Company PAN verified.', 'GSTIN 24AAACI4421H1Z9', 17, 'Pass', 'Statutory tax & PAN copies verified.', 97, 'Verified Pass'),
            ('EMD / Bid Security', 'Approved Bank BG / DD per GoG FD GR 01/04/2026 or MSE exemption.', 'ITB EMD & GR 01/04/2026', f'Bid security record: {emd_val}.', emd_val, 19, emd_status, f'Bid security assessment: {emd_status}.', 94, 'Verified Pass' if emd_status == 'Pass' else 'Pending'),
            ('Declarations', 'Form F-2 Zero Deviation & Form F-3 Non-Blacklisting Declaration.', 'Section VI F-2/F-3', 'Signed Form F-2 and Form F-3 uploaded cleanly.', 'Form F-2 & F-3 Signed', 21, 'Pass', 'Statutory declarations present.', 95, 'Verified Pass'),
            ('Conflict of Interest', 'Signed Form F-4 Conflict of Interest & Integrity Disclosure.', 'Section VI F-4', 'Form F-4 signed confirming no conflict of interest.', 'Form F-4 Confirmed', 22, 'Pass', 'No conflict declared.', 96, 'Verified Pass'),
            ('Technical Specifications', 'Full alignment with Section II-B TS technical tolerances.', 'Section II-B TS', 'Clause-by-clause technical datasheet signed and sealed.', 'EN/MID Specs Aligned', 24, 'Pass', 'Technical parameters align with TS.', 92, 'Verified Pass'),
            ('Deviations', 'Zero technical/commercial deviation statement.', 'ITB Cl.10.1', f'Deviation status: {dev_val}.', dev_val, 26, dev_status, f'Deviation check result: {dev_status}.', 93, 'Pending' if dev_status != 'Pass' else 'Verified Pass'),
            ('JV / Consortium Conditions', 'Consortium agreement if JV, or Solo Bidder confirmation.', 'ITB JV Conditions', 'Solo OEM entity participation; no consortium agreement needed.', 'Solo Bidder (N/A)', 5, jv_status, 'Evaluated as solo entity.', 96, 'Pending'),
        ]
        out: list[BidderCriterionModel] = []
        for idx, (cname, req, clause, sub, extv, pg, st, exp, conf, rdec) in enumerate(rows, start=1):
            is_missing = st == 'Missing Evidence'
            out.append(BidderCriterionModel(
                id=f'{bid_id}-crit-{idx:02d}',
                bidder_id=bid_id,
                criterion_name=cname,
                requirement=req,
                tender_clause=clause,
                submitted_info=sub,
                extracted_value=extv,
                evidence_ref='Not Submitted in Envelope-I' if is_missing else doc_name,
                source_doc_id='' if is_missing else doc_id,
                page_number=None if is_missing else pg,
                status=st,
                explanation=exp,
                confidence_score=conf,
                reviewer_decision=rdec,
                reviewer_comment='',
                comments_json=[],
            ))
        return out

    bidders_seed = [
        (
            'bid-373449-1', 'tnd-373449', 'Itron India Pvt. Ltd.', 'VND-GEL-8401', '2026-12-17 15:30 IST',
            'Itron_India_CMeter_EVC_373449_TechBid.pdf', 85, 'Under Human Review',
            ['Final W&M Certificate for G25 integral corrector (Annexure-3 receipt enclosed)'],
            ['Requested confirmation on split-PDF upload numbering (<3 MB n-Procure cap)'],
            {'envelopeStatus': 'Sealed & Segregated (Envelope-II)', 'quotedTotalLabel': 'INR 1,78,40,000 (Excl. GST)', 'gstRateMentioned': '18%', 'pageCount': 2, 'sourceDocuments': ['Itron_India_Envelope2_Price_BOQ.xlsx']},
            'bdoc-373449-1-e1', 'bdoc-373449-1-e2',
            {'turnover_val': 'INR 42.60 Cr', 'turnover_status': 'Pass', 'exp_val': '12 Nos. G16/G25 EVC (Torrent Gas PO)', 'exp_status': 'Pass', 'cert_val': 'MID Module B+D + W&M Annx-3 Receipt', 'cert_status': 'Clarification Required', 'emd_val': 'BG INR 1,85,000 (HDFC Bank)', 'emd_status': 'Pass', 'dev_val': 'Split-PDF portal upload query', 'dev_status': 'Clarification Required'},
        ),
        (
            'bid-373449-2', 'tnd-373449', 'GEV / Raychem RPG Pvt. Ltd.', 'VND-GEL-8419', '2026-12-17 17:10 IST',
            'Raychem_RPG_CMeter_373449_Submission.pdf', 69, 'Clarification Awaited',
            ['Certifications: Missing MID 2014/32/EU Module D Surveillance Audit Certificate'],
            ['Deviations: Proposed 14-week delivery schedule vs 10-week baseline STC Cl.3'],
            {},
            'bdoc-373449-2-e1', None,
            {'turnover_val': 'INR 31.20 Cr', 'turnover_status': 'Pass', 'exp_val': '5 Nos. G10/G16 Integrated EVC', 'exp_status': 'Pass', 'cert_val': 'Missing MID Module D Certificate', 'cert_status': 'Missing Evidence', 'emd_val': 'Udyam MSE Exemption Claimed (UDYAM-GJ-01-0092114)', 'emd_status': 'Exemption Claimed', 'dev_val': 'Proposed 14-week delivery (vs 10-wk STC)', 'dev_status': 'Clarification Required'},
        ),
        (
            'bid-369047-1', 'tnd-369047', 'RMG Messtechnik India Pvt. Ltd.', 'VND-GEL-9102', '2026-12-18 11:20 IST',
            'RMG_RPD_Meter_RC_369047_Bid.pdf', 92, 'Under Human Review',
            [],
            [],
            {},
            'bdoc-369047-1-e1', None,
            {'turnover_val': 'INR 68.40 Cr', 'turnover_status': 'Pass', 'exp_val': '48 Nos. Commercial RPD Meters (SOR-1..9)', 'exp_status': 'Pass', 'cert_val': 'EN 12480 + MID Module B+D + NABL Lab', 'cert_status': 'Pass', 'emd_val': 'BG INR 5,62,620 (SBI Corporate BG)', 'emd_status': 'Pass', 'dev_val': 'Nil Deviation Declared', 'dev_status': 'Pass'},
        ),
        (
            'bid-369047-2', 'tnd-369047', 'Astra CGD Metering Systems', 'VND-GEL-9145', '2026-12-18 13:15 IST',
            'Astra_CGD_RPD_369047_Bid.pdf', 62, 'Clarification Awaited',
            ['EMD / Bid Security: Partial EMD missing INR 43,570 for SOR-10 (G650-260mm)'],
            ['Similar Experience: Cited Trial / PoC order (18 Nos.) excluded per BQC Note 9'],
            {},
            'bdoc-369047-2-e1', None,
            {'turnover_val': 'INR 6.10 Cr (< 7.30 Cr BQC)', 'turnover_status': 'Fail', 'exp_val': '18 Nos. Trial / PoC Order (Excluded Note 9)', 'exp_status': 'Fail', 'cert_val': 'EN 12480 Certificate', 'cert_status': 'Pass', 'emd_val': 'Partial BG Missing SOR-10 Allocation', 'emd_status': 'Missing Evidence', 'dev_val': 'Commercial Payment Term Change Requested', 'dev_status': 'Clarification Required'},
        ),
    ]

    for (bid_id, tid, bname, vcode, sub_at, fname, pct, est, miss, devs, fin_json, e1_id, e2_id, params) in bidders_seed:
        db.add(BidderSubmissionModel(
            id=bid_id, tender_id=tid, bidder_name=bname, vendor_code=vcode, submitted_at=sub_at,
            file_name=fname, overall_compliance_pct=pct, evaluation_status=est,
            analysis_mode='seeded_baseline', is_azure_ai_used=False,
            missing_documents_json=miss, technical_deviations_json=devs,
            human_committee_notes='', financial_bid_data_json=fin_json,
        ))
        db.flush()
        db.add(BidderDocumentModel(
            id=e1_id, bidder_id=bid_id, tender_id=tid, envelope_type='Envelope-I',
            name=fname, format='PDF', size='2.1 MB', size_bytes=2150000, uploaded_at=sub_at,
            uploaded_by=bname, pages=28, processing_status='Processed',
            storage_mode='seeded_reference', extraction_mode='seeded_reference',
        ))
        db.add(DocumentExtractionModel(
            owner_type='bidder_doc', owner_doc_id=e1_id, version='v1.0', file_name=fname, file_format='PDF',
            status='Processed', storage_mode='seeded_reference', extraction_mode='seeded_reference',
            is_mock_extraction=True, ocr_required_detected=False, page_count=28, table_count=1,
            summary_text=f'Pre-indexed Envelope-I Techno-Commercial bid package for {bname} ({fname}).',
            pages_json=[
                {'pageNumber': 2, 'heading': 'Company Registration (CIN)', 'content': f'{bname} Certificate of Incorporation CIN U31900GJ2012PTC069811.', 'isScannedFallback': False},
                {'pageNumber': 8, 'heading': 'Audited Financial Turnover', 'content': f'CA Certificate Annual Financial Turnover: {params["turnover_val"]}.', 'isScannedFallback': False},
                {'pageNumber': 11, 'heading': 'Past Supply Track Record', 'content': f'Commercial Purchase Orders Executed: {params["exp_val"]}.', 'isScannedFallback': False},
                {'pageNumber': 15, 'heading': 'Certifications & Type Tests', 'content': f'Quality & Metrology Certificates: {params["cert_val"]}.', 'isScannedFallback': False},
                {'pageNumber': 19, 'heading': 'EMD / Bid Security Instrument', 'content': f'EMD Status: {params["emd_val"]}.', 'isScannedFallback': False},
                {'pageNumber': 26, 'heading': 'Deviations Schedule', 'content': f'Deviation Statement: {params["dev_val"]}.', 'isScannedFallback': False},
            ],
            tables_json=[],
        ))
        if e2_id:
            db.add(BidderDocumentModel(
                id=e2_id, bidder_id=bid_id, tender_id=tid, envelope_type='Envelope-II',
                name='Itron_India_Envelope2_Price_BOQ.xlsx', format='XLSX', size='92 KB', size_bytes=94000,
                uploaded_at=sub_at, uploaded_by=bname, pages=2, processing_status='Processed',
                storage_mode='seeded_reference', extraction_mode='seeded_reference',
            ))
            db.add(DocumentExtractionModel(
                owner_type='bidder_doc', owner_doc_id=e2_id, version='v1.0',
                file_name='Itron_India_Envelope2_Price_BOQ.xlsx', file_format='XLSX',
                status='Processed', storage_mode='seeded_reference', extraction_mode='seeded_reference',
                is_mock_extraction=True, ocr_required_detected=False, page_count=2, table_count=1,
                summary_text='Sealed Envelope-II Financial BOQ Quote (INR 1,78,40,000 Excl. GST).',
                pages_json=[
                    {'pageNumber': 1, 'heading': 'Price Bid Summary (Envelope-II Sealed)', 'content': 'Total Quoted Price: INR 1,78,40,000 Excl. GST (18% IGST).', 'isScannedFallback': False},
                ],
                tables_json=[],
            ))
        db.add_all(_mk_13_criteria(bid_id, e1_id, fname, **params))

    # Seed Phase 6 Department Tasks (including genuinely overdue & escalated records)
    db.flush()
    db.add_all([
        DepartmentTaskModel(
            id='tsk-373-1', task_ref='TSK-373449-01', tender_id='tnd-373449', department_id='dept-proc',
            title='Align BQC Cl.4 (W&M Annexure-3 Conditional Proof) with ITB Cl.10.1 Zero Deviation',
            assignee='Ananya Joshi', assigned_date='2026-12-16', due_date='2026-12-19',  # Overdue relative to 2026-12-21
            status='In Progress', priority='Urgent',
            remarks_json=[{'id': 'rm-373-1', 'author': 'Pooja Nair', 'timestamp': '2026-12-16 11:20', 'text': 'Itron India submitted Annexure-3 receipt for G25; needs formal Zero-Deviation carve-out before opening.'}],
            history_json=[{'id': 'th-373-1', 'timestamp': '2026-12-16 11:20', 'actor': 'Devendra Solanki', 'action': 'Task Assigned', 'detail': 'Assigned to Ananya Joshi (Urgent).'}],
        ),
        DepartmentTaskModel(
            id='tsk-373-2', task_ref='TSK-373449-02', tender_id='tnd-373449', department_id='dept-proc',
            title='Verify Raychem RPG G25 EN 17526 Thermal Mass MID Module D & 3 MB split upload compliance',
            assignee='Pooja Nair', assigned_date='2026-12-18', due_date='2026-12-24',
            status='Pending', priority='High',
            remarks_json=[],
            history_json=[{'id': 'th-373-2', 'timestamp': '2026-12-18 10:15', 'actor': 'Devendra Solanki', 'action': 'Task Assigned', 'detail': 'Assigned to Pooja Nair following Raychem RPG TQ flag.'}],
        ),
        DepartmentTaskModel(
            id='tsk-369-1', task_ref='TSK-369047-01', tender_id='tnd-369047', department_id='dept-mech',
            title='Retire legacy Section-ll-D (GGL-2025 header) & enforce Section V - STC - R1 (14-wk lead time)',
            assignee='Rituja Kulkarni', assigned_date='2026-12-16', due_date='2026-12-20',  # Overdue relative to 2026-12-21
            status='In Progress', priority='Urgent',
            remarks_json=[{'id': 'rm-369-1', 'author': 'Prakash Pandya', 'timestamp': '2026-12-16 15:00', 'text': 'Astra CGD quoted legacy Section-ll-D 7-day QAP. Issue clean R1 addendum.'}],
            history_json=[{'id': 'th-369-1', 'timestamp': '2026-12-16 15:00', 'actor': 'Prakash Pandya', 'action': 'Task Assigned', 'detail': 'Assigned to Rituja Kulkarni.'}],
        ),
        DepartmentTaskModel(
            id='tsk-369-2', task_ref='TSK-369047-02', tender_id='tnd-369047', department_id='dept-mech',
            title='Verify BQC Note 9 (Trial/PoC Exclusion) & SOR-1..11 EMD reconciliation prior to eReverse Auction',
            assignee='Ananya Joshi', assigned_date='2026-12-17', due_date='2026-12-23',
            status='Escalated', priority='High',
            remarks_json=[{'id': 'rm-369-2', 'author': 'Rituja Kulkarni', 'timestamp': '2026-12-18 11:45', 'text': 'Astra CGD Pilot PO violates Note 9; escalated for TEC review.'}],
            history_json=[{'id': 'th-369-2', 'timestamp': '2026-12-17 16:00', 'actor': 'Prakash Pandya', 'action': 'Task Assigned', 'detail': 'Assigned to Ananya Joshi.'}],
        ),
    ])

    db.add(AuditLogModel(
        id='aud-seed-1',
        user_name='Rajeshwar Mehta',
        role_label='Super Administrator',
        action='Initialized Phase 2 Database Baseline (Tenders 373449 & 369047 + NIT Knowledge Library)',
        tender_ref='SYSTEM-SEED',
        department_id='dept-proc',
        department_name='Procurement',
        timestamp='2026-12-21 11:30 IST',
        previous_status='Empty',
        new_status='Seeded',
        category='admin',
    ))
    db.commit()
