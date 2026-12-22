from fastapi.testclient import TestClient
import pytest

from app.database import Base, SessionLocal, engine
from app.main import app
from app.models import (
    DepartmentModel,
    KnowledgeDocumentModel,
    RoleModel,
    TenderDocumentModel,
    TenderModel,
    TenderPolicyMappingModel,
    TenderSpecificConditionModel,
    UserModel,
)
from app.seed import ALL_MENU_PERMISSIONS, seed_database
from app.services.policy_engine import sync_tender_policy_applicability


def _seed_policy_test_scenarios(db):
    """Create isolated test fixtures for Policy Applicability Engine verification without modifying production seed."""
    seed_database(db)
    depts = [
        DepartmentModel(id='dept-civil', code='CIVIL', name='Civil Works', head_name='Raghavendra Joshi', head_id='usr-dept-civil', active=True),
        DepartmentModel(id='dept-it', code='IT', name='IT & Digital Systems', head_name='Neha Deshmukh', head_id='usr-senior', active=True),
        DepartmentModel(id='dept-proc', code='PROC', name='Procurement & Contracts', head_name='Manish Thakkar', head_id='usr-senior', active=True),
    ]
    db.add_all(depts)
    db.add_all([
        RoleModel(
            id='role-po-test',
            name='Procurement Officer Test',
            description='Test PO role',
            permissions_json=[
                {'menuId': 'kb-library', 'actions': ['view', 'create']},
                {'menuId': 'tender-list', 'actions': ['view', 'create', 'edit']},
                {'menuId': 'analysis-overview', 'actions': ['view', 'create']},
                {'menuId': 'analysis-findings', 'actions': ['view', 'edit']},
            ],
        ),
        RoleModel(
            id='role-rev-test',
            name='Reviewer Test',
            description='Test Reviewer role',
            permissions_json=ALL_MENU_PERMISSIONS,
        ),
        RoleModel(
            id='role-aud-test',
            name='Auditor Test',
            description='Read-only auditor role',
            permissions_json=[
                {'menuId': 'kb-library', 'actions': ['view']},
                {'menuId': 'tender-list', 'actions': ['view']},
                {'menuId': 'analysis-overview', 'actions': ['view']},
            ],
        ),
    ])
    db.add_all([
        UserModel(
            id='usr-po-civil',
            name='Civil Officer',
            title='Procurement Officer',
            email='po.civil@test.gel',
            initials='CO',
            employee_code='T-01',
            department_ids_json=['dept-civil', 'dept-proc'],
            role_ids_json=['role-po-test'],
            status='active',
            org_wide_access=False,
        ),
        UserModel(
            id='usr-po-it',
            name='IT Officer',
            title='Procurement Officer',
            email='po.it@test.gel',
            initials='IO',
            employee_code='T-02',
            department_ids_json=['dept-it', 'dept-proc'],
            role_ids_json=['role-po-test'],
            status='active',
            org_wide_access=False,
        ),
        UserModel(
            id='usr-rev',
            name='Ananya Trivedi',
            title='Compliance Reviewer',
            email='rev@test.gel',
            initials='AT',
            employee_code='T-03',
            department_ids_json=['dept-civil', 'dept-it', 'dept-proc'],
            role_ids_json=['role-rev-test'],
            status='active',
            org_wide_access=True,
        ),
        UserModel(
            id='usr-aud',
            name='Harshad Parekh',
            title='Auditor',
            email='aud@test.gel',
            initials='HP',
            employee_code='T-04',
            department_ids_json=['dept-civil', 'dept-it', 'dept-proc'],
            role_ids_json=['role-aud-test'],
            status='active',
            org_wide_access=True,
        ),
    ])

    policies = [
        KnowledgeDocumentModel(
            id='kb-pol-global-vigil',
            name='Global Competitive Bidding Policy',
            doc_type='Procurement Rule',
            policy_category='Global Procurement Policies',
            rule_reference='GEL-POL-GLB-001',
            issuing_authority='GEL Board',
            jurisdiction='All India & Gujarat',
            department='All Departments',
            effective_date='2025-04-01',
            expiry_date='2028-03-31',
            min_value_cr=2.0,
            version='v2.1',
            approval_status='Active',
            processing_status='Processed',
            owner='Ananya Trivedi',
            uploaded_by='Ananya Trivedi',
            last_updated='2026-11-10',
            file_name='global.pdf',
            file_format='PDF',
            procurement_categories_json=['All'],
            applicability_json={'applicableEntity': 'GEL', 'procurementMethod': 'Open e-Tender', 'minValueCr': 2.0, 'applicabilityStatus': 'Applicable'},
        ),
        KnowledgeDocumentModel(
            id='kb-pol-stat-emd',
            name='EMD Statutory Mandate',
            doc_type='Procurement Rule',
            policy_category='Statutory and Regulatory Rules',
            rule_reference='GEL-STAT-FIN-008',
            issuing_authority='Finance Dept',
            jurisdiction='Gujarat State',
            department='All Departments',
            effective_date='2025-06-01',
            expiry_date='2027-12-31',
            min_value_cr=0.5,
            version='v1.4',
            approval_status='Active',
            processing_status='Processed',
            owner='Ananya Trivedi',
            uploaded_by='Ananya Trivedi',
            last_updated='2026-11-05',
            file_name='emd.pdf',
            file_format='PDF',
            procurement_categories_json=['All'],
            applicability_json={'applicableEntity': 'GEL', 'procurementMethod': 'All Methods', 'minValueCr': 0.5, 'applicabilityStatus': 'Applicable'},
        ),
        KnowledgeDocumentModel(
            id='kb-pol-cat-civil',
            name='Civil Works Safety Code',
            doc_type='Procurement Rule',
            policy_category='Category-Specific Policies',
            rule_reference='GEL-CAT-CIV-012',
            issuing_authority='GEL Civil',
            jurisdiction='Gujarat State',
            department='Civil Works',
            effective_date='2025-07-01',
            expiry_date='2028-06-30',
            min_value_cr=5.0,
            version='v2.0',
            approval_status='Active',
            processing_status='Processed',
            owner='Civil Head',
            uploaded_by='Civil Head',
            last_updated='2026-10-28',
            file_name='civil.pdf',
            file_format='PDF',
            procurement_categories_json=['Civil Works'],
            applicability_json={'applicableEntity': 'GEL', 'procurementMethod': 'Open e-Tender', 'minValueCr': 5.0, 'applicabilityStatus': 'Applicable'},
        ),
        KnowledgeDocumentModel(
            id='kb-pol-cat-it',
            name='CERT-In IT Security Policy',
            doc_type='Procurement Rule',
            policy_category='Category-Specific Policies',
            rule_reference='GEL-CAT-IT-019',
            issuing_authority='CERT-In',
            jurisdiction='All India',
            department='IT & Digital Systems',
            effective_date='2026-01-01',
            expiry_date='2029-12-31',
            min_value_cr=1.0,
            supersedes_policy_ref='GEL-OLD-IT-2022',
            version='v1.3',
            approval_status='Active',
            processing_status='Processed',
            owner='IT Head',
            uploaded_by='IT Head',
            last_updated='2026-11-19',
            file_name='it.pdf',
            file_format='PDF',
            procurement_categories_json=['IT Services'],
            applicability_json={'applicableEntity': 'GEL', 'procurementMethod': 'All Methods', 'minValueCr': 1.0, 'applicabilityStatus': 'Applicable'},
        ),
        KnowledgeDocumentModel(
            id='kb-pol-draft',
            name='Draft Carbon Policy 2027',
            doc_type='Policies & Circulars',
            policy_category='Internal GEL Policies',
            rule_reference='GEL-DRF-ENV-022',
            issuing_authority='GEL',
            jurisdiction='Gujarat State',
            department='All Departments',
            effective_date='2027-04-01',
            expiry_date='2030-03-31',
            version='v0.9',
            approval_status='Draft',
            processing_status='Processed',
            owner='Admin',
            uploaded_by='Admin',
            last_updated='2026-12-16',
            file_name='draft.pdf',
            file_format='PDF',
            procurement_categories_json=['All'],
            applicability_json={'applicableEntity': 'GEL', 'procurementMethod': 'All Methods', 'applicabilityStatus': 'Not Applicable'},
        ),
        KnowledgeDocumentModel(
            id='kb-pol-pending',
            name='Pending MSME Guidelines',
            doc_type='Policies & Circulars',
            policy_category='Internal GEL Policies',
            rule_reference='GEL-INT-MSME-009',
            issuing_authority='GEL',
            jurisdiction='Gujarat State',
            department='All Departments',
            effective_date='2026-12-01',
            expiry_date='2028-12-31',
            version='v1.0',
            approval_status='Submitted for Review',
            processing_status='Processed',
            owner='Admin',
            uploaded_by='Admin',
            last_updated='2026-12-14',
            file_name='msme.pdf',
            file_format='PDF',
            procurement_categories_json=['All'],
            applicability_json={'applicableEntity': 'GEL', 'procurementMethod': 'All Methods', 'applicabilityStatus': 'Applicability Requires Review'},
        ),
        KnowledgeDocumentModel(
            id='kb-pol-old-it',
            name='Legacy IT Circular 2022',
            doc_type='Policies & Circulars',
            policy_category='Category-Specific Policies',
            rule_reference='GEL-OLD-IT-2022',
            issuing_authority='GEL',
            jurisdiction='Gujarat State',
            department='IT & Digital Systems',
            effective_date='2022-04-01',
            expiry_date='2025-12-31',
            superseded_by_ref='GEL-CAT-IT-019',
            version='v1.0',
            approval_status='Superseded',
            processing_status='Processed',
            owner='Admin',
            uploaded_by='Admin',
            last_updated='2026-01-02',
            file_name='old_it.pdf',
            file_format='PDF',
            procurement_categories_json=['IT Services'],
            applicability_json={'applicableEntity': 'GEL', 'procurementMethod': 'All Methods', 'applicabilityStatus': 'Not Applicable'},
        ),
    ]
    db.add_all(policies)

    tenders = [
        TenderModel(
            id='tnd-scn-a-civil',
            reference_no='TEST/CIV/104',
            title='Civil Substation Works',
            department_id='dept-civil',
            category='Civil Works',
            procurement_category='Civil Works',
            procurement_type='Works',
            procurement_method='Open e-Tender',
            estimated_value_cr=18.5,
            publication_date='2026-11-15',
            submission_deadline='2027-01-20',
            location_jurisdiction='Mehsana, Gujarat',
            special_conditions_text='Standard two-envelope civil contract',
            classification_confirmed=True,
            document_status='Complete',
            analysis_status='Completed',
            assigned_officer='Civil Officer',
            last_updated='2026-12-18',
        ),
        TenderModel(
            id='tnd-scn-b-it',
            reference_no='TEST/IT/218',
            title='SCADA Cloud DR & SOC Services',
            department_id='dept-it',
            category='IT Services',
            procurement_category='IT Services',
            procurement_type='Services',
            procurement_method='Open e-Tender',
            estimated_value_cr=6.4,
            publication_date='2026-11-25',
            submission_deadline='2027-01-28',
            location_jurisdiction='Gandhinagar, Gujarat',
            special_conditions_text='Tier-IV India Cloud DC',
            classification_confirmed=True,
            document_status='Complete',
            analysis_status='Completed',
            assigned_officer='IT Officer',
            last_updated='2026-12-19',
        ),
        TenderModel(
            id='tnd-scn-c-special',
            reference_no='TEST/PROC/309',
            title='Emergency OEM Relay PAC',
            department_id='dept-proc',
            category='Special Procurement',
            procurement_category='Special Procurement',
            procurement_type='Goods',
            procurement_method='Single Source / PAC',
            estimated_value_cr=12.75,
            publication_date='2026-12-01',
            submission_deadline='2027-01-18',
            location_jurisdiction='Ukai, Gujarat',
            special_conditions_text='Emergency single-source OEM procurement with requested EMD waiver',
            classification_confirmed=True,
            document_status='Complete',
            analysis_status='In Progress',
            assigned_officer='Civil Officer',
            last_updated='2026-12-20',
        ),
    ]
    db.add_all(tenders)
    db.add(
        TenderDocumentModel(
            id='doc-scn-a',
            tender_id='tnd-scn-a-civil',
            name='Civil_NIT.pdf',
            format='PDF',
            size='1.2 MB',
            uploaded_at='2026-11-16',
            uploaded_by='Civil Officer',
            pages=10,
            current_version='v1.0',
            processing_status='Processed',
        )
    )
    db.flush()
    for t in tenders:
        sync_tender_policy_applicability(db, t)
    db.commit()


@pytest.fixture(scope='module')
def policy_db():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        _seed_policy_test_scenarios(db)
        yield db
    finally:
        db.close()


def test_policy_dashboard_counts_calculated_from_store(policy_db):
    with TestClient(app) as client:
        res = client.get('/api/v1/policies/dashboard', headers={'X-User-Id': 'usr-super'})
        assert res.status_code == 200
        data = res.json()
        assert data['totalPolicies'] == 7
        assert data['activePolicies'] == 4
        assert data['draftPolicies'] == 1
        assert data['pendingApprovalPolicies'] == 1
        assert data['expiredOrSupersededPolicies'] == 1
        assert data['requiringApplicabilityReview'] >= 1


def test_scenario_a_civil_vs_scenario_b_it_independent_applicability(policy_db):
    with TestClient(app) as client:
        res_a = client.get('/api/v1/tenders/tnd-scn-a-civil/policies', headers={'X-User-Id': 'usr-po-civil'})
        assert res_a.status_code == 200
        map_a = {m['policyReference']: m['applicabilityStatus'] for m in res_a.json()['mappings']}
        assert map_a['GEL-CAT-CIV-012'] == 'Applicable'
        assert map_a['GEL-POL-GLB-001'] == 'Applicable'
        assert map_a['GEL-CAT-IT-019'] == 'Not Applicable'
        assert map_a['GEL-DRF-ENV-022'] == 'Not Applicable'
        assert map_a['GEL-INT-MSME-009'] == 'Not Applicable'
        assert map_a['GEL-OLD-IT-2022'] == 'Overridden / Superseded'

        res_b = client.get('/api/v1/tenders/tnd-scn-b-it/policies', headers={'X-User-Id': 'usr-po-it'})
        assert res_b.status_code == 200
        map_b = {m['policyReference']: m['applicabilityStatus'] for m in res_b.json()['mappings']}
        assert map_b['GEL-CAT-IT-019'] == 'Applicable'
        assert map_b['GEL-CAT-CIV-012'] == 'Not Applicable'
        assert map_b['GEL-DRF-ENV-022'] == 'Not Applicable'


def test_scenario_c_requires_confirmation_conflicts_and_rbac_enforcement(policy_db):
    with TestClient(app) as client:
        res_c = client.get('/api/v1/tenders/tnd-scn-c-special/policies', headers={'X-User-Id': 'usr-rev'})
        assert res_c.status_code == 200
        body = res_c.json()
        map_c = {m['policyReference']: m for m in body['mappings']}
        assert map_c['GEL-POL-GLB-001']['applicabilityStatus'] == 'Requires Confirmation'
        assert map_c['GEL-STAT-FIN-008']['applicabilityStatus'] == 'Requires Confirmation'
        assert len(body['conflicts']) >= 2
        assert any(cf['status'] == 'Requires Review' for cf in body['conflicts'])

        aud_patch = client.patch(
            '/api/v1/tenders/tnd-scn-c-special/classification',
            headers={'X-User-Id': 'usr-aud'},
            json={'procurementMethod': 'Open e-Tender'},
        )
        assert aud_patch.status_code == 403

        conflict_id = body['conflicts'][0]['id']
        aud_cnf = client.patch(
            f'/api/v1/tenders/tnd-scn-c-special/conflicts/{conflict_id}',
            headers={'X-User-Id': 'usr-aud'},
            json={'status': 'Resolved - Policy Enforced', 'resolutionJustification': 'Unauthorized'},
        )
        assert aud_cnf.status_code == 403

        po_cnf = client.patch(
            f'/api/v1/tenders/tnd-scn-c-special/conflicts/{conflict_id}',
            headers={'X-User-Id': 'usr-po-civil'},
            json={'status': 'Resolved - Authorized Exception', 'resolutionJustification': 'Attempt without approve role'},
        )
        assert po_cnf.status_code == 403

        rev_cnf = client.patch(
            f'/api/v1/tenders/tnd-scn-c-special/conflicts/{conflict_id}',
            headers={'X-User-Id': 'usr-rev'},
            json={
                'status': 'Resolved - Policy Enforced',
                'resolutionJustification': 'Mandatory 2% EMD reinstated per Finance Concurrence.',
            },
        )
        assert rev_cnf.status_code == 200
        assert rev_cnf.json()['conflict']['status'] == 'Resolved - Policy Enforced'
        assert rev_cnf.json()['conflict']['resolvedBy'] == 'Ananya Trivedi'


def test_reclassification_triggers_revalidation_and_compliance_filtering(policy_db):
    with TestClient(app) as client:
        upd = client.patch(
            '/api/v1/tenders/tnd-scn-a-civil/classification',
            headers={'X-User-Id': 'usr-po-civil'},
            json={'estimatedValueCr': 3.25, 'classificationConfirmed': True},
        )
        assert upd.status_code == 200
        assert upd.json()['analysisNeedsRevalidation'] is True

        pols = client.get('/api/v1/tenders/tnd-scn-a-civil/policies', headers={'X-User-Id': 'usr-po-civil'}).json()
        map_a = {m['policyReference']: m['applicabilityStatus'] for m in pols['mappings']}
        assert map_a['GEL-CAT-CIV-012'] == 'Not Applicable'
        assert map_a['GEL-POL-GLB-001'] == 'Applicable'

        run_res = client.post(
            '/api/v1/analysis/tenders/tnd-scn-a-civil/run',
            headers={'X-User-Id': 'usr-po-civil'},
            json={},
        )
        assert run_res.status_code == 200
        body = run_res.json()
        assert any('GEL-DRF-ENV-022' in n for n in body['excludedPolicyNames'])
        assert any('GEL-CAT-CIV-012' in n for n in body['excludedPolicyNames'])
        assert any('GEL-CAT-IT-019' in n for n in body['excludedPolicyNames'])
        assert any('GEL-OLD-IT-2022' in n for n in body['excludedPolicyNames'])

        kb_before = policy_db.query(KnowledgeDocumentModel).count()
        add_c = client.post(
            '/api/v1/tenders/tnd-scn-a-civil/conditions',
            headers={'X-User-Id': 'usr-po-civil'},
            json={
                'requirementDescription': 'Local soil NABL CBR test certificate at Mehsana yard',
                'clauseReference': 'NIT Clause 19.2',
                'pageNumber': 41,
                'category': 'Technical Qualification',
                'extractedValue': 'NABL Lab CBR >= 8%',
                'evidence': 'Soil testing mandatory before piling.',
            },
        )
        assert add_c.status_code == 201
        policy_db.expire_all()
        assert policy_db.query(KnowledgeDocumentModel).count() == kb_before
        assert policy_db.query(TenderSpecificConditionModel).filter_by(tender_id='tnd-scn-a-civil').count() >= 1
        assert policy_db.query(TenderPolicyMappingModel).filter_by(tender_id='tnd-scn-a-civil').count() == 7
