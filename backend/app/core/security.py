from dataclasses import dataclass
from datetime import datetime, timezone
from functools import lru_cache
import hashlib
import hmac
import secrets
from typing import Any

from fastapi import Depends, Header, HTTPException, status
import jwt
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.models import AuditLogModel, DepartmentModel, RoleModel, UserModel

_PBKDF2_ITERATIONS = 260_000


def hash_password(plain_password: str) -> str:
    salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac(
        'sha256',
        plain_password.encode('utf-8'),
        salt.encode('utf-8'),
        _PBKDF2_ITERATIONS,
    ).hex()
    return f'pbkdf2_sha256${_PBKDF2_ITERATIONS}${salt}${digest}'


def verify_password(plain_password: str, stored_hash: str) -> bool:
    if not plain_password or not stored_hash:
        return False
    parts = stored_hash.split('$')
    if len(parts) != 4 or parts[0] != 'pbkdf2_sha256':
        return False
    try:
        iterations = int(parts[1])
    except ValueError:
        return False
    salt = parts[2]
    expected_hex = parts[3]
    computed_hex = hashlib.pbkdf2_hmac(
        'sha256',
        plain_password.encode('utf-8'),
        salt.encode('utf-8'),
        iterations,
    ).hex()
    return hmac.compare_digest(computed_hex, expected_hex)


def now_label() -> str:
    return datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M IST')


@dataclass
class UserContext:
    user: UserModel
    role_names: list[str]
    effective_permissions: dict[str, set[str]]
    accessible_department_ids: set[str]


def build_user_context(db: Session, user_id: str) -> UserContext:
    user = db.query(UserModel).filter(UserModel.id == user_id).first()
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f'Unknown user "{user_id}". Provide valid X-User-Id header or Entra token.',
        )
    if user.status != 'active':
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f'Access Denied: Account "{user.name}" is inactive.',
        )

    roles = db.query(RoleModel).filter(RoleModel.id.in_(user.role_ids_json or [])).all()
    effective: dict[str, set[str]] = {}
    role_names: list[str] = []
    for role in roles:
        role_names.append(role.name)
        for perm in role.permissions_json or []:
            menu_id = perm.get('menuId')
            if not menu_id:
                continue
            effective.setdefault(menu_id, set()).update(perm.get('actions', []))

    active_depts = db.query(DepartmentModel).filter(DepartmentModel.active.is_(True)).all()
    active_ids = {d.id for d in active_depts}
    if user.org_wide_access:
        dept_ids = active_ids
    else:
        dept_ids = {d for d in (user.department_ids_json or []) if d in active_ids}

    return UserContext(
        user=user,
        role_names=role_names,
        effective_permissions=effective,
        accessible_department_ids=dept_ids,
    )


@lru_cache(maxsize=4)
def _get_entra_jwk_client(jwks_uri: str) -> jwt.PyJWKClient:
    return jwt.PyJWKClient(jwks_uri)


def _record_auth_failure_audit(db: Session, subject: str, reason: str) -> None:
    try:
        db.add(
            AuditLogModel(
                id=f'aud-{int(datetime.now(timezone.utc).timestamp() * 1000)}-{abs(hash(reason)) % 10000}',
                user_name=subject[:160] or 'Unauthenticated Caller',
                role_label='Unverified Identity',
                action=f'Authentication Rejected ({reason[:180]})',
                tender_ref='AUTH-ENTRA-GUARD',
                department_id='dept-proc',
                department_name='Security & Identity',
                timestamp=now_label(),
                previous_status='Bearer Token Presented',
                new_status='HTTP 401 Rejected',
                category='security',
            )
        )
        db.commit()
    except Exception:
        db.rollback()


def decode_and_verify_entra_token(token: str) -> dict[str, Any]:
    """
    Validates Microsoft Entra ID OIDC / JWT Bearer tokens.
    Supports live Entra JWKS discovery as well as pinned RSA/HMAC keys for isolated verification.
    """
    settings = get_settings()
    audience = settings.azure_entra_client_id.strip() or None
    tenant_id = settings.azure_entra_tenant_id.strip()
    issuer = f'https://login.microsoftonline.com/{tenant_id}/v2.0' if tenant_id else None
    options = {
        'verify_signature': True,
        'verify_exp': True,
        'verify_aud': bool(audience),
        'verify_iss': bool(issuer),
    }

    if settings.jwt_public_key_pem.strip():
        return jwt.decode(
            token,
            settings.jwt_public_key_pem.strip(),
            algorithms=['RS256'],
            audience=audience,
            issuer=issuer,
            options=options,
        )
    if settings.jwt_test_secret.strip():
        return jwt.decode(
            token,
            settings.jwt_test_secret.strip(),
            algorithms=['HS256'],
            audience=audience,
            issuer=issuer,
            options=options,
        )
    if not tenant_id:
        raise jwt.InvalidTokenError('AZURE_ENTRA_TENANT_ID is not configured for JWKS verification.')

    jwks_uri = f'https://login.microsoftonline.com/{tenant_id}/discovery/v2.0/keys'
    signing_key = _get_entra_jwk_client(jwks_uri).get_signing_key_from_jwt(token)
    return jwt.decode(
        token,
        signing_key.key,
        algorithms=['RS256'],
        audience=audience,
        issuer=issuer,
        options=options,
    )


def get_current_user_ctx(
    x_user_id: str = Header(default='usr-super', alias='X-User-Id'),
    authorization: str | None = Header(default=None, alias='Authorization'),
    db: Session = Depends(get_db),
) -> UserContext:
    settings = get_settings()
    if settings.entra_validation_enabled:
        if not authorization or not authorization.lower().startswith('bearer '):
            _record_auth_failure_audit(db, 'Anonymous', 'Missing Bearer token')
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail='Authentication Required: Missing or malformed Authorization Bearer token.',
                headers={'WWW-Authenticate': 'Bearer'},
            )
        token = authorization.split(' ', 1)[1].strip()
        try:
            claims = decode_and_verify_entra_token(token)
        except jwt.ExpiredSignatureError:
            _record_auth_failure_audit(db, 'Bearer Caller', 'Expired Entra JWT')
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail='Authentication Failed: Bearer token has expired.',
                headers={'WWW-Authenticate': 'Bearer'},
            )
        except jwt.InvalidTokenError as exc:
            _record_auth_failure_audit(db, 'Bearer Caller', f'Invalid JWT: {exc}')
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail=f'Authentication Failed: Invalid Bearer token ({exc}).',
                headers={'WWW-Authenticate': 'Bearer'},
            )

        lookup_email = (
            claims.get('preferred_username')
            or claims.get('email')
            or claims.get('upn')
            or ''
        ).strip().lower()
        sub_id = str(claims.get('user_id') or claims.get('oid') or claims.get('sub') or '').strip()
        user = None
        if lookup_email:
            user = db.query(UserModel).filter(UserModel.email.ilike(lookup_email)).first()
        if not user and sub_id:
            user = db.query(UserModel).filter(UserModel.id == sub_id).first()
        if not user:
            _record_auth_failure_audit(db, lookup_email or sub_id or 'Unknown Claim', 'Unprovisioned Entra principal')
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail='Authentication Failed: Verified token principal is not provisioned in GEL RBAC directory.',
            )
        return build_user_context(db, user.id)

    return build_user_context(db, x_user_id)


def record_security_or_workflow_audit(
    db: Session,
    ctx: UserContext,
    action: str,
    tender_ref: str,
    department_id: str,
    previous_status: str,
    new_status: str,
    category: str = 'workflow',
) -> None:
    dept = db.query(DepartmentModel).filter(DepartmentModel.id == department_id).first()
    dept_name = dept.name if dept else department_id
    entry = AuditLogModel(
        id=f'aud-{int(datetime.now(timezone.utc).timestamp() * 1000)}-{abs(hash(action)) % 10000}',
        user_name=ctx.user.name,
        role_label=', '.join(ctx.role_names) or 'No Role',
        action=action[:240],
        tender_ref=tender_ref[:120],
        department_id=department_id,
        department_name=dept_name,
        timestamp=now_label(),
        previous_status=previous_status[:80],
        new_status=new_status[:80],
        category=category,
    )
    db.add(entry)


def can_perform(ctx: UserContext, menu_id: str, action: str) -> bool:
    actions = ctx.effective_permissions.get(menu_id)
    if not actions:
        return False
    if action == 'view':
        return 'view' in actions
    return 'view' in actions and action in actions


def require_permission(
    db: Session,
    ctx: UserContext,
    menu_id: str,
    action: str,
    department_id: str | None = None,
    resource_ref: str = 'RBAC-GUARD',
) -> None:
    if not can_perform(ctx, menu_id, action):
        record_security_or_workflow_audit(
            db,
            ctx,
            action=f'Blocked Unauthorized Action ({action} on {menu_id})',
            tender_ref=resource_ref,
            department_id=department_id or (next(iter(ctx.accessible_department_ids), 'dept-proc')),
            previous_status='Attempted',
            new_status='HTTP 403 Denied',
            category='security',
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f'Access Denied: User "{ctx.user.name}" lacks "{action}" permission on "{menu_id}".',
        )

    if department_id and department_id != 'All Departments' and department_id not in ctx.accessible_department_ids:
        record_security_or_workflow_audit(
            db,
            ctx,
            action=f'Blocked Cross-Department Access ({department_id})',
            tender_ref=resource_ref,
            department_id=department_id,
            previous_status='Attempted',
            new_status='HTTP 403 Dept Denied',
            category='security',
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f'Access Denied: User "{ctx.user.name}" does not have access to department "{department_id}".',
        )
