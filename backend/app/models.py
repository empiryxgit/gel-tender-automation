from datetime import datetime, timezone
from typing import Any

from pgvector.sqlalchemy import Vector
from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.config import get_settings
from app.database import Base

_EMBED_DIM = get_settings().azure_openai_embedding_dimensions
_USE_PGVECTOR = get_settings().neon_pgvector_configured


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class DepartmentModel(Base):
    __tablename__ = 'departments'

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    code: Mapped[str] = mapped_column(String(24), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    head_name: Mapped[str] = mapped_column(String(120), nullable=False)
    head_id: Mapped[str] = mapped_column(String(64), nullable=False)
    active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class RoleModel(Base):
    __tablename__ = 'roles'

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    description: Mapped[str] = mapped_column(Text, default='', nullable=False)
    is_system_default: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    permissions_json: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list, nullable=False)


class UserModel(Base):
    __tablename__ = 'users'

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    title: Mapped[str] = mapped_column(String(180), nullable=False)
    email: Mapped[str] = mapped_column(String(180), unique=True, nullable=False)
    initials: Mapped[str] = mapped_column(String(8), nullable=False)
    employee_code: Mapped[str] = mapped_column(String(32), unique=True, nullable=False)
    department_ids_json: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    role_ids_json: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    status: Mapped[str] = mapped_column(String(24), default='active', nullable=False)
    org_wide_access: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    password_hash: Mapped[str] = mapped_column(String(256), default='', nullable=False)


class TenderModel(Base):
    __tablename__ = 'tenders'

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    reference_no: Mapped[str] = mapped_column(String(80), unique=True, nullable=False, index=True)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    department_id: Mapped[str] = mapped_column(
        String(64), ForeignKey('departments.id', ondelete='RESTRICT'), nullable=False, index=True
    )
    category: Mapped[str] = mapped_column(String(160), nullable=False)
    procurement_category: Mapped[str] = mapped_column(String(120), default='General', nullable=False)
    procurement_type: Mapped[str] = mapped_column(String(64), default='Goods', nullable=False)
    procurement_method: Mapped[str] = mapped_column(String(80), default='Open e-Tender', nullable=False)
    estimated_value_cr: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    publication_date: Mapped[str] = mapped_column(String(32), default='2026-12-10', nullable=False)
    submission_deadline: Mapped[str] = mapped_column(String(32), nullable=False)
    location_jurisdiction: Mapped[str] = mapped_column(String(160), default='Gujarat State', nullable=False)
    special_conditions_text: Mapped[str] = mapped_column(Text, default='', nullable=False)
    classification_confirmed: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    analysis_needs_revalidation: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    document_status: Mapped[str] = mapped_column(String(48), default='Draft Intake', nullable=False)
    analysis_status: Mapped[str] = mapped_column(String(48), default='Not Started', nullable=False)
    assigned_officer: Mapped[str] = mapped_column(String(120), nullable=False)
    last_updated: Mapped[str] = mapped_column(String(40), nullable=False)
    overdue_review: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    rule_references_json: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    comments_json: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    documents: Mapped[list['TenderDocumentModel']] = relationship(
        'TenderDocumentModel', back_populates='tender', cascade='all, delete-orphan'
    )
    activity_items: Mapped[list['TenderActivityModel']] = relationship(
        'TenderActivityModel', back_populates='tender', cascade='all, delete-orphan', order_by='desc(TenderActivityModel.id)'
    )


class TenderDocumentModel(Base):
    __tablename__ = 'tender_documents'

    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    tender_id: Mapped[str] = mapped_column(
        String(64), ForeignKey('tenders.id', ondelete='CASCADE'), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(260), nullable=False)
    format: Mapped[str] = mapped_column(String(16), nullable=False)
    size: Mapped[str] = mapped_column(String(32), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    uploaded_at: Mapped[str] = mapped_column(String(40), nullable=False)
    uploaded_by: Mapped[str] = mapped_column(String(120), nullable=False)
    pages: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    current_version: Mapped[str] = mapped_column(String(24), nullable=False)
    processing_status: Mapped[str] = mapped_column(String(32), default='Processed', nullable=False)
    storage_mode: Mapped[str] = mapped_column(String(48), default='seeded_reference', nullable=False)
    extraction_mode: Mapped[str] = mapped_column(String(48), default='seeded_reference', nullable=False)
    blob_key: Mapped[str] = mapped_column(String(400), default='', nullable=False)
    blob_uri: Mapped[str] = mapped_column(String(600), default='', nullable=False)
    sha256: Mapped[str] = mapped_column(String(80), default='', nullable=False)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)

    tender: Mapped[TenderModel] = relationship('TenderModel', back_populates='documents')
    versions: Mapped[list['TenderDocumentVersionModel']] = relationship(
        'TenderDocumentVersionModel', back_populates='document', cascade='all, delete-orphan'
    )


class TenderDocumentVersionModel(Base):
    __tablename__ = 'tender_document_versions'
    __table_args__ = (UniqueConstraint('document_id', 'version', name='uq_tender_doc_ver'),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    document_id: Mapped[str] = mapped_column(
        String(80), ForeignKey('tender_documents.id', ondelete='CASCADE'), nullable=False, index=True
    )
    version: Mapped[str] = mapped_column(String(24), nullable=False)
    uploaded_at: Mapped[str] = mapped_column(String(40), nullable=False)
    uploaded_by: Mapped[str] = mapped_column(String(120), nullable=False)
    notes: Mapped[str] = mapped_column(Text, default='', nullable=False)
    size: Mapped[str] = mapped_column(String(32), nullable=False)
    processing_status: Mapped[str] = mapped_column(String(32), default='Processed', nullable=False)
    storage_mode: Mapped[str] = mapped_column(String(48), default='seeded_reference', nullable=False)
    extraction_mode: Mapped[str] = mapped_column(String(48), default='seeded_reference', nullable=False)
    blob_key: Mapped[str] = mapped_column(String(400), default='', nullable=False)
    blob_uri: Mapped[str] = mapped_column(String(600), default='', nullable=False)
    sha256: Mapped[str] = mapped_column(String(80), default='', nullable=False)
    page_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)

    document: Mapped[TenderDocumentModel] = relationship('TenderDocumentModel', back_populates='versions')


class TenderActivityModel(Base):
    __tablename__ = 'tender_activity_logs'

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    event_id: Mapped[str] = mapped_column(String(64), nullable=False)
    tender_id: Mapped[str] = mapped_column(
        String(64), ForeignKey('tenders.id', ondelete='CASCADE'), nullable=False, index=True
    )
    timestamp: Mapped[str] = mapped_column(String(40), nullable=False)
    actor: Mapped[str] = mapped_column(String(120), nullable=False)
    action: Mapped[str] = mapped_column(String(120), nullable=False)
    detail: Mapped[str] = mapped_column(Text, nullable=False)

    tender: Mapped[TenderModel] = relationship('TenderModel', back_populates='activity_items')


class KnowledgeDocumentModel(Base):
    __tablename__ = 'knowledge_documents'

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(260), nullable=False)
    doc_type: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    policy_category: Mapped[str] = mapped_column(String(100), default='Global Procurement Policies', nullable=False, index=True)
    issuing_authority: Mapped[str] = mapped_column(String(180), nullable=False)
    jurisdiction: Mapped[str] = mapped_column(String(180), nullable=False)
    department: Mapped[str] = mapped_column(String(120), nullable=False, index=True)
    rule_reference: Mapped[str] = mapped_column(String(120), nullable=False, index=True)
    effective_date: Mapped[str] = mapped_column(String(32), nullable=False)
    expiry_date: Mapped[str] = mapped_column(String(32), nullable=False)
    version: Mapped[str] = mapped_column(String(24), nullable=False)
    approval_status: Mapped[str] = mapped_column(String(48), nullable=False, index=True)
    min_value_cr: Mapped[float | None] = mapped_column(Float, nullable=True)
    max_value_cr: Mapped[float | None] = mapped_column(Float, nullable=True)
    supersedes_policy_ref: Mapped[str] = mapped_column(String(120), default='', nullable=False)
    superseded_by_ref: Mapped[str] = mapped_column(String(120), default='', nullable=False)
    processing_status: Mapped[str] = mapped_column(String(32), default='Processed', nullable=False)
    owner: Mapped[str] = mapped_column(String(120), nullable=False)
    uploaded_by: Mapped[str] = mapped_column(String(120), nullable=False)
    last_updated: Mapped[str] = mapped_column(String(40), nullable=False)
    file_name: Mapped[str] = mapped_column(String(260), nullable=False)
    file_format: Mapped[str] = mapped_column(String(16), nullable=False)
    procurement_categories_json: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    keywords_json: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    summary: Mapped[str] = mapped_column(Text, default='', nullable=False)
    applicability_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    sample_pages_json: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list, nullable=False)
    storage_mode: Mapped[str] = mapped_column(String(48), default='seeded_reference', nullable=False)
    extraction_mode: Mapped[str] = mapped_column(String(48), default='seeded_reference', nullable=False)
    blob_key: Mapped[str] = mapped_column(String(400), default='', nullable=False)
    blob_uri: Mapped[str] = mapped_column(String(600), default='', nullable=False)
    sha256: Mapped[str] = mapped_column(String(80), default='', nullable=False)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)

    versions: Mapped[list['KnowledgeVersionModel']] = relationship(
        'KnowledgeVersionModel', back_populates='doc', cascade='all, delete-orphan'
    )
    approval_history: Mapped[list['KnowledgeApprovalModel']] = relationship(
        'KnowledgeApprovalModel', back_populates='doc', cascade='all, delete-orphan'
    )
    activity_history: Mapped[list['KnowledgeActivityModel']] = relationship(
        'KnowledgeActivityModel', back_populates='doc', cascade='all, delete-orphan', order_by='desc(KnowledgeActivityModel.id)'
    )


class KnowledgeVersionModel(Base):
    __tablename__ = 'kb_versions'
    __table_args__ = (UniqueConstraint('kb_doc_id', 'version', name='uq_kb_doc_ver'),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    kb_doc_id: Mapped[str] = mapped_column(
        String(64), ForeignKey('knowledge_documents.id', ondelete='CASCADE'), nullable=False, index=True
    )
    version: Mapped[str] = mapped_column(String(24), nullable=False)
    date: Mapped[str] = mapped_column(String(32), nullable=False)
    uploaded_by: Mapped[str] = mapped_column(String(120), nullable=False)
    notes: Mapped[str] = mapped_column(Text, default='', nullable=False)
    approval_status: Mapped[str] = mapped_column(String(48), nullable=False)
    effective_date: Mapped[str] = mapped_column(String(32), nullable=False)
    sample_content: Mapped[str | None] = mapped_column(Text, nullable=True)
    blob_key: Mapped[str] = mapped_column(String(400), default='', nullable=False)
    blob_uri: Mapped[str] = mapped_column(String(600), default='', nullable=False)
    processing_status: Mapped[str] = mapped_column(String(32), default='Processed', nullable=False)
    extraction_mode: Mapped[str] = mapped_column(String(48), default='seeded_reference', nullable=False)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)

    doc: Mapped[KnowledgeDocumentModel] = relationship('KnowledgeDocumentModel', back_populates='versions')


class KnowledgeApprovalModel(Base):
    __tablename__ = 'kb_approval_history'

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    entry_id: Mapped[str] = mapped_column(String(64), nullable=False)
    kb_doc_id: Mapped[str] = mapped_column(
        String(64), ForeignKey('knowledge_documents.id', ondelete='CASCADE'), nullable=False, index=True
    )
    submitted_by: Mapped[str] = mapped_column(String(120), nullable=False)
    reviewer: Mapped[str] = mapped_column(String(120), nullable=False)
    submission_date: Mapped[str] = mapped_column(String(32), nullable=False)
    review_date: Mapped[str] = mapped_column(String(32), nullable=False)
    decision: Mapped[str] = mapped_column(String(120), nullable=False)
    comments: Mapped[str] = mapped_column(Text, default='', nullable=False)
    status: Mapped[str] = mapped_column(String(48), nullable=False)

    doc: Mapped[KnowledgeDocumentModel] = relationship('KnowledgeDocumentModel', back_populates='approval_history')


class KnowledgeActivityModel(Base):
    __tablename__ = 'kb_activity_logs'

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    event_id: Mapped[str] = mapped_column(String(64), nullable=False)
    kb_doc_id: Mapped[str] = mapped_column(
        String(64), ForeignKey('knowledge_documents.id', ondelete='CASCADE'), nullable=False, index=True
    )
    timestamp: Mapped[str] = mapped_column(String(40), nullable=False)
    actor: Mapped[str] = mapped_column(String(120), nullable=False)
    action: Mapped[str] = mapped_column(String(120), nullable=False)
    detail: Mapped[str] = mapped_column(Text, nullable=False)

    doc: Mapped[KnowledgeDocumentModel] = relationship('KnowledgeDocumentModel', back_populates='activity_history')


class DocumentExtractionModel(Base):
    """Stores page-level extracted text, scanned-OCR indicators, and BOQ/structured tables."""
    __tablename__ = 'document_extractions'
    __table_args__ = (UniqueConstraint('owner_type', 'owner_doc_id', 'version', name='uq_doc_extraction_ver'),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    owner_type: Mapped[str] = mapped_column(String(24), nullable=False, index=True)  # 'tender_doc' | 'kb_doc'
    owner_doc_id: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    version: Mapped[str] = mapped_column(String(24), nullable=False)
    file_name: Mapped[str] = mapped_column(String(260), nullable=False)
    file_format: Mapped[str] = mapped_column(String(16), nullable=False)
    status: Mapped[str] = mapped_column(String(32), default='Uploaded', nullable=False)  # Uploaded|Processing|Processed|Failed
    storage_mode: Mapped[str] = mapped_column(String(48), nullable=False)
    extraction_mode: Mapped[str] = mapped_column(String(48), nullable=False)
    is_mock_extraction: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    ocr_required_detected: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    page_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    table_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    summary_text: Mapped[str] = mapped_column(Text, default='', nullable=False)
    pages_json: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list, nullable=False)
    tables_json: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list, nullable=False)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class AuditLogModel(Base):
    __tablename__ = 'audit_logs'

    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    user_name: Mapped[str] = mapped_column(String(160), nullable=False)
    role_label: Mapped[str] = mapped_column(String(160), nullable=False)
    action: Mapped[str] = mapped_column(String(240), nullable=False)
    tender_ref: Mapped[str] = mapped_column(String(120), nullable=False)
    department_id: Mapped[str] = mapped_column(String(64), nullable=False)
    department_name: Mapped[str] = mapped_column(String(120), nullable=False)
    timestamp: Mapped[str] = mapped_column(String(40), nullable=False)
    previous_status: Mapped[str] = mapped_column(String(80), nullable=False)
    new_status: Mapped[str] = mapped_column(String(80), nullable=False)
    category: Mapped[str] = mapped_column(String(24), default='workflow', nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class DocumentChunkModel(Base):
    """Stores extracted page chunks + vector embeddings (pgvector on Neon PostgreSQL)."""
    __tablename__ = 'document_chunks'

    id: Mapped[str] = mapped_column(String(96), primary_key=True)
    owner_type: Mapped[str] = mapped_column(String(24), nullable=False, index=True)  # 'tender_doc' | 'kb_doc'
    owner_doc_id: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    parent_tender_id: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    document_name: Mapped[str] = mapped_column(String(260), nullable=False)
    version: Mapped[str] = mapped_column(String(24), nullable=False, index=True)
    is_current_version: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False, index=True)
    department_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)  # 'ALL' or dept id
    department_name: Mapped[str] = mapped_column(String(120), nullable=False)
    approval_status: Mapped[str] = mapped_column(String(48), default='Approved', nullable=False, index=True)
    applicability_status: Mapped[str] = mapped_column(String(48), default='Applicable', nullable=False, index=True)
    effective_date: Mapped[str] = mapped_column(String(32), default='', nullable=False)
    expiry_date: Mapped[str] = mapped_column(String(32), default='', nullable=False)
    doc_type: Mapped[str] = mapped_column(String(80), default='Tender Document', nullable=False)
    rule_reference: Mapped[str] = mapped_column(String(120), default='', nullable=False, index=True)
    page_number: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    chunk_index: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    section_heading: Mapped[str] = mapped_column(String(240), default='', nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    had_malicious_directives: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    token_estimate: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    metadata_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    embedding: Mapped[Any] = mapped_column(
        Vector(_EMBED_DIM) if _USE_PGVECTOR else JSON,
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class ChatSessionModel(Base):
    __tablename__ = 'chat_sessions'

    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    user_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    user_name: Mapped[str] = mapped_column(String(120), nullable=False)
    department_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    tender_id: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    tender_ref: Mapped[str] = mapped_column(String(80), nullable=False)
    document_name: Mapped[str] = mapped_column(String(260), default='All Context Sources', nullable=False)
    title: Mapped[str] = mapped_column(String(260), nullable=False)
    status: Mapped[str] = mapped_column(String(32), default='Saved', nullable=False)
    created_at: Mapped[str] = mapped_column(String(40), nullable=False)
    last_activity: Mapped[str] = mapped_column(String(40), nullable=False)

    messages: Mapped[list['ChatMessageModel']] = relationship(
        'ChatMessageModel', back_populates='session', cascade='all, delete-orphan', order_by='ChatMessageModel.id'
    )


class ChatMessageModel(Base):
    __tablename__ = 'chat_messages'

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    msg_id: Mapped[str] = mapped_column(String(80), nullable=False)
    session_id: Mapped[str] = mapped_column(
        String(80), ForeignKey('chat_sessions.id', ondelete='CASCADE'), nullable=False, index=True
    )
    sender: Mapped[str] = mapped_column(String(24), nullable=False)  # 'user' | 'assistant'
    timestamp: Mapped[str] = mapped_column(String(40), nullable=False)
    text: Mapped[str] = mapped_column(Text, nullable=False)
    citations_json: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list, nullable=False)
    retrieved_sources_json: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list, nullable=False)
    confidence_score: Mapped[int | None] = mapped_column(Integer, nullable=True)
    guardrail_flags_json: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    latency_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    is_blocked: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    session: Mapped[ChatSessionModel] = relationship('ChatSessionModel', back_populates='messages')


class ComplianceFindingModel(Base):
    """Stores per-tender compliance findings traced to extracted pages and approved KB rules."""
    __tablename__ = 'compliance_findings'

    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    tender_id: Mapped[str] = mapped_column(
        String(64), ForeignKey('tenders.id', ondelete='CASCADE'), nullable=False, index=True
    )
    run_id: Mapped[str | None] = mapped_column(String(80), nullable=True, index=True)
    document_id: Mapped[str] = mapped_column(String(80), default='', nullable=False, index=True)
    document_ref: Mapped[str] = mapped_column(String(260), nullable=False)
    category: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    severity: Mapped[str] = mapped_column(String(24), nullable=False, index=True)  # Critical | Major | Minor | Suggestion
    status: Mapped[str] = mapped_column(String(24), nullable=False, index=True)    # Pass | Review | Issue
    page_number: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    clause_number: Mapped[str] = mapped_column(String(180), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    explanation: Mapped[str] = mapped_column(Text, default='', nullable=False)
    supporting_evidence: Mapped[str] = mapped_column(Text, nullable=False)
    applicable_rule_ref: Mapped[str] = mapped_column(String(180), default='Internal Tender Consistency / Structure Check', nullable=False)
    applicable_policy_version: Mapped[str] = mapped_column(String(24), default='', nullable=False)
    applicable_kb_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    suggested_correction: Mapped[str] = mapped_column(Text, default='', nullable=False)
    confidence_score: Mapped[int] = mapped_column(Integer, default=85, nullable=False)
    reviewer_status: Mapped[str] = mapped_column(String(48), default='Pending Review', nullable=False, index=True)
    assigned_reviewer: Mapped[str] = mapped_column(String(120), default='Ananya Joshi', nullable=False)
    reviewer_remarks: Mapped[str] = mapped_column(Text, default='', nullable=False)
    is_ai_generated: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    analysis_source: Mapped[str] = mapped_column(String(48), default='deterministic_rule_engine', nullable=False)
    comments_json: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class AnalysisRunModel(Base):
    """Stores full and selected-section compliance analysis runs and preserved historical snapshots."""
    __tablename__ = 'analysis_runs'

    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    tender_id: Mapped[str] = mapped_column(
        String(64), ForeignKey('tenders.id', ondelete='CASCADE'), nullable=False, index=True
    )
    version: Mapped[str] = mapped_column(String(64), nullable=False)
    initiated_by: Mapped[str] = mapped_column(String(120), nullable=False)
    started_at: Mapped[str] = mapped_column(String(48), nullable=False)
    completed_at: Mapped[str] = mapped_column(String(48), nullable=False)
    status: Mapped[str] = mapped_column(String(32), default='Completed', nullable=False)  # Completed | In Progress | Superseded
    analysis_mode: Mapped[str] = mapped_column(String(48), default='deterministic_rule_engine', nullable=False)
    is_azure_ai_used: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    scope_type: Mapped[str] = mapped_column(String(32), default='full_tender', nullable=False)  # full_tender | selected_sections
    selected_sections_json: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    findings_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    critical_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    pass_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    review_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    issue_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    summary: Mapped[str] = mapped_column(Text, default='', nullable=False)
    dimension_summary_json: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list, nullable=False)
    findings_snapshot_json: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list, nullable=False)
    is_latest: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class BidderSubmissionModel(Base):
    """Stores bidder submissions per tender with separated Envelope-I and Envelope-II metadata."""
    __tablename__ = 'bidder_submissions'

    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    tender_id: Mapped[str] = mapped_column(
        String(64), ForeignKey('tenders.id', ondelete='CASCADE'), nullable=False, index=True
    )
    bidder_name: Mapped[str] = mapped_column(String(220), nullable=False)
    vendor_code: Mapped[str] = mapped_column(String(64), nullable=False)
    submitted_at: Mapped[str] = mapped_column(String(48), nullable=False)
    file_name: Mapped[str] = mapped_column(String(260), nullable=False)
    overall_compliance_pct: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    evaluation_status: Mapped[str] = mapped_column(String(48), default='Under Human Review', nullable=False)
    analysis_mode: Mapped[str] = mapped_column(String(48), default='deterministic_rule_engine', nullable=False)
    is_azure_ai_used: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    missing_documents_json: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    technical_deviations_json: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    human_committee_notes: Mapped[str] = mapped_column(Text, default='', nullable=False)
    # Kept strictly segregated from Envelope-I views and gated by role + procurement stage
    financial_bid_data_json: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)

    documents: Mapped[list['BidderDocumentModel']] = relationship(
        'BidderDocumentModel', back_populates='bidder', cascade='all, delete-orphan'
    )
    criteria: Mapped[list['BidderCriterionModel']] = relationship(
        'BidderCriterionModel', back_populates='bidder', cascade='all, delete-orphan', order_by='BidderCriterionModel.id'
    )


class BidderDocumentModel(Base):
    """Stores individual Envelope-I (Techno-Commercial) or Envelope-II (Financial/BOQ) uploaded files."""
    __tablename__ = 'bidder_documents'

    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    bidder_id: Mapped[str] = mapped_column(
        String(80), ForeignKey('bidder_submissions.id', ondelete='CASCADE'), nullable=False, index=True
    )
    tender_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    envelope_type: Mapped[str] = mapped_column(String(24), default='Envelope-I', nullable=False)  # Envelope-I | Envelope-II
    name: Mapped[str] = mapped_column(String(260), nullable=False)
    format: Mapped[str] = mapped_column(String(16), nullable=False)
    size: Mapped[str] = mapped_column(String(32), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    uploaded_at: Mapped[str] = mapped_column(String(48), nullable=False)
    uploaded_by: Mapped[str] = mapped_column(String(120), nullable=False)
    pages: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    processing_status: Mapped[str] = mapped_column(String(32), default='Processed', nullable=False)
    storage_mode: Mapped[str] = mapped_column(String(48), default='seeded_reference', nullable=False)
    extraction_mode: Mapped[str] = mapped_column(String(48), default='seeded_reference', nullable=False)
    blob_key: Mapped[str] = mapped_column(String(400), default='', nullable=False)
    blob_uri: Mapped[str] = mapped_column(String(600), default='', nullable=False)
    sha256: Mapped[str] = mapped_column(String(80), default='', nullable=False)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)

    bidder: Mapped[BidderSubmissionModel] = relationship('BidderSubmissionModel', back_populates='documents')


class BidderCriterionModel(Base):
    """Stores requirement-wise mapped bidder evidence and human review state."""
    __tablename__ = 'bidder_criteria'

    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    bidder_id: Mapped[str] = mapped_column(
        String(80), ForeignKey('bidder_submissions.id', ondelete='CASCADE'), nullable=False, index=True
    )
    criterion_name: Mapped[str] = mapped_column(String(140), nullable=False)
    requirement: Mapped[str] = mapped_column(Text, nullable=False)
    applicable_policy_ref: Mapped[str] = mapped_column(String(180), default='', nullable=False)
    tender_clause: Mapped[str] = mapped_column(String(120), nullable=False)
    submitted_info: Mapped[str] = mapped_column(Text, default='', nullable=False)
    extracted_value: Mapped[str] = mapped_column(String(220), default='', nullable=False)
    evidence_ref: Mapped[str] = mapped_column(String(260), default='', nullable=False)
    source_doc_id: Mapped[str] = mapped_column(String(80), default='', nullable=False)
    page_number: Mapped[int | None] = mapped_column(Integer, nullable=True)
    status: Mapped[str] = mapped_column(String(40), default='Review Required', nullable=False)
    explanation: Mapped[str] = mapped_column(Text, default='', nullable=False)
    confidence_score: Mapped[int] = mapped_column(Integer, default=80, nullable=False)
    reviewer_decision: Mapped[str] = mapped_column(String(48), default='Pending', nullable=False)
    reviewer_comment: Mapped[str] = mapped_column(Text, default='', nullable=False)
    comments_json: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list, nullable=False)

    bidder: Mapped[BidderSubmissionModel] = relationship('BidderSubmissionModel', back_populates='criteria')


class DepartmentTaskModel(Base):
    """Stores real department workflow task assignments, deadlines, remarks, and escalations."""
    __tablename__ = 'department_tasks'

    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    task_ref: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    tender_id: Mapped[str] = mapped_column(
        String(64), ForeignKey('tenders.id', ondelete='CASCADE'), nullable=False, index=True
    )
    department_id: Mapped[str] = mapped_column(
        String(64), ForeignKey('departments.id', ondelete='CASCADE'), nullable=False, index=True
    )
    title: Mapped[str] = mapped_column(Text, nullable=False)
    assignee: Mapped[str] = mapped_column(String(120), nullable=False)
    assigned_date: Mapped[str] = mapped_column(String(32), nullable=False)
    due_date: Mapped[str] = mapped_column(String(32), nullable=False)
    status: Mapped[str] = mapped_column(String(32), default='Pending', nullable=False)  # Pending|In Progress|Escalated|Completed
    priority: Mapped[str] = mapped_column(String(24), default='High', nullable=False)  # Normal|High|Urgent
    remarks_json: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list, nullable=False)
    history_json: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class TenderPolicyMappingModel(Base):
    """Per-tender Policy Applicability evaluation & human confirmation record."""
    __tablename__ = 'tender_policy_mappings'
    __table_args__ = (UniqueConstraint('tender_id', 'policy_id', name='uq_tender_policy_map'),)

    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    tender_id: Mapped[str] = mapped_column(
        String(64), ForeignKey('tenders.id', ondelete='CASCADE'), nullable=False, index=True
    )
    policy_id: Mapped[str] = mapped_column(
        String(64), ForeignKey('knowledge_documents.id', ondelete='CASCADE'), nullable=False, index=True
    )
    policy_name: Mapped[str] = mapped_column(String(260), nullable=False)
    policy_category: Mapped[str] = mapped_column(String(100), nullable=False)
    policy_reference: Mapped[str] = mapped_column(String(120), nullable=False)
    policy_version: Mapped[str] = mapped_column(String(24), nullable=False)
    applicability_status: Mapped[str] = mapped_column(String(48), nullable=False, index=True)
    system_suggested_status: Mapped[str] = mapped_column(String(48), nullable=False)
    reason: Mapped[str] = mapped_column(Text, default='', nullable=False)
    matched_conditions_json: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    failed_conditions_json: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)
    override_reference: Mapped[str] = mapped_column(String(180), default='', nullable=False)
    last_reviewed_by: Mapped[str] = mapped_column(String(120), default='', nullable=False)
    last_reviewed_at: Mapped[str] = mapped_column(String(40), default='', nullable=False)
    reviewer_comments: Mapped[str] = mapped_column(Text, default='', nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class TenderSpecificConditionModel(Base):
    """Tender-specific extracted requirements isolated from global policy library."""
    __tablename__ = 'tender_specific_conditions'

    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    tender_id: Mapped[str] = mapped_column(
        String(64), ForeignKey('tenders.id', ondelete='CASCADE'), nullable=False, index=True
    )
    requirement_description: Mapped[str] = mapped_column(Text, nullable=False)
    clause_reference: Mapped[str] = mapped_column(String(140), nullable=False)
    page_number: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    category: Mapped[str] = mapped_column(String(80), nullable=False)
    extracted_value: Mapped[str] = mapped_column(String(240), default='', nullable=False)
    evidence: Mapped[str] = mapped_column(Text, default='', nullable=False)
    source_doc_name: Mapped[str] = mapped_column(String(260), default='', nullable=False)
    verification_status: Mapped[str] = mapped_column(String(48), default='Extracted (Pending Verify)', nullable=False)
    reviewer_comments: Mapped[str] = mapped_column(Text, default='', nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class PolicyConflictModel(Base):
    """Detected conflicts between tender special conditions and mandatory/superseding policies."""
    __tablename__ = 'policy_conflicts'

    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    tender_id: Mapped[str] = mapped_column(
        String(64), ForeignKey('tenders.id', ondelete='CASCADE'), nullable=False, index=True
    )
    conflict_type: Mapped[str] = mapped_column(String(120), nullable=False)
    policy_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    policy_name: Mapped[str] = mapped_column(String(260), nullable=False)
    policy_reference: Mapped[str] = mapped_column(String(120), nullable=False)
    policy_source_ref: Mapped[str] = mapped_column(String(260), default='', nullable=False)
    tender_clause_ref: Mapped[str] = mapped_column(String(160), default='', nullable=False)
    tender_source_ref: Mapped[str] = mapped_column(String(260), default='', nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    severity: Mapped[str] = mapped_column(String(24), default='Critical', nullable=False)
    status: Mapped[str] = mapped_column(String(48), default='Requires Review', nullable=False, index=True)
    assigned_reviewer: Mapped[str] = mapped_column(String(120), default='', nullable=False)
    resolution_justification: Mapped[str] = mapped_column(Text, default='', nullable=False)
    resolved_by: Mapped[str] = mapped_column(String(120), default='', nullable=False)
    resolved_at: Mapped[str] = mapped_column(String(40), default='', nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class PolicyDecisionAuditModel(Base):
    """Immutable audit log of manual policy applicability confirmations, exclusions & conflict resolutions."""
    __tablename__ = 'policy_decision_audits'

    id: Mapped[str] = mapped_column(String(80), primary_key=True)
    tender_id: Mapped[str] = mapped_column(
        String(64), ForeignKey('tenders.id', ondelete='CASCADE'), nullable=False, index=True
    )
    policy_id: Mapped[str] = mapped_column(String(80), nullable=False)
    policy_name: Mapped[str] = mapped_column(String(260), nullable=False)
    user_name: Mapped[str] = mapped_column(String(120), nullable=False)
    user_role: Mapped[str] = mapped_column(String(120), nullable=False)
    timestamp: Mapped[str] = mapped_column(String(40), nullable=False)
    action: Mapped[str] = mapped_column(String(140), nullable=False)
    previous_status: Mapped[str] = mapped_column(String(48), nullable=False)
    new_status: Mapped[str] = mapped_column(String(48), nullable=False)
    reason: Mapped[str] = mapped_column(Text, default='', nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
