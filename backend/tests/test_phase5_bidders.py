from io import BytesIO
from pathlib import Path

from docx import Document
from fastapi.testclient import TestClient

from app.database import Base, SessionLocal, engine
from app.main import app
from tests.test_seed_fixtures import seed_test_fixtures


def _make_bidder_docx(pages: list[str]) -> bytes:
    doc = Document()
    for i, text in enumerate(pages):
        for ln in text.splitlines():
            doc.add_paragraph(ln)
        if i < len(pages) - 1:
            doc.add_page_break()
    buf = BytesIO()
    doc.save(buf)
    return buf.getvalue()


def test_phase5_multi_bidder_evaluation_evidence_deviations_and_two_envelope_security():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_test_fixtures(db)
    finally:
        db.close()

    with TestClient(app) as client:
        # 1. Tender Selection -> Requirement Matrix (13 checks)
        mat_res = client.get('/api/v1/bidders/requirement-matrix/tnd-373449', headers={'X-User-Id': 'usr-po-elec'})
        assert mat_res.status_code == 200, mat_res.text
        matrix = mat_res.json()['items']
        assert len(matrix) == 13
        expected_names = {
            'Company Registration',
            'Authorized Signatory',
            'Financial Turnover',
            'Similar Experience',
            'Technical Qualifications',
            'Certifications',
            'GST & Statutory Documents',
            'EMD / Bid Security',
            'Declarations',
            'Conflict of Interest',
            'Technical Specifications',
            'Deviations',
            'JV / Consortium Conditions',
        }
        assert {m['criterionName'] for m in matrix} == expected_names

        # 2. Upload Bidder A (Compliant Solo OEM Envelope-I + Sealed Envelope-II BOQ)
        bid_a_env1 = _make_bidder_docx([
            (
                'Bidder Company Registration & Signatory\n'
                'CIN U31900GJ2015PTC084412 Certificate of Incorporation Private Limited.\n'
                'Board Resolution & Power of Attorney for Authorized Signatory per Form F-1.\n'
                'Solo Bidder participating independently (Not a JV).\n'
                'Annual Turnover: INR 18.50 Cr audited in FY 2025-26.\n'
                'Executed Purchase Order for 14 Nos Commercial G16 C&I Gas Meters in last 5 years.\n'
                'OEM manufacturing plant declaration on Annexure-1A.\n'
                'Valid ISO 9001 and MID Module B & EN 1359 certificates enclosed.\n'
                'GSTIN: 24AAACA9988K1Z5 and Company PAN.\n'
                'EMD Bid Security: INR 1,85,000 Bank Guarantee via SBI.\n'
                'Form F-2 Unconditional Acceptance and Form F-3 Non-Blacklisting Declaration signed.\n'
                'Form F-4 Conflict of Interest Disclosure: No conflict declared.\n'
                'Technical Compliance with EN 1359 specifications confirmed. Nil Deviation Confirmed.\n'
            )
        ])
        up_a1 = client.post(
            '/api/v1/bidders/upload',
            headers={'X-User-Id': 'usr-po-elec'},
            data={'tender_id': 'tnd-373449', 'bidder_name': 'Alpha Metering India Pvt. Ltd.', 'envelope_type': 'Envelope-I'},
            files={'file': ('Alpha_Env1_TechBid.docx', bid_a_env1, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')},
        )
        assert up_a1.status_code == 201, up_a1.text
        bidder_a = up_a1.json()['bidder']
        bidder_a_id = bidder_a['id']
        assert len(bidder_a['criteria']) == 13
        crit_a = {c['criterionName']: c for c in bidder_a['criteria']}
        assert crit_a['Company Registration']['status'] == 'Pass'
        assert crit_a['Financial Turnover']['status'] == 'Pass'
        assert 'INR 18.50 Cr' in crit_a['Financial Turnover']['extractedValue']
        assert crit_a['Similar Experience']['status'] == 'Pass'
        assert crit_a['Deviations']['status'] == 'Pass'
        assert crit_a['JV / Consortium Conditions']['status'] == 'Not Applicable'
        assert bidder_a['evaluationStatus'] != 'Disqualified'  # Never auto-disqualified

        # Upload Bidder A Envelope-II Financial Quote
        bid_a_env2 = _make_bidder_docx([
            'Commercial Price Bid BOQ\nGrand Total Quoted Price: INR 1,64,50,000 excl GST.\nGST Rate: 18%.\n'
        ])
        up_a2 = client.post(
            '/api/v1/bidders/upload',
            headers={'X-User-Id': 'usr-po-elec'},
            data={
                'tender_id': 'tnd-373449',
                'bidder_name': 'Alpha Metering India Pvt. Ltd.',
                'envelope_type': 'Envelope-II',
                'bidder_id': bidder_a_id,
            },
            files={'file': ('Alpha_Env2_PriceBOQ.docx', bid_a_env2, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')},
        )
        assert up_a2.status_code == 201, up_a2.text
        # Confirm Envelope-II quote is NOT leaked on Envelope-I bidder listing!
        list_bidders = client.get('/api/v1/bidders?tender_id=tnd-373449', headers={'X-User-Id': 'usr-po-elec'}).json()['items']
        alpha_listed = next(b for b in list_bidders if b['id'] == bidder_a_id)
        assert '1,64,50,000' not in str(alpha_listed)
        assert alpha_listed['hasEnvelopeIIUploaded'] is True

        # 3. Upload Bidder B with known failures, missing docs, low turnover, PoC exclusion, MSE exemption & technical deviation
        bid_b_env1 = _make_bidder_docx([
            (
                'Company Legal Entity: Incorporated Private Limited.\n'
                'Annual Turnover: INR 0.45 Cr in FY 2025-26.\n'
                'Executed Trial Order PoC supply of 4 Nos meters.\n'
                'Udyam MSE Exemption Claimed for EMD Bid Security.\n'
                'Joint Venture Consortium Agreement attached with Lead Partner.\n'
                'Technical Exception: non-compliant 16 weeks instead of 10 weeks.\n'
                'Commercial Deviation Requested: modified advance payment terms.\n'
            )
        ])
        up_b1 = client.post(
            '/api/v1/bidders/upload',
            headers={'X-User-Id': 'usr-po-elec'},
            data={'tender_id': 'tnd-373449', 'bidder_name': 'Beta Flow Consortium', 'envelope_type': 'Envelope-I'},
            files={'file': ('Beta_Env1_TechBid.docx', bid_b_env1, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')},
        )
        assert up_b1.status_code == 201, up_b1.text
        bidder_b = up_b1.json()['bidder']
        crit_b = {c['criterionName']: c for c in bidder_b['criteria']}

        assert crit_b['Financial Turnover']['status'] == 'Fail'
        assert crit_b['Similar Experience']['status'] == 'Fail'
        assert crit_b['EMD / Bid Security']['status'] == 'Exemption Claimed'
        assert crit_b['JV / Consortium Conditions']['status'] == 'Review Required'
        assert crit_b['Technical Specifications']['status'] == 'Fail'
        assert crit_b['Deviations']['status'] == 'Clarification Required'
        assert crit_b['GST & Statutory Documents']['status'] == 'Missing Evidence'
        assert crit_b['Declarations']['status'] == 'Missing Evidence'
        assert len(bidder_b['missingDocuments']) >= 2
        assert len(bidder_b['technicalDeviations']) >= 1
        assert bidder_b['evaluationStatus'] != 'Disqualified'  # Never auto-disqualified!

        # 4. Verify actual extracted source evidence page matches Criterion evidenceRef & pageNumber
        doc_a_id = crit_a['Financial Turnover']['sourceDocId']
        ext_res = client.get(
            f'/api/v1/bidders/{bidder_a_id}/documents/{doc_a_id}/extraction',
            headers={'X-User-Id': 'usr-po-elec'},
        )
        assert ext_res.status_code == 200
        assert 'INR 18.50 Cr' in ext_res.json()['pages'][0]['content']

        # 5. Human Review Workflow & Permissions
        turn_id_b = crit_b['Financial Turnover']['id']
        # Procurement Officer can save reviewer comment / Clarification Sent
        c_res = client.patch(
            f'/api/v1/bidders/{bidder_b["id"]}/criteria/{turn_id_b}',
            headers={'X-User-Id': 'usr-po-elec'},
            json={'reviewerDecision': 'Clarification Sent', 'reviewerComment': 'Verified INR 0.45 Cr < 1.00 Cr BQC threshold; seeking audited group statement.'},
        )
        assert c_res.status_code == 200
        # Procurement Officer CANNOT commit 'Verified Pass' or Committee 'Approved' (HTTP 403)
        deny_pass = client.patch(
            f'/api/v1/bidders/{bidder_b["id"]}/criteria/{turn_id_b}',
            headers={'X-User-Id': 'usr-po-elec'},
            json={'reviewerDecision': 'Verified Pass'},
        )
        assert deny_pass.status_code == 403

        # Authorized Reviewer (Ananya Joshi) CAN verify & accept exemption
        emd_id_b = crit_b['EMD / Bid Security']['id']
        ok_ex = client.patch(
            f'/api/v1/bidders/{bidder_b["id"]}/criteria/{emd_id_b}',
            headers={'X-User-Id': 'usr-rev-proj'},
            json={'reviewerDecision': 'Accepted Exemption', 'reviewerComment': 'Udyam micro-enterprise manufacturing certificate verified.'},
        )
        assert ok_ex.status_code == 200

        # 6. Two-Envelope Security & Cross-Dept Isolation
        # Procurement Officer (no approve perm & tender bidders not all Approved) MUST get HTTP 403 on Envelope-II!
        seal_res = client.get('/api/v1/bidders/financial/tnd-373449', headers={'X-User-Id': 'usr-po-elec'})
        assert seal_res.status_code == 403

        # Cross-department Mechanical officer cannot inspect tnd-373449 bidders
        cross_res = client.get('/api/v1/bidders?tender_id=tnd-373449', headers={'X-User-Id': 'usr-po-mech'})
        assert cross_res.status_code == 403

        # Senior Officer / Authorized Reviewer with approve permission unlocks Envelope-II cleanly
        unlock_res = client.get('/api/v1/bidders/financial/tnd-373449', headers={'X-User-Id': 'usr-senior'})
        assert unlock_res.status_code == 200
        alpha_fin = next(i for i in unlock_res.json()['items'] if i['bidderId'] == bidder_a_id)
        assert '1,64,50,000' in alpha_fin['financialBidSummary']['quotedTotalLabel']
