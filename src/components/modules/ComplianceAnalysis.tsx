import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BookMarked,
  Check,
  Download,
  Eye,
  FileSearch,
  History,
  Home,
  Layers,
  MessageSquarePlus,
  Play,
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import { useAppState } from '../../context/AppStateContext';
import { fetchAnalysisRunSnapshotApi, fetchTenderDocExtractionApi } from '../../services/apiClient';
import { resolveRouteTarget } from '../../services/permissionEngine';
import { triggerMockFileDownload } from '../../services/simulationEngine';
import { AnalysisRunRecord, ComplianceCategory, ComplianceFinding, DocumentExtractionResult } from '../../types';
import { KpiCard, Modal, ToneBadge, getSeverityTone, getStatusTone } from '../ui/Badges';

const ALL_CATEGORIES: ComplianceCategory[] = [
  'Formatting & Structure',
  'Missing Sections',
  'Document Completeness',
  'Clause Consistency',
  'Contradictory Dates & Amounts',
  'Ambiguous Specifications',
  'Restrictive / Brand-Specific Specs',
  'Eligibility Criteria',
  'Evaluation Methodology',
  'Procurement Rule Compliance',
];

export const ComplianceAnalysis: React.FC = () => {
  const {
    activeRoute,
    navigateToRoute,
    accessibleDepartments,
    effectiveUser,
    backendOnline,
    integrationStatus,
    scopedTenders,
    scopedFindings,
    scopedKnowledgeBase,
    scopedAnalysisRuns,
    findingsFilterPreset,
    setFindingsFilterPreset,
    canViewMenu,
    canDo,
    analyzingTenderId,
    runSimulatedAnalysis,
    updateFindingReview,
    addFindingComment,
    recordExportAudit,
    notify,
  } = useAppState();

  const routeTarget = resolveRouteTarget(activeRoute);
  const workspaceTenderId = routeTarget.analysisTenderId;
  const workspaceTender = workspaceTenderId ? scopedTenders.find((t) => t.id === workspaceTenderId) : undefined;

  // Work Queue filters
  const [queueSearch, setQueueSearch] = useState('');
  const [queueDeptFilter, setQueueDeptFilter] = useState('ALL');
  const [queueStatusFilter, setQueueStatusFilter] = useState('ALL');

  // Workspace category/severity filters
  const [wsCategoryFilter, setWsCategoryFilter] = useState('ALL');
  const [wsSeverityFilter, setWsSeverityFilter] = useState('ALL');
  const [wsStatusFilter, setWsStatusFilter] = useState('ALL');

  // Consolidated Findings extra filters
  const [findingsDeptFilter, setFindingsDeptFilter] = useState('ALL');

  // Modals (Finding evidence, Selected-Section Re-Analysis & Historical snapshot)
  const [inspectedFindingId, setInspectedFindingId] = useState<string | null>(null);
  const [commentText, setCommentText] = useState('');
  const [inspectedRun, setInspectedRun] = useState<(AnalysisRunRecord & { findingsSnapshot?: ComplianceFinding[] }) | null>(null);
  const [reanalyzeTenderId, setReanalyzeTenderId] = useState<string | null>(null);
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [reanalyzeNote, setReanalyzeNote] = useState('');

  // History filter
  const [historyTenderFilter, setHistoryTenderFilter] = useState('ALL');

  const activeTab: 'overview' | 'findings' | 'rules' | 'history' =
    activeRoute === '/analysis/findings'
      ? 'findings'
      : activeRoute === '/analysis/rules'
        ? 'rules'
        : activeRoute === '/analysis/history'
          ? 'history'
          : canViewMenu('analysis-overview')
            ? 'overview'
            : canViewMenu('analysis-findings')
              ? 'findings'
              : canViewMenu('analysis-rules')
                ? 'rules'
                : 'history';

  const inspectedFinding: ComplianceFinding | undefined = inspectedFindingId
    ? scopedFindings.find((f) => f.id === inspectedFindingId)
    : undefined;
  const inspectedFindingTender = inspectedFinding
    ? scopedTenders.find((t) => t.id === inspectedFinding.tenderId)
    : undefined;

  // Filtered Analysis Work Queue
  const queueTenders = useMemo(() => {
    const q = queueSearch.trim().toLowerCase();
    return scopedTenders.filter((t) => {
      if (queueDeptFilter !== 'ALL' && t.departmentId !== queueDeptFilter) return false;
      if (queueStatusFilter !== 'ALL' && t.analysisStatus !== queueStatusFilter) return false;
      if (!q) return true;
      return (
        t.referenceNo.toLowerCase().includes(q) ||
        t.title.toLowerCase().includes(q) ||
        t.assignedOfficer.toLowerCase().includes(q)
      );
    });
  }, [scopedTenders, queueSearch, queueDeptFilter, queueStatusFilter]);

  // Filtered Consolidated Findings Queue
  const consolidatedFindings = useMemo(() => {
    const q = findingsFilterPreset.search.trim().toLowerCase();
    return scopedFindings.filter((f) => {
      const t = scopedTenders.find((item) => item.id === f.tenderId);
      if (findingsDeptFilter !== 'ALL' && t?.departmentId !== findingsDeptFilter) return false;
      if (findingsFilterPreset.severity !== 'ALL' && f.severity !== findingsFilterPreset.severity) return false;
      if (findingsFilterPreset.reviewerStatus !== 'ALL' && f.reviewerStatus !== findingsFilterPreset.reviewerStatus) {
        return false;
      }
      if (!q) return true;
      return (
        f.id.toLowerCase().includes(q) ||
        f.category.toLowerCase().includes(q) ||
        f.description.toLowerCase().includes(q) ||
        f.clauseNumber.toLowerCase().includes(q) ||
        (t?.referenceNo.toLowerCase().includes(q) ?? false)
      );
    });
  }, [scopedFindings, scopedTenders, findingsDeptFilter, findingsFilterPreset]);

  // Consolidated Rule References linking Findings & Tenders to Knowledge Library
  const ruleReferenceRows = useMemo(() => {
    const rows: {
      key: string;
      ruleName: string;
      issuingAuthority: string;
      ruleRef: string;
      version: string;
      effectiveDate: string;
      applicabilityStatus: string;
      kbId?: string;
      tenderId: string;
      tenderRef: string;
      relatedFinding?: ComplianceFinding;
    }[] = [];

    scopedTenders.forEach((t) => {
      const tenderFindings = scopedFindings.filter((f) => f.tenderId === t.id);
      t.ruleReferences.forEach((refStr) => {
        const matchedKb = scopedKnowledgeBase.find(
          (kb) =>
            kb.ruleReference.toLowerCase().includes(refStr.toLowerCase().split(' ')[0]) ||
            kb.name.toLowerCase().includes(refStr.toLowerCase().split(' ')[0]),
        );
        const relFinding = tenderFindings.find(
          (f) =>
            f.category === 'Procurement Rule Compliance' ||
            f.category === 'Restrictive / Brand-Specific Specs' ||
            f.description.toLowerCase().includes(refStr.toLowerCase().split(' ')[0]),
        ) ?? tenderFindings[0];

        rows.push({
          key: `${t.id}-${refStr}`,
          ruleName: matchedKb?.name ?? refStr,
          issuingAuthority: matchedKb?.issuingAuthority ?? 'Regulatory / GEL Governance',
          ruleRef: matchedKb?.ruleReference ?? refStr,
          version: matchedKb?.version ?? 'Active Baseline',
          effectiveDate: matchedKb?.effectiveDate ?? '2026-04-01',
          applicabilityStatus:
            matchedKb?.approvalStatus === 'Retired'
              ? 'Retired (Historical Ref)'
              : matchedKb?.applicability.applicabilityStatus ?? 'Applicable',
          kbId: matchedKb?.id,
          tenderId: t.id,
          tenderRef: t.referenceNo,
          relatedFinding: relFinding,
        });
      });
    });

    // Also include Approved & Applicable Knowledge Library documents not yet cited directly on a tender
    const existingKbIds = new Set(rows.map((r) => r.kbId).filter(Boolean));
    scopedKnowledgeBase
      .filter((kb) => kb.approvalStatus === 'Approved' && kb.applicability.applicabilityStatus !== 'Not Applicable' && !existingKbIds.has(kb.id))
      .forEach((kb) => {
        const matchTender =
          scopedTenders.find((t) => {
            const deptName = accessibleDepartments.find((d) => d.id === t.departmentId)?.name;
            return kb.department === 'All Departments' || kb.department === deptName;
          }) ?? scopedTenders[0];
        if (matchTender) {
          rows.push({
            key: `kb-auth-${kb.id}`,
            ruleName: kb.name,
            issuingAuthority: kb.issuingAuthority,
            ruleRef: kb.ruleReference,
            version: kb.version,
            effectiveDate: kb.effectiveDate,
            applicabilityStatus: kb.applicability.applicabilityStatus,
            kbId: kb.id,
            tenderId: matchTender.id,
            tenderRef: `${kb.department} (${matchTender.referenceNo})`,
          });
        }
      });

    return rows;
  }, [scopedTenders, scopedFindings, scopedKnowledgeBase, accessibleDepartments]);

  const filteredHistoryRuns = useMemo(() => {
    return scopedAnalysisRuns.filter((r) =>
      historyTenderFilter === 'ALL' ? true : r.tenderId === historyTenderFilter,
    );
  }, [scopedAnalysisRuns, historyTenderFilter]);

  const handleExportFindings = (list: ComplianceFinding[], refLabel: string) => {
    if (!canDo('analysis-findings', 'export') && !canDo('analysis-overview', 'export')) {
      notify('Access Denied: Export permission required.', 'error');
      return;
    }
    const csv = [
      ['Finding ID', 'Tender', 'Category', 'Severity', 'Clause', 'Page', 'Officer', 'Review Status', 'Description'],
      ...list.map((f) => [
        f.id,
        scopedTenders.find((t) => t.id === f.tenderId)?.referenceNo ?? f.tenderId,
        f.category,
        f.severity,
        f.clauseNumber,
        String(f.pageNumber),
        f.assignedReviewer,
        f.reviewerStatus,
        f.description,
      ]),
    ]
      .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    triggerMockFileDownload(`GEL_Findings_${refLabel.replace(/\W+/g, '_')}.csv`, csv, 'text/csv;charset=utf-8');
    recordExportAudit('Analysis Findings CSV', refLabel);
    notify(`Exported ${list.length} compliance finding(s)`, 'success');
  };

  const openReanalyzeModal = (tId: string) => {
    const t = scopedTenders.find((x) => x.id === tId);
    setReanalyzeTenderId(tId);
    setSelectedDocIds(t?.documents.map((d) => d.id) ?? []);
    setSelectedCategories([]);
    setReanalyzeNote('');
  };

  const openRunSnapshot = async (run: AnalysisRunRecord) => {
    setInspectedRun(run);
    if (backendOnline) {
      try {
        const snap = await fetchAnalysisRunSnapshotApi(effectiveUser.id, run.id);
        setInspectedRun(snap);
      } catch {
        // retain summary fields if historical seeded snapshot has empty findingsSnapshot
      }
    }
  };

  if (scopedTenders.length === 0) {
    return <div className="card card-body">No tenders accessible in your assigned departments.</div>;
  }

  // =========================================================================
  // LEVEL 2: DEDICATED TENDER ANALYSIS WORKSPACE (/analysis/workspace/:tenderId)
  // =========================================================================
  if (workspaceTenderId && workspaceTender) {
    const deptName = accessibleDepartments.find((d) => d.id === workspaceTender.departmentId)?.name ?? workspaceTender.departmentId;
    const allWsFindings = scopedFindings.filter((f) => f.tenderId === workspaceTender.id);
    const wsFindings = allWsFindings.filter((f) => {
      if (wsCategoryFilter !== 'ALL' && f.category !== wsCategoryFilter) return false;
      if (wsSeverityFilter !== 'ALL' && f.severity !== wsSeverityFilter) return false;
      if (wsStatusFilter !== 'ALL' && f.status !== wsStatusFilter) return false;
      return true;
    });
    const categoryCoverage = ALL_CATEGORIES.map((cat) => {
      const items = allWsFindings.filter((f) => f.category === cat && f.reviewerStatus !== 'Rejected');
      const hasCritical = items.some((i) => i.severity === 'Critical' && i.status !== 'Pass');
      const hasIssue = items.some((i) => i.status === 'Issue');
      const hasReview = items.some((i) => i.status === 'Review');
      const passCount = items.filter((i) => i.status === 'Pass').length;
      return {
        category: cat,
        count: items.length,
        tone: hasCritical || hasIssue ? ('red' as const) : hasReview ? ('orange' as const) : ('green' as const),
        label:
          items.length === 0
            ? 'Not Flagged'
            : hasIssue || hasReview
              ? `${items.filter((i) => i.status !== 'Pass').length} Issue/Review`
              : `Pass (${passCount})`,
      };
    });

    const latestWsRun = scopedAnalysisRuns.find((r) => r.tenderId === workspaceTender.id && r.isLatest);

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <nav style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: 'var(--text-secondary)' }}>
            <button type="button" onClick={() => navigateToRoute('/dashboard/management')} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--gel-blue-dark)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <Home size={13} /> Home
            </button>
            <span>/</span>
            <span>Tender Analysis</span>
            <span>/</span>
            <button type="button" onClick={() => navigateToRoute('/analysis/overview')} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--gel-blue-dark)' }}>
              Compliance Analysis
            </button>
            <span>/</span>
            <strong style={{ color: 'var(--text-primary)' }}>{workspaceTender.referenceNo}</strong>
          </nav>

          <button className="btn btn-secondary btn-sm" onClick={() => navigateToRoute('/analysis/overview')}>
            <ArrowLeft size={14} /> Back to Analysis Queue
          </button>
        </div>

        {/* Workspace Header */}
        <div className="card card-body">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
                <span className="mono" style={{ fontWeight: 700, color: 'var(--gel-blue-dark)', background: 'var(--gel-blue-light)', padding: '3px 9px', borderRadius: 6 }}>
                  {workspaceTender.referenceNo}
                </span>
                <ToneBadge tone="blue">{deptName}</ToneBadge>
                <ToneBadge tone={getStatusTone(workspaceTender.analysisStatus)}>{workspaceTender.analysisStatus}</ToneBadge>
                {latestWsRun?.analysisMode && (
                  <ToneBadge tone={latestWsRun.isAzureAiUsed ? 'green' : 'neutral'}>
                    {latestWsRun.isAzureAiUsed ? 'Azure OpenAI + Rules' : 'Deterministic Document & Rule Engine'}
                  </ToneBadge>
                )}
              </div>
              <h1 style={{ fontSize: 20, fontWeight: 700 }}>{workspaceTender.title}</h1>
              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 4 }}>
                Officer: <strong>{workspaceTender.assignedOfficer}</strong> · Last Analysis / Update: {workspaceTender.lastUpdated} · {workspaceTender.documents.length} Document(s) ·{' '}
                <strong>{(workspaceTender.policyMappings ?? []).filter((m) => m.applicabilityStatus === 'Applicable').length} Applicable policy(ies)</strong>
                {(workspaceTender.policyMappings ?? []).some((m) => m.applicabilityStatus === 'Not Applicable') && (
                  <span> · {(workspaceTender.policyMappings ?? []).filter((m) => m.applicabilityStatus === 'Not Applicable').length} excluded</span>
                )}
              </div>
              {workspaceTender.analysisNeedsRevalidation && (
                <div style={{ marginTop: 8, padding: '6px 10px', borderRadius: 6, background: 'var(--gel-orange-light)', color: 'var(--gel-orange-dark)', fontSize: 12, fontWeight: 600 }}>
                  Policy applicability or classification changed after this analysis — re-run to revalidate.
                </div>
              )}
              {latestWsRun?.summary && (
                <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 6 }}>
                  <strong>Latest Summary:</strong> {latestWsRun.summary}
                </div>
              )}
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {canDo('analysis-overview', 'create') && (
                <>
                  <button
                    className="btn btn-primary btn-sm"
                    disabled={analyzingTenderId === workspaceTender.id}
                    onClick={() => runSimulatedAnalysis(workspaceTender.id)}
                  >
                    <Play size={14} />
                    {analyzingTenderId === workspaceTender.id ? 'Analyzing...' : 'Run Full Analysis'}
                  </button>
                  <button
                    className="btn btn-secondary btn-sm"
                    disabled={analyzingTenderId === workspaceTender.id}
                    onClick={() => openReanalyzeModal(workspaceTender.id)}
                  >
                    <Layers size={14} /> Re-analyze Selected Section(s)
                  </button>
                </>
              )}
              {(canDo('analysis-findings', 'export') || canDo('analysis-overview', 'export')) && (
                <button className="btn btn-secondary btn-sm" onClick={() => handleExportFindings(wsFindings, workspaceTender.referenceNo)}>
                  <Download size={14} /> Export Findings
                </button>
              )}
              {canViewMenu('tender-list') && (
                <button className="btn btn-secondary btn-sm" onClick={() => navigateToRoute(`/tenders/view/${workspaceTender.id}/analysis`)}>
                  Open Tender Workspace
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="ai-notice">
          <Sparkles size={17} style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <strong>
              {integrationStatus?.azure_openai_configured
                ? 'Azure OpenAI + Verified Rule Compliance Analysis (Advisory Only):'
                : 'Deterministic Document & Approved-Rule Engine (Azure OpenAI Inactive — Credentials Not Configured):'}
            </strong>{' '}
            Every finding is anchored to extracted source document pages and Approved Knowledge Library rules. Automated checks must not make final procurement decisions — human officer verification is mandatory.
          </div>
        </div>

        {/* 10-Dimension Compliance Check Cards */}
        <div className="card">
          <div className="card-header">
            <h2 style={{ fontSize: 15 }}>Compliance Dimension Checks ({ALL_CATEGORIES.length} Areas)</h2>
            {wsCategoryFilter !== 'ALL' && (
              <button className="btn btn-ghost btn-sm" onClick={() => setWsCategoryFilter('ALL')}>
                Show All Dimensions
              </button>
            )}
          </div>
          <div className="card-body">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 10 }}>
              {categoryCoverage.map((item) => (
                <button
                  key={item.category}
                  type="button"
                  onClick={() => setWsCategoryFilter(wsCategoryFilter === item.category ? 'ALL' : item.category)}
                  style={{
                    textAlign: 'left',
                    padding: '10px 12px',
                    borderRadius: 8,
                    border: wsCategoryFilter === item.category ? '1.5px solid var(--gel-blue)' : '1px solid var(--border-color)',
                    background: wsCategoryFilter === item.category ? 'var(--gel-blue-light)' : 'var(--bg-hover)',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <span style={{ fontSize: 12.5, fontWeight: 600 }}>{item.category}</span>
                  <div><ToneBadge tone={item.tone}>{item.label}</ToneBadge></div>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Findings Generated for This Tender */}
        <div className="card">
          <div className="card-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <FileSearch size={17} color="var(--gel-blue)" />
              <h2 style={{ fontSize: 15 }}>Detected Findings &amp; Supporting Evidence ({wsFindings.length})</h2>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <select className="select select-compact" aria-label="Filter workspace findings by status" value={wsStatusFilter} onChange={(e) => setWsStatusFilter(e.target.value)}>
                <option value="ALL">All Statuses</option>
                <option value="Issue">Issue</option>
                <option value="Review">Review</option>
                <option value="Pass">Pass</option>
              </select>
              <select className="select select-compact" aria-label="Filter workspace findings by severity" value={wsSeverityFilter} onChange={(e) => setWsSeverityFilter(e.target.value)}>
                <option value="ALL">All Severities</option>
                <option value="Critical">Critical</option>
                <option value="Major">Major</option>
                <option value="Minor">Minor</option>
                <option value="Suggestion">Suggestion</option>
              </select>
            </div>
          </div>

          {wsFindings.length === 0 ? (
            <div className="card-body" style={{ textAlign: 'center', padding: 32, color: 'var(--text-secondary)' }}>
              No compliance findings recorded for the active filters.
            </div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Finding ID</th>
                    <th>Category</th>
                    <th>Severity</th>
                    <th>Status</th>
                    <th>Document &amp; Clause</th>
                    <th>Rule Reference &amp; Confidence</th>
                    <th>Review Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {wsFindings.map((f) => (
                    <tr key={f.id}>
                      <td className="mono" style={{ fontWeight: 700, color: 'var(--gel-blue-dark)', whiteSpace: 'nowrap' }}>{f.id}</td>
                      <td style={{ fontWeight: 600 }}>{f.category}</td>
                      <td><ToneBadge tone={getSeverityTone(f.severity)}>{f.severity}</ToneBadge></td>
                      <td>
                        <ToneBadge tone={f.status === 'Pass' ? 'green' : f.status === 'Issue' ? 'red' : 'orange'}>
                          {f.status}
                        </ToneBadge>
                      </td>
                      <td style={{ fontSize: 12 }}>
                        <div><strong>{f.clauseNumber}</strong> · p.{f.pageNumber}</div>
                        <div style={{ color: 'var(--text-muted)' }}>{f.documentRef}</div>
                      </td>
                      <td style={{ fontSize: 12, maxWidth: 220 }}>
                        <div className="mono" style={{ color: 'var(--gel-blue-dark)', fontWeight: 600 }}>
                          {f.applicableRuleRef || 'Internal Consistency Check'} {f.applicablePolicyVersion ? `(${f.applicablePolicyVersion})` : ''}
                        </div>
                        <div style={{ color: 'var(--text-muted)' }}>AI Confidence: {f.confidenceScore}%</div>
                      </td>
                      <td><ToneBadge tone={getStatusTone(f.reviewerStatus)}>{f.reviewerStatus}</ToneBadge></td>
                      <td>
                        <button className="btn btn-secondary btn-sm" onClick={() => setInspectedFindingId(f.id)}>
                          <Eye size={13} /> Inspect Details
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <FindingEvidenceModal
          finding={inspectedFinding}
          tender={inspectedFindingTender}
          backendOnline={backendOnline}
          userId={effectiveUser.id}
          onClose={() => setInspectedFindingId(null)}
          commentText={commentText}
          setCommentText={setCommentText}
          canEdit={canDo('analysis-findings', 'edit')}
          canApprove={canDo('analysis-findings', 'approve')}
          onUpdateReview={(updates) => inspectedFinding && updateFindingReview(inspectedFinding.id, updates)}
          onAddComment={() => {
            if (!inspectedFinding || !commentText.trim()) return;
            addFindingComment(inspectedFinding.id, commentText);
            setCommentText('');
          }}
          onOpenTender={(tId) => {
            setInspectedFindingId(null);
            navigateToRoute(`/tenders/view/${tId}/analysis`);
          }}
          onOpenRule={(kbId) => {
            setInspectedFindingId(null);
            navigateToRoute(`/knowledge-base/view/${kbId}/overview`);
          }}
        />

        <ReanalyzeSectionsModal
          open={Boolean(reanalyzeTenderId)}
          tender={scopedTenders.find((t) => t.id === reanalyzeTenderId)}
          selectedDocIds={selectedDocIds}
          setSelectedDocIds={setSelectedDocIds}
          selectedCategories={selectedCategories}
          setSelectedCategories={setSelectedCategories}
          reanalyzeNote={reanalyzeNote}
          setReanalyzeNote={setReanalyzeNote}
          onClose={() => setReanalyzeTenderId(null)}
          onSubmit={() => {
            if (!reanalyzeTenderId) return;
            runSimulatedAnalysis(reanalyzeTenderId, {
              selectedDocIds,
              selectedCategories,
              reanalyzeNote,
            });
            setReanalyzeTenderId(null);
          }}
        />
      </div>
    );
  }

  // =========================================================================
  // LEVEL 1: MODULE LANDING PAGE WITH 4 FOCUSED SUBMENU TABS
  // =========================================================================
  const totalCrit = scopedFindings.filter((f) => f.severity === 'Critical' && f.reviewerStatus !== 'Rejected').length;
  const completedCount = scopedTenders.filter((t) => ['Completed', 'Approved', 'Review In Progress'].includes(t.analysisStatus)).length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 700, color: 'var(--gel-blue-dark)' }}>
            Tender Compliance Analysis
          </h1>
          <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', marginTop: 2 }}>
            Department-scoped analysis work queue, consolidated findings, linked Knowledge Library rules, and historical scan runs.
          </p>
        </div>

        {(canDo('analysis-findings', 'export') || canDo('analysis-overview', 'export')) && (
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => handleExportFindings(activeTab === 'findings' ? consolidatedFindings : scopedFindings, 'Scoped_Compliance')}
          >
            <Download size={14} /> Export Findings (CSV)
          </button>
        )}
      </div>

      {/* Submenu Tabs */}
      <div className="card">
        <div className="tabs" role="tablist" aria-label="Tender analysis views" style={{ padding: '0 16px' }}>
          {canViewMenu('analysis-overview') && (
            <button
              role="tab"
              aria-selected={activeTab === 'overview'}
              className={`tab-btn ${activeTab === 'overview' ? 'active' : ''}`}
              onClick={() => navigateToRoute('/analysis/overview')}
            >
              Compliance Analysis ({scopedTenders.length})
            </button>
          )}
          {canViewMenu('analysis-findings') && (
            <button
              role="tab"
              aria-selected={activeTab === 'findings'}
              className={`tab-btn ${activeTab === 'findings' ? 'active' : ''}`}
              onClick={() => navigateToRoute('/analysis/findings')}
            >
              Findings ({scopedFindings.length})
            </button>
          )}
          {canViewMenu('analysis-rules') && (
            <button
              role="tab"
              aria-selected={activeTab === 'rules'}
              className={`tab-btn ${activeTab === 'rules' ? 'active' : ''}`}
              onClick={() => navigateToRoute('/analysis/rules')}
            >
              Rule References ({ruleReferenceRows.length})
            </button>
          )}
          {canViewMenu('analysis-history') && (
            <button
              role="tab"
              aria-selected={activeTab === 'history'}
              className={`tab-btn ${activeTab === 'history' ? 'active' : ''}`}
              onClick={() => navigateToRoute('/analysis/history')}
            >
              Analysis History ({scopedAnalysisRuns.length})
            </button>
          )}
        </div>
      </div>

      {/* TAB 1: DEDICATED ANALYSIS WORK QUEUE */}
      {activeTab === 'overview' && (
        <>
          <div className="grid-kpi">
            <KpiCard label="Scoped Tenders" value={scopedTenders.length} sublabel="In authorized departments" icon={<FileSearch size={20} />} accentColor="var(--gel-blue)" />
            <KpiCard label="Analyses Completed" value={completedCount} sublabel="Scanned or under review" icon={<Check size={20} />} accentColor="var(--gel-green)" />
            <KpiCard label="Total Findings" value={scopedFindings.length} sublabel="Across all scanned tenders" icon={<AlertCircle size={20} />} accentColor="var(--gel-orange)" />
            <KpiCard label="Critical Findings" value={totalCrit} sublabel="Requires reviewer closure" icon={<ShieldAlert size={20} />} accentColor="var(--gel-red)" />
          </div>

          <div className="card">
            <div className="card-header">
              <h2 style={{ fontSize: 16 }}>Compliance Analysis Work Queue ({queueTenders.length})</h2>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <div style={{ position: 'relative', minWidth: 220 }}>
                  <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
                  <input
                    className="input"
                    style={{ paddingLeft: 32 }}
                    placeholder="Search tender ref, title, officer..."
                    value={queueSearch}
                    onChange={(e) => setQueueSearch(e.target.value)}
                  />
                </div>
                <select className="select select-compact" value={queueDeptFilter} onChange={(e) => setQueueDeptFilter(e.target.value)}>
                  <option value="ALL">All Departments</option>
                  {accessibleDepartments.map((d) => (
                    <option key={d.id} value={d.id}>{d.name}</option>
                  ))}
                </select>
                <select className="select select-compact" value={queueStatusFilter} onChange={(e) => setQueueStatusFilter(e.target.value)}>
                  <option value="ALL">All Analysis Statuses</option>
                  <option value="Not Started">Not Started</option>
                  <option value="Analyzing">Analyzing</option>
                  <option value="Completed">Completed</option>
                  <option value="Review In Progress">Review In Progress</option>
                  <option value="Approved">Approved</option>
                </select>
              </div>
            </div>

            {queueTenders.length === 0 ? (
              <div className="card-body" style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: 32 }}>
                No tenders match the selected analysis filters.
              </div>
            ) : (
              <div className="table-wrap">
                <table className="data-table table-compact">
                  <thead>
                    <tr>
                      <th>Tender Reference</th>
                      <th>Tender Title</th>
                      <th>Department</th>
                      <th>Assigned Officer</th>
                      <th>Document Status</th>
                      <th>Analysis Status</th>
                      <th>Last Analysis Date</th>
                      <th>Findings</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {queueTenders.map((t) => {
                      const deptName = accessibleDepartments.find((d) => d.id === t.departmentId)?.name ?? t.departmentId;
                      const fCount = scopedFindings.filter((f) => f.tenderId === t.id).length;
                      const latestRun = scopedAnalysisRuns.find((r) => r.tenderId === t.id && r.isLatest);
                      return (
                        <tr key={t.id}>
                          <td className="mono" style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{t.referenceNo}</td>
                          <td style={{ maxWidth: 205, fontWeight: 500 }}>{t.title}</td>
                          <td>{deptName}</td>
                          <td style={{ whiteSpace: 'nowrap' }}>{t.assignedOfficer}</td>
                          <td><ToneBadge tone={getStatusTone(t.documentStatus)}>{t.documentStatus}</ToneBadge></td>
                          <td><ToneBadge tone={getStatusTone(t.analysisStatus)}>{t.analysisStatus}</ToneBadge></td>
                          <td style={{ whiteSpace: 'nowrap', fontSize: 12 }}>{latestRun?.completedAt ?? t.lastUpdated}</td>
                          <td><ToneBadge tone={fCount > 0 ? 'orange' : 'neutral'}>{fCount}</ToneBadge></td>
                          <td style={{ whiteSpace: 'nowrap' }}>
                            <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'stretch', gap: 4 }}>
                              <button
                                className="btn btn-primary btn-sm"
                                style={{ justifyContent: 'center' }}
                                onClick={() => navigateToRoute(`/analysis/workspace/${t.id}/overview`)}
                              >
                                <Eye size={13} /> Open Analysis
                              </button>
                              {canDo('analysis-overview', 'create') && (
                                <>
                                  <button
                                    className="btn btn-secondary btn-sm"
                                    style={{ justifyContent: 'center' }}
                                    disabled={analyzingTenderId === t.id}
                                    onClick={() => runSimulatedAnalysis(t.id)}
                                  >
                                    <Play size={13} /> {analyzingTenderId === t.id ? 'Scanning...' : 'Run Full Scan'}
                                  </button>
                                  <button
                                    className="btn btn-ghost btn-sm"
                                    style={{ justifyContent: 'center', fontSize: 11.5 }}
                                    disabled={analyzingTenderId === t.id}
                                    onClick={() => openReanalyzeModal(t.id)}
                                  >
                                    <Layers size={12} /> Re-analyze Section(s)
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* TAB 2: CONSOLIDATED FINDINGS WORK QUEUE */}
      {activeTab === 'findings' && (
        <div className="card">
          <div className="card-header">
            <div>
              <h2 style={{ fontSize: 16 }}>Consolidated Findings Work Queue ({consolidatedFindings.length})</h2>
              <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                Click any finding to inspect exact supporting document evidence, clause citation, and tender context.
              </span>
            </div>
            {(findingsFilterPreset.severity !== 'ALL' || findingsFilterPreset.reviewerStatus !== 'ALL' || findingsFilterPreset.search !== '' || findingsDeptFilter !== 'ALL') && (
              <button
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setFindingsDeptFilter('ALL');
                  setFindingsFilterPreset({ severity: 'ALL', reviewerStatus: 'ALL', search: '' });
                }}
              >
                <RotateCcw size={13} /> Clear Filters
              </button>
            )}
          </div>

          <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border-color)', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
            <div style={{ position: 'relative' }}>
              <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
              <input
                className="input"
                style={{ paddingLeft: 32 }}
                placeholder="Search ID, tender, clause, description..."
                value={findingsFilterPreset.search}
                onChange={(e) => setFindingsFilterPreset((p) => ({ ...p, search: e.target.value }))}
              />
            </div>

            <select className="select" aria-label="Filter findings by department" value={findingsDeptFilter} onChange={(e) => setFindingsDeptFilter(e.target.value)}>
              <option value="ALL">All Departments</option>
              {accessibleDepartments.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>

            <select
              className="select"
              aria-label="Filter findings by severity"
              value={findingsFilterPreset.severity}
              onChange={(e) => setFindingsFilterPreset((p) => ({ ...p, severity: e.target.value }))}
            >
              <option value="ALL">All Severities</option>
              <option value="Critical">Critical</option>
              <option value="Major">Major</option>
              <option value="Minor">Minor</option>
              <option value="Suggestion">Suggestion</option>
            </select>

            <select
              className="select"
              aria-label="Filter findings by review status"
              value={findingsFilterPreset.reviewerStatus}
              onChange={(e) => setFindingsFilterPreset((p) => ({ ...p, reviewerStatus: e.target.value }))}
            >
              <option value="ALL">All Review Statuses</option>
              <option value="Pending Review">Pending Review</option>
              <option value="Accepted">Accepted</option>
              <option value="Rejected">Rejected</option>
              <option value="Clarification Requested">Clarification Required</option>
              <option value="Further Review">Further Review</option>
              <option value="Closed">Closed</option>
            </select>
          </div>

          {consolidatedFindings.length === 0 ? (
            <div style={{ padding: 36, textAlign: 'center', color: 'var(--text-secondary)' }}>
              No compliance findings match the active severity or status filters.
            </div>
          ) : (
            <div className="table-wrap">
              <table className="data-table table-compact">
                <thead>
                  <tr>
                    <th>Finding ID</th>
                    <th>Tender Reference</th>
                    <th>Category</th>
                    <th>Severity</th>
                    <th>Status</th>
                    <th>Document &amp; Clause</th>
                    <th>Rule Reference</th>
                    <th>Confidence</th>
                    <th>Review Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {consolidatedFindings.map((f) => {
                    const tender = scopedTenders.find((t) => t.id === f.tenderId);
                    return (
                      <tr key={f.id} style={{ cursor: 'pointer' }} onClick={() => setInspectedFindingId(f.id)}>
                        <td className="mono" style={{ fontWeight: 700, color: 'var(--gel-blue-dark)', whiteSpace: 'nowrap' }}>{f.id}</td>
                        <td className="mono" style={{ whiteSpace: 'nowrap' }}>{tender?.referenceNo ?? f.tenderId}</td>
                        <td style={{ fontWeight: 600 }}>{f.category}</td>
                        <td><ToneBadge tone={getSeverityTone(f.severity)}>{f.severity}</ToneBadge></td>
                        <td>
                          <ToneBadge tone={f.status === 'Pass' ? 'green' : f.status === 'Issue' ? 'red' : 'orange'}>
                            {f.status}
                          </ToneBadge>
                        </td>
                        <td style={{ fontSize: 12 }}>
                          <div><strong className="mono">{f.clauseNumber}</strong> · p.{f.pageNumber}</div>
                          <div style={{ color: 'var(--text-muted)' }}>{f.documentRef}</div>
                        </td>
                        <td className="mono" style={{ fontSize: 11.5, maxWidth: 180 }}>
                          {f.applicableRuleRef || 'Internal Check'}
                        </td>
                        <td className="mono">{f.confidenceScore}%</td>
                        <td><ToneBadge tone={getStatusTone(f.reviewerStatus)}>{f.reviewerStatus}</ToneBadge></td>
                        <td>
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              setInspectedFindingId(f.id);
                            }}
                          >
                            <Eye size={13} /> Inspect Details
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: RULE REFERENCES */}
      {activeTab === 'rules' && (
        <div className="card">
          <div className="card-header">
            <div>
              <h2 style={{ fontSize: 16, display: 'flex', alignItems: 'center', gap: 8 }}>
                <BookMarked size={17} color="var(--gel-blue)" /> Procurement Rule References &amp; Knowledge Links
              </h2>
              <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                Trace compliance findings to authoritative Knowledge Library rules. Click any rule to inspect its full workspace.
              </span>
            </div>
          </div>

          <div className="table-wrap">
            <table className="data-table table-compact">
              <thead>
                <tr>
                  <th>Rule Name</th>
                  <th>Issuing Authority</th>
                  <th>Rule Reference</th>
                  <th>Version</th>
                  <th>Effective Date</th>
                  <th>Applicability Status</th>
                  <th>Related Tender</th>
                  <th>Related Finding</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {ruleReferenceRows.map((row) => (
                  <tr key={row.key}>
                    <td style={{ maxWidth: 220, fontWeight: 600 }}>{row.ruleName}</td>
                    <td style={{ maxWidth: 160, fontSize: 12 }}>{row.issuingAuthority}</td>
                    <td className="mono" style={{ fontWeight: 600 }}>{row.ruleRef}</td>
                    <td><ToneBadge tone="neutral">{row.version}</ToneBadge></td>
                    <td style={{ whiteSpace: 'nowrap' }}>{row.effectiveDate}</td>
                    <td><ToneBadge tone={getStatusTone(row.applicabilityStatus)}>{row.applicabilityStatus}</ToneBadge></td>
                    <td className="mono" style={{ fontSize: 12 }}>{row.tenderRef}</td>
                    <td>
                      {row.relatedFinding ? (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm mono"
                          style={{ padding: 0, color: 'var(--gel-blue-dark)', fontWeight: 600 }}
                          onClick={() => setInspectedFindingId(row.relatedFinding!.id)}
                        >
                          {row.relatedFinding.id}
                        </button>
                      ) : (
                        <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>General Scope</span>
                      )}
                    </td>
                    <td>
                      {canViewMenu('kb-library') && (
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() =>
                            navigateToRoute(row.kbId ? `/knowledge-base/view/${row.kbId}/overview` : '/knowledge-base/library')
                          }
                        >
                          Open Rule Workspace
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: ANALYSIS HISTORY */}
      {activeTab === 'history' && (
        <div className="card">
          <div className="card-header">
            <div>
              <h2 style={{ fontSize: 16, display: 'flex', alignItems: 'center', gap: 8 }}>
                <History size={17} color="var(--gel-blue)" /> Compliance Analysis Run History ({filteredHistoryRuns.length})
              </h2>
              <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                Tracks full scans &amp; selected-section re-analyses. Superseded snapshots remain preserved alongside the latest active run.
              </span>
            </div>

            <select className="select select-compact" value={historyTenderFilter} onChange={(e) => setHistoryTenderFilter(e.target.value)}>
              <option value="ALL">All Scoped Tenders</option>
              {scopedTenders.map((t) => (
                <option key={t.id} value={t.id}>{t.referenceNo}</option>
              ))}
            </select>
          </div>

          <div className="table-wrap">
            <table className="data-table table-compact">
              <thead>
                <tr>
                  <th>Tender Reference</th>
                  <th>Run Version</th>
                  <th>Scope &amp; Engine</th>
                  <th>Initiated By</th>
                  <th>Completed Date</th>
                  <th>Status</th>
                  <th>Findings Breakdown</th>
                  <th>Summary</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredHistoryRuns.map((run) => {
                  const tender = scopedTenders.find((t) => t.id === run.tenderId);
                  return (
                    <tr key={run.id}>
                      <td className="mono" style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{tender?.referenceNo ?? run.tenderId}</td>
                      <td>
                        <ToneBadge tone={run.isLatest ? 'green' : 'neutral'}>
                          {run.version}
                        </ToneBadge>
                      </td>
                      <td style={{ fontSize: 12 }}>
                        <div><strong>{run.scopeType === 'selected_sections' ? 'Selected Sections' : 'Full Tender'}</strong></div>
                        <div style={{ color: 'var(--text-muted)' }}>
                          {run.isAzureAiUsed ? 'Azure OpenAI + Rules' : run.analysisMode === 'seeded_baseline' ? 'Seeded NIT Baseline' : 'Deterministic Engine'}
                        </div>
                      </td>
                      <td>{run.initiatedBy}</td>
                      <td style={{ whiteSpace: 'nowrap', fontSize: 12 }}>{run.completedAt}</td>
                      <td><ToneBadge tone={run.status === 'Completed' ? 'green' : 'neutral'}>{run.status}</ToneBadge></td>
                      <td style={{ fontSize: 12 }}>
                        <strong>{run.findingsCount} total</strong> ({run.criticalCount} critical)
                        {typeof run.issueCount === 'number' && (
                          <div style={{ color: 'var(--text-muted)' }}>
                            {run.issueCount} Issue · {run.reviewCount ?? 0} Review · {run.passCount ?? 0} Pass
                          </div>
                        )}
                      </td>
                      <td style={{ maxWidth: 240, fontSize: 12 }}>{run.summary}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <button className="btn btn-secondary btn-sm" onClick={() => openRunSnapshot(run)}>
                          <Eye size={13} /> View Snapshot
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Finding Evidence & Review Modal */}
      <FindingEvidenceModal
        finding={inspectedFinding}
        tender={inspectedFindingTender}
        backendOnline={backendOnline}
        userId={effectiveUser.id}
        onClose={() => setInspectedFindingId(null)}
        commentText={commentText}
        setCommentText={setCommentText}
        canEdit={canDo('analysis-findings', 'edit')}
        canApprove={canDo('analysis-findings', 'approve')}
        onUpdateReview={(updates) => inspectedFinding && updateFindingReview(inspectedFinding.id, updates)}
        onAddComment={() => {
          if (!inspectedFinding || !commentText.trim()) return;
          addFindingComment(inspectedFinding.id, commentText);
          setCommentText('');
        }}
        onOpenTender={(tId) => {
          setInspectedFindingId(null);
          navigateToRoute(`/analysis/workspace/${tId}/overview`);
        }}
        onOpenRule={(kbId) => {
          setInspectedFindingId(null);
          navigateToRoute(`/knowledge-base/view/${kbId}/overview`);
        }}
      />

      {/* Selected-Section Re-Analysis Modal */}
      <ReanalyzeSectionsModal
        open={Boolean(reanalyzeTenderId)}
        tender={scopedTenders.find((t) => t.id === reanalyzeTenderId)}
        selectedDocIds={selectedDocIds}
        setSelectedDocIds={setSelectedDocIds}
        selectedCategories={selectedCategories}
        setSelectedCategories={setSelectedCategories}
        reanalyzeNote={reanalyzeNote}
        setReanalyzeNote={setReanalyzeNote}
        onClose={() => setReanalyzeTenderId(null)}
        onSubmit={() => {
          if (!reanalyzeTenderId) return;
          runSimulatedAnalysis(reanalyzeTenderId, {
            selectedDocIds,
            selectedCategories,
            reanalyzeNote,
          });
          setReanalyzeTenderId(null);
        }}
      />

      {/* Historical Run Snapshot Modal */}
      <Modal
        open={Boolean(inspectedRun)}
        onClose={() => setInspectedRun(null)}
        title={inspectedRun ? `Analysis Snapshot — ${inspectedRun.version}` : ''}
        subtitle={inspectedRun ? `Tender: ${scopedTenders.find((t) => t.id === inspectedRun.tenderId)?.referenceNo ?? inspectedRun.tenderId}` : ''}
        size="lg"
        footer={
          <>
            {inspectedRun && (
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  const tId = inspectedRun.tenderId;
                  setInspectedRun(null);
                  navigateToRoute(`/analysis/workspace/${tId}/overview`);
                }}
              >
                Open Tender Analysis Workspace
              </button>
            )}
            <button className="btn btn-primary btn-sm" onClick={() => setInspectedRun(null)}>Close Snapshot</button>
          </>
        }
      >
        {inspectedRun && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 8,
                background: inspectedRun.isLatest ? 'var(--gel-green-light)' : 'var(--gel-orange-light)',
                border: `1px solid ${inspectedRun.isLatest ? '#C2E6CE' : '#F3D1AE'}`,
                fontSize: 12.5,
                fontWeight: 600,
              }}
            >
              {inspectedRun.isLatest
                ? 'Latest Active Analysis Result — reflects current findings and document baseline.'
                : 'Historical Superseded Snapshot — preserved for audit comparison; superseded by newer scan results.'}
            </div>
            <div className="grid-2" style={{ gap: 10, fontSize: 13 }}>
              <div><strong>Initiated By:</strong> {inspectedRun.initiatedBy}</div>
              <div><strong>Scope:</strong> {inspectedRun.scopeType === 'selected_sections' ? `Selected Sections (${(inspectedRun.selectedSections ?? []).join(', ')})` : 'Full Tender'}</div>
              <div><strong>Engine Mode:</strong> {inspectedRun.isAzureAiUsed ? 'Azure OpenAI + Rules' : inspectedRun.analysisMode || 'deterministic_rule_engine'}</div>
              <div><strong>Status:</strong> {inspectedRun.status}</div>
              <div><strong>Started:</strong> {inspectedRun.startedAt}</div>
              <div><strong>Completed:</strong> {inspectedRun.completedAt}</div>
              <div><strong>Findings Generated:</strong> {inspectedRun.findingsCount} ({inspectedRun.criticalCount} critical)</div>
            </div>
            <div style={{ padding: 12, borderRadius: 8, background: 'var(--bg-subtle)', border: '1px solid var(--border-color)', fontSize: 13 }}>
              <strong>Summary:</strong> {inspectedRun.summary}
            </div>
            {inspectedRun.findingsSnapshot && inspectedRun.findingsSnapshot.length > 0 && (
              <div>
                <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>Preserved Snapshot Findings ({inspectedRun.findingsSnapshot.length})</div>
                <div style={{ maxHeight: 240, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {inspectedRun.findingsSnapshot.map((sf) => (
                    <div key={sf.id} style={{ padding: '8px 10px', borderRadius: 6, border: '1px solid var(--border-color)', fontSize: 12 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                        <strong>{sf.id} · {sf.category}</strong>
                        <span>{sf.severity} · {sf.status} · {sf.reviewerStatus}</span>
                      </div>
                      <div style={{ color: 'var(--text-secondary)', marginTop: 2 }}>{sf.documentRef} (p.{sf.pageNumber}) — {sf.description}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};

const ReanalyzeSectionsModal: React.FC<{
  open: boolean;
  tender?: { id: string; referenceNo: string; title: string; documents: { id: string; name: string; currentVersion: string; pages: number }[] };
  selectedDocIds: string[];
  setSelectedDocIds: React.Dispatch<React.SetStateAction<string[]>>;
  selectedCategories: string[];
  setSelectedCategories: React.Dispatch<React.SetStateAction<string[]>>;
  reanalyzeNote: string;
  setReanalyzeNote: (val: string) => void;
  onClose: () => void;
  onSubmit: () => void;
}> = ({
  open,
  tender,
  selectedDocIds,
  setSelectedDocIds,
  selectedCategories,
  setSelectedCategories,
  reanalyzeNote,
  setReanalyzeNote,
  onClose,
  onSubmit,
}) => {
  if (!tender) return null;
  const toggleDoc = (id: string) => {
    setSelectedDocIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };
  const toggleCat = (cat: string) => {
    setSelectedCategories((prev) => (prev.includes(cat) ? prev.filter((x) => x !== cat) : [...prev, cat]));
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Selected-Section Re-Analysis — ${tender.referenceNo}`}
      subtitle="Select specific tender document(s) and/or compliance check areas to re-run while preserving untouched findings."
      size="lg"
      footer={
        <>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>Cancel</button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={selectedDocIds.length === 0 && selectedCategories.length === 0}
            onClick={onSubmit}
          >
            <Layers size={14} /> Run Selected-Section Re-Analysis
          </button>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div>
          <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 8 }}>1. Select Document Section(s) ({selectedDocIds.length}/{tender.documents.length} selected)</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 8 }}>
            {tender.documents.map((d) => (
              <label
                key={d.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '8px 10px',
                  borderRadius: 6,
                  border: '1px solid var(--border-color)',
                  background: selectedDocIds.includes(d.id) ? 'var(--gel-blue-light)' : 'var(--bg-hover)',
                  fontSize: 12.5,
                  cursor: 'pointer',
                }}
              >
                <input type="checkbox" checked={selectedDocIds.includes(d.id)} onChange={() => toggleDoc(d.id)} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  <strong>{d.name}</strong> ({d.currentVersion} · {d.pages}p)
                </span>
              </label>
            ))}
          </div>
        </div>

        <div>
          <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 8 }}>
            2. Limit Check Categories (optional — leave all unchecked to run all 10 checks on selected documents)
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 6 }}>
            {ALL_CATEGORIES.map((cat) => (
              <label key={cat} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
                <input type="checkbox" checked={selectedCategories.includes(cat)} onChange={() => toggleCat(cat)} />
                <span>{cat}</span>
              </label>
            ))}
          </div>
        </div>

        <div>
          <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>3. Re-Analysis Audit Note (optional)</div>
          <input
            className="input"
            placeholder="e.g. Re-verified BQC & Contradictory Dates after Corrigendum-1 upload"
            value={reanalyzeNote}
            onChange={(e) => setReanalyzeNote(e.target.value)}
          />
        </div>
      </div>
    </Modal>
  );
};

const FindingEvidenceModal: React.FC<{
  finding?: ComplianceFinding;
  tender?: { id: string; referenceNo: string; title: string; documents?: { id: string; name: string; currentVersion: string }[] };
  backendOnline: boolean;
  userId: string;
  onClose: () => void;
  commentText: string;
  setCommentText: (val: string) => void;
  canEdit: boolean;
  canApprove: boolean;
  onUpdateReview: (updates: { reviewerStatus?: ComplianceFinding['reviewerStatus']; assignedReviewer?: string; reviewerRemarks?: string }) => void;
  onAddComment: () => void;
  onOpenTender: (tenderId: string) => void;
  onOpenRule: (kbId: string) => void;
}> = ({
  finding,
  tender,
  backendOnline,
  userId,
  onClose,
  commentText,
  setCommentText,
  canEdit,
  canApprove,
  onUpdateReview,
  onAddComment,
  onOpenTender,
  onOpenRule,
}) => {
  const [sourceExtraction, setSourceExtraction] = useState<DocumentExtractionResult | null>(null);
  const [loadingSource, setLoadingSource] = useState(false);
  const [remarksInput, setRemarksInput] = useState('');

  React.useEffect(() => {
    setSourceExtraction(null);
    setRemarksInput(finding?.reviewerRemarks ?? '');
  }, [finding?.id, finding?.reviewerRemarks]);

  if (!finding) return null;

  const matchingDoc = tender?.documents?.find(
    (d) => (finding.documentId && d.id === finding.documentId) || d.name === finding.documentRef,
  );

  const loadSourcePage = async () => {
    if (!backendOnline || !tender || !matchingDoc) return;
    setLoadingSource(true);
    try {
      const res = await fetchTenderDocExtractionApi(userId, tender.id, matchingDoc.id);
      setSourceExtraction(res);
    } catch {
      setSourceExtraction(null);
    } finally {
      setLoadingSource(false);
    }
  };

  const matchedSourcePage =
    sourceExtraction?.pages.find((p) => p.pageNumber === finding.pageNumber) ?? sourceExtraction?.pages[0];

  return (
    <Modal
      open={Boolean(finding)}
      onClose={onClose}
      title={`Compliance Finding — ${finding.id}`}
      subtitle={`${tender?.referenceNo ?? finding.tenderId} · ${finding.category}`}
      size="lg"
      footer={
        <>
          {tender && (
            <button className="btn btn-secondary btn-sm" onClick={() => onOpenTender(tender.id)}>
              Open Tender Analysis Workspace
            </button>
          )}
          <button className="btn btn-primary btn-sm" onClick={onClose}>Close</button>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <ToneBadge tone={getSeverityTone(finding.severity)}>{finding.severity}</ToneBadge>
          <ToneBadge tone={finding.status === 'Pass' ? 'green' : finding.status === 'Issue' ? 'red' : 'orange'}>
            Status: {finding.status}
          </ToneBadge>
          <ToneBadge tone={getStatusTone(finding.reviewerStatus)}>{finding.reviewerStatus}</ToneBadge>
          <ToneBadge tone="neutral">AI Confidence: {finding.confidenceScore}%</ToneBadge>
          <ToneBadge tone="blue">
            {finding.analysisSource === 'azure_openai'
              ? 'Azure OpenAI + Rule Engine'
              : finding.analysisSource === 'seeded_baseline'
                ? 'NIT Seeded Baseline'
                : 'Deterministic Rule Engine'}
          </ToneBadge>
        </div>

        <div style={{ padding: '8px 10px', borderRadius: 6, background: 'var(--gel-orange-light)', border: '1px solid #F3D1AE', fontSize: 12 }}>
          <strong>Advisory Notice:</strong> Automated checks assist scrutiny with source page citations. AI does not make final procurement decisions.
        </div>

        <div style={{ fontSize: 13.5, fontWeight: 600 }}>{finding.description}</div>
        {finding.explanation && finding.explanation !== finding.description && (
          <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
            <strong>Detailed Explanation:</strong> {finding.explanation}
          </div>
        )}

        <div className="grid-2" style={{ gap: 10, padding: 10, background: 'var(--bg-hover)', borderRadius: 8, fontSize: 12.5 }}>
          <div><strong>Tender Document:</strong> {finding.documentRef}</div>
          <div><strong>Page &amp; Clause Ref:</strong> p.{finding.pageNumber} · <span className="mono">{finding.clauseNumber}</span></div>
          <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span>
              <strong>Applicable Rule Reference:</strong>{' '}
              <span className="mono">{finding.applicableRuleRef || 'Internal Tender Structure & Consistency Check'}</span>
            </span>
            {finding.applicableKbId && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => onOpenRule(finding.applicableKbId!)}>
                <BookMarked size={12} /> Open Rule in Knowledge Base
              </button>
            )}
          </div>
        </div>

        <div style={{ background: 'var(--bg-subtle)', padding: 12, borderRadius: 8, borderLeft: '3px solid var(--gel-blue)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 4 }}>
            <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--gel-blue-dark)' }}>
              SUPPORTING DOCUMENT EVIDENCE — {finding.documentRef} ({finding.clauseNumber}, p.{finding.pageNumber})
            </span>
            {backendOnline && matchingDoc && !sourceExtraction && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={loadSourcePage} disabled={loadingSource}>
                {loadingSource ? 'Loading...' : 'Verify Against Extracted Source Page'}
              </button>
            )}
          </div>
          <p style={{ fontSize: 13, fontStyle: 'italic' }}>{finding.supportingEvidence}</p>

          {matchedSourcePage && (
            <div style={{ marginTop: 10, padding: 10, borderRadius: 6, background: '#FFFFFF', border: '1px solid var(--border-color)', fontSize: 12 }}>
              <div style={{ fontWeight: 700, marginBottom: 4, color: 'var(--gel-green-dark)' }}>
                Verified Source Page Content ({finding.documentRef} — Page {matchedSourcePage.pageNumber}: {matchedSourcePage.heading})
              </div>
              <pre style={{ whiteSpace: 'pre-wrap', fontFamily: 'inherit', margin: 0, maxHeight: 160, overflowY: 'auto' }}>
                {matchedSourcePage.content}
              </pre>
            </div>
          )}
        </div>

        <div style={{ background: 'var(--gel-green-light)', padding: 12, borderRadius: 8, borderLeft: '3px solid var(--gel-green)' }}>
          <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--gel-green-dark)', marginBottom: 4 }}>SUGGESTED CORRECTION</div>
          <p style={{ fontSize: 13 }}>{finding.suggestedCorrection}</p>
        </div>

        {(canEdit || canApprove) && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: '10px 12px', border: '1px solid var(--border-color)', borderRadius: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <UserCheck size={16} color="var(--gel-blue)" />
              <span style={{ fontSize: 12.5, fontWeight: 600 }}>Assigned Reviewer:</span>
              {canEdit ? (
                <select
                  className="select select-compact"
                  value={finding.assignedReviewer}
                  onChange={(e) => onUpdateReview({ assignedReviewer: e.target.value })}
                >
                  <option value="Ananya Joshi">Ananya Joshi</option>
                  <option value="Devendra Solanki">Devendra Solanki</option>
                  <option value="Dr. Kavita Deshmukh">Dr. Kavita Deshmukh</option>
                  <option value="Pooja Nair">Pooja Nair</option>
                </select>
              ) : (
                <span>{finding.assignedReviewer}</span>
              )}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                className="input"
                placeholder="Reviewer remarks (recorded in approval & audit log)..."
                value={remarksInput}
                onChange={(e) => setRemarksInput(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => onUpdateReview({ reviewerRemarks: remarksInput })}
              >
                Save Remarks
              </button>
            </div>
          </div>
        )}

        {(canApprove || canEdit) && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {canApprove && (
              <>
                <button className="btn btn-success btn-sm" onClick={() => onUpdateReview({ reviewerStatus: 'Accepted', reviewerRemarks: remarksInput })}>
                  <Check size={14} /> Accept Finding
                </button>
                <button className="btn btn-danger btn-sm" onClick={() => onUpdateReview({ reviewerStatus: 'Rejected', reviewerRemarks: remarksInput })}>
                  <X size={14} /> Reject Finding
                </button>
              </>
            )}
            {canEdit && (
              <>
                <button className="btn btn-warning btn-sm" onClick={() => onUpdateReview({ reviewerStatus: 'Further Review', reviewerRemarks: remarksInput })}>
                  <RotateCcw size={14} /> Mark Further Review
                </button>
                <button className="btn btn-secondary btn-sm" onClick={() => onUpdateReview({ reviewerStatus: 'Clarification Requested', reviewerRemarks: remarksInput })}>
                  <AlertCircle size={14} /> Request Clarification
                </button>
              </>
            )}
          </div>
        )}

        <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: 12 }}>
          <div style={{ fontSize: 12.5, fontWeight: 600, marginBottom: 8 }}>Discussion Comments ({finding.comments.length})</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 10 }}>
            {finding.comments.map((c) => (
              <div key={c.id} style={{ padding: '8px 10px', background: 'var(--bg-hover)', borderRadius: 6, fontSize: 12.5 }}>
                <strong>{c.author}</strong> · <span style={{ color: 'var(--text-muted)' }}>{c.timestamp}</span>
                <div>{c.text}</div>
              </div>
            ))}
          </div>
          {canEdit && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                onAddComment();
              }}
              style={{ display: 'flex', gap: 8 }}
            >
              <input className="input" placeholder="Add verification comment..." value={commentText} onChange={(e) => setCommentText(e.target.value)} />
              <button type="submit" className="btn btn-secondary btn-sm"><MessageSquarePlus size={14} /> Comment</button>
            </form>
          )}
        </div>
      </div>
    </Modal>
  );
};
