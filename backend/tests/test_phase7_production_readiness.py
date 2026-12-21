from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import socket
import sqlite3
import threading
import time

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient
import jwt
import pytest
import uvicorn

from app.config import get_settings
from app.database import Base, SessionLocal, engine
from app.main import app
from app.models import (
    AuditLogModel,
    BidderSubmissionModel,
    ComplianceFindingModel,
    DepartmentModel,
    DepartmentTaskModel,
    DocumentChunkModel,
    DocumentExtractionModel,
    KnowledgeDocumentModel,
    RoleModel,
    TenderDocumentModel,
    TenderModel,
    UserModel,
)
from app.schemas import RagChatRequest
from app.seed import seed_database
from app.services.rag_service import execute_rag_chat, index_document_into_pgvector
from app.worker import run_worker_once
from scripts.backup_restore import backup_sqlite, restore_sqlite
from scripts.load_test import run_concurrent_load_test
from tests.test_phase3_rag_guardrails import DeterministicTestChat, DeterministicTestEmbedder
from tests.test_seed_fixtures import seed_test_fixtures


class FailingChatBackend:
    def generate(self, system_prompt: str, user_prompt: str) -> str:
        raise RuntimeError('Simulated Azure OpenAI 429 RateLimitError')


@pytest.fixture(scope='module')
def phase7_db():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_test_fixtures(db)
        yield db
    finally:
        db.close()


def test_phase7_health_probes_and_prometheus_metrics(phase7_db):
    with TestClient(app) as client:
        live = client.get('/api/v1/health/live')
        assert live.status_code == 200
        assert live.json()['status'] == 'alive'

        ready = client.get('/api/v1/health/ready')
        assert ready.status_code == 200
        assert ready.json()['status'] == 'ready'
        assert ready.json()['runtime']['dbUp'] is True

        # Trigger a corrupt file upload so worker records both failure and metrics
        bad = client.post(
            '/api/v1/tenders/tnd-373449/documents',
            headers={'X-User-Id': 'usr-po-elec'},
            files={'file': ('corrupt_scan.pdf', b'NOT_A_VALID_PDF', 'application/pdf')},
            data={'notes': 'Corrupt failure metric check'},
        )
        assert bad.status_code == 201
        time.sleep(0.5)

        # Trigger valid queued extraction processed via standalone worker.py entrypoint
        ok_up = client.post(
            '/api/v1/tenders/tnd-373449/documents',
            headers={'X-User-Id': 'usr-po-elec'},
            files={'file': ('valid_spec.docx', b'CorruptOnPurposeIfNotDocx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')},
            data={'notes': 'Worker failure metric check'},
        )
        assert ok_up.status_code == 201
        # Force an extraction row into Uploaded to prove standalone worker polling works
        db = SessionLocal()
        try:
            ext = (
                db.query(DocumentExtractionModel)
                .filter(DocumentExtractionModel.owner_doc_id == ok_up.json()['documentId'])
                .first()
            )
            if ext:
                ext.status = 'Uploaded'
                db.commit()
        finally:
            db.close()
        processed = run_worker_once()
        assert processed >= 1

        # Trigger RAG metrics (both token success and LLM error) cleanly in isolated unit context
        db = SessionLocal()
        try:
            from app.core.security import build_user_context

            ctx = build_user_context(db, 'usr-po-elec')
            doc = db.query(TenderDocumentModel).filter(TenderDocumentModel.tender_id == 'tnd-373449').first()
            assert doc is not None
            ext = db.query(DocumentExtractionModel).filter(DocumentExtractionModel.owner_doc_id == doc.id).first()
            if ext:
                db.query(DocumentChunkModel).filter(DocumentChunkModel.owner_doc_id == doc.id).delete()
                db.commit()
                index_document_into_pgvector(
                    db, owner_type='tender_doc', owner_doc_id=doc.id, version=ext.version, embedder=DeterministicTestEmbedder()
                )
            rag_ok = execute_rag_chat(
                db,
                ctx,
                RagChatRequest(query='What are MID 2014/32/EU requirements?', tenderId='tnd-373449'),
                embedder=DeterministicTestEmbedder(),
                chat_backend=DeterministicTestChat(),
                bypass_credential_gate_for_test=True,
            )
            assert rag_ok.status == 'ok'
            with pytest.raises(RuntimeError):
                execute_rag_chat(
                    db,
                    ctx,
                    RagChatRequest(query='What are MID 2014/32/EU requirements?', tenderId='tnd-373449'),
                    embedder=DeterministicTestEmbedder(),
                    chat_backend=FailingChatBackend(),
                    bypass_credential_gate_for_test=True,
                )
        finally:
            db.close()

        metrics_res = client.get('/metrics')
        assert metrics_res.status_code == 200
        body = metrics_res.text
        for expected_metric in (
            'gel_http_requests_total',
            'gel_http_request_duration_seconds',
            'gel_http_errors_total',
            'gel_process_cpu_percent',
            'gel_process_memory_rss_bytes',
            'gel_system_cpu_percent',
            'gel_system_memory_percent',
            'gel_container_health_status',
            'gel_db_health_up',
            'gel_db_pool_connections_active',
            'gel_db_pool_size',
            'gel_background_jobs_total',
            'gel_background_jobs_in_progress',
            'gel_document_processing_failures_total',
            'gel_rag_requests_total',
            'gel_rag_retrieval_duration_seconds',
            'gel_rag_total_duration_seconds',
            'gel_llm_errors_total',
            'gel_llm_tokens_total',
        ):
            assert expected_metric in body, f'Missing Prometheus metric family: {expected_metric}'

        out_dir = Path(__file__).resolve().parent.parent / '.backups'
        out_dir.mkdir(parents=True, exist_ok=True)
        (out_dir / 'metrics_sample.txt').write_text(body, encoding='utf-8')


def test_phase7_entra_jwt_authentication_enforcement(phase7_db, monkeypatch):
    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    public_pem = private_key.public_key().public_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PublicFormat.SubjectPublicKeyInfo,
    ).decode('utf-8')
    wrong_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)

    tenant_id = '11111111-2222-3333-4444-555555555555'
    client_id = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
    issuer = f'https://login.microsoftonline.com/{tenant_id}/v2.0'

    monkeypatch.setenv('ENTRA_VALIDATION_ENABLED', 'true')
    monkeypatch.setenv('AZURE_ENTRA_TENANT_ID', tenant_id)
    monkeypatch.setenv('AZURE_ENTRA_CLIENT_ID', client_id)
    monkeypatch.setenv('JWT_PUBLIC_KEY_PEM', public_pem)
    get_settings.cache_clear()

    try:
        with TestClient(app) as client:
            # 1. Missing Bearer token -> 401
            no_auth = client.get('/api/v1/tenders')
            assert no_auth.status_code == 401

            # 2. Expired JWT -> 401
            now = datetime.now(timezone.utc)
            expired_tok = jwt.encode(
                {
                    'preferred_username': 'p.nair@gujarat-energy.com',
                    'aud': client_id,
                    'iss': issuer,
                    'exp': int((now - timedelta(minutes=10)).timestamp()),
                },
                private_key,
                algorithm='RS256',
            )
            exp_res = client.get('/api/v1/tenders', headers={'Authorization': f'Bearer {expired_tok}'})
            assert exp_res.status_code == 401

            # 3. Tampered / wrong signing key -> 401
            tampered_tok = jwt.encode(
                {
                    'preferred_username': 'p.nair@gujarat-energy.com',
                    'aud': client_id,
                    'iss': issuer,
                    'exp': int((now + timedelta(minutes=15)).timestamp()),
                },
                wrong_key,
                algorithm='RS256',
            )
            tamp_res = client.get('/api/v1/tenders', headers={'Authorization': f'Bearer {tampered_tok}'})
            assert tamp_res.status_code == 401

            # 4. Wrong audience -> 401
            wrong_aud = jwt.encode(
                {
                    'preferred_username': 'p.nair@gujarat-energy.com',
                    'aud': 'wrong-client-id',
                    'iss': issuer,
                    'exp': int((now + timedelta(minutes=15)).timestamp()),
                },
                private_key,
                algorithm='RS256',
            )
            aud_res = client.get('/api/v1/tenders', headers={'Authorization': f'Bearer {wrong_aud}'})
            assert aud_res.status_code == 401

            # 5. Valid Entra RS256 token -> 200 OK scoped to Pooja Nair
            valid_tok = jwt.encode(
                {
                    'preferred_username': 'p.nair@gujarat-energy.com',
                    'aud': client_id,
                    'iss': issuer,
                    'exp': int((now + timedelta(minutes=15)).timestamp()),
                },
                private_key,
                algorithm='RS256',
            )
            ok_res = client.get('/api/v1/tenders', headers={'Authorization': f'Bearer {valid_tok}'})
            assert ok_res.status_code == 200
            refs = [t['referenceNo'] for t in ok_res.json()['items']]
            assert 'GEL/C&I-METER/373449' in refs
            assert 'GEL/RPD-METER/369047' not in refs  # Department isolation still holds under Entra JWT!

            # 6. Deactivate user -> valid JWT gets 403 Forbidden
            db = SessionLocal()
            try:
                u = db.query(UserModel).filter(UserModel.id == 'usr-po-elec').first()
                assert u is not None
                u.status = 'inactive'
                db.commit()
            finally:
                db.close()

            inact_res = client.get('/api/v1/tenders', headers={'Authorization': f'Bearer {valid_tok}'})
            assert inact_res.status_code == 403

            # Restore active status cleanly
            db = SessionLocal()
            try:
                u = db.query(UserModel).filter(UserModel.id == 'usr-po-elec').first()
                if u:
                    u.status = 'active'
                    db.commit()
            finally:
                db.close()
    finally:
        monkeypatch.delenv('ENTRA_VALIDATION_ENABLED', raising=False)
        monkeypatch.delenv('AZURE_ENTRA_TENANT_ID', raising=False)
        monkeypatch.delenv('AZURE_ENTRA_CLIENT_ID', raising=False)
        monkeypatch.delenv('JWT_PUBLIC_KEY_PEM', raising=False)
        get_settings.cache_clear()


def test_phase7_full_audit_coverage_all_categories(phase7_db):
    with TestClient(app) as client:
        # Permission change audit via sync-rbac (modify + restore role permissions & user status)
        rbac_mod = client.post(
            '/api/v1/system/sync-rbac',
            headers={'X-User-Id': 'usr-super'},
            json={
                'departments': [],
                'roles': [],
                'users': [
                    {
                        'id': 'usr-po-elec',
                        'name': 'Pooja Nair',
                        'email': 'p.nair@gujarat-energy.com',
                        'departmentIds': ['dept-proc'],
                        'roleIds': ['role-procurement-officer'],
                        'status': 'active',
                        'orgWideAccess': False,
                    }
                ],
            },
        )
        assert rbac_mod.status_code == 200

        rbac_restore = client.post(
            '/api/v1/system/sync-rbac',
            headers={'X-User-Id': 'usr-super'},
            json={
                'departments': [],
                'roles': [],
                'users': [
                    {
                        'id': 'usr-po-elec',
                        'name': 'Pooja Nair',
                        'email': 'p.nair@gujarat-energy.com',
                        'departmentIds': ['dept-elec', 'dept-proc'],
                        'roleIds': ['role-procurement-officer'],
                        'status': 'active',
                        'orgWideAccess': False,
                    }
                ],
            },
        )
        assert rbac_restore.status_code == 200

        # Sensitive data access audit: both denied and authorized Envelope-II access
        env2_deny = client.get('/api/v1/bidders/financial/tnd-373449', headers={'X-User-Id': 'usr-po-elec'})
        assert env2_deny.status_code == 403

        env2_ok = client.get('/api/v1/bidders/financial/tnd-373449', headers={'X-User-Id': 'usr-senior'})
        assert env2_ok.status_code == 200

        # Analysis, Review & Approval audit
        an_res = client.post(
            '/api/v1/analysis/tenders/tnd-373449/run',
            headers={'X-User-Id': 'usr-po-elec'},
            json={'mode': 'full'},
        )
        assert an_res.status_code == 200
        findings_list = client.get('/api/v1/analysis/findings?tender_id=tnd-373449', headers={'X-User-Id': 'usr-rev-proj'}).json()['items']
        assert len(findings_list) >= 1
        target_finding_id = findings_list[0]['id']

        rev_res = client.patch(
            f'/api/v1/analysis/findings/{target_finding_id}/review',
            headers={'X-User-Id': 'usr-rev-proj'},
            json={'reviewerStatus': 'Accepted', 'reviewerRemarks': 'Verified in Phase 7 audit coverage test'},
        )
        assert rev_res.status_code == 200

        # Role permission update + audit verification
        db = SessionLocal()
        try:
            logs = [r.action for r in db.query(AuditLogModel).all()]
            joined = ' | '.join(logs)
            assert 'Modified Access Mapping' in joined
            assert 'Blocked Premature Envelope-II Financial Bid Access' in joined
            assert 'Opened Sensitive Envelope-II Financial Bid Comparison' in joined
            assert 'Updated Finding' in joined
            assert 'Compliance Analysis' in joined or 'Analysis' in joined
            assert any(r.category == 'security' for r in db.query(AuditLogModel).all())
        finally:
            db.close()


def test_phase7_concurrent_load_30_users(phase7_db):
    sock = socket.socket()
    sock.bind(('127.0.0.1', 0))
    port = sock.getsockname()[1]
    sock.close()

    config = uvicorn.Config(app, host='127.0.0.1', port=port, log_level='warning')
    server = uvicorn.Server(config)
    t = threading.Thread(target=server.run, daemon=True)
    t.start()

    # Wait until live port accepts HTTP
    deadline = time.time() + 10.0
    while not server.started and time.time() < deadline:
        time.sleep(0.05)

    try:
        report = run_concurrent_load_test(
            base_url=f'http://127.0.0.1:{port}',
            concurrency=30,
            requests_per_user=6,
        )
        assert report['concurrentUsers'] == 30
        assert report['totalRequests'] == 180
        assert report['errorRatePercent'] == 0.0, f'Load test had failures: {report["sampleFailures"]}'
        assert report['latencyMs']['p95'] < 2000.0
        # Persist report snapshot to backend/.backups/load_test_latest.json for verification evidence
        out_dir = Path(__file__).resolve().parent.parent / '.backups'
        out_dir.mkdir(parents=True, exist_ok=True)
        (out_dir / 'load_test_latest.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
    finally:
        server.should_exit = True
        t.join(timeout=5.0)


def test_phase7_database_backup_and_recovery(phase7_db, tmp_path):
    settings = get_settings()
    src_db = settings.local_sqlite_path
    backup_dir = tmp_path / 'backups'
    manifest = backup_sqlite(src_db, backup_dir)
    backup_file = Path(manifest['backupFile'])
    manifest_file = backup_file.with_suffix('.manifest.json')
    assert backup_file.exists()
    assert manifest['sizeBytes'] > 0

    # Record baseline tender count
    conn_before = sqlite3.connect(str(src_db))
    tenders_before = conn_before.execute('SELECT count(*) FROM tenders').fetchone()[0]
    audits_before = conn_before.execute('SELECT count(*) FROM audit_logs').fetchone()[0]
    conn_before.close()
    assert tenders_before >= 2

    # Restore backup into fresh recovery DB and verify integrity + exact parity
    restored_db = tmp_path / 'recovered' / 'gel_restored.db'
    rec_res = restore_sqlite(backup_file, restored_db, manifest_file)
    assert rec_res['integrityCheck'] == 'ok'

    conn_after = sqlite3.connect(str(restored_db))
    tenders_after = conn_after.execute('SELECT count(*) FROM tenders').fetchone()[0]
    audits_after = conn_after.execute('SELECT count(*) FROM audit_logs').fetchone()[0]
    conn_after.close()
    assert tenders_after == tenders_before
    assert audits_after == audits_before


def test_seed_only_superadmin_and_zero_dummy_data():
    """Verify production seed_database initializes ONLY Super Administrator with zero dummy records."""
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_database(db)
        users = db.query(UserModel).all()
        roles = db.query(RoleModel).all()
        assert len(users) == 1
        assert users[0].id == 'usr-super'
        assert users[0].org_wide_access is True
        assert len(roles) == 1
        assert roles[0].id == 'role-super-admin'
        assert db.query(DepartmentModel).count() == 0
        assert db.query(TenderModel).count() == 0
        assert db.query(ComplianceFindingModel).count() == 0
        assert db.query(BidderSubmissionModel).count() == 0
        assert db.query(KnowledgeDocumentModel).count() == 0
        assert db.query(DepartmentTaskModel).count() == 0
        assert db.query(AuditLogModel).count() == 0
    finally:
        db.close()
