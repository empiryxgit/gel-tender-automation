from fastapi.testclient import TestClient
import pytest

from app.database import Base, SessionLocal, engine
from app.main import app
from app.models import (
    KnowledgeDocumentModel,
    PolicyConflictModel,
    PolicyDecisionAuditModel,
    TenderPolicyMappingModel,
    TenderSpecificConditionModel,
)
from app.seed import seed_database


@pytest.fixture(scope='module')
def policy_db():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_database(db)
        yield db
    finally:
        db.close()


def test_policy_dashboard_counts_calculated_from_store(policy_db):
    with TestClient(app) as client:
        res = client.get('/api/v1/policies/dashboard', headers={'X-User-Id': 'usr-super'})
        assert res.status_code == 200
        data = res.json()
        assert data['totalPolicies'] == 10
        assert data['activePolicies'] >= 6
        assert data['draftPolicies'] >= 1
        assert data['pendingApprovalPolicies'] >= 1
        assert data['expiredOrSupersededPolicies'] >= 1
        assert data['requiringApplicabilityReview'] >= 1


def test_scenario_a_civil_vs_scenario_b_it_independent_applicability(policy_db):
    with TestClient(app) as client:
        res_a = client.get('/api/v1/tenders/tnd-scn-a-civil/policies', headers={'X-User-Id': 'usr-po-civil'})
        assert res_a.status_code == 200
        map_a = {m['policyReference']: m['applicabilityStatus'] for m in res_a.json()['mappings']}
        assert map_a['GEL-CAT-CIV-012'] == 'Applicable'
        assert map_a['GEL-CHK-CIV-003'] == 'Applicable'
        assert map_a['GEL-POL-GLB-001'] == 'Applicable'
        assert map_a['GOV-GFR-2017-R149'] == 'Applicable'
        assert map_a['GEL-CAT-IT-019'] == 'Not Applicable'
        assert map_a['GEL-DRF-ENV-022'] == 'Not Applicable'  # Draft excluded
        assert map_a['GEL-INT-MSME-009'] == 'Not Applicable'  # Pending approval excluded
        assert map_a['GEL-OLD-IT-2022'] == 'Overridden / Superseded'

        res_b = client.get('/api/v1/tenders/tnd-scn-b-it/policies', headers={'X-User-Id': 'usr-po-it'})
        assert res_b.status_code == 200
        map_b = {m['policyReference']: m['applicabilityStatus'] for m in res_b.json()['mappings']}
        assert map_b['GEL-CAT-IT-019'] == 'Applicable'
        assert map_b['GEL-CAT-CIV-012'] == 'Not Applicable'
        assert map_b['GEL-CHK-CIV-003'] == 'Not Applicable'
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

        # Auditor read-only blocked (403) from mutating classification, policy decision, or conflict resolution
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

        # Procurement Officer cannot approve conflict resolution without approve permission
        po_cnf = client.patch(
            f'/api/v1/tenders/tnd-scn-c-special/conflicts/{conflict_id}',
            headers={'X-User-Id': 'usr-po-civil'},
            json={'status': 'Resolved - Authorized Exception', 'resolutionJustification': 'Attempt without approve role'},
        )
        assert po_cnf.status_code == 403

        # Reviewer resolves conflict with written justification & audit log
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
        # Modify Scenario A tender value below INR 5 Cr so Civil Works Code (>=5 Cr) becomes Not Applicable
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

        # Re-running Compliance Analysis uses ONLY Applicable policies, excludes Draft/Not Applicable, and clears revalidation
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

        # Tender-Specific Condition stays isolated and NEVER enters KnowledgeDocumentModel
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
        assert policy_db.query(TenderSpecificConditionModel).filter_by(tender_id='tnd-scn-a-civil').count() >= 4
        assert policy_db.query(TenderPolicyMappingModel).filter_by(tender_id='tnd-scn-a-civil').count() == 10
