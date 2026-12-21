from io import BytesIO
from pathlib import Path
import time

from docx import Document as DocxDocument
from fastapi.testclient import TestClient
from openpyxl import Workbook
import pytest

from app.database import Base, SessionLocal, engine
from app.main import app
from tests.test_seed_fixtures import seed_test_fixtures


@pytest.fixture(scope='module')
def client():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_test_fixtures(db)
    finally:
        db.close()

    with TestClient(app) as c:
        yield c


def _make_docx_bytes() -> bytes:
    doc = DocxDocument()
    doc.add_heading('Gujarat Energy Limited — BQC Addendum', level=1)
    doc.add_paragraph('Clause 4.1: All C&I Meters G6-G25 require MID Module B & D certificates.')
    table = doc.add_table(rows=3, cols=3)
    headers = ['Item', 'Meter Size', 'Qty (EA)']
    rows = [['10', 'G10 Diaphragm + EVC', '4'], ['20', 'G16 Diaphragm + EVC', '6']]
    for col, text in enumerate(headers):
        table.rows[0].cells[col].text = text
    for r_idx, row in enumerate(rows, start=1):
        for col, text in enumerate(row):
            table.rows[r_idx].cells[col].text = text
    buf = BytesIO()
    doc.save(buf)
    return buf.getvalue()


def _make_xlsx_bytes() -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = 'SOR_BOQ'
    ws.append(['SOR Line', 'Material Code', 'Description', 'Qty', 'UOM'])
    ws.append(['10', 'MTR-G16-EVC', 'C&I Gas Meter G16 Integral EVC', 6, 'EA'])
    ws.append(['20', 'MTR-G25-EVC', 'C&I Gas Meter G25 Integral EVC', 3, 'EA'])
    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue()


def _wait_for_extraction(client: TestClient, url: str, headers: dict, attempts: int = 15):
    for _ in range(attempts):
        res = client.get(url, headers=headers)
        if res.status_code == 200:
            body = res.json()
            if body['status'] in ('Processed', 'Failed'):
                return body
        time.sleep(0.05)
    return client.get(url, headers=headers).json()


def test_integration_status_explicit_mock_labels(client: TestClient):
    res = client.get('/api/v1/system/integrations')
    assert res.status_code == 200
    data = res.json()
    assert data['blob_storage_mode'] in ('azure_blob', 'mock_local_fallback')
    assert data['extraction_mode'] in ('azure_document_intelligence', 'mock_fallback_parser')


def test_department_permissions_enforced_on_backend(client: TestClient):
    # Pooja Nair has PROC + ELEC -> sees 373449 only, blocked from 369047 (MECH)
    r_pooja = client.get('/api/v1/tenders', headers={'X-User-Id': 'usr-po-elec'})
    assert r_pooja.status_code == 200
    ids_pooja = [t['id'] for t in r_pooja.json()['items']]
    assert 'tnd-373449' in ids_pooja
    assert 'tnd-369047' not in ids_pooja

    r_cross = client.get('/api/v1/tenders/tnd-369047', headers={'X-User-Id': 'usr-po-elec'})
    assert r_cross.status_code == 403

    # Auditor (Vikramaditya) is read-only -> cannot upload or approve
    r_aud_upload = client.post(
        '/api/v1/tenders/tnd-373449/documents',
        headers={'X-User-Id': 'usr-aud-fin'},
        files={'file': ('unauth.docx', _make_docx_bytes(), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')},
    )
    assert r_aud_upload.status_code == 403


def test_tender_upload_extraction_version_and_boq(client: TestClient):
    real_pdf_path = Path(
        r'C:\Users\MITUL\.gemini\antigravity\brain\3d813a89-e3f5-4ec6-8796-4566454d640c\scratch\zip1\PDF\Section III-SOR-Meters with corrected volume.pdf'
    )
    pdf_bytes = real_pdf_path.read_bytes() if real_pdf_path.exists() else None
    if pdf_bytes:
        up = client.post(
            '/api/v1/tenders/tnd-373449/documents',
            headers={'X-User-Id': 'usr-po-elec'},
            files={'file': ('Section_III_SOR_Verify.pdf', pdf_bytes, 'application/pdf')},
            data={'notes': 'Real NIT SOR PDF extraction verification'},
        )
        assert up.status_code == 201
        doc_id = up.json()['documentId']
        ext = _wait_for_extraction(client, f'/api/v1/tenders/tnd-373449/documents/{doc_id}/extraction', {'X-User-Id': 'usr-po-elec'})
        assert ext['status'] == 'Processed'
        assert ext['pageCount'] >= 1
        assert ext['isMockExtraction'] is True
        assert any('G10' in p['content'] or 'Meter' in p['content'] for p in ext['pages'])

        # Upload v2.0 DOCX as new version for same document
        up_v2 = client.post(
            f'/api/v1/tenders/tnd-373449/documents/{doc_id}/versions',
            headers={'X-User-Id': 'usr-po-elec'},
            files={'file': ('Section_III_SOR_Verify.docx', _make_docx_bytes(), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')},
            data={'notes': 'v2.0 BOQ addendum'},
        )
        assert up_v2.status_code == 201
        assert up_v2.json()['version'] == 'v2.0'
        ext_v2 = _wait_for_extraction(client, f'/api/v1/tenders/tnd-373449/documents/{doc_id}/extraction?version=v2.0', {'X-User-Id': 'usr-po-elec'})
        assert ext_v2['status'] == 'Processed'
        assert ext_v2['tableCount'] >= 1
        assert len(ext_v2['tables'][0]['rows']) == 2

    # Upload XLSX BOQ workbook
    up_xlsx = client.post(
        '/api/v1/tenders/tnd-373449/documents',
        headers={'X-User-Id': 'usr-po-elec'},
        files={'file': ('Meter_SOR_BOQ_2026.xlsx', _make_xlsx_bytes(), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')},
        data={'notes': 'XLSX BOQ workbook'},
    )
    assert up_xlsx.status_code == 201
    xlsx_doc_id = up_xlsx.json()['documentId']
    ext_xlsx = _wait_for_extraction(client, f'/api/v1/tenders/tnd-373449/documents/{xlsx_doc_id}/extraction', {'X-User-Id': 'usr-po-elec'})
    assert ext_xlsx['status'] == 'Processed'
    assert ext_xlsx['tables'][0]['title'] == 'BOQ / Sheet: SOR_BOQ'


def test_knowledge_upload_version_approve_and_reject(client: TestClient):
    up = client.post(
        '/api/v1/knowledge/upload',
        headers={'X-User-Id': 'usr-po-elec'},
        files={'file': ('GEL_Meter_SOP.docx', _make_docx_bytes(), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')},
        data={
            'name': 'GEL C&I Meter Calibration SOP',
            'docType': 'Internal Policy',
            'ruleReference': 'GEL-SOP-CI-2026',
            'issuingAuthority': 'GEL Technical Services',
            'jurisdiction': 'Gujarat & Punjab',
            'department': 'Procurement',
            'effectiveDate': '2026-12-21',
            'expiryDate': '2027-12-31',
            'version': 'v1.0',
            'summary': 'SOP for integral EVC factory calibration.',
            'submitForApproval': 'true',
        },
    )
    assert up.status_code == 201
    kb_id = up.json()['id']

    ext = _wait_for_extraction(client, f'/api/v1/knowledge/{kb_id}/extraction', {'X-User-Id': 'usr-rev-proj'})
    assert ext['status'] == 'Processed'
    assert len(ext['pages']) >= 1

    # Procurement Officer lacks approve permission -> HTTP 403
    unauth_app = client.post(
        f'/api/v1/knowledge/{kb_id}/review',
        headers={'X-User-Id': 'usr-po-elec'},
        json={'decision': 'Approved', 'comments': 'Self approval attempt'},
    )
    assert unauth_app.status_code == 403

    # Reviewer rejects first, then approves new v2.0
    rej = client.post(
        f'/api/v1/knowledge/{kb_id}/review',
        headers={'X-User-Id': 'usr-rev-proj'},
        json={'decision': 'Rejected', 'comments': 'Attach NABL calibration table'},
    )
    assert rej.status_code == 200
    assert rej.json()['approvalStatus'] == 'Rejected'

    ver2 = client.post(
        f'/api/v1/knowledge/{kb_id}/versions',
        headers={'X-User-Id': 'usr-po-elec'},
        files={'file': ('GEL_Meter_SOP_v2.xlsx', _make_xlsx_bytes(), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')},
        data={'version': 'v2.0', 'effectiveDate': '2026-12-22', 'notes': 'Added NABL schedule'},
    )
    assert ver2.status_code == 201
    assert len(ver2.json()['versions']) == 2

    app_res = client.post(
        f'/api/v1/knowledge/{kb_id}/review',
        headers={'X-User-Id': 'usr-rev-proj'},
        json={'decision': 'Approved', 'comments': 'Verified v2.0 BOQ/NABL table'},
    )
    assert app_res.status_code == 200
    assert app_res.json()['approvalStatus'] == 'Approved'


def test_error_handling_corrupt_and_invalid_files(client: TestClient):
    # Unsupported file format -> HTTP 400
    bad_ext = client.post(
        '/api/v1/tenders/tnd-373449/documents',
        headers={'X-User-Id': 'usr-po-elec'},
        files={'file': ('malware.exe', b'MZ...', 'application/octet-stream')},
    )
    assert bad_ext.status_code == 400

    # Corrupt PDF -> accepted into Blob, then background worker marks extraction Failed with message
    corrupt = client.post(
        '/api/v1/tenders/tnd-373449/documents',
        headers={'X-User-Id': 'usr-po-elec'},
        files={'file': ('corrupt_scan.pdf', b'NOT_A_REAL_PDF_STREAM', 'application/pdf')},
    )
    assert corrupt.status_code == 201
    doc_id = corrupt.json()['documentId']
    ext = _wait_for_extraction(client, f'/api/v1/tenders/tnd-373449/documents/{doc_id}/extraction', {'X-User-Id': 'usr-po-elec'})
    assert ext['status'] == 'Failed'
    assert 'Invalid PDF binary signature' in (ext['errorMessage'] or '')
