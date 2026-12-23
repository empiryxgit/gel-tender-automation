from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session, selectinload

from app.core.security import UserContext, get_current_user_ctx, require_permission
from app.database import get_db
from app.models import ChatSessionModel, DocumentChunkModel
from app.schemas import ApiActionResult, RagChatRequest, RagChatResponse
from app.services.rag_service import backfill_unindexed_documents, execute_rag_chat, index_document_into_pgvector

router = APIRouter(prefix='/api/v1/rag', tags=['RAG, pgvector & Urja Samvaad'])


@router.post('/index/{owner_type}/{owner_doc_id}')
def index_document_endpoint(
    owner_type: str,
    owner_doc_id: str,
    version: str | None = None,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
):
    require_permission(db, ctx, 'kb-library' if owner_type == 'kb_doc' else 'tender-list', 'edit', resource_ref=owner_doc_id)
    return index_document_into_pgvector(
        db,
        owner_type=owner_type,
        owner_doc_id=owner_doc_id,
        version=version,
    )


@router.post('/backfill')
def backfill_rag_index(
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
):
    require_permission(db, ctx, 'ai-chat', 'create', resource_ref='RAG-BACKFILL')
    return backfill_unindexed_documents(db)


@router.post('/chat', response_model=RagChatResponse)
def rag_chat_endpoint(
    payload: RagChatRequest,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
):
    return execute_rag_chat(db, ctx, payload)


@router.get('/chunks/summary')
def list_indexed_chunk_summary(
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
):
    require_permission(db, ctx, 'ai-chat', 'view', resource_ref='RAG-CHUNKS')
    allowed_depts = list(ctx.accessible_department_ids) + ['ALL']
    rows = db.query(DocumentChunkModel).filter(DocumentChunkModel.department_id.in_(allowed_depts)).all()
    grouped: dict[tuple[str, str], dict] = {}
    for r in rows:
        key = (r.owner_doc_id, r.version)
        entry = grouped.setdefault(
            key,
            {
                'ownerType': r.owner_type,
                'ownerDocId': r.owner_doc_id,
                'documentName': r.document_name,
                'ruleReference': r.rule_reference,
                'version': r.version,
                'isCurrentVersion': r.is_current_version,
                'approvalStatus': r.approval_status,
                'applicabilityStatus': r.applicability_status,
                'chunkCount': 0,
            },
        )
        entry['chunkCount'] += 1
    return {
        'totalChunks': len(rows),
        'currentVersionChunks': sum(1 for r in rows if r.is_current_version),
        'documents': list(grouped.values()),
    }


@router.get('/sessions')
def list_chat_sessions(
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
):
    require_permission(db, ctx, 'ai-history', 'view', resource_ref='CHAT-HISTORY')
    allowed_depts = list(ctx.accessible_department_ids)
    sessions = (
        db.query(ChatSessionModel)
        .options(selectinload(ChatSessionModel.messages))
        .filter(ChatSessionModel.department_id.in_(allowed_depts))
        .order_by(ChatSessionModel.created_at.desc())
        .all()
    )
    return {
        'items': [
            {
                'id': s.id,
                'tenderRef': s.tender_ref,
                'documentName': s.document_name,
                'userName': s.user_name,
                'title': s.title,
                'timestamp': s.last_activity,
                'createdAt': s.created_at,
                'lastActivity': s.last_activity,
                'status': s.status,
                'messages': [
                    {
                        'id': m.msg_id,
                        'sender': m.sender,
                        'timestamp': m.timestamp,
                        'text': m.text,
                        'citations': m.citations_json or [],
                        'retrievedSources': m.retrieved_sources_json or [],
                        'confidenceScore': m.confidence_score,
                        'guardrailFlags': m.guardrail_flags_json or [],
                        'latency': m.latency_json,
                        'isSimulated': False,
                    }
                    for m in s.messages
                ],
            }
            for s in sessions
        ]
    }


@router.delete('/sessions/{session_id}', response_model=ApiActionResult)
def delete_chat_session(
    session_id: str,
    ctx: UserContext = Depends(get_current_user_ctx),
    db: Session = Depends(get_db),
):
    session = db.query(ChatSessionModel).filter(ChatSessionModel.id == session_id).first()
    if not session:
        raise HTTPException(status_code=404, detail='Conversation session not found.')
    require_permission(db, ctx, 'ai-history', 'delete', department_id=session.department_id, resource_ref=session.tender_ref)
    db.delete(session)
    db.commit()
    return ApiActionResult(message='Deleted conversation session.')
