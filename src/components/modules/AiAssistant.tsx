import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  ExternalLink,
  FolderKanban,
  History,
  Info,
  Loader2,
  PlusCircle,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useAppState } from '../../context/AppStateContext';
import {
  BackendChatSession,
  deleteRagSessionApi,
  fetchRagSessionsApi,
  ragChatApi,
} from '../../services/apiClient';
import { ChatMessage, ReferencedTenderItem, RetrievedSourceItem } from '../../types';
import { ToneBadge } from '../ui/Badges';

function renderInlinePageTokens(
  text: string,
  keyPrefix: string,
  canOpenPage?: (pageNum: number) => boolean,
  onOpenPage?: (pageNum: number) => void,
): React.ReactNode {
  if (!canOpenPage || !onOpenPage) return text;
  const pageRegex = /\b((?:Pages?|pp?\.)\s*(\d+))\b/gi;
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = pageRegex.exec(text)) !== null) {
    const fullMatch = match[1];
    const pageNum = Number(match[2]);
    if (match.index > lastIndex) {
      nodes.push(<React.Fragment key={`${keyPrefix}-t-${lastIndex}`}>{text.slice(lastIndex, match.index)}</React.Fragment>);
    }
    if (Number.isFinite(pageNum) && pageNum > 0 && canOpenPage(pageNum)) {
      nodes.push(
        <button
          key={`${keyPrefix}-p-${match.index}`}
          type="button"
          onClick={() => onOpenPage(pageNum)}
          title={`Open Page ${pageNum} in document preview and highlight referenced text`}
          style={{
            background: 'var(--gel-blue-light)',
            color: 'var(--gel-blue-dark)',
            border: '1px solid #9ED2F2',
            borderRadius: 4,
            padding: '0px 5px',
            margin: '0 2px',
            fontSize: '0.92em',
            fontWeight: 700,
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 3,
            verticalAlign: 'baseline',
          }}
        >
          <span>{fullMatch}</span>
          <ExternalLink size={10} />
        </button>,
      );
    } else {
      nodes.push(<React.Fragment key={`${keyPrefix}-raw-${match.index}`}>{fullMatch}</React.Fragment>);
    }
    lastIndex = match.index + fullMatch.length;
  }

  if (lastIndex === 0) return text;
  if (lastIndex < text.length) {
    nodes.push(<React.Fragment key={`${keyPrefix}-tail`}>{text.slice(lastIndex)}</React.Fragment>);
  }
  return nodes;
}

function renderFormattedLine(
  line: string,
  keyPrefix: string,
  canOpenPage?: (pageNum: number) => boolean,
  onOpenPage?: (pageNum: number) => void,
) {
  const parts = line.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g);
  return (
    <React.Fragment key={keyPrefix}>
      {parts.map((part, i) => {
        if (part.startsWith('**') && part.endsWith('**')) {
          return (
            <strong key={i}>
              {renderInlinePageTokens(part.slice(2, -2), `${keyPrefix}-b-${i}`, canOpenPage, onOpenPage)}
            </strong>
          );
        }
        if (part.startsWith('*') && part.endsWith('*')) {
          return (
            <em key={i}>
              {renderInlinePageTokens(part.slice(1, -1), `${keyPrefix}-i-${i}`, canOpenPage, onOpenPage)}
            </em>
          );
        }
        return (
          <React.Fragment key={i}>
            {renderInlinePageTokens(part, `${keyPrefix}-n-${i}`, canOpenPage, onOpenPage)}
          </React.Fragment>
        );
      })}
    </React.Fragment>
  );
}

function renderFormattedMessage(
  text: string,
  canOpenPage?: (pageNum: number) => boolean,
  onOpenPage?: (pageNum: number) => void,
) {
  const lines = text.split('\n');
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 13.5, lineHeight: 1.55 }}>
      {lines.map((line, idx) =>
        line.trim() === '' ? (
          <div key={idx} style={{ height: 4 }} />
        ) : (
          <div key={idx}>{renderFormattedLine(line, `l-${idx}`, canOpenPage, onOpenPage)}</div>
        ),
      )}
    </div>
  );
}

function deriveReferencedTenders(msg: ChatMessage): ReferencedTenderItem[] {
  if (msg.referencedTenders && msg.referencedTenders.length > 0) {
    return msg.referencedTenders;
  }
  const map = new Map<string, ReferencedTenderItem>();
  (msg.retrievedSources ?? []).forEach((src) => {
    if (src.tenderId && src.tenderRef) {
      if (!map.has(src.tenderId)) {
        map.set(src.tenderId, {
          tenderId: src.tenderId,
          tenderRef: src.tenderRef,
          tenderTitle: src.tenderTitle ?? '',
          departmentName: src.departmentName,
        });
      }
    }
  });
  return Array.from(map.values());
}

export const AiAssistant: React.FC = () => {
  const {
    activeRoute,
    navigateToRoute,
    effectiveUser,
    backendOnline,
    integrationStatus,
    scopedTenders,
    scopedKnowledgeBase,
    activeAuthoritativeKnowledgeDocs,
    chatSessions,
    canViewMenu,
    canDo,
    deleteChatSession,
    notify,
  } = useAppState();

  const isHistoryView = activeRoute === '/ai-assistant/history';
  const assistantReady = Boolean(backendOnline && integrationStatus?.rag_integration_ready);

  const [historySearch, setHistorySearch] = useState('');
  const [loadingChat, setLoadingChat] = useState(false);
  const [activeSessionId, setActiveSessionId] = useState<string | undefined>(undefined);
  const [backendSessions, setBackendSessions] = useState<BackendChatSession[]>([]);

  const welcomeMessage = useMemo<ChatMessage>(
    () => ({
      id: 'msg-welcome',
      sender: 'assistant',
      timestamp: 'Ready',
      text: `Hello **${effectiveUser.name}**. Welcome to **Urja Samvaad**.\n\nAsk any question across your authorized **Knowledge Library** policies, **Tender Management** packages, and **Bidder** submissions. Relevant source tenders and supporting documents are highlighted automatically.`,
      citations: [],
    }),
    [effectiveUser.name],
  );

  const [messages, setMessages] = useState<ChatMessage[]>([welcomeMessage]);
  const [input, setInput] = useState('');

  useEffect(() => {
    if (!backendOnline) return;
    fetchRagSessionsApi(effectiveUser.id)
      .then((res) => setBackendSessions(res.items))
      .catch(() => setBackendSessions([]));
  }, [backendOnline, effectiveUser.id]);

  const displayedSessions = useMemo(() => {
    if (backendOnline) {
      return backendSessions.map((s) => ({
        id: s.id,
        tenderRef: s.tenderRef,
        documentName: s.documentName ?? 'All Authorized Sources',
        userName: s.userName ?? effectiveUser.name,
        title: s.title,
        timestamp: s.lastActivity ?? s.timestamp,
        createdAt: s.createdAt ?? s.timestamp,
        lastActivity: s.lastActivity ?? s.timestamp,
        status: (s.status as 'Saved' | 'Active') ?? 'Saved',
        messages: s.messages,
      }));
    }
    return chatSessions;
  }, [backendOnline, backendSessions, chatSessions, effectiveUser.name]);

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

  const startNewChat = () => {
    setActiveSessionId(undefined);
    setMessages([welcomeMessage]);
    setInput('');
  };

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
        text: '**Service Unavailable:** Unable to connect to the compliance assistant service right now.',
      };
      setMessages((prev) => [...prev, errMsg]);
      notify('Backend service offline — unable to answer right now.', 'error');
      return;
    }

    setLoadingChat(true);
    try {
      const res = await ragChatApi(effectiveUser.id, {
        query: trimmed,
        documentContext: 'ALL',
        topK: 8,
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
        referencedTenders: res.referencedTenders,
        isBlocked: res.status === 'blocked_guardrail',
      };
      setMessages((prev) => [...prev, botMsg]);

      if (res.status === 'blocked_guardrail') {
        notify('Request blocked by security policy and logged to audit trail.', 'error');
      } else if (res.status === 'insufficient_evidence') {
        notify('Insufficient supporting evidence in authorized documents.', 'warning');
      }
      fetchRagSessionsApi(effectiveUser.id).then((s) => setBackendSessions(s.items)).catch(() => undefined);
    } catch (err) {
      const rawDetail = err instanceof Error ? err.message : 'Unable to process your question right now.';
      const detail = /pgvector|azure|openai|rag|credentials|database_url/i.test(rawDetail)
        ? 'Compliance search service is pending environment setup. Please contact your administrator.'
        : rawDetail;
      const errMsg: ChatMessage = {
        id: `a-${Date.now() + 1}`,
        sender: 'assistant',
        timestamp: 'Just now',
        isBlocked: true,
        text: `**Unable to Process Request:**\n\n${detail}`,
      };
      setMessages((prev) => [...prev, errMsg]);
      notify(detail, 'error');
    } finally {
      setLoadingChat(false);
    }
  };

  const findKbMatch = (docName: string, section: string, ownerDocId?: string) => {
    const cleanName = docName.trim().toLowerCase();
    const cleanSection = section.trim().toLowerCase();
    return scopedKnowledgeBase.find(
      (kb) =>
        (ownerDocId && kb.id === ownerDocId) ||
        kb.name.toLowerCase() === cleanName ||
        kb.fileName.toLowerCase() === cleanName ||
        (cleanSection && kb.ruleReference.toLowerCase() === cleanSection) ||
        (kb.ruleReference && cleanName.includes(kb.ruleReference.toLowerCase())) ||
        (cleanName && kb.name.toLowerCase().includes(cleanName)),
    );
  };

  const openCitationTarget = (opts: {
    docName: string;
    section: string;
    page?: number;
    matchedSource?: RetrievedSourceItem;
  }) => {
    const { docName, section, page, matchedSource } = opts;
    const targetPage = Math.max(1, page || matchedSource?.pageNumber || 1);
    const highlightText = matchedSource?.excerpt ?? '';
    const sectionHeading = matchedSource?.sectionHeading || section;

    const kbMatch =
      matchedSource?.ownerType === 'tender_doc' || matchedSource?.ownerType === 'bidder_doc'
        ? undefined
        : findKbMatch(docName, section, matchedSource?.ownerDocId);

    if (kbMatch) {
      if (!canViewMenu('kb-library')) {
        notify('Access Denied: Knowledge Library permission required to open this document.', 'warning');
        return;
      }
      navigateToRoute(`/knowledge-base/view/${kbMatch.id}/preview`, {
        docFocus: {
          targetType: 'kb_doc',
          docId: kbMatch.id,
          docName: kbMatch.name,
          pageNumber: targetPage,
          highlightText,
          sectionHeading,
        },
      });
      return;
    }

    const docTender =
      (matchedSource?.tenderId ? scopedTenders.find((t) => t.id === matchedSource.tenderId) : undefined) ??
      scopedTenders.find((t) =>
        t.documents.some(
          (d) =>
            (matchedSource?.ownerDocId && d.id === matchedSource.ownerDocId) ||
            d.name.toLowerCase() === docName.toLowerCase(),
        ),
      );

    if (docTender && canViewMenu('tender-list')) {
      navigateToRoute(`/tenders/view/${docTender.id}/documents`, {
        tenderId: docTender.id,
        docFocus: {
          targetType: 'tender_doc',
          docId: matchedSource?.ownerDocId ?? '',
          tenderId: docTender.id,
          docName,
          pageNumber: targetPage,
          highlightText,
          sectionHeading,
        },
      });
      return;
    }

    notify(`Referenced document "${docName}" (Page ${targetPage}) is outside your accessible workspace scope.`, 'info');
  };

  const resolvePageFromMessage = (msg: ChatMessage, pageNum: number) => {
    const exactSource = (msg.retrievedSources ?? []).find((s) => s.pageNumber === pageNum);
    if (exactSource) {
      return {
        docName: exactSource.documentName,
        section: exactSource.sectionHeading || exactSource.ruleReference || '',
        page: pageNum,
        matchedSource: exactSource,
      };
    }
    const exactCit = (msg.citations ?? []).find((c) => c.page === pageNum);
    if (exactCit) {
      const citSrc = (msg.retrievedSources ?? []).find(
        (s) => s.documentName.toLowerCase() === exactCit.docName.toLowerCase(),
      );
      return {
        docName: exactCit.docName,
        section: exactCit.section,
        page: pageNum,
        matchedSource: citSrc,
      };
    }
    const fallbackSrc = msg.retrievedSources?.[0];
    if (fallbackSrc) {
      return {
        docName: fallbackSrc.documentName,
        section: fallbackSrc.sectionHeading || fallbackSrc.ruleReference || '',
        page: pageNum,
        matchedSource: fallbackSrc,
      };
    }
    const fallbackCit = msg.citations?.[0];
    if (fallbackCit) {
      return {
        docName: fallbackCit.docName,
        section: fallbackCit.section,
        page: pageNum,
      };
    }
    return null;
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
        <ToneBadge tone={assistantReady ? 'green' : 'orange'}>
          {assistantReady ? 'Urja Samvaad · Active' : 'Urja Samvaad · Pending Setup'}
        </ToneBadge>
      </div>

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
                    <th>Related Tenders</th>
                    <th>Scope</th>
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
                      <td style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{s.documentName ?? 'All Authorized Sources'}</td>
                      <td style={{ whiteSpace: 'nowrap', fontSize: 12 }}>{s.createdAt ?? s.timestamp}</td>
                      <td style={{ whiteSpace: 'nowrap', fontSize: 12 }}>{s.lastActivity ?? s.timestamp}</td>
                      <td><ToneBadge tone="green">{s.status ?? 'Saved'}</ToneBadge></td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'inline-flex', gap: 6 }}>
                          {canViewMenu('ai-chat') && (
                            <button
                              className="btn btn-secondary btn-sm"
                              onClick={() => {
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
                                    notify('Deleted conversation.', 'info');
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
        <div className="card" style={{ display: 'flex', flexDirection: 'column', minHeight: 560, maxHeight: 720 }}>
          <div className="card-header" style={{ background: 'var(--bg-hover)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <BookOpen size={17} color="var(--gel-blue)" />
              <div>
                <div style={{ fontWeight: 700, fontSize: 14 }}>
                  Unified Compliance Search (Knowledge Library · Tenders · Bidders)
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                  Automatically searches across {scopedTenders.length} tender(s), {activeAuthoritativeKnowledgeDocs.length} active policy rule(s), and uploaded bidder submissions
                </div>
              </div>
            </div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={startNewChat}>
              <PlusCircle size={14} /> New Chat
            </button>
          </div>

          <div style={{ flex: 1, overflowY: 'auto', padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
            {messages.map((m) => {
              const referencedTenders = m.sender === 'assistant' ? deriveReferencedTenders(m) : [];
              return (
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
                      {m.sender === 'user' ? 'You' : 'Urja Samvaad'}
                    </strong>
                    <span>{m.timestamp}</span>
                  </div>

                  {renderFormattedMessage(
                    m.text,
                    m.sender === 'assistant'
                      ? (pageNum) => Boolean(resolvePageFromMessage(m, pageNum))
                      : undefined,
                    m.sender === 'assistant'
                      ? (pageNum) => {
                          const target = resolvePageFromMessage(m, pageNum);
                          if (target) openCitationTarget(target);
                        }
                      : undefined,
                  )}

                  {referencedTenders.length > 0 && (
                    <div
                      style={{
                        marginTop: 10,
                        padding: '8px 10px',
                        borderRadius: 8,
                        background: '#FFF7ED',
                        border: '1px solid #FED7AA',
                        display: 'flex',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: 6,
                      }}
                    >
                      <span style={{ fontSize: 11.5, fontWeight: 700, color: '#9A3412', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <FolderKanban size={13} /> Highlighted Source Tender{referencedTenders.length > 1 ? 's' : ''}:
                      </span>
                      {referencedTenders.map((t) => (
                        <button
                          key={t.tenderId}
                          type="button"
                          onClick={() => canViewMenu('tender-list') && navigateToRoute(`/tenders/view/${t.tenderId}/overview`)}
                          style={{
                            fontSize: 11.5,
                            padding: '3px 9px',
                            borderRadius: 6,
                            background: '#FFFFFF',
                            color: '#9A3412',
                            fontWeight: 700,
                            border: '1px solid #FDBA74',
                            cursor: canViewMenu('tender-list') ? 'pointer' : 'default',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                          }}
                        >
                          <span className="mono">{t.tenderRef}</span>
                          {t.tenderTitle ? <span>— {t.tenderTitle.slice(0, 60)}{t.tenderTitle.length > 60 ? '...' : ''}</span> : null}
                          {canViewMenu('tender-list') && <ExternalLink size={11} />}
                        </button>
                      ))}
                    </div>
                  )}

                  {m.citations && m.citations.length > 0 && (
                    <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px solid var(--border-color)', display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {m.citations.map((cit, idx) => {
                        const matchedSrc =
                          m.retrievedSources?.find(
                            (s) =>
                              s.documentName.toLowerCase() === cit.docName.toLowerCase() &&
                              (!cit.page || s.pageNumber === cit.page),
                          ) ??
                          m.retrievedSources?.find(
                            (s) => s.documentName.toLowerCase() === cit.docName.toLowerCase(),
                          );
                        return (
                          <button
                            key={`${cit.docName}-${cit.page ?? idx}-${idx}`}
                            type="button"
                            onClick={() =>
                              openCitationTarget({
                                docName: cit.docName,
                                section: cit.section,
                                page: cit.page,
                                matchedSource: matchedSrc,
                              })
                            }
                            title={`Open ${cit.docName}${cit.page ? ` at Page ${cit.page}` : ''} and highlight referenced area`}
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
                              gap: 5,
                            }}
                          >
                            <span>{cit.docName} · {(cit.section || '').replace(/^Azure DI\s+/i, '')}</span>
                            {cit.page ? (
                              <span
                                style={{
                                  padding: '1px 6px',
                                  borderRadius: 4,
                                  background: '#FFFFFF',
                                  border: '1px solid #9ED2F2',
                                  fontWeight: 700,
                                  color: 'var(--gel-blue-dark)',
                                }}
                              >
                                Page {cit.page}
                              </span>
                            ) : null}
                            <ExternalLink size={11} />
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {m.retrievedSources && m.retrievedSources.length > 0 && (
                    <details style={{ marginTop: 10, paddingTop: 8, borderTop: '1px dashed var(--border-color)', fontSize: 12 }}>
                      <summary style={{ cursor: 'pointer', fontWeight: 600, color: 'var(--gel-blue-dark)' }}>
                        Source References ({m.retrievedSources.length})
                      </summary>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
                        {m.retrievedSources.map((src) => (
                          <div key={src.chunkId} style={{ padding: 8, borderRadius: 6, background: '#FFFFFF', border: '1px solid var(--border-color)' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6, fontWeight: 600, fontSize: 11.5 }}>
                              <span>{src.documentName}</span>
                              <div style={{ display: 'inline-flex', gap: 5, flexWrap: 'wrap', alignItems: 'center' }}>
                                <button
                                  type="button"
                                  onClick={() =>
                                    openCitationTarget({
                                      docName: src.documentName,
                                      section: src.sectionHeading || src.ruleReference || '',
                                      page: src.pageNumber,
                                      matchedSource: src,
                                    })
                                  }
                                  style={{
                                    fontSize: 11,
                                    padding: '2px 8px',
                                    borderRadius: 5,
                                    background: 'var(--gel-blue-light)',
                                    color: 'var(--gel-blue-dark)',
                                    border: '1px solid #9ED2F2',
                                    fontWeight: 700,
                                    cursor: 'pointer',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 4,
                                  }}
                                >
                                  <span>Page {src.pageNumber}</span>
                                  <ExternalLink size={10} />
                                </button>
                                <ToneBadge tone={src.sourceCategory === 'Bidder Submission' ? 'orange' : src.sourceCategory === 'Tender Document' ? 'blue' : 'green'}>
                                  {src.sourceCategory ?? 'Knowledge Library'}
                                </ToneBadge>
                                {src.tenderRef && (
                                  <ToneBadge tone="neutral">Tender: {src.tenderRef}</ToneBadge>
                                )}
                              </div>
                            </div>
                            <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 2 }}>
                              {(src.sectionHeading || '').replace(/^Azure DI\s+/i, '')} · {src.departmentName}
                            </div>
                            <div style={{ fontSize: 11.5, marginTop: 4, color: 'var(--text-primary)' }}>{src.excerpt}</div>
                          </div>
                        ))}
                      </div>
                    </details>
                  )}
                </div>
              );
            })}
          </div>

          <div style={{ padding: '12px 16px', borderTop: '1px solid var(--border-color)', background: 'var(--bg-surface)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: 'var(--text-muted)', marginBottom: 8 }}>
              <Info size={13} /> Answers are drawn from authorized Knowledge Library policies, Tender Management documents, and Bidder submissions.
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
                  placeholder="Ask any question about tenders, policies, BQC eligibility, or bidder compliance..."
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
      )}
    </div>
  );
};
