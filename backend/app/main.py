from contextlib import asynccontextmanager
from datetime import datetime, timezone
import threading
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
from app.core.security import UserContext, get_current_user_ctx, hash_password, verify_password
from app.database import (
    SessionLocal,
    ensure_database_schema,
    get_db,
)
from app.models import AuditLogModel, DepartmentModel, RoleModel, UserModel
from app.routers import analysis, bidders, knowledge, policy_applicability, rag, tenders, workflow
from app.schemas import IntegrationStatusResponse
from app.seed import (
    LEGACY_DUMMY_DEPT_IDS,
    LEGACY_DUMMY_ROLE_IDS,
    LEGACY_DUMMY_USER_IDS,
    seed_database,
)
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
    ensure_database_schema()
    db = SessionLocal()
    try:
        seed_database(db)
    finally:
        db.close()

    if get_settings().rag_integration_ready:
        def _run_startup_backfill() -> None:
            from app.services.rag_service import backfill_unindexed_documents

            bg_db = SessionLocal()
            try:
                backfill_unindexed_documents(bg_db)
            except Exception as exc:
                logger.warning(f'Background document indexing backfill skipped: {exc}')
            finally:
                bg_db.close()

        threading.Thread(target=_run_startup_backfill, daemon=True).start()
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


def _serialize_user(u: UserModel) -> dict[str, Any]:
    return {
        'id': u.id,
        'name': u.name,
        'title': u.title,
        'email': u.email,
        'initials': u.initials,
        'employeeCode': u.employee_code,
        'departmentIds': u.department_ids_json or [],
        'roleIds': u.role_ids_json or [],
        'status': u.status,
        'orgWideAccess': u.org_wide_access,
    }


def _serialize_rbac_directory(db: Session) -> dict[str, Any]:
    depts = db.query(DepartmentModel).order_by(DepartmentModel.name.asc()).all()
    roles = db.query(RoleModel).order_by(RoleModel.name.asc()).all()
    users = db.query(UserModel).order_by(UserModel.name.asc()).all()
    return {
        'departments': [
            {
                'id': d.id,
                'code': d.code,
                'name': d.name,
                'headName': d.head_name,
                'headId': d.head_id,
                'active': d.active,
                'lastActivity': 'Live DB',
                'overdueTasks': 0,
                'monthlyTrend': [0, 0, 0, 0, 0, 0],
                'members': [],
            }
            for d in depts
        ],
        'roles': [
            {
                'id': r.id,
                'name': r.name,
                'description': r.description,
                'isSystemDefault': r.is_system_default,
                'permissions': r.permissions_json or [],
            }
            for r in roles
        ],
        'users': [_serialize_user(u) for u in users],
    }


@app.post('/api/v1/auth/login', tags=['System & Audit'])
def authenticate_user_credentials(
    payload: dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
):
    identifier = str(payload.get('identifier') or '').strip()
    password = str(payload.get('password') or '')
    if not identifier or not password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail='Corporate email / Employee ID and password are required.',
        )

    user = (
        db.query(UserModel)
        .filter((UserModel.email.ilike(identifier)) | (UserModel.employee_code.ilike(identifier)))
        .first()
    )
    now_str = datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M IST')
    ts_val = int(datetime.now(timezone.utc).timestamp() * 1000)

    if not user or not verify_password(password, user.password_hash):
        db.add(
            AuditLogModel(
                id=f'aud-{ts_val}-authfail',
                user_name=user.name if user else identifier[:120],
                role_label='Authentication',
                action=f'Failed Sign-In Attempt ({identifier[:120]})',
                tender_ref='AUTH-LOGIN',
                department_id='dept-proc',
                department_name='Security & Identity',
                timestamp=now_str,
                previous_status='Unauthenticated',
                new_status='Invalid Credentials',
                category='security',
            )
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail='Invalid corporate email / employee ID or password.',
        )

    if user.status != 'active':
        db.add(
            AuditLogModel(
                id=f'aud-{ts_val}-inactive',
                user_name=user.name,
                role_label='Authentication',
                action='Blocked Inactive Account Sign-In',
                tender_ref=user.employee_code,
                department_id='dept-proc',
                department_name='Security & Identity',
                timestamp=now_str,
                previous_status='Inactive',
                new_status='Access Denied',
                category='security',
            )
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f'Access Denied: Account "{user.name}" is inactive. Contact your Super Administrator.',
        )

    db.add(
        AuditLogModel(
            id=f'aud-{ts_val}-login',
            user_name=user.name,
            role_label='Authenticated Session',
            action=f'Signed In ({user.email})',
            tender_ref=user.employee_code,
            department_id=(user.department_ids_json or ['dept-proc'])[0] if (user.department_ids_json) else 'dept-proc',
            department_name='Security & Identity',
            timestamp=now_str,
            previous_status='Signed Out',
            new_status='Authenticated',
            category='security',
        )
    )
    db.commit()
    directory = _serialize_rbac_directory(db)
    return {
        'ok': True,
        'user': _serialize_user(user),
        **directory,
    }


@app.get('/api/v1/system/rbac', tags=['System & Audit'])
def get_rbac_directory(
    _ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
):
    return _serialize_rbac_directory(db)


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

    payload_depts = payload.get('departments', [])
    payload_roles = payload.get('roles', [])
    payload_users = payload.get('users', [])
    if db.bind is not None and db.bind.dialect.name == 'postgresql':
        payload_depts = [d for d in payload_depts if d.get('id') not in LEGACY_DUMMY_DEPT_IDS]
        payload_roles = [r for r in payload_roles if r.get('id') not in LEGACY_DUMMY_ROLE_IDS]
        payload_users = [u for u in payload_users if u.get('id') not in LEGACY_DUMMY_USER_IDS]
    payload_dept_ids = {d['id'] for d in payload_depts if d.get('id')}
    payload_user_ids = {u['id'] for u in payload_users if u.get('id')}

    def _safe_dept_code(desired: str, own_id: str) -> str:
        base = (desired or own_id or 'DEPT').strip().upper()[:24]
        if not base:
            base = 'DEPT'
        conflict = db.query(DepartmentModel).filter(DepartmentModel.code == base, DepartmentModel.id != own_id).first()
        if conflict and conflict.id not in payload_dept_ids:
            conflict.code = f'{conflict.code[:18]}_{abs(hash(conflict.id)) % 10000}'[:24]
            db.flush()
            conflict = None
        if not conflict:
            return base
        for n in range(1, 50):
            cand = f'{base[:19]}_{n}'[:24]
            if not db.query(DepartmentModel).filter(DepartmentModel.code == cand, DepartmentModel.id != own_id).first():
                return cand
        return f'D_{abs(hash(own_id)) % 1000000}'[:24]

    for d in payload_depts:
        existing = db.query(DepartmentModel).filter(DepartmentModel.id == d['id']).first()
        safe_code = _safe_dept_code(d.get('code', d['id']), d['id'])
        if existing:
            existing.code = safe_code
            existing.name = d['name']
            existing.head_name = d.get('headName', existing.head_name)
            existing.active = d.get('active', True)
        else:
            db.add(DepartmentModel(
                id=d['id'], code=safe_code, name=d['name'],
                head_name=d.get('headName', ''), head_id=d.get('headId', ''), active=d.get('active', True),
            ))
            _audit_perm(f'Created Department ({d["name"]})', safe_code, 'None', 'Active', d['id'])
        db.flush()

    for r in payload_roles:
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
        db.flush()

    def _resolve_unique_user_fields(desired_email: str, desired_emp_code: str, own_id: str) -> tuple[str, str]:
        email = (desired_email or f'{own_id}@gujarat-energy.com').strip()
        emp_code = (desired_emp_code or f'GEL-{abs(hash(own_id)) % 100000:05d}').strip()[:32]

        # Reclaim email/employeeCode owned by stale users no longer in active RBAC directory
        for stale in db.query(UserModel).filter(
            UserModel.id != own_id,
            (UserModel.email.ilike(email)) | (UserModel.employee_code == emp_code),
        ).all():
            if stale.id not in payload_user_ids and stale.id != 'usr-super':
                db.delete(stale)
        db.flush()

        if db.query(UserModel).filter(UserModel.email.ilike(email), UserModel.id != own_id).first():
            local, _, domain = email.partition('@')
            email = f'{local}+{own_id[-6:]}@{domain or "gujarat-energy.com"}'[:180]

        if db.query(UserModel).filter(UserModel.employee_code == emp_code, UserModel.id != own_id).first():
            emp_code = f'{emp_code[:24]}-{own_id[-6:]}'[:32]

        return email, emp_code

    for u in payload_users:
        existing = db.query(UserModel).filter(UserModel.id == u['id']).first()
        new_roles = u.get('roleIds', [])
        new_depts = u.get('departmentIds', [])
        new_status = u.get('status', 'active')
        incoming_name = u.get('name', '')
        incoming_email = u.get('email', '')
        if u['id'] == 'usr-super':
            if existing and existing.email == 'superadmin@gujarat-energy.com' and incoming_email == 'r.mehta@gujarat-energy.com':
                incoming_email = 'superadmin@gujarat-energy.com'
            if incoming_name == 'Rajeshwar Mehta':
                incoming_name = 'Kunal Badhwar'
        safe_email, safe_emp_code = _resolve_unique_user_fields(
            incoming_email,
            u.get('employeeCode', ''),
            u['id'],
        )
        raw_password = str(u.get('password') or '').strip()
        if existing:
            if existing.role_ids_json != new_roles or existing.department_ids_json != new_depts or existing.status != new_status:
                _audit_perm(
                    f'Modified Access Mapping for {incoming_name}',
                    u['id'],
                    f'roles={len(existing.role_ids_json or [])}, status={existing.status}',
                    f'roles={len(new_roles)}, status={new_status}',
                )
            existing.name = incoming_name
            if u['id'] == 'usr-super' and incoming_name == 'Kunal Badhwar':
                existing.initials = 'KB'
            existing.title = u.get('title', '')
            existing.email = safe_email
            existing.employee_code = safe_emp_code
            existing.department_ids_json = new_depts
            existing.role_ids_json = new_roles
            existing.status = new_status
            existing.org_wide_access = u.get('orgWideAccess', False)
            if raw_password:
                existing.password_hash = hash_password(raw_password)
        else:
            db.add(UserModel(
                id=u['id'], name=u['name'], title=u.get('title', ''), email=safe_email,
                initials=u.get('initials', 'GU'), employee_code=safe_emp_code,
                department_ids_json=new_depts, role_ids_json=new_roles,
                status=new_status, org_wide_access=u.get('orgWideAccess', False),
                password_hash=hash_password(raw_password) if raw_password else '',
            ))
            _audit_perm(f'Provisioned User ({u["name"]})', u['id'], 'None', new_status)
        db.flush()

    for del_uid in payload.get('deletedUserIds', []):
        if del_uid and del_uid != 'usr-super':
            target_u = db.query(UserModel).filter(UserModel.id == del_uid).first()
            if target_u:
                _audit_perm(f'Deleted User ({target_u.name})', del_uid, target_u.status, 'Deleted')
                db.delete(target_u)

    for del_rid in payload.get('deletedRoleIds', []):
        if del_rid and del_rid != 'role-super-admin':
            target_r = db.query(RoleModel).filter(RoleModel.id == del_rid).first()
            if target_r:
                _audit_perm(f'Deleted Role ({target_r.name})', del_rid, 'Active', 'Deleted')
                db.delete(target_r)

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
