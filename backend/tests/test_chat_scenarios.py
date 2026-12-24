import json

from fastapi.testclient import TestClient
import pytest

from app.core.security import build_user_context
from app.database import Base, SessionLocal, engine
from app.models import KnowledgeDocumentModel
from app.schemas import RagChatRequest
from app.services.rag_service import execute_rag_chat
from tests.test_phase3_rag_guardrails import DeterministicTestEmbedder
from tests.test_seed_fixtures import seed_test_fixtures


class RecordingChatBackend:
    """Captures the exact grounded prompt & system context passed to the LLM and replies cleanly."""

    def __init__(self, reply_text: str | None = None):
        self.last_system_prompt = ''
        self.last_user_prompt = ''
        self.reply_text = reply_text

    def generate(self, system_prompt: str, user_prompt: str) -> str:
        self.last_system_prompt = system_prompt
        self.last_user_prompt = user_prompt
        ans = self.reply_text or 'Grounded reply based strictly on live portal records.'
        return json.dumps({'answer': ans, 'citations': []})


@pytest.fixture(scope='module')
def chat_db():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_test_fixtures(db)
        yield db
    finally:
        db.close()


def test_chat_how_many_bidders_and_failure_details(chat_db):
    embedder = DeterministicTestEmbedder()
    chat = RecordingChatBackend('There are 2 bidder submissions for Tender GEL/C&I-METER/373449.')
    ctx_pooja = build_user_context(chat_db, 'usr-po-elec')

    res = execute_rag_chat(
        chat_db,
        ctx_pooja,
        RagChatRequest(query='How many bidders are there in the system?'),
        embedder=embedder,
        chat_backend=chat,
        bypass_credential_gate_for_test=True,
    )
    assert res.status == 'ok'
    assert res.guardrails.insufficientEvidence is False
    assert res.guardrails.confidenceScore > 0
    assert 'Total Authorized Bidder Submissions:' in chat.last_user_prompt
    assert 'BIDDER SUBMISSIONS & EVALUATION SUMMARY:' in chat.last_user_prompt
    assert '373449' in chat.last_user_prompt
    assert any(t.tenderId == 'tnd-373449' for t in res.referencedTenders)


def test_chat_department_isolation_on_inventory_queries(chat_db):
    embedder = DeterministicTestEmbedder()
    chat = RecordingChatBackend()
    ctx_mech = build_user_context(chat_db, 'usr-po-mech')

    res = execute_rag_chat(
        chat_db,
        ctx_mech,
        RagChatRequest(query='How many bidders and tenders exist in the system?'),
        embedder=embedder,
        chat_backend=chat,
        bypass_credential_gate_for_test=True,
    )
    assert res.status == 'ok'
    # Mechanical officer sees 369047 (dept-mech), never 373449 (dept-elec)
    assert '369047' in chat.last_user_prompt
    assert '373449' not in chat.last_user_prompt
    assert all(t.tenderId != 'tnd-373449' for t in res.referencedTenders)


def test_chat_two_envelope_rbac_separation(chat_db):
    embedder = DeterministicTestEmbedder()
    ctx_pooja = build_user_context(chat_db, 'usr-po-elec')
    ctx_super = build_user_context(chat_db, 'usr-super')

    chat_po = RecordingChatBackend()
    execute_rag_chat(
        chat_db,
        ctx_pooja,
        RagChatRequest(query='What are the Envelope-II financial bid prices for bidders?', tenderId='tnd-373449'),
        embedder=embedder,
        chat_backend=chat_po,
        bypass_credential_gate_for_test=True,
    )
    assert 'Envelope-II Financial Data: [RESTRICTED' in chat_po.last_user_prompt

    chat_sa = RecordingChatBackend()
    execute_rag_chat(
        chat_db,
        ctx_super,
        RagChatRequest(query='What are the Envelope-II financial bid prices for bidders?', tenderId='tnd-373449'),
        embedder=embedder,
        chat_backend=chat_sa,
        bypass_credential_gate_for_test=True,
    )
    assert 'Envelope-II Financial Data: {' in chat_sa.last_user_prompt


def test_chat_findings_tasks_policies_and_follow_up_history(chat_db):
    embedder = DeterministicTestEmbedder()
    ctx_super = build_user_context(chat_db, 'usr-super')

    # 1. Findings + Reviews query
    chat_f = RecordingChatBackend()
    res_f = execute_rag_chat(
        chat_db,
        ctx_super,
        RagChatRequest(query='How many critical compliance findings are pending review?'),
        embedder=embedder,
        chat_backend=chat_f,
        bypass_credential_gate_for_test=True,
    )
    assert res_f.status == 'ok'
    assert 'COMPLIANCE FINDINGS & REVIEW QUEUE:' in chat_f.last_user_prompt

    # 2. Department tasks / escalations query
    chat_t = RecordingChatBackend()
    res_t = execute_rag_chat(
        chat_db,
        ctx_super,
        RagChatRequest(query='Which tasks are escalated or assigned across departments?'),
        embedder=embedder,
        chat_backend=chat_t,
        bypass_credential_gate_for_test=True,
    )
    assert res_t.status == 'ok'
    assert 'DEPARTMENT TASKS:' in chat_t.last_user_prompt

    # 3. Knowledge Library approved policy query (Draft/Under Review policies excluded from authoritative list)
    draft_kb = chat_db.query(KnowledgeDocumentModel).filter(KnowledgeDocumentModel.approval_status == 'Under Review').first()
    chat_p = RecordingChatBackend()
    res_p = execute_rag_chat(
        chat_db,
        ctx_super,
        RagChatRequest(query='Which procurement policies are approved and active in the Knowledge Library?'),
        embedder=embedder,
        chat_backend=chat_p,
        bypass_credential_gate_for_test=True,
    )
    assert res_p.status == 'ok'
    assert 'APPROVED & ACTIVE KNOWLEDGE LIBRARY POLICIES:' in chat_p.last_user_prompt
    if draft_kb is not None:
        assert draft_kb.name not in chat_p.last_user_prompt

    # 4. Multi-turn follow-up retains session history
    chat_turn1 = RecordingChatBackend('There are 4 bidders across your authorized tenders.')
    t1 = execute_rag_chat(
        chat_db,
        ctx_super,
        RagChatRequest(query='How many bidders are there in total?'),
        embedder=embedder,
        chat_backend=chat_turn1,
        bypass_credential_gate_for_test=True,
    )
    assert t1.sessionId

    chat_turn2 = RecordingChatBackend('Comparing the bidders...')
    t2 = execute_rag_chat(
        chat_db,
        ctx_super,
        RagChatRequest(query='Why did they fail?', sessionId=t1.sessionId),
        embedder=embedder,
        chat_backend=chat_turn2,
        bypass_credential_gate_for_test=True,
    )
    assert t2.status == 'ok'
    assert 'Recent Conversation History:' in chat_turn2.last_user_prompt
    assert 'How many bidders are there in total?' in chat_turn2.last_user_prompt


def test_chat_still_refuses_unrelated_out_of_scope_queries(chat_db):
    embedder = DeterministicTestEmbedder()
    chat = RecordingChatBackend()
    ctx_super = build_user_context(chat_db, 'usr-super')

    out = execute_rag_chat(
        chat_db,
        ctx_super,
        RagChatRequest(query='What is the moon rocket Mars launch weather?'),
        embedder=embedder,
        chat_backend=chat,
        bypass_credential_gate_for_test=True,
    )
    assert out.status == 'insufficient_evidence'
    assert out.guardrails.insufficientEvidence is True
