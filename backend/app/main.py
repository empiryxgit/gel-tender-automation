from contextlib import asynccontextmanager
from datetime import datetime, timezone
import time
from typing import Any

from fastapi import Body, Depends, FastAPI, Header, HTTPException, Request, Response, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.openapi.docs import get_swagger_ui_html
from fastapi.openapi.utils import get_openapi
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.config import get_settings
from app.core.logging_config import logger
from app.database import (
    Base,
    SessionLocal,
    engine,
    ensure_pgvector_extension,
    ensure_schema_columns,
    get_db,
    startup_migration_lock,
)
from app.models import AuditLogModel, DepartmentModel, RoleModel, UserModel
from app.routers import analysis, bidders, knowledge, policy_applicability, rag, tenders, workflow
from app.schemas import IntegrationStatusResponse
from app.seed import seed_database
from app.services.metrics import (
    HTTP_ERRORS_TOTAL,
    HTTP_REQUESTS_TOTAL,
    HTTP_REQUEST_DURATION_SECONDS,
    normalize_metric_path,
    refresh_runtime_gauges,
    render_prometheus_metrics,
)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    with startup_migration_lock():
        ensure_pgvector_extension()
        Base.metadata.create_all(bind=engine)
        ensure_schema_columns()
        db = SessionLocal()
        try:
            seed_database(db)
        finally:
            db.close()
    yield


settings = get_settings()

OPENAPI_TAGS = [
    {'name': 'Tender Management', 'description': 'Existing tender intake, classification, document upload, and version management.'},
    {'name': 'Policy Library & Tender Applicability', 'description': 'Centralized 6-category Policy Library dashboard, deterministic policy applicability evaluation, conflicts, and tender-specific conditions.'},
    {'name': 'Knowledge Base', 'description': 'Policy & circular document ingestion, versioning, applicability mapping, and approval workflow.'},
    {'name': 'Tender Compliance Analysis', 'description': 'Automated compliance checks anchored strictly to applicable policies and tender requirements.'},
    {'name': 'Bidder Compliance Evaluation', 'description': 'Two-envelope bidder evaluation, requirement matrix, evidence mapping, and human review decisions.'},
    {'name': 'RAG, pgvector & Urja Samvaad', 'description': 'Permission-scoped pgvector retrieval, prompt-injection guardrails, and grounded Azure OpenAI chat.'},
    {'name': 'Dashboards, Department Workflow & Reports', 'description': 'Dashboards, department task assignments, escalations, and CSV/audit reporting.'},
    {'name': 'System & Audit', 'description': 'Integration health probes, Prometheus metrics, RBAC sync, and immutable audit logs.'},
]

app = FastAPI(
    title='Gujarat Energy Limited — Tender Compliance Assistant API',
    version='2.0.0',
    description=(
        'Enterprise APIs for Tender Management, Policy Library & Applicability Engine, '
        'RAG / Urja Samvaad, Bidder Evaluation, Workflows, and Monitoring.\n\n'
        '**Swagger Authorization:** Click **Authorize** and set `X-User-Id` (e.g. `usr-super`) '
        'for local development or `Bearer <JWT>` when Microsoft Entra OIDC is enabled.'
    ),
    openapi_tags=OPENAPI_TAGS,
    docs_url='/docs',
    redoc_url='/redoc',
    openapi_url='/openapi.json',
    swagger_ui_parameters={'persistAuthorization': True, 'docExpansion': 'none', 'filter': True},
    lifespan=lifespan,
)


def custom_openapi() -> dict[str, Any]:
    if app.openapi_schema:
        return app.openapi_schema
    schema = get_openapi(
        title=app.title,
        version=app.version,
        description=app.description,
        routes=app.routes,
        tags=OPENAPI_TAGS,
    )
    components = schema.setdefault('components', {})
    security_schemes = components.setdefault('securitySchemes', {})
    security_schemes['XUserIdHeader'] = {
        'type': 'apiKey',
        'in': 'header',
        'name': 'X-User-Id',
        'description': 'Active GEL user ID header for prototype/RBAC evaluation (e.g., usr-super).',
    }
    security_schemes['BearerAuth'] = {
        'type': 'http',
        'scheme': 'bearer',
        'bearerFormat': 'JWT',
        'description': 'Microsoft Entra ID JWT token when ENTRA_VALIDATION_ENABLED=true.',
    }
    schema['security'] = [{'XUserIdHeader': []}, {'BearerAuth': []}]
    app.openapi_schema = schema
    return app.openapi_schema


app.openapi = custom_openapi  # type: ignore[method-assign]


@app.get('/api/docs', include_in_schema=False)
def api_prefixed_swagger_ui():
    """Serves Swagger UI under /api/docs so it also works directly through the frontend /api proxy."""
    return get_swagger_ui_html(
        openapi_url='/api/openapi.json',
        title=f'{app.title} — Swagger UI',
        swagger_ui_parameters={'persistAuthorization': True, 'docExpansion': 'none', 'filter': True},
    )


@app.get('/api/openapi.json', include_in_schema=False)
def api_prefixed_openapi_json():
    return app.openapi()

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=['*'],
    allow_headers=['*'],
)


@app.middleware('http')
async def prometheus_and_structured_logging_middleware(request: Request, call_next):
    path = request.url.path
    if path == '/metrics':
        return await call_next(request)
    t0 = time.perf_counter()
    method = request.method
    status_code = 500
    try:
        response = await call_next(request)
        status_code = response.status_code
        return response
    except Exception:
        status_code = 500
        raise
    finally:
        elapsed = time.perf_counter() - t0
        norm_path = normalize_metric_path(path)
        HTTP_REQUESTS_TOTAL.labels(method=method, path=norm_path, status_code=str(status_code)).inc()
        HTTP_REQUEST_DURATION_SECONDS.labels(method=method, path=norm_path).observe(elapsed)
        if status_code >= 400:
            s_class = '5xx' if status_code >= 500 else '4xx'
            HTTP_ERRORS_TOTAL.labels(method=method, path=norm_path, status_class=s_class).inc()
        logger.info(
            'http_request',
            extra={
                'event_type': 'http_request',
                'method': method,
                'path': path,
                'status_code': status_code,
                'duration_ms': round(elapsed * 1000, 2),
                'user_id': request.headers.get('X-User-Id', 'entra_or_anon'),
            },
        )


app.include_router(tenders.router)
app.include_router(policy_applicability.router)
app.include_router(knowledge.router)
app.include_router(rag.router)
app.include_router(analysis.router)
app.include_router(bidders.router)
app.include_router(workflow.router)


@app.get('/api/v1/health', tags=['System & Audit'])
def health():
    return {
        'status': 'ok',
        'databaseMode': settings.database_mode,
        'blobStorageMode': settings.blob_storage_mode,
        'extractionMode': settings.extraction_mode,
        'neonPgvectorConfigured': settings.neon_pgvector_configured,
        'azureOpenaiConfigured': settings.azure_openai_configured,
        'ragIntegrationReady': settings.rag_integration_ready,
    }


@app.get('/api/v1/health/live', tags=['System & Audit'])
def liveness_probe():
    return {'status': 'alive', 'service': 'gel-tender-compliance-backend', 'version': '2.0.0'}


@app.get('/api/v1/health/ready', tags=['System & Audit'])
def readiness_probe(db: Session = Depends(get_db)):
    snapshot = refresh_runtime_gauges(service_name='backend')
    try:
        db.execute(text('SELECT 1'))
        settings.local_blob_dir.mkdir(parents=True, exist_ok=True)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={'status': 'not_ready', 'error': str(exc), 'runtime': snapshot},
        )
    return {
        'status': 'ready',
        'databaseMode': settings.database_mode,
        'authMode': 'microsoft_entra_id' if settings.entra_validation_enabled else 'header_rbac_dev_mode',
        'runtime': snapshot,
    }


@app.get('/metrics', tags=['System & Audit'])
def prometheus_metrics():
    payload, media_type = render_prometheus_metrics(service_name='backend')
    return Response(content=payload, media_type=media_type)


@app.get('/api/v1/system/integrations', response_model=IntegrationStatusResponse, tags=['System & Audit'])
def integration_status():
    notes: list[str] = []
    if settings.database_mode != 'postgresql':
        notes.append('Neon PostgreSQL DATABASE_URL not configured — running local SQLite fallback (pgvector semantic search inactive).')
    if not settings.azure_blob_configured:
        notes.append('Azure Blob Storage credentials not configured — using explicit local disk fallback (backend/.local_blob_storage).')
    if not settings.doc_intel_configured:
        notes.append('Azure AI Document Intelligence credentials not configured — using explicit fallback parser (pypdf/docx/openpyxl); scanned OCR requires Azure DI.')
    if not settings.azure_openai_configured:
        notes.append('Azure OpenAI credentials not configured — Urja Samvaad RAG generation & embeddings are explicitly blocked.')
    if not settings.entra_validation_enabled:
        notes.append('Microsoft Entra ID JWT validation disabled — using X-User-Id RBAC header during Stage 2 transition.')

    return IntegrationStatusResponse(
        database_mode=settings.database_mode,
        database_configured=bool(settings.database_url.strip()),
        blob_storage_mode=settings.blob_storage_mode,
        azure_blob_configured=settings.azure_blob_configured,
        extraction_mode=settings.extraction_mode,
        azure_doc_intel_configured=settings.doc_intel_configured,
        auth_mode='microsoft_entra_id' if settings.entra_validation_enabled else 'header_rbac_dev_mode',
        neon_pgvector_configured=settings.neon_pgvector_configured,
        azure_openai_configured=settings.azure_openai_configured,
        rag_integration_ready=settings.rag_integration_ready,
        missing_rag_credentials=settings.missing_rag_credentials,
        setup_notes=notes,
    )


@app.post('/api/v1/system/sync-rbac', tags=['System & Audit'])
def sync_rbac(
    payload: dict[str, Any] = Body(...),
    x_user_id: str = Header(default='usr-super', alias='X-User-Id'),
    db: Session = Depends(get_db),
):
    actor_user = db.query(UserModel).filter(UserModel.id == x_user_id).first()
    actor_name = actor_user.name if actor_user else 'System RBAC Sync'
    now_str = datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M IST')
    ts_base = int(datetime.now(timezone.utc).timestamp() * 1000)
    idx = 0

    def _audit_perm(action: str, ref: str, prev: str, nxt: str, dept_id: str = 'dept-proc') -> None:
        nonlocal idx
        idx += 1
        db.add(
            AuditLogModel(
                id=f'aud-{ts_base}-{idx}',
                user_name=actor_name,
                role_label='Super Administrator',
                action=action[:240],
                tender_ref=ref[:120],
                department_id=dept_id,
                department_name='Governance & RBAC',
                timestamp=now_str,
                previous_status=prev[:80],
                new_status=nxt[:80],
                category='security',
            )
        )

    for d in payload.get('departments', []):
        existing = db.query(DepartmentModel).filter(DepartmentModel.id == d['id']).first()
        if existing:
            existing.code = d['code']
            existing.name = d['name']
            existing.head_name = d.get('headName', existing.head_name)
            existing.active = d.get('active', True)
        else:
            db.add(DepartmentModel(
                id=d['id'], code=d['code'], name=d['name'],
                head_name=d.get('headName', ''), head_id=d.get('headId', ''), active=d.get('active', True),
            ))
            _audit_perm(f'Created Department ({d["name"]})', d['code'], 'None', 'Active', d['id'])

    for r in payload.get('roles', []):
        existing = db.query(RoleModel).filter(RoleModel.id == r['id']).first()
        new_perms = r.get('permissions', [])
        if existing:
            if existing.permissions_json != new_perms:
                _audit_perm(
                    f'Updated Role Permissions ({r["name"]})',
                    r['id'],
                    f'{len(existing.permissions_json or [])} menus',
                    f'{len(new_perms)} menus',
                )
            existing.name = r['name']
            existing.description = r.get('description', '')
            existing.permissions_json = new_perms
        else:
            db.add(RoleModel(
                id=r['id'], name=r['name'], description=r.get('description', ''),
                is_system_default=r.get('isSystemDefault', False), permissions_json=new_perms,
            ))
            _audit_perm(f'Created Role ({r["name"]})', r['id'], 'None', f'{len(new_perms)} menus')

    for u in payload.get('users', []):
        existing = db.query(UserModel).filter(UserModel.id == u['id']).first()
        new_roles = u.get('roleIds', [])
        new_depts = u.get('departmentIds', [])
        new_status = u.get('status', 'active')
        if existing:
            if existing.role_ids_json != new_roles or existing.department_ids_json != new_depts or existing.status != new_status:
                _audit_perm(
                    f'Modified Access Mapping for {u["name"]}',
                    u['id'],
                    f'roles={len(existing.role_ids_json or [])}, status={existing.status}',
                    f'roles={len(new_roles)}, status={new_status}',
                )
            existing.name = u['name']
            existing.title = u.get('title', '')
            existing.email = u['email']
            existing.department_ids_json = new_depts
            existing.role_ids_json = new_roles
            existing.status = new_status
            existing.org_wide_access = u.get('orgWideAccess', False)
        else:
            db.add(UserModel(
                id=u['id'], name=u['name'], title=u.get('title', ''), email=u['email'],
                initials=u.get('initials', 'GU'), employee_code=u.get('employeeCode', u['id']),
                department_ids_json=new_depts, role_ids_json=new_roles,
                status=new_status, org_wide_access=u.get('orgWideAccess', False),
            ))
            _audit_perm(f'Provisioned User ({u["name"]})', u['id'], 'None', new_status)
    db.commit()
    return {'ok': True}


@app.get('/api/v1/audit', tags=['System & Audit'])
def list_audit_logs(limit: int = 50, db: Session = Depends(get_db)):
    rows = db.query(AuditLogModel).order_by(AuditLogModel.created_at.desc()).limit(limit).all()
    return {
        'items': [
            {
                'id': r.id,
                'user': r.user_name,
                'roleLabel': r.role_label,
                'action': r.action,
                'tenderRef': r.tender_ref,
                'departmentId': r.department_id,
                'departmentName': r.department_name,
                'timestamp': r.timestamp,
                'previousStatus': r.previous_status,
                'newStatus': r.new_status,
                'category': r.category,
            }
            for r in rows
        ]
    }
