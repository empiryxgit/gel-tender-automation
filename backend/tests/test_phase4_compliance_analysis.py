from io import BytesIO
from pathlib import Path
import time

from docx import Document
from fastapi.testclient import TestClient

from app.database import Base, SessionLocal, engine
from app.main import app
from tests.test_seed_fixtures import seed_test_fixtures


def _make_docx_bytes(pages_text: list[str]) -> bytes:
    """Builds a valid DOCX binary containing explicit sections/clauses for testing."""
    doc = Document()
    for idx, block in enumerate(pages_text):
        for line in block.splitlines():
            doc.add_paragraph(line)
        if idx < len(pages_text) - 1:
            doc.add_page_break()
    buf = BytesIO()
    doc.save(buf)
    return buf.getvalue()


def _wait_for_doc_processed(client: TestClient, user_id: str, tender_id: str, doc_id: str, timeout: float = 5.0) -> dict:
    deadline = time.time() + timeout
    while time.time() < deadline:
        res = client.get(
            f'/api/v1/tenders/{tender_id}/documents/{doc_id}/extraction',
            headers={'X-User-Id': user_id},
        )
        if res.status_code == 200:
            body = res.json()
            if body.get('status') == 'Processed':
                return body
        time.sleep(0.1)
    raise AssertionError('Timed out waiting for DOCX extraction')


def test_sample_tender_documents_known_issues_and_source_verification():
    """
    Uploads two sample DOCX documents with KNOWN defects:
      Doc A (ITB + Tech Spec):
        - Formatting placeholder: 'TBD'
        - Ambiguous spec: 'as per best industry practice'
        - Restrictive brand: 'Make: Siemens' (no 'or equivalent')
        - EMD INR 5,00,000, CPBG 10%, Delivery 12 weeks, Submission deadline 15-01-2027
        - Missing sections: NO BQC / NO SOR / NO Form F-2 Zero Deviation in package
      Doc B (Special Terms Draft):
        - Contradictory amounts/dates vs Doc A: EMD INR 2,50,000, CPBG 5%, Delivery 18 weeks, Submission deadline 30-01-2027
        - Clause consistency: 'Zero Deviation' alongside 'conditional post-award submission under process'
    Compares expected finding categories/issues vs actual results and verifies every finding
    against its extracted source document and Approved KB rules (never inventing laws).
    """
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_test_fixtures(db)
    finally:
        db.close()

    with TestClient(app) as client:
        # 1. Register an existing Electrical/Procurement tender record (Pooja Nair: usr-po-elec -> dept-proc, dept-elec)
        reg_res = client.post(
            '/api/v1/tenders',
            headers={'X-User-Id': 'usr-po-elec'},
            json={
                'referenceNo': 'GEL/TEST-AUDIT/9901',
                'title': 'Existing Sample Tender for Compliance Validation',
                'departmentId': 'dept-proc',
                'category': 'C&I Instrumentation',
                'estimatedValueCr': 4.5,
                'submissionDeadline': '2027-01-15',
                'assignedOfficer': 'Pooja Nair',
            },
        )
        assert reg_res.status_code == 201, reg_res.text
        tender_id = reg_res.json()['id']

        # 2. Upload Sample Doc A & Sample Doc B containing known injected compliance issues
        doc_a_bytes = _make_docx_bytes([
            (
                'Section I - Instructions To Bidders (ITB)\n'
                'Clause 1.1 Submission deadline: 15-01-2027 at 15:00 IST. Bid validity: 120 days.\n'
                'Clause 2.1 Bid Security / EMD Amount: INR 5,00,000 payable via Bank Guarantee.\n'
                'Clause 3.1 Delivery schedule: All meters shall be supplied within 12 weeks.\n'
                'Clause 4.1 Technical Specifications: Flow computer must follow best industry practice.\n'
                'Clause 4.2 Controller hardware Make: Siemens strictly without substitution.\n'
                'Clause 5.1 Pre-bid meeting venue: TBD.\n'
            )
        ])
        up_a = client.post(
            f'/api/v1/tenders/{tender_id}/documents',
            headers={'X-User-Id': 'usr-po-elec'},
            data={'notes': 'Sample Doc A with known TBD, brand lock, ambiguity, and EMD 5L'},
            files={
                'file': (
                    'Sample_ITB_TechSpec_9901.docx',
                    doc_a_bytes,
                    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                )
            },
        )
        assert up_a.status_code in (200, 201), up_a.text
        doc_a_id = up_a.json()['documentId']
        ext_a = _wait_for_doc_processed(client, 'usr-po-elec', tender_id, doc_a_id)

        doc_b_bytes = _make_docx_bytes([
            (
                'Section V - Special Terms and Conditions (STC)\n'
                'Clause 2.2 Performance Security: 10% CPBG valid for warranty.\n'
                'Clause 2.3 Earnest Money / EMD Amount: INR 2,50,000.\n'
                'Clause 3.2 Delivery schedule: Material completion within 18 weeks from PO.\n'
                'Clause 6.1 Closing date: 30-01-2027.\n'
                'Clause 10.1 Zero Deviation: No deviation shall be accepted. Bidders may submit conditional under process approvals post-award.\n'
                'Evaluation basis: L1 overall Two-Bid Envelope method.\n'
            )
        ])
        up_b = client.post(
            f'/api/v1/tenders/{tender_id}/documents',
            headers={'X-User-Id': 'usr-po-elec'},
            data={'notes': 'Sample Doc B with conflicting EMD/dates and Zero Deviation contradiction'},
            files={
                'file': (
                    'Sample_STC_Terms_9901.docx',
                    doc_b_bytes,
                    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                )
            },
        )
        assert up_b.status_code in (200, 201), up_b.text
        doc_b_id = up_b.json()['documentId']
        ext_b = _wait_for_doc_processed(client, 'usr-po-elec', tender_id, doc_b_id)

        # 3. Execute Full Compliance Analysis via Phase 4 API
        run_res = client.post(
            f'/api/v1/analysis/tenders/{tender_id}/run',
            headers={'X-User-Id': 'usr-po-elec'},
            json={'selectedDocIds': [], 'selectedCategories': []},
        )
        assert run_res.status_code == 200, run_res.text
        data = run_res.json()

        # Verify honesty label (no fake Azure AI claim when unconfigured)
        assert data['isAzureAiUsed'] is False
        assert data['analysisMode'] == 'deterministic_rule_engine'
        assert 'must strictly be made by authorized GEL officers' in data['advisoryDisclaimer']

        findings = data['findings']
        by_cat = {f['category']: f for f in findings}
        cats_with_issues = {f['category'] for f in findings if f['status'] in ('Issue', 'Review')}

        # Expected findings vs actual results check
        expected_issue_cats = {
            'Formatting & Structure',           # 'TBD' placeholder in Doc A
            'Missing Sections',                 # Missing BQC / SOR / Form F-1/F-2
            'Contradictory Dates & Amounts',    # EMD 5,00,000 vs 2,50,000 & 12w vs 18w & deadline conflict
            'Clause Consistency',               # Zero Deviation vs conditional under process
            'Ambiguous Specifications',         # 'best industry practice'
            'Restrictive / Brand-Specific Specs',  # 'Make: Siemens' without 'or equivalent'
        }
        assert expected_issue_cats.issubset(cats_with_issues), (
            f'Missing expected issue categories: {expected_issue_cats - cats_with_issues}; got {[(f["category"], f["status"]) for f in findings]}'
        )
        assert by_cat['Evaluation Methodology']['status'] == 'Pass'

        # Verify EVERY finding against actual source documents & non-invented rules
        approved_kb = client.get('/api/v1/knowledge', headers={'X-User-Id': 'usr-po-elec'}).json()['items']
        approved_refs = {k['ruleReference'] for k in approved_kb if k['approvalStatus'] == 'Approved'}
        allowed_rule_labels = approved_refs | {'Internal Tender Structure & Consistency Standard (No External Statutory Violation Claimed)'}

        ext_pages_by_doc = {
            'Sample_ITB_TechSpec_9901.docx': {p['pageNumber']: p['content'] for p in ext_a['pages']},
            'Sample_STC_Terms_9901.docx': {p['pageNumber']: p['content'] for p in ext_b['pages']},
        }
        for f in findings:
            assert f['documentRef'] in ext_pages_by_doc
            assert f['pageNumber'] in ext_pages_by_doc[f['documentRef']]
            assert len(f['supportingEvidence'].strip()) >= 10
            assert f['applicableRuleRef'] in allowed_rule_labels, f'Invented/unapproved rule ref: {f["applicableRuleRef"]}'
            assert f['severity'] in ('Critical', 'Major', 'Minor', 'Suggestion')
            assert f['status'] in ('Pass', 'Review', 'Issue')
            assert 0 <= f['confidenceScore'] <= 100
            assert f['isAiGenerated'] is True

        # 4. Selected-Section Re-Analysis (re-scan ONLY Doc A & 'Formatting & Structure' + 'Restrictive / Brand-Specific Specs')
        part_res = client.post(
            f'/api/v1/analysis/tenders/{tender_id}/run',
            headers={'X-User-Id': 'usr-po-elec'},
            json={
                'selectedDocIds': [doc_a_id],
                'selectedCategories': ['Formatting & Structure', 'Restrictive / Brand-Specific Specs'],
                'reanalyzeNote': 'Re-checking Doc A formatting and OEM brand compliance only',
            },
        )
        assert part_res.status_code == 200, part_res.text
        part_data = part_res.json()
        assert part_data['run']['scopeType'] == 'selected_sections'
        assert 'Sample_ITB_TechSpec_9901.docx' in part_data['run']['selectedSections']
        # Untouched Doc B / package findings remain preserved
        preserved_cats = {f['category'] for f in part_data['findings']}
        assert 'Formatting & Structure' in preserved_cats
        assert 'Restrictive / Brand-Specific Specs' in preserved_cats
        assert 'Missing Sections' in preserved_cats

        # Verify Analysis History contains Run v1 (Superseded) and Run v2 (Latest)
        hist_res = client.get(f'/api/v1/analysis/history?tender_id={tender_id}', headers={'X-User-Id': 'usr-po-elec'})
        assert hist_res.status_code == 200
        runs = hist_res.json()['items']
        assert len(runs) == 2
        assert runs[0]['isLatest'] is True
        assert runs[1]['isLatest'] is False
        assert runs[1]['status'] == 'Superseded'

        # 5. Review Comments & Human Decision Authorization
        target_fid = next(f['id'] for f in part_data['findings'] if f['category'] == 'Formatting & Structure')
        comment_res = client.post(
            f'/api/v1/analysis/findings/{target_fid}/comments',
            headers={'X-User-Id': 'usr-po-elec'},
            json={'text': 'Confirmed TBD placeholder on ITB page 1 — drafting corrigendum.'},
        )
        assert comment_res.status_code == 200
        assert len(comment_res.json()['finding']['comments']) == 1

        # Procurement Officer (no 'approve' perm on analysis-findings) must get HTTP 403 trying to Accept finding
        deny_approve = client.patch(
            f'/api/v1/analysis/findings/{target_fid}/review',
            headers={'X-User-Id': 'usr-po-elec'},
            json={'reviewerStatus': 'Accepted'},
        )
        assert deny_approve.status_code == 403

        # Mechanical Officer (different dept) must get HTTP 403 trying to view or review Procurement tender
        mech_deny = client.get(
            f'/api/v1/analysis/tenders/{tender_id}',
            headers={'X-User-Id': 'usr-po-mech'},
        )
        assert mech_deny.status_code == 403

        # Authorized Reviewer (Ananya Joshi: dept-proc scope + approve permission) approves finding
        ok_approve = client.patch(
            f'/api/v1/analysis/findings/{target_fid}/review',
            headers={'X-User-Id': 'usr-rev-proj'},
            json={'reviewerStatus': 'Accepted', 'reviewerRemarks': 'Validated formatting defect against ITB p.1.'},
        )
        assert ok_approve.status_code == 200
        assert ok_approve.json()['finding']['reviewerStatus'] == 'Accepted'
        assert ok_approve.json()['finding']['reviewerRemarks'] == 'Validated formatting defect against ITB p.1.'
