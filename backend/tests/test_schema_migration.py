import json
from pathlib import Path
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import Session

from app.database import Base, ensure_schema_columns
from app.main import app
from app.models import (
    BidderCriterionModel,
    ComplianceFindingModel,
    KnowledgeDocumentModel,
    TenderModel,
)


def test_ensure_schema_columns_upgrades_legacy_tables(tmp_path: Path) -> None:
    db_file = tmp_path / 'legacy_upgrade.db'
    eng = create_engine(f'sqlite:///{db_file.as_posix()}', connect_args={'check_same_thread': False})

    # Simulate pre-Policy-Engine production tables lacking newer columns
    with eng.begin() as conn:
        conn.execute(text("""
            CREATE TABLE departments (
                id VARCHAR(64) PRIMARY KEY,
                code VARCHAR(24) NOT NULL UNIQUE,
                name VARCHAR(120) NOT NULL,
                head_name VARCHAR(120) NOT NULL,
                head_id VARCHAR(64) NOT NULL,
                active BOOLEAN NOT NULL
            )
        """))
        conn.execute(text("""
            CREATE TABLE tenders (
                id VARCHAR(64) PRIMARY KEY,
                reference_no VARCHAR(80) NOT NULL UNIQUE,
                title TEXT NOT NULL,
                department_id VARCHAR(64) NOT NULL,
                category VARCHAR(160) NOT NULL,
                estimated_value_cr FLOAT NOT NULL,
                submission_deadline VARCHAR(32) NOT NULL,
                document_status VARCHAR(48) NOT NULL,
                analysis_status VARCHAR(48) NOT NULL,
                assigned_officer VARCHAR(120) NOT NULL,
                last_updated VARCHAR(40) NOT NULL,
                overdue_review BOOLEAN NOT NULL,
                rule_references_json JSON NOT NULL,
                comments_json JSON NOT NULL,
                created_at DATETIME NOT NULL
            )
        """))
        conn.execute(text("""
            CREATE TABLE knowledge_documents (
                id VARCHAR(64) PRIMARY KEY,
                name VARCHAR(260) NOT NULL,
                doc_type VARCHAR(80) NOT NULL,
                issuing_authority VARCHAR(180) NOT NULL,
                jurisdiction VARCHAR(180) NOT NULL,
                department VARCHAR(120) NOT NULL,
                rule_reference VARCHAR(120) NOT NULL,
                effective_date VARCHAR(32) NOT NULL,
                expiry_date VARCHAR(32) NOT NULL,
                version VARCHAR(24) NOT NULL,
                approval_status VARCHAR(48) NOT NULL,
                processing_status VARCHAR(32) NOT NULL,
                owner VARCHAR(120) NOT NULL,
                uploaded_by VARCHAR(120) NOT NULL,
                last_updated VARCHAR(40) NOT NULL,
                file_name VARCHAR(260) NOT NULL,
                file_format VARCHAR(16) NOT NULL,
                procurement_categories_json JSON NOT NULL,
                keywords_json JSON NOT NULL,
                summary TEXT NOT NULL,
                applicability_json JSON NOT NULL,
                sample_pages_json JSON NOT NULL,
                storage_mode VARCHAR(48) NOT NULL,
                extraction_mode VARCHAR(48) NOT NULL,
                blob_key VARCHAR(400) NOT NULL,
                blob_uri VARCHAR(600) NOT NULL,
                sha256 VARCHAR(80) NOT NULL,
                error_message TEXT
            )
        """))
        conn.execute(text("""
            CREATE TABLE compliance_findings (
                id VARCHAR(80) PRIMARY KEY,
                tender_id VARCHAR(64) NOT NULL,
                run_id VARCHAR(80),
                document_id VARCHAR(80) NOT NULL,
                document_ref VARCHAR(260) NOT NULL,
                category VARCHAR(80) NOT NULL,
                severity VARCHAR(24) NOT NULL,
                status VARCHAR(24) NOT NULL,
                page_number INTEGER NOT NULL,
                clause_number VARCHAR(180) NOT NULL,
                description TEXT NOT NULL,
                explanation TEXT NOT NULL,
                supporting_evidence TEXT NOT NULL,
                applicable_rule_ref VARCHAR(180) NOT NULL,
                applicable_kb_id VARCHAR(64),
                suggested_correction TEXT NOT NULL,
                confidence_score INTEGER NOT NULL,
                reviewer_status VARCHAR(48) NOT NULL,
                assigned_reviewer VARCHAR(120) NOT NULL,
                reviewer_remarks TEXT NOT NULL,
                is_ai_generated BOOLEAN NOT NULL,
                analysis_source VARCHAR(48) NOT NULL,
                comments_json JSON NOT NULL,
                updated_at DATETIME NOT NULL
            )
        """))
        conn.execute(text("""
            CREATE TABLE bidder_criteria (
                id VARCHAR(80) PRIMARY KEY,
                bidder_id VARCHAR(80) NOT NULL,
                criterion_name VARCHAR(140) NOT NULL,
                requirement TEXT NOT NULL,
                tender_clause VARCHAR(120) NOT NULL,
                submitted_info TEXT NOT NULL,
                extracted_value VARCHAR(220) NOT NULL,
                evidence_ref VARCHAR(260) NOT NULL,
                source_doc_id VARCHAR(80) NOT NULL,
                page_number INTEGER,
                status VARCHAR(40) NOT NULL,
                explanation TEXT NOT NULL,
                confidence_score INTEGER NOT NULL,
                reviewer_decision VARCHAR(48) NOT NULL,
                reviewer_comment TEXT NOT NULL,
                comments_json JSON NOT NULL
            )
        """))
        conn.execute(text(
            "INSERT INTO departments VALUES ('dept-elec', 'ELEC', 'Electrical', 'Head', 'usr-head', 1)"
        ))
        conn.execute(text("""
            INSERT INTO tenders VALUES (
                'tnd-1', 'GEL/ELEC/2026/001', 'Legacy Tender', 'dept-elec', 'Electrical',
                10.5, '2026-12-30', 'Processed', 'Not Started', 'Officer', '2026-12-01',
                0, '[]', '[]', CURRENT_TIMESTAMP
            )
        """))
        conn.execute(text("""
            INSERT INTO knowledge_documents VALUES (
                'kb-1', 'Legacy Policy', 'Procurement Rule', 'GEL', 'Gujarat', 'ALL',
                'GEL-POL-1', '2025-01-01', '2027-01-01', 'v1.0', 'Approved', 'Processed',
                'Owner', 'Uploader', '2025-01-01', 'pol.pdf', 'PDF', '[]', '[]', '', '{}',
                '[]', 'local', 'fallback', '', '', '', NULL
            )
        """))

    Base.metadata.create_all(bind=eng)
    added_first = ensure_schema_columns(eng)
    added_second = ensure_schema_columns(eng)

    assert 'tenders.procurement_category' in added_first
    assert 'tenders.classification_confirmed' in added_first
    assert 'knowledge_documents.policy_category' in added_first
    assert 'compliance_findings.applicable_policy_version' in added_first
    assert 'bidder_criteria.applicable_policy_ref' in added_first
    assert added_second == []

    inspector = inspect(eng)
    tender_cols = {c['name'] for c in inspector.get_columns('tenders')}
    assert {'procurement_category', 'procurement_type', 'procurement_method', 'location_jurisdiction'}.issubset(tender_cols)

    with Session(eng) as session:
        tenders = session.query(TenderModel).all()
        kbs = session.query(KnowledgeDocumentModel).all()
        findings = session.query(ComplianceFindingModel).all()
        criteria = session.query(BidderCriterionModel).all()
        assert len(tenders) == 1
        assert tenders[0].procurement_category == 'General'
        assert len(kbs) == 1
        assert kbs[0].policy_category == 'Global Procurement Policies'
        assert findings == []
        assert criteria == []


def test_swagger_and_core_endpoints_return_200() -> None:
    with TestClient(app) as client:
        for path in ('/docs', '/api/docs', '/redoc'):
            resp = client.get(path)
            assert resp.status_code == 200, f'{path} failed with {resp.status_code}'
            assert 'swagger-ui' in resp.text.lower() or 'redoc' in resp.text.lower()

        for path in ('/openapi.json', '/api/openapi.json'):
            resp = client.get(path)
            assert resp.status_code == 200
            payload = json.loads(resp.text)
            assert payload['info']['title'].startswith('Gujarat Energy Limited')
            assert len(payload['paths']) > 10

        headers = {'X-User-Id': 'usr-super'}
        for path in (
            '/api/v1/health/ready',
            '/api/v1/system/integrations',
            '/api/v1/tenders',
            '/api/v1/knowledge',
            '/api/v1/policies/dashboard',
            '/api/v1/workflow/dashboard',
        ):
            resp = client.get(path, headers=headers)
            assert resp.status_code == 200, f'{path} returned {resp.status_code}: {resp.text}'


def test_sync_rbac_resolves_duplicate_email_emp_code_and_dept_code() -> None:
    with TestClient(app) as client:
        # Step 1: Seed an earlier user & department with code ELE and email mitul@empiryx.com
        r1 = client.post(
            '/api/v1/system/sync-rbac',
            json={
                'departments': [{'id': 'dept-old-ele', 'code': 'ELE', 'name': 'Electrical Old', 'headName': 'H1', 'active': True}],
                'roles': [{'id': 'role-custom', 'name': 'Custom Officer', 'permissions': [{'menuId': 'tender-list', 'actions': ['view', 'edit']}]}],
                'users': [{
                    'id': 'usr-old-mitul',
                    'name': 'Mitul Old',
                    'title': 'Officer',
                    'email': 'mitul@empiryx.com',
                    'employeeCode': 'GEL-1660',
                    'departmentIds': ['dept-old-ele'],
                    'roleIds': ['role-custom'],
                    'status': 'active',
                    'orgWideAccess': False,
                }],
            },
        )
        assert r1.status_code == 200

        # Step 2: Sync a replacement user/dept with the SAME email/employeeCode/dept code (re-created user ID)
        r2 = client.post(
            '/api/v1/system/sync-rbac',
            json={
                'departments': [{'id': 'dept-new-ele', 'code': 'ELE', 'name': 'Electrical New', 'headName': 'H2', 'active': True}],
                'roles': [{'id': 'role-custom', 'name': 'Custom Officer', 'permissions': [{'menuId': 'tender-list', 'actions': ['view', 'edit']}]}],
                'users': [{
                    'id': 'usr-1797923876440',
                    'name': 'Mitul New',
                    'title': 'Officer',
                    'email': 'mitul@empiryx.com',
                    'employeeCode': 'GEL-1660',
                    'departmentIds': ['dept-new-ele'],
                    'roleIds': ['role-custom'],
                    'status': 'active',
                    'orgWideAccess': False,
                }],
            },
        )
        assert r2.status_code == 200

        # Newly synced user must now authenticate cleanly via X-User-Id
        tenders_resp = client.get('/api/v1/tenders', headers={'X-User-Id': 'usr-1797923876440'})
        assert tenders_resp.status_code == 200, tenders_resp.text


def test_dynamic_login_superadmin_and_created_user() -> None:
    from app.database import SessionLocal
    from app.models import UserModel
    from app.seed import seed_database

    with TestClient(app) as client:
        # Simulate legacy DB row without password hash and confirm seed_database upgrades it
        db = SessionLocal()
        try:
            super_u = db.query(UserModel).filter(UserModel.id == 'usr-super').first()
            assert super_u is not None
            super_u.name = 'Rajeshwar Mehta'
            super_u.initials = 'RM'
            super_u.email = 'r.mehta@gujarat-energy.com'
            super_u.password_hash = ''
            db.commit()
            seed_database(db)
            db.refresh(super_u)
            assert super_u.name == 'Kunal Badhwar'
            assert super_u.initials == 'KB'
            assert super_u.email == 'superadmin@gujarat-energy.com'
            assert super_u.password_hash.startswith('pbkdf2_sha256$')
        finally:
            db.close()

        # Empty or wrong password must fail (no direct sign-in bypass)
        empty_res = client.post('/api/v1/auth/login', json={'identifier': 'superadmin@gujarat-energy.com', 'password': ''})
        assert empty_res.status_code == 400

        bad_res = client.post('/api/v1/auth/login', json={'identifier': 'superadmin@gujarat-energy.com', 'password': 'WrongPassword'})
        assert bad_res.status_code == 401

        # Superadmin login succeeds with configured password
        ok_res = client.post('/api/v1/auth/login', json={'identifier': 'superadmin@gujarat-energy.com', 'password': 'Admin@147852'})
        assert ok_res.status_code == 200
        body = ok_res.json()
        assert body['user']['id'] == 'usr-super'
        assert 'password_hash' not in body['user']

        # Superadmin creates a new user with an initial password
        sync_res = client.post(
            '/api/v1/system/sync-rbac',
            headers={'X-User-Id': 'usr-super'},
            json={
                'departments': [{'id': 'dept-elec-dyn', 'code': 'EL1', 'name': 'Electrical Dyn', 'headName': 'H', 'active': True}],
                'roles': [{'id': 'role-po-dyn', 'name': 'PO Dyn', 'permissions': [{'menuId': 'tender-list', 'actions': ['view']}]}],
                'users': [
                    body['user'],
                    {
                        'id': 'usr-dyn-created',
                        'name': 'Meera Patel',
                        'title': 'Procurement Officer',
                        'email': 'meera.patel@gujarat-energy.com',
                        'employeeCode': 'GEL-2501',
                        'departmentIds': ['dept-elec-dyn'],
                        'roleIds': ['role-po-dyn'],
                        'status': 'active',
                        'orgWideAccess': False,
                        'password': 'UserPass@2026',
                    },
                ],
            },
        )
        assert sync_res.status_code == 200

        # Newly created user logs in dynamically with their credentials
        user_login = client.post('/api/v1/auth/login', json={'identifier': 'meera.patel@gujarat-energy.com', 'password': 'UserPass@2026'})
        assert user_login.status_code == 200
        assert user_login.json()['user']['id'] == 'usr-dyn-created'


def test_saved_tender_multiple_document_upload() -> None:
    with TestClient(app) as client:
        sync_res = client.post(
            '/api/v1/system/sync-rbac',
            headers={'X-User-Id': 'usr-super'},
            json={
                'departments': [{'id': 'dept-multi', 'code': 'MUL', 'name': 'Multi Upload Dept', 'headName': 'H', 'active': True}],
                'roles': [
                    {
                        'id': 'role-multi-po',
                        'name': 'Multi PO',
                        'permissions': [{'menuId': 'tender-list', 'actions': ['view', 'create', 'edit']}],
                    }
                ],
                'users': [
                    {
                        'id': 'usr-super',
                        'name': 'Super Administrator',
                        'title': 'System Administrator',
                        'email': 'superadmin@gujarat-energy.com',
                        'employeeCode': 'GEL-0001',
                        'departmentIds': ['dept-multi'],
                        'roleIds': ['role-super-admin'],
                        'status': 'active',
                        'orgWideAccess': True,
                    }
                ],
            },
        )
        assert sync_res.status_code == 200

        reg_res = client.post(
            '/api/v1/tenders',
            headers={'X-User-Id': 'usr-super'},
            json={
                'referenceNo': 'GEL/MULTI/2026/001',
                'title': 'Multi-Document Tender Upload Test',
                'departmentId': 'dept-multi',
                'category': 'Electrical & Substation',
                'procurementCategory': 'Electrical & Substation',
                'procurementType': 'Goods',
                'procurementMethod': 'Open Competitive',
                'estimatedValueCr': 18.5,
                'submissionDeadline': '2026-12-30',
                'assignedOfficer': 'Super Administrator',
            },
        )
        assert reg_res.status_code in (200, 201), reg_res.text
        tender_id = reg_res.json()['id']

        files_to_upload = [
            ('01_NIT_Notice.pdf', b'%PDF-1.4\nNIT Notice Content', 'application/pdf'),
            ('02_Technical_Specs.pdf', b'%PDF-1.4\nTechnical Specs Content', 'application/pdf'),
            ('03_BOQ_Schedule.pdf', b'%PDF-1.4\nBOQ Schedule Content', 'application/pdf'),
        ]
        uploaded_ids = set()
        for fname, content, ctype in files_to_upload:
            up_res = client.post(
                f'/api/v1/tenders/{tender_id}/documents',
                headers={'X-User-Id': 'usr-super'},
                data={'notes': 'Batch tender package upload'},
                files={'file': (fname, content, ctype)},
            )
            assert up_res.status_code in (200, 201), up_res.text
            body = up_res.json()
            assert body['documentId'] not in uploaded_ids
            uploaded_ids.add(body['documentId'])

        detail_res = client.get(f'/api/v1/tenders/{tender_id}', headers={'X-User-Id': 'usr-super'})
        assert detail_res.status_code == 200
        doc_names = {d['name'] for d in detail_res.json()['documents']}
        assert {'01_NIT_Notice.pdf', '02_Technical_Specs.pdf', '03_BOQ_Schedule.pdf'}.issubset(doc_names)


def test_seed_cleans_legacy_azure_di_and_author_strings() -> None:
    from app.database import SessionLocal
    from app.models import DocumentChunkModel, DocumentExtractionModel, KnowledgeDocumentModel
    from app.seed import seed_database

    db = SessionLocal()
    try:
        kb = KnowledgeDocumentModel(
            id='kb-legacy-clean',
            name='Legacy Policy Azure DI Clean Test',
            doc_type='Global Procurement Policies',
            policy_category='Global Procurement Policies',
            issuing_authority='GEL',
            jurisdiction='Gujarat State',
            department='All Departments',
            rule_reference='GEL-LEGACY-CLEAN-01',
            effective_date='2026-01-01',
            expiry_date='2028-01-01',
            version='v1.0',
            approval_status='Approved',
            owner='Rajeshwar Mehta',
            uploaded_by='Rajeshwar Mehta',
            last_updated='2026-12-22',
            file_name='legacy.pdf',
            file_format='PDF',
            sample_pages_json=[{'pageNumber': 1, 'heading': 'Azure DI Page 1 (legacy.pdf)', 'content': 'Body'}],
        )
        ext = DocumentExtractionModel(
            owner_type='kb_doc',
            owner_doc_id='kb-legacy-clean',
            version='v1.0',
            file_name='legacy.pdf',
            file_format='PDF',
            status='Processed',
            storage_mode='azure_blob',
            extraction_mode='azure_document_intelligence',
            pages_json=[{'pageNumber': 2, 'heading': 'Azure DI Page 2 (legacy.pdf)', 'content': 'Body'}],
            tables_json=[{'tableIndex': 1, 'pageNumber': 2, 'title': 'Azure DI Table 1 (Page 2)', 'headers': ['A'], 'rows': [['1']]}],
        )
        chunk = DocumentChunkModel(
            id='kb-legacy-clean:v1.0:0',
            owner_type='kb_doc',
            owner_doc_id='kb-legacy-clean',
            document_name='Legacy Policy',
            version='v1.0',
            department_id='ALL',
            department_name='All Departments',
            page_number=2,
            chunk_index=0,
            section_heading='Azure DI Page 2 (legacy.pdf)',
            content='Body',
        )
        db.add_all([kb, ext, chunk])
        db.commit()

        seed_database(db)
        db.refresh(kb)
        db.refresh(ext)
        db.refresh(chunk)

        assert kb.uploaded_by == 'Kunal Badhwar'
        assert kb.owner == 'Kunal Badhwar'
        assert kb.sample_pages_json[0]['heading'] == 'Page 1 (legacy.pdf)'
        assert ext.pages_json[0]['heading'] == 'Page 2 (legacy.pdf)'
        assert ext.tables_json[0]['title'] == 'Table 1 (Page 2)'
        assert chunk.section_heading == 'Page 2 (legacy.pdf)'
    finally:
        db.close()
