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
