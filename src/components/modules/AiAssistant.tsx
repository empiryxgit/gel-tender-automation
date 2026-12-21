import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Clock,
  Database,
  ExternalLink,
  FileText,
  History,
  Info,
  Loader2,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { AI_SAMPLE_PROMPTS } from '../../data/mockData';
import { useAppState } from '../../context/AppStateContext';
import {
  BackendChatSession,
  deleteRagSessionApi,
  fetchChunkSummaryApi,
  fetchRagSessionsApi,
  ragChatApi,
} from '../../services/apiClient';
import { ChatMessage } from '../../types';
import { ToneBadge } from '../ui/Badges';

function renderFormattedLine(line: string, keyPrefix: string) {
  const parts = line.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g);
  return (
    <React.Fragment key={keyPrefix}>
      {parts.map((part, i) => {
        if (part.startsWith('**') && part.endsWith('**')) {
          return <strong key={i}>{part.slice(2, -2)}</strong>;
        }
        if (part.startsWith('*') && part.endsWith('*')) {
          return <em key={i}>{part.slice(1, -1)}</em>;
        }
        return <React.Fragment key={i}>{part}</React.Fragment>;
      })}
    </React.Fragment>
  );
}

function renderFormattedMessage(text: string) {
  const lines = text.split('\n');
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13.5, lineHeight: 1.55 }}>
      {lines.map((line, idx) =>
        line.trim() === '' ? (
          <div key={idx} style={{ height: 4 }} />
        ) : (
          <div key={idx}>{renderFormattedLine(line, `l-${idx}`)}</div>
        ),
      )}
    </div>
  );
}

export const AiAssistant: React.FC = () => {
  const {
    activeRoute,
    navigateToRoute,
    effectiveUser,
    backendOnline,
    integrationStatus,
    scopedTenders,
    activeAuthoritativeKnowledgeDocs,
    chatSessions,
    selectedTenderId,
    setSelectedTenderId,
    canViewMenu,
    canDo,
    deleteChatSession,
    notify,
  } = useAppState();

  const activeTender = scopedTenders.find((t) => t.id === selectedTenderId) ?? scopedTenders[0];
  const isHistoryView = activeRoute === '/ai-assistant/history';
  const ragReady = Boolean(backendOnline && integrationStatus?.rag_integration_ready);

  const [docContext, setDocContext] = useState<string>('ALL');
  const [versionFilter, setVersionFilter] = useState<string>('');
  const [historySearch, setHistorySearch] = useState('');
  const [loadingChat, setLoadingChat] = useState(false);
  const [activeSessionId, setActiveSessionId] = useState<string | undefined>(undefined);
  const [backendSessions, setBackendSessions] = useState<BackendChatSession[]>([]);
  const [chunkCount, setChunkCount] = useState<{ totalChunks: number; currentVersionChunks: number } | null>(null);

  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'msg-welcome',
      sender: 'assistant',
      timestamp: 'Ready',
      isSimulated: !ragReady,
      text: `Hello **${effectiveUser.name}**. Welcome to **Urja Samvaad** under **GEL Urja Sahayak**.\n\nSelect a tender, document context, and optional version filter, then submit your compliance question. Answers require active **Neon PostgreSQL (pgvector)** and **Azure OpenAI** credentials and enforce all 9 security, approval, and citation guardrails.`,
      citations: [],
    },
  ]);

  const [input, setInput] = useState('');

  useEffect(() => {
    if (!backendOnline) return;
    fetchRagSessionsApi(effectiveUser.id)
      .then((res) => setBackendSessions(res.items))
      .catch(() => setBackendSessions([]));
    fetchChunkSummaryApi(effectiveUser.id)
      .then(setChunkCount)
      .catch(() => setChunkCount(null));
  }, [backendOnline, effectiveUser.id]);

  const displayedSessions = backendOnline ? backendSessions : chatSessions;

  const availableDocContexts = useMemo(() => {
    const items: { label: string; value: string }[] = [{ label: 'All Tender & Knowledge Documents', value: 'ALL' }];
    activeTender?.documents.forEach((d) => items.push({ label: `Tender Doc: ${d.name} (${d.currentVersion})`, value: d.name }));
    activeAuthoritativeKnowledgeDocs.forEach((kb) => items.push({ label: `KB Rule: ${kb.ruleReference} — ${kb.name}`, value: kb.ruleReference }));
    return items;
  }, [activeTender, activeAuthoritativeKnowledgeDocs]);

  const filteredSessions = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return displayedSessions;
    return displayedSessions.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.tenderRef.toLowerCase().includes(q) ||
        (s.userName?.toLowerCase().includes(q) ?? false) ||
        (s.documentName?.toLowerCase().includes(q) ?? false),
    );
  }, [displayedSessions, historySearch]);

  const sendPrompt = async (promptText: string) => {
    if (!canDo('ai-chat', 'create')) {
      notify('Access Denied: Chat creation permission required.', 'error');
      return;
    }
    const trimmed = promptText.trim();
    if (!trimmed) return;

    const userMsg: ChatMessage = { id: `u-${Date.now()}`, sender: 'user', timestamp: 'Just now', text: trimmed };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');

    if (!backendOnline) {
      const errMsg: ChatMessage = {
        id: `a-${Date.now() + 1}`,
        sender: 'assistant',
        timestamp: 'Just now',
        isBlocked: true,
        text: '**RAG Backend Unreachable:** FastAPI server must be running with Neon `pgvector` and Azure OpenAI credentials configured. Urja Samvaad will not fabricate AI answers.',
      };
      setMessages((prev) => [...prev, errMsg]);
      notify('FastAPI backend offline — cannot execute RAG query.', 'error');
      return;
    }

    setLoadingChat(true);
    try {
      const res = await ragChatApi(effectiveUser.id, {
        query: trimmed,
        tenderId: activeTender?.id,
        documentContext: docContext,
        versionFilter: versionFilter.trim() || undefined,
        topK: 5,
        sessionId: activeSessionId,
      });

      if (res.sessionId) setActiveSessionId(res.sessionId);

      const botMsg: ChatMessage = {
        id: `a-${Date.now() + 1}`,
        sender: 'assistant',
        timestamp: 'Just now',
        text: res.answer,
        citations: res.citations,
        retrievedSources: res.retrievedSources,
        confidenceScore: res.guardrails.confidenceScore,
        guardrailFlags: res.guardrails.flags,
        latency: res.latency,
        isBlocked: res.status === 'blocked_guardrail',
        isSimulated: false,
      };
      setMessages((prev) => [...prev, botMsg]);

      if (res.status === 'blocked_guardrail') {
        notify('Request blocked by AI Security Guardrail & logged to audit trail.', 'error');
      } else if (res.status === 'insufficient_evidence') {
        notify('Insufficient supporting evidence in authorized documents.', 'warning');
      }
      fetchRagSessionsApi(effectiveUser.id).then((s) => setBackendSessions(s.items)).catch(() => undefined);
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'RAG execution failed';
      const errMsg: ChatMessage = {
        id: `a-${Date.now() + 1}`,
        sender: 'assistant',
        timestamp: 'Just now',
        isBlocked: true,
        text: `**RAG Integration Blocked / Error:**\n\n${detail}`,
      };
      setMessages((prev) => [...prev, errMsg]);
      notify(detail, 'error');
    } finally {
      setLoadingChat(false);
    }
  };

  const openCitationTarget = (docName: string, section: string) => {
    const kbMatch = activeAuthoritativeKnowledgeDocs.find(
      (kb) =>
        kb.name.toLowerCase() === docName.toLowerCase() ||
        kb.ruleReference.toLowerCase() === section.toLowerCase() ||
        docName.toLowerCase().includes(kb.ruleReference.toLowerCase()),
    );
    if (kbMatch && canViewMenu('kb-library')) {
      navigateToRoute(`/knowledge-base/view/${kbMatch.id}/overview`);
      return;
    }
    if (activeTender && canViewMenu('tender-list')) {
      navigateToRoute(`/tenders/view/${activeTender.id}/documents`);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 700, color: 'var(--gel-blue-dark)' }}>
            Urja Samvaad
          </h1>
          <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', marginTop: 2 }}>
            Your intelligent conversation assistant for procurement, tender compliance and knowledge management.
          </p>
        </div>
        <ToneBadge tone={ragReady ? 'green' : 'red'}>
          {ragReady
            ? 'GEL Urja Sahayak · Neon pgvector + Azure OpenAI Active'
            : 'GEL Urja Sahayak · RAG Inactive (Credentials Not Configured)'}
        </ToneBadge>
      </div>

      {/* Explicit RAG / pgvector / Azure OpenAI Status Banner */}
      {!ragReady ? (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: 10,
            background: 'var(--gel-red-light)',
            border: '1px solid #F3B3B4',
            color: 'var(--gel-red-dark)',
            fontSize: 12.5,
            display: 'flex',
            alignItems: 'flex-start',
            gap: 10,
          }}
        >
          <AlertTriangle size={17} style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <strong>RAG Integration Not Active:</strong> Neon PostgreSQL (`pgvector`) and/or Azure OpenAI credentials are not configured in `backend/.env`. Requests are blocked at the credential gate (`HTTP 503`) rather than displaying fabricated AI answers; RBAC, Department Isolation, and Prompt Injection Guardrails remain actively enforced.
            {integrationStatus?.missing_rag_credentials && integrationStatus.missing_rag_credentials.length > 0 && (
              <div style={{ marginTop: 4 }}>
                <strong>Missing Configuration:</strong> {integrationStatus.missing_rag_credentials.join(' · ')}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="demo-banner" style={{ background: 'var(--gel-green-light)', borderColor: '#B6DFC3', color: 'var(--gel-green-dark)' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Database size={14} /> <strong>Neon pgvector &amp; Azure OpenAI Connected</strong> · Indexed Chunks: {chunkCount?.currentVersionChunks ?? 0} current / {chunkCount?.totalChunks ?? 0} total
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <ShieldCheck size={14} /> 9 AI Guardrails Active
          </span>
        </div>
      )}

      {/* Submenu Tabs */}
      <div className="card">
        <div className="tabs" role="tablist" aria-label="GEL Urja Sahayak tabs" style={{ padding: '0 16px' }}>
          {canViewMenu('ai-chat') && (
            <button
              role="tab"
              aria-selected={!isHistoryView}
              className={`tab-btn ${!isHistoryView ? 'active' : ''}`}
              onClick={() => navigateToRoute('/ai-assistant/chat')}
            >
              <Sparkles size={15} /> Urja Samvaad
            </button>
          )}
          {canViewMenu('ai-history') && (
            <button
              role="tab"
              aria-selected={isHistoryView}
              className={`tab-btn ${isHistoryView ? 'active' : ''}`}
              onClick={() => navigateToRoute('/ai-assistant/history')}
            >
              <History size={15} /> Conversation History ({displayedSessions.length})
            </button>
          )}
        </div>
      </div>

      {isHistoryView ? (
        <div className="card">
          <div className="card-header">
            <h2 style={{ fontSize: 15.5 }}>Saved Conversation History ({filteredSessions.length})</h2>
            <div style={{ position: 'relative', minWidth: 240 }}>
              <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
              <input
                className="input"
                style={{ paddingLeft: 32 }}
                placeholder="Search title, user, tender..."
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
              />
            </div>
          </div>

          {filteredSessions.length === 0 ? (
            <div className="card-body" style={{ textAlign: 'center', padding: 36, color: 'var(--text-secondary)' }}>
              No saved conversations match your filter yet. Ask a compliance question in Urja Samvaad to create one.
            </div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Conversation Title</th>
                    <th>User</th>
                    <th>Related Tender</th>
                    <th>Document Context</th>
                    <th>Created Date</th>
                    <th>Last Activity</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredSessions.map((s) => (
                    <tr key={s.id}>
                      <td style={{ fontWeight: 600, maxWidth: 260 }}>{s.title}</td>
                      <td>{s.userName ?? 'Authorized User'}</td>
                      <td className="mono" style={{ whiteSpace: 'nowrap' }}>{s.tenderRef}</td>
                      <td style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{s.documentName ?? 'All Context Sources'}</td>
                      <td style={{ whiteSpace: 'nowrap', fontSize: 12 }}>{s.createdAt ?? s.timestamp}</td>
                      <td style={{ whiteSpace: 'nowrap', fontSize: 12 }}>{s.lastActivity ?? s.timestamp}</td>
                      <td><ToneBadge tone="green">{s.status ?? 'Saved'}</ToneBadge></td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'inline-flex', gap: 6 }}>
                          {canViewMenu('ai-chat') && (
                            <button
                              className="btn btn-secondary btn-sm"
                              onClick={() => {
                                const matchingTender = scopedTenders.find((t) => t.referenceNo === s.tenderRef);
                                if (matchingTender) setSelectedTenderId(matchingTender.id);
                                if (s.documentName && s.documentName !== 'All Context Sources') {
                                  setDocContext(s.documentName);
                                } else {
                                  setDocContext('ALL');
                                }
                                setMessages(s.messages);
                                setActiveSessionId(s.id);
                                navigateToRoute('/ai-assistant/chat');
                              }}
                            >
                              Restore Thread
                            </button>
                          )}
                          {canDo('ai-history', 'delete') && (
                            <button
                              className="btn btn-ghost btn-sm"
                              onClick={async () => {
                                if (backendOnline) {
                                  try {
                                    await deleteRagSessionApi(effectiveUser.id, s.id);
                                    setBackendSessions((prev) => prev.filter((item) => item.id !== s.id));
                                    notify('Deleted conversation from database.', 'info');
                                  } catch (err) {
                                    notify(`Delete failed: ${err instanceof Error ? err.message : 'Error'}`, 'error');
                                  }
                                } else {
                                  deleteChatSession(s.id);
                                }
                              }}
                              aria-label="Delete conversation"
                            >
                              <Trash2 size={14} color="var(--gel-red)" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className="assistant-layout">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="card card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--gel-blue-dark)', marginBottom: 4 }}>TENDER SELECTOR</div>
                <select
                  className="select"
                  aria-label="Select tender context"
                  value={activeTender?.id ?? ''}
                  onChange={(e) => {
                    setSelectedTenderId(e.target.value);
                    setDocContext('ALL');
                  }}
                >
                  {scopedTenders.map((t) => (
                    <option key={t.id} value={t.id}>{t.referenceNo}</option>
                  ))}
                </select>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>{activeTender?.title}</div>
              </div>

              <div>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--gel-blue-dark)', marginBottom: 4 }}>DOCUMENT CONTEXT SELECTOR</div>
                <select
                  className="select"
                  aria-label="Select document context"
                  value={docContext}
                  onChange={(e) => setDocContext(e.target.value)}
                >
                  {availableDocContexts.map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              </div>

              <div>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--gel-blue-dark)', marginBottom: 4 }}>DOCUMENT VERSION FILTER (OPTIONAL)</div>
                <input
                  className="input"
                  placeholder="Current Approved (default) or e.g. v2.0"
                  value={versionFilter}
                  onChange={(e) => setVersionFilter(e.target.value)}
                />
              </div>

              <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: 10 }}>
                <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                  ATTACHED TENDER DOCUMENTS ({activeTender?.documents.length ?? 0})
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                  {activeTender?.documents.map((d) => (
                    <div key={d.id} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                      <FileText size={13} color="var(--gel-blue)" />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.name}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {canDo('ai-chat', 'create') && (
              <div className="card card-body" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--gel-blue-dark)', marginBottom: 4 }}>
                  Sample Compliance Queries
                </div>
                {AI_SAMPLE_PROMPTS.map((p) => {
                  const refText = activeTender?.referenceNo ?? 'active tender';
                  const dynamicLabel = p.label
                    .replace('GEL/C&I-METER/373449', refText)
                    .replace('key clause conflicts in active tender', `key clause conflicts in ${refText}`);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => sendPrompt(dynamicLabel)}
                      style={{ justifyContent: 'flex-start', textAlign: 'left', whiteSpace: 'normal', height: 'auto', padding: '8px 10px' }}
                    >
                      <Sparkles size={13} color="var(--gel-blue)" style={{ flexShrink: 0 }} />
                      <span>{dynamicLabel}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="card" style={{ display: 'flex', flexDirection: 'column', minHeight: 560, maxHeight: 680 }}>
            <div className="card-header" style={{ background: 'var(--bg-hover)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <BookOpen size={17} color="var(--gel-blue)" />
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>
                    Context: {activeTender?.referenceNo ?? 'None'} {docContext !== 'ALL' ? `· ${docContext}` : ''}
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                    Grounded in Authorized Department Documents + {activeAuthoritativeKnowledgeDocs.length} Approved &amp; Applicable Rules
                  </div>
                </div>
              </div>
            </div>

            <div style={{ flex: 1, overflowY: 'auto', padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
              {messages.map((m) => (
                <div
                  key={m.id}
                  style={{
                    alignSelf: m.sender === 'user' ? 'flex-end' : 'flex-start',
                    maxWidth: '88%',
                    background:
                      m.sender === 'user'
                        ? 'var(--gel-blue)'
                        : m.isBlocked
                          ? 'var(--gel-red-light)'
                          : 'var(--bg-hover)',
                    color: m.sender === 'user' ? '#FFFFFF' : m.isBlocked ? 'var(--gel-red-dark)' : 'var(--text-primary)',
                    border:
                      m.sender === 'user'
                        ? 'none'
                        : m.isBlocked
                          ? '1px solid #F3B3B4'
                          : '1px solid var(--border-color)',
                    borderRadius: 10,
                    padding: '12px 14px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 5, fontSize: 11, opacity: 0.9 }}>
                    <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      {m.isBlocked && <ShieldAlert size={13} />}
                      {m.sender === 'user' ? 'You' : 'Urja Samvaad (Phase 3 RAG)'}
                    </strong>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                      {typeof m.confidenceScore === 'number' && m.confidenceScore > 0 && (
                        <span>Confidence: <strong>{m.confidenceScore}%</strong></span>
                      )}
                      {m.latency && (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                          <Clock size={11} /> {m.latency.totalMs}ms (Ret: {m.latency.retrievalMs}ms · LLM: {m.latency.generationMs}ms)
                        </span>
                      )}
                      <span>{m.id === 'msg-welcome' ? (ragReady ? 'RAG Connected' : 'Credentials Required') : m.timestamp}</span>
                    </div>
                  </div>
                  {renderFormattedMessage(m.text)}
                  {m.guardrailFlags && m.guardrailFlags.length > 0 && (
                    <div style={{ marginTop: 8, display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                      {m.guardrailFlags.map((flag) => (
                        <ToneBadge key={flag} tone={flag.includes('BLOCKED') || flag.includes('SANITIZED') ? 'red' : 'orange'}>
                          {flag}
                        </ToneBadge>
                      ))}
                    </div>
                  )}
                  {m.citations && m.citations.length > 0 && (
                    <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px solid var(--border-color)', display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {m.citations.map((cit, idx) => (
                        <button
                          key={`${cit.docName}-${idx}`}
                          type="button"
                          onClick={() => openCitationTarget(cit.docName, cit.section)}
                          style={{
                            fontSize: 11.5,
                            padding: '3px 8px',
                            borderRadius: 6,
                            background: 'var(--gel-blue-light)',
                            color: 'var(--gel-blue-dark)',
                            fontWeight: 500,
                            border: '1px solid #C5E2F5',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                          }}
                        >
                          <span>{cit.docName} · {cit.section} {cit.page ? `(p.${cit.page})` : ''}</span>
                          <ExternalLink size={11} />
                        </button>
                      ))}
                    </div>
                  )}
                  {m.retrievedSources && m.retrievedSources.length > 0 && (
                    <details style={{ marginTop: 10, paddingTop: 8, borderTop: '1px dashed var(--border-color)', fontSize: 12 }}>
                      <summary style={{ cursor: 'pointer', fontWeight: 600, color: 'var(--gel-blue-dark)' }}>
                        Actual Retrieved Source Documents ({m.retrievedSources.length} chunk{m.retrievedSources.length > 1 ? 's' : ''})
                      </summary>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
                        {m.retrievedSources.map((src) => (
                          <div key={src.chunkId} style={{ padding: 8, borderRadius: 6, background: '#FFFFFF', border: '1px solid var(--border-color)' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 600, fontSize: 11.5 }}>
                              <span>{src.documentName} ({src.version} · p.{src.pageNumber})</span>
                              <span>Similarity: {Math.round(src.similarityScore * 100)}%</span>
                            </div>
                            <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 2 }}>
                              {src.sectionHeading} · {src.departmentName} · {src.approvalStatus}
                            </div>
                            <div style={{ fontSize: 11.5, marginTop: 4, color: 'var(--text-primary)' }}>{src.excerpt}</div>
                          </div>
                        ))}
                      </div>
                    </details>
                  )}
                </div>
              ))}
            </div>

            <div style={{ padding: '12px 16px', borderTop: '1px solid var(--border-color)', background: 'var(--bg-surface)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: 'var(--text-muted)', marginBottom: 8 }}>
                <Info size={13} />{' '}
                {ragReady
                  ? 'Connected to Neon pgvector & Azure OpenAI with permission-filtered retrieval and citation guardrails.'
                  : 'RAG execution requires live Neon PostgreSQL (pgvector) & Azure OpenAI credentials — unconfigured queries return HTTP 503.'}
              </div>
              {canDo('ai-chat', 'create') && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    sendPrompt(input);
                  }}
                  style={{ display: 'flex', gap: 8 }}
                >
                  <input
                    className="input"
                    placeholder="Ask about clauses, contradictions, BQC rules, Bank GR, or test prompt injection..."
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    disabled={loadingChat}
                  />
                  <button type="submit" className="btn btn-primary" disabled={!input.trim() || loadingChat}>
                    {loadingChat ? <Loader2 size={15} /> : <Send size={15} />} {loadingChat ? 'Checking...' : 'Ask'}
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
