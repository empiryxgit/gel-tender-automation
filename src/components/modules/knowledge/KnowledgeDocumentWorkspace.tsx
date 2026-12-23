import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Edit3,
  Eye,
  FileSearch,
  FileText,
  GitBranch,
  GitCompare,
  History,
  Home,
  Loader2,
  MessageSquareWarning,
  Search,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Upload,
  XCircle,
} from 'lucide-react';
import { useAppState } from '../../../context/AppStateContext';
import { downloadBackendDocument, fetchKnowledgeExtractionApi } from '../../../services/apiClient';
import { triggerMockFileDownload } from '../../../services/simulationEngine';
import { ApplicabilityState, DocumentExtractionResult, KnowledgeDocument, KnowledgeVersionEntry, PolicyApplicabilityRule } from '../../../types';
import { Modal, ToneBadge, getStatusTone } from '../../ui/Badges';
import { HighlightedText } from '../../ui/HighlightedText';
import {
  EditKnowledgeMetadataModal,
  RetireConfirmModal,
  ReviewDecisionModal,
  UploadKnowledgeVersionModal,
} from './KnowledgeModals';

type KbWorkspaceTab = 'overview' | 'preview' | 'applicability' | 'versions' | 'approval';

const VALID_TABS: { id: KbWorkspaceTab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'preview', label: 'Document Preview' },
  { id: 'applicability', label: 'Applicability & Rule Mapping' },
  { id: 'versions', label: 'Versions' },
  { id: 'approval', label: 'Approval History' },
];

const LIFECYCLE_STAGES = [
  { id: 'Draft', label: 'Draft' },
  { id: 'Submitted', label: 'Submitted for Review' },
  { id: 'Approved', label: 'Approved' },
  { id: 'Active', label: 'Active' },
  { id: 'Terminal', label: 'Superseded / Expired / Archived' },
] as const;

function getLifecycleStageIndex(status: KnowledgeDocument['approvalStatus']): number {
  switch (status) {
    case 'Draft':
    case 'Uploaded':
    case 'Processing':
      return 0;
    case 'Submitted for Review':
    case 'Under Review':
    case 'Clarification Requested':
      return 1;
    case 'Approved':
      return 2;
    case 'Active':
      return 3;
    case 'Superseded':
    case 'Expired':
    case 'Archived':
    case 'Retired':
    case 'Rejected':
      return 4;
    default:
      return 0;
  }
}

export const KnowledgeDocumentWorkspace: React.FC<{
  docId: string;
  initialTab?: string;
}> = ({ docId, initialTab = 'overview' }) => {
  const {
    scopedKnowledgeBase,
    accessibleDepartments,
    effectiveUser,
    backendOnline,
    documentPreviewFocus,
    setDocumentPreviewFocus,
    navigateToRoute,
    canDo,
    submitKnowledgeForApproval,
    reviewKnowledgeDoc,
    updateKnowledgeApplicability,
    recordExportAudit,
    notify,
  } = useAppState();

  const canCreate = canDo('kb-library', 'create');
  const canEdit = canDo('kb-library', 'edit');
  const canDelete = canDo('kb-library', 'delete');
  const canApprove = canDo('kb-library', 'approve');
  const canExport = canDo('kb-library', 'export');

  const doc = scopedKnowledgeBase.find((d) => d.id === docId);

  const normalizedTab: KbWorkspaceTab = VALID_TABS.some((t) => t.id === initialTab)
    ? (initialTab as KbWorkspaceTab)
    : 'overview';

  const switchTab = (tab: KbWorkspaceTab) => {
    navigateToRoute(`/knowledge-base/view/${docId}/${tab}`);
  };

  // Modals
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [versionModalOpen, setVersionModalOpen] = useState(false);
  const [reviewModalDecision, setReviewModalDecision] = useState<'Approved' | 'Active' | 'Rejected' | 'Clarification Requested' | 'Superseded' | 'Expired' | 'Archived' | null>(null);
  const [retireModalOpen, setRetireModalOpen] = useState(false);

  // Preview state + real backend extraction payload
  const [previewPageIdx, setPreviewPageIdx] = useState(0);
  const [docSearch, setDocSearch] = useState('');
  const [showExtractedOnly, setShowExtractedOnly] = useState(false);
  const [kbExtraction, setKbExtraction] = useState<DocumentExtractionResult | null>(null);
  const [kbExtractionErr, setKbExtractionErr] = useState<string | null>(null);

  useEffect(() => {
    if (!doc || !backendOnline) {
      setKbExtraction(null);
      return;
    }
    let cancelled = false;
    setKbExtractionErr(null);
    fetchKnowledgeExtractionApi(effectiveUser.id, doc.id, doc.version)
      .then((res) => {
        if (!cancelled) setKbExtraction(res);
      })
      .catch((err) => {
        if (!cancelled) setKbExtractionErr(err instanceof Error ? err.message : 'Extraction unavailable');
      });
    return () => {
      cancelled = true;
    };
  }, [doc?.id, doc?.version, doc?.processingStatus, effectiveUser.id, backendOnline]);

  // Applicability edit state
  const [editingApplicability, setEditingApplicability] = useState(false);
  const [appEntity, setAppEntity] = useState('');
  const [appDept, setAppDept] = useState('');
  const [appJurisdiction, setAppJurisdiction] = useState('');
  const [appAuthority, setAppAuthority] = useState('');
  const [appCategories, setAppCategories] = useState('');
  const [appMethod, setAppMethod] = useState('');
  const [appEffective, setAppEffective] = useState('');
  const [appConditions, setAppConditions] = useState('');
  const [appExemptions, setAppExemptions] = useState('');
  const [appRelated, setAppRelated] = useState('');
  const [appSuperseded, setAppSuperseded] = useState('');
  const [appStatus, setAppStatus] = useState<ApplicabilityState>('Applicable');
  const [appMinVal, setAppMinVal] = useState('');
  const [appMaxVal, setAppMaxVal] = useState('');
  const [appSupersedes, setAppSupersedes] = useState('');
  const [appRules, setAppRules] = useState<PolicyApplicabilityRule[]>([]);

  // Version inspect & compare
  const [inspectedVersion, setInspectedVersion] = useState<KnowledgeVersionEntry | null>(null);
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareLeftVer, setCompareLeftVer] = useState('');
  const [compareRightVer, setCompareRightVer] = useState('');

  // Inline approval workbench comment
  const [inlineComment, setInlineComment] = useState('');

  useEffect(() => {
    setDocSearch('');
    setEditingApplicability(false);
    const hasFocusForDoc =
      documentPreviewFocus?.targetType === 'kb_doc' && documentPreviewFocus.docId === docId;
    if (!hasFocusForDoc) {
      setPreviewPageIdx(0);
    }
  }, [docId]);

  const activePages = useMemo(() => {
    if (kbExtraction?.pages && kbExtraction.pages.length > 0) return kbExtraction.pages;
    return doc?.samplePages ?? [];
  }, [kbExtraction, doc]);

  useEffect(() => {
    if (
      documentPreviewFocus?.targetType === 'kb_doc' &&
      documentPreviewFocus.docId === docId &&
      activePages.length > 0
    ) {
      const targetPage = Math.max(1, documentPreviewFocus.pageNumber || 1);
      const exactIdx = activePages.findIndex((p) => p.pageNumber === targetPage);
      const fallbackIdx = Math.min(Math.max(0, targetPage - 1), activePages.length - 1);
      setPreviewPageIdx(exactIdx >= 0 ? exactIdx : fallbackIdx);
      setShowExtractedOnly(false);
    }
  }, [docId, activePages, documentPreviewFocus]);

  useEffect(() => {
    if (doc) {
      setAppEntity(doc.applicability.applicableEntity);
      setAppDept(doc.department);
      setAppJurisdiction(doc.jurisdiction);
      setAppAuthority(doc.issuingAuthority);
      setAppCategories(doc.procurementCategories.join(', '));
      setAppMethod(doc.applicability.procurementMethod);
      setAppEffective(doc.effectiveDate);
      setAppConditions(doc.applicability.applicableConditions);
      setAppExemptions(doc.applicability.exemptionsOrExclusions);
      setAppRelated(doc.applicability.relatedRules.join(', '));
      setAppSuperseded(doc.applicability.supersededRules.join(', '));
      setAppStatus(doc.applicability.applicabilityStatus);
      setAppMinVal(doc.minValueCr != null ? String(doc.minValueCr) : doc.applicability.minValueCr != null ? String(doc.applicability.minValueCr) : '');
      setAppMaxVal(doc.maxValueCr != null ? String(doc.maxValueCr) : doc.applicability.maxValueCr != null ? String(doc.applicability.maxValueCr) : '');
      setAppSupersedes(doc.supersedesPolicyRef ?? doc.applicability.supersedesPolicyRef ?? '');
      setAppRules(doc.applicability.applicabilityRules ?? []);
      if (doc.versions.length >= 2) {
        setCompareLeftVer(doc.versions[1].version);
        setCompareRightVer(doc.versions[0].version);
      } else if (doc.versions.length === 1) {
        setCompareLeftVer(doc.versions[0].version);
        setCompareRightVer(doc.versions[0].version);
      }
    }
  }, [doc]);

  const matchingPreviewPages = useMemo(() => {
    const q = docSearch.trim().toLowerCase();
    if (!q) return activePages;
    return activePages.filter(
      (p) => p.heading.toLowerCase().includes(q) || p.content.toLowerCase().includes(q),
    );
  }, [activePages, docSearch]);

  if (!doc) {
    return (
      <div className="card" style={{ padding: 36, textAlign: 'center', maxWidth: 620, margin: '24px auto' }}>
        <FileText size={36} color="var(--text-muted)" style={{ margin: '0 auto 12px' }} />
        <h2 style={{ fontSize: 18, marginBottom: 6 }}>Knowledge Document Not Found or Restricted</h2>
        <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', marginBottom: 16 }}>
          The requested knowledge document is either unavailable or belongs to a department outside your active role scope.
        </p>
        <button className="btn btn-primary" onClick={() => navigateToRoute('/knowledge-base/library')}>
          <ArrowLeft size={15} /> Return to Knowledge Library
        </button>
      </div>
    );
  }

  const activeApprovedVersion = doc.versions.find((v) => v.approvalStatus === 'Approved' || v.approvalStatus === 'Active');
  const stageIdx = getLifecycleStageIndex(doc.approvalStatus);
  const canSubmitForApproval =
    canEdit && ['Uploaded', 'Draft', 'Clarification Requested', 'Rejected'].includes(doc.approvalStatus);

  const handleDownload = async () => {
    if (!canExport) return;
    if (backendOnline) {
      try {
        await downloadBackendDocument(effectiveUser.id, `/knowledge/${encodeURIComponent(doc.id)}/download`, doc.fileName);
        recordExportAudit(`Downloaded KB Document (${doc.version})`, doc.ruleReference);
        notify(`Downloaded ${doc.fileName} (${doc.version}) from backend storage`, 'success');
        return;
      } catch (err) {
        notify(`Download failed: ${err instanceof Error ? err.message : 'Failed'}`, 'error');
        return;
      }
    }
    triggerMockFileDownload(
      `${doc.ruleReference.replace(/[^A-Za-z0-9_-]/g, '_')}_${doc.version}.txt`,
      `${doc.name}\nReference: ${doc.ruleReference}\nAuthority: ${doc.issuingAuthority}\nVersion: ${doc.version}\nStatus: ${doc.approvalStatus}\nEffective Date: ${doc.effectiveDate}\n\n${doc.summary}\n\n${doc.samplePages.map((p) => `--- Page ${p.pageNumber}: ${p.heading} ---\n${p.content}`).join('\n\n')}`,
    );
    recordExportAudit(`Downloaded KB Document (${doc.version})`, doc.ruleReference);
    notify(`Downloaded simulated copy of ${doc.ruleReference} (${doc.version})`, 'success');
  };

  const handleSaveApplicability = () => {
    const ok = updateKnowledgeApplicability(doc.id, {
      applicableEntity: appEntity.trim() || 'Gujarat Energy Limited (GEL)',
      department: appDept,
      jurisdiction: appJurisdiction.trim(),
      issuingAuthority: appAuthority.trim(),
      procurementCategories: appCategories
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      procurementMethod: appMethod.trim(),
      minValueCr: appMinVal.trim() ? Number(appMinVal) : null,
      maxValueCr: appMaxVal.trim() ? Number(appMaxVal) : null,
      supersedesPolicyRef: appSupersedes.trim(),
      applicabilityRules: appRules.filter((r) => r.value.trim() !== ''),
      effectiveDate: appEffective,
      applicableConditions: appConditions.trim(),
      exemptionsOrExclusions: appExemptions.trim(),
      relatedRules: appRelated
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      supersededRules: appSuperseded
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      applicabilityStatus: appStatus,
    });
    if (ok) setEditingApplicability(false);
  };

  const safePageIdx = Math.min(previewPageIdx, Math.max(0, activePages.length - 1));
  const currentPage = activePages[safePageIdx];

  const leftVerObj = doc.versions.find((v) => v.version === compareLeftVer) ?? doc.versions[0];
  const rightVerObj = doc.versions.find((v) => v.version === compareRightVer) ?? doc.versions[0];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Breadcrumb Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 10,
        }}
      >
        <nav aria-label="Knowledge document breadcrumb" style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: 'var(--text-secondary)', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => navigateToRoute('/dashboard/management')}
            style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--gel-blue-dark)', display: 'inline-flex', alignItems: 'center', gap: 4, fontWeight: 500 }}
          >
            <Home size={13} /> Home
          </button>
          <span>/</span>
          <span>Knowledge Base</span>
          <span>/</span>
          <button
            type="button"
            onClick={() => navigateToRoute('/knowledge-base/library')}
            style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--gel-blue-dark)', fontWeight: 500 }}
          >
            Knowledge Library
          </button>
          <span>/</span>
          <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{doc.name}</span>
        </nav>

        <button className="btn btn-secondary btn-sm" onClick={() => navigateToRoute('/knowledge-base/library')}>
          <ArrowLeft size={14} /> Back to Knowledge Library
        </button>
      </div>

      {/* Simulated Processing Notice if currently Processing */}
      {doc.approvalStatus === 'Processing' && (
        <div
          className="card"
          style={{
            padding: '12px 16px',
            background: 'var(--gel-blue-light)',
            borderColor: '#9ED2F2',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            color: 'var(--gel-blue-dark)',
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          <Loader2 size={16} />
          Simulated OCR &amp; Rule Extraction in progress... Metadata will become editable shortly.
        </div>
      )}

      {/* Workspace Header Card */}
      <div className="card" style={{ padding: 20 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 14 }}>
          <div style={{ flex: '1 1 520px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
              <span style={{ fontFamily: 'ui-monospace, monospace', fontWeight: 700, fontSize: 12.5, color: 'var(--gel-blue-dark)', background: 'var(--gel-blue-light)', padding: '3px 9px', borderRadius: 6 }}>
                {doc.ruleReference}
              </span>
              <ToneBadge tone="blue">{doc.docType}</ToneBadge>
              <ToneBadge tone="neutral">{doc.version}</ToneBadge>
              <ToneBadge tone={getStatusTone(doc.approvalStatus)}>{doc.approvalStatus}</ToneBadge>
              <ToneBadge tone={getStatusTone(doc.applicability.applicabilityStatus)}>
                {doc.applicability.applicabilityStatus}
              </ToneBadge>
            </div>
            <h1 style={{ fontSize: 20, fontWeight: 700, marginBottom: 6, color: 'var(--text-primary)' }}>{doc.name}</h1>
            <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: 0 }}>{doc.summary}</p>
          </div>

          {/* Permission-Gated Header Actions */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'flex-end' }}>
            {canEdit && (
              <button className="btn btn-secondary btn-sm" onClick={() => setEditModalOpen(true)}>
                <Edit3 size={14} /> Edit Metadata
              </button>
            )}
            {canCreate && (
              <button className="btn btn-secondary btn-sm" onClick={() => setVersionModalOpen(true)}>
                <Upload size={14} /> Upload New Version
              </button>
            )}
            {canSubmitForApproval && (
              <button className="btn btn-primary btn-sm" onClick={() => submitKnowledgeForApproval(doc.id)}>
                <Send size={14} /> Submit for Approval
              </button>
            )}
            {canApprove && doc.approvalStatus !== 'Retired' && (
              <>
                <button className="btn btn-success btn-sm" onClick={() => setReviewModalDecision('Approved')}>
                  <CheckCircle2 size={14} /> Approve
                </button>
                <button className="btn btn-danger btn-sm" onClick={() => setReviewModalDecision('Rejected')}>
                  <XCircle size={14} /> Reject
                </button>
              </>
            )}
            {canExport && (
              <button className="btn btn-secondary btn-sm" onClick={handleDownload}>
                <Download size={14} /> Download
              </button>
            )}
            {canDelete && doc.approvalStatus !== 'Retired' && (
              <button
                className="btn btn-secondary btn-sm"
                style={{ color: 'var(--gel-orange-dark)', borderColor: '#F3D1AE' }}
                onClick={() => setRetireModalOpen(true)}
              >
                <Archive size={14} /> Retire
              </button>
            )}
          </div>
        </div>

        {/* Metadata Grid */}
        <div
          style={{
            marginTop: 16,
            paddingTop: 14,
            borderTop: '1px solid var(--border-color)',
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))',
            gap: 12,
          }}
        >
          <div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Issuing Authority</div>
            <div style={{ fontSize: 13, fontWeight: 600 }}>{doc.issuingAuthority}</div>
          </div>
          <div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Applicable Department</div>
            <div style={{ fontSize: 13, fontWeight: 600 }}>{doc.department}</div>
          </div>
          <div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Jurisdiction</div>
            <div style={{ fontSize: 13, fontWeight: 600 }}>{doc.jurisdiction}</div>
          </div>
          <div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Effective Date</div>
            <div style={{ fontSize: 13, fontWeight: 600 }}>{doc.effectiveDate}</div>
          </div>
          <div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Expiry / Review Date</div>
            <div style={{ fontSize: 13, fontWeight: 600 }}>{doc.expiryDate}</div>
          </div>
          <div>
            <div style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Uploaded By / Updated</div>
            <div style={{ fontSize: 13, fontWeight: 600 }}>
              {doc.uploadedBy} · {doc.lastUpdated}
            </div>
          </div>
        </div>
      </div>

      {/* 5 Workspace Tabs */}
      <div className="tabs" role="tablist" aria-label="Knowledge document workspace tabs">
        {VALID_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={normalizedTab === t.id}
            className={`tab-btn ${normalizedTab === t.id ? 'active' : ''}`}
            onClick={() => switchTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: OVERVIEW */}
      {normalizedTab === 'overview' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Lifecycle Stepper */}
          <div className="card" style={{ padding: 18 }}>
            <div style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 14, display: 'flex', alignItems: 'center', gap: 8 }}>
              <ShieldCheck size={16} color="var(--gel-blue)" /> Document Governance Lifecycle
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10 }}>
              {LIFECYCLE_STAGES.map((stage, i) => {
                const isDone = i < stageIdx || (i === 4 && doc.approvalStatus === 'Approved');
                const isCurrent =
                  i === stageIdx ||
                  (i === 3 && doc.approvalStatus === 'Approved') ||
                  (i === 4 && (doc.approvalStatus === 'Approved' || doc.approvalStatus === 'Retired'));
                const labelText =
                  stage.id === 'Terminal'
                    ? doc.approvalStatus === 'Retired'
                      ? 'Retired'
                      : doc.approvalStatus === 'Rejected'
                        ? 'Rejected'
                        : 'Active Source'
                    : stage.label;
                return (
                  <div
                    key={stage.id}
                    style={{
                      padding: '10px 12px',
                      borderRadius: 8,
                      border: `1px solid ${
                        doc.approvalStatus === 'Retired' && i === 4
                          ? '#F3D1AE'
                          : doc.approvalStatus === 'Rejected' && i === 4
                            ? '#F5C2C7'
                            : isCurrent || isDone
                              ? '#B6DFC3'
                              : 'var(--border-color)'
                      }`,
                      background:
                        doc.approvalStatus === 'Retired' && i === 4
                          ? 'var(--gel-orange-light)'
                          : doc.approvalStatus === 'Rejected' && i === 4
                            ? 'var(--gel-red-light)'
                            : isDone || (doc.approvalStatus === 'Approved' && i <= 4)
                              ? 'var(--gel-green-light)'
                              : isCurrent
                                ? 'var(--gel-blue-light)'
                                : 'var(--bg-subtle)',
                    }}
                  >
                    <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)' }}>STEP {i + 1}</div>
                    <div style={{ fontSize: 13, fontWeight: 700, marginTop: 2 }}>{labelText}</div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="grid-2" style={{ gap: 16 }}>
            {/* Document Information */}
            <div className="card" style={{ padding: 18 }}>
              <h3 style={{ fontSize: 15, marginBottom: 12 }}>Document Information</h3>
              <div style={{ display: 'grid', gap: 10, fontSize: 13 }}>
                <div>
                  <span style={{ color: 'var(--text-secondary)' }}>Description:</span>
                  <div style={{ marginTop: 3, fontWeight: 500, lineHeight: 1.5 }}>{doc.summary}</div>
                </div>
                <div className="grid-2" style={{ gap: 10 }}>
                  <div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Issuing Authority</div>
                    <div style={{ fontWeight: 600 }}>{doc.issuingAuthority}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Jurisdiction</div>
                    <div style={{ fontWeight: 600 }}>{doc.jurisdiction}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Applicable Departments</div>
                    <div style={{ fontWeight: 600 }}>{doc.department}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Procurement Categories</div>
                    <div style={{ fontWeight: 600 }}>{doc.procurementCategories.join(', ')}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Current Version</div>
                    <div style={{ fontWeight: 600 }}>{doc.version}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Document Owner</div>
                    <div style={{ fontWeight: 600 }}>{doc.owner}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Effective Date</div>
                    <div style={{ fontWeight: 600 }}>{doc.effectiveDate}</div>
                  </div>
                  <div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Expiry / Review Date</div>
                    <div style={{ fontWeight: 600 }}>{doc.expiryDate}</div>
                  </div>
                </div>
              </div>
            </div>

            {/* Recent Activities */}
            <div className="card" style={{ padding: 18 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <h3 style={{ fontSize: 15 }}>Recent Activities</h3>
                <ToneBadge tone={getStatusTone(doc.approvalStatus)}>{doc.approvalStatus}</ToneBadge>
              </div>
              {doc.activityHistory.length === 0 ? (
                <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>No activity recorded yet.</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {doc.activityHistory.slice(0, 6).map((act) => (
                    <div
                      key={act.id}
                      style={{
                        padding: '10px 12px',
                        borderRadius: 8,
                        background: 'var(--bg-subtle)',
                        borderLeft: '3px solid var(--gel-blue)',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12.5, fontWeight: 600 }}>
                        <span>{act.action}</span>
                        <span style={{ color: 'var(--text-muted)', fontWeight: 500, fontSize: 11.5 }}>{act.timestamp}</span>
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 3 }}>
                        {act.actor} — {act.detail}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: DOCUMENT PREVIEW */}
      {normalizedTab === 'preview' && (
        <div className="card" style={{ padding: 18 }}>
          <div
            style={{
              padding: '10px 12px',
              borderRadius: 8,
              background: 'var(--gel-blue-light)',
              border: '1px solid #C5E2F5',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 10,
              marginBottom: 14,
            }}
          >
            <div style={{ fontSize: 12.5, color: 'var(--gel-blue-dark)', fontWeight: 600 }}>
              Document Preview ({doc.fileFormat}: {doc.fileName})
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className={`btn btn-sm ${!showExtractedOnly ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setShowExtractedOnly(false)}
              >
                <Eye size={13} /> Page Preview
              </button>
              <button
                type="button"
                className={`btn btn-sm ${showExtractedOnly ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setShowExtractedOnly(true)}
              >
                <FileSearch size={13} /> Extracted Text ({activePages.length} pages)
              </button>
              {canExport && (
                <button type="button" className="btn btn-secondary btn-sm" onClick={handleDownload}>
                  <Download size={13} /> Download File
                </button>
              )}
            </div>
          </div>

          {(kbExtraction?.status === 'Failed' || kbExtractionErr || doc.errorMessage) && (
            <div style={{ padding: 12, borderRadius: 8, background: 'var(--gel-red-light)', border: '1px solid #F3B3B4', color: 'var(--gel-red-dark)', fontSize: 13, marginBottom: 14 }}>
              <strong>Extraction Error:</strong> {kbExtraction?.errorMessage ?? kbExtractionErr ?? doc.errorMessage}
            </div>
          )}

          {documentPreviewFocus?.targetType === 'kb_doc' && documentPreviewFocus.docId === doc.id && (
            <div
              style={{
                padding: '10px 14px',
                borderRadius: 8,
                background: '#FEF9C3',
                border: '1px solid #FDE047',
                borderLeft: '4px solid #F28C28',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 8,
                marginBottom: 14,
                fontSize: 12.5,
                color: '#713F12',
              }}
            >
              <div>
                <strong>Highlighted Reference from Urja Samvaad:</strong> Page {documentPreviewFocus.pageNumber}
                {documentPreviewFocus.sectionHeading ? ` · ${documentPreviewFocus.sectionHeading}` : ''}
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setDocumentPreviewFocus(null)}
              >
                Clear Highlight
              </button>
            </div>
          )}

          {/* Search within document + Page Controls */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
            <div style={{ position: 'relative', flex: '1 1 280px', maxWidth: 420 }}>
              <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
              <input
                className="input"
                style={{ paddingLeft: 32 }}
                placeholder="Search clauses, thresholds, or keywords inside this document..."
                value={docSearch}
                onChange={(e) => setDocSearch(e.target.value)}
              />
            </div>
            {!showExtractedOnly && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <button
                  className="btn btn-secondary btn-sm"
                  disabled={safePageIdx <= 0}
                  onClick={() => setPreviewPageIdx((i) => Math.max(0, i - 1))}
                >
                  <ChevronLeft size={14} /> Previous Page
                </button>
                <span style={{ fontSize: 12.5, fontWeight: 600, padding: '0 8px' }}>
                  Page {safePageIdx + 1} of {activePages.length}
                </span>
                <button
                  className="btn btn-secondary btn-sm"
                  disabled={safePageIdx >= activePages.length - 1}
                  onClick={() => setPreviewPageIdx((i) => Math.min(activePages.length - 1, i + 1))}
                >
                  Next Page <ChevronRight size={14} />
                </button>
              </div>
            )}
          </div>

          {docSearch.trim() && (
            <div style={{ marginBottom: 12, fontSize: 12.5, color: 'var(--text-secondary)' }}>
              Matched <strong>{matchingPreviewPages.length}</strong> of {activePages.length} pages for &ldquo;{docSearch.trim()}&rdquo;
              {matchingPreviewPages.length > 0 && !showExtractedOnly && (
                <span>
                  {' '}
                  — jump to:{' '}
                  {matchingPreviewPages.map((p) => (
                    <button
                      key={p.pageNumber}
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ color: 'var(--gel-blue-dark)', padding: '2px 6px' }}
                      onClick={() => setPreviewPageIdx(activePages.findIndex((sp) => sp.pageNumber === p.pageNumber))}
                    >
                      Page {p.pageNumber}
                    </button>
                  ))}
                </span>
              )}
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16 }}>
            {/* Main Viewer / Extracted Text */}
            {showExtractedOnly ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {matchingPreviewPages.length === 0 ? (
                  <div style={{ padding: 28, textAlign: 'center', border: '1px solid var(--border-color)', borderRadius: 8 }}>
                    No extracted text matched &ldquo;{docSearch}&rdquo;.
                  </div>
                ) : (
                  matchingPreviewPages.map((p) => {
                    const isFocused =
                      documentPreviewFocus?.targetType === 'kb_doc' &&
                      documentPreviewFocus.docId === doc.id &&
                      documentPreviewFocus.pageNumber === p.pageNumber;
                    return (
                      <div
                        key={p.pageNumber}
                        style={{
                          padding: 14,
                          borderRadius: 8,
                          border: isFocused ? '2px solid #F28C28' : '1px solid var(--border-color)',
                          background: isFocused ? '#FFFBEB' : '#FFFFFF',
                        }}
                      >
                        <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--gel-blue-dark)', marginBottom: 6 }}>
                          Page {p.pageNumber} · {p.heading}
                        </div>
                        <pre style={{ margin: 0, whiteSpace: 'pre-wrap', fontFamily: 'inherit', fontSize: 13, lineHeight: 1.55, color: 'var(--text-primary)' }}>
                          <HighlightedText
                            text={p.content}
                            highlightSnippet={isFocused ? documentPreviewFocus?.highlightText : undefined}
                            searchQuery={docSearch}
                            autoScroll={isFocused}
                          />
                        </pre>
                      </div>
                    );
                  })
                )}
              </div>
            ) : (
              <div
                style={{
                  border: '1px solid var(--border-strong)',
                  borderRadius: 10,
                  background: '#FFFFFF',
                  padding: 24,
                  boxShadow: 'inset 0 0 0 1px #F1F5F9',
                  minHeight: 320,
                }}
              >
                {currentPage ? (
                  <>
                    <div style={{ borderBottom: '2px solid var(--gel-blue)', paddingBottom: 10, marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                      <div>
                        <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--gel-blue-dark)', textTransform: 'uppercase' }}>
                          {doc.issuingAuthority} · {doc.ruleReference}
                        </div>
                        <h3 style={{ fontSize: 16, marginTop: 2 }}>{currentPage.heading}</h3>
                      </div>
                      <span style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 }}>
                        {doc.version} · Page {currentPage.pageNumber}
                      </span>
                    </div>
                    <pre style={{ margin: 0, whiteSpace: 'pre-wrap', fontFamily: 'inherit', fontSize: 13.5, lineHeight: 1.65, color: 'var(--text-primary)' }}>
                      <HighlightedText
                        text={currentPage.content}
                        highlightSnippet={
                          documentPreviewFocus?.targetType === 'kb_doc' &&
                          documentPreviewFocus.docId === doc.id &&
                          documentPreviewFocus.pageNumber === currentPage.pageNumber
                            ? documentPreviewFocus.highlightText
                            : undefined
                        }
                        searchQuery={docSearch}
                        autoScroll={
                          Boolean(
                            documentPreviewFocus?.targetType === 'kb_doc' &&
                              documentPreviewFocus.docId === doc.id &&
                              documentPreviewFocus.pageNumber === currentPage.pageNumber,
                          )
                        }
                      />
                    </pre>
                    {kbExtraction && kbExtraction.tables.length > 0 && (
                      <div style={{ marginTop: 18, display: 'flex', flexDirection: 'column', gap: 10 }}>
                        <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--gel-blue-dark)' }}>
                          Extracted Tables &amp; Schedules ({kbExtraction.tables.length})
                        </div>
                        {kbExtraction.tables.map((tbl) => (
                          <div key={tbl.tableIndex} style={{ border: '1px solid var(--border-color)', borderRadius: 8, overflow: 'hidden' }}>
                            <div style={{ padding: '6px 10px', background: 'var(--bg-subtle)', fontSize: 12, fontWeight: 600 }}>
                              {tbl.title} {tbl.pageNumber ? `(Page ${tbl.pageNumber})` : ''}
                            </div>
                            <div className="table-wrap">
                              <table className="data-table table-compact">
                                <thead>
                                  <tr>{tbl.headers.map((h, i) => <th key={i}>{h || `Col ${i + 1}`}</th>)}</tr>
                                </thead>
                                <tbody>
                                  {tbl.rows.map((row, rIdx) => (
                                    <tr key={rIdx}>{row.map((cell, cIdx) => <td key={cIdx}>{cell}</td>)}</tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                ) : (
                  <div style={{ color: 'var(--text-secondary)' }}>No sample pages available.</div>
                )}
              </div>
            )}

            {/* Right Metadata Panel */}
            <div style={{ padding: 14, borderRadius: 10, border: '1px solid var(--border-color)', background: 'var(--bg-subtle)', alignSelf: 'start' }}>
              <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 10 }}>Document File Metadata</div>
              <div style={{ display: 'grid', gap: 8, fontSize: 12.5 }}>
                <div>
                  <div style={{ color: 'var(--text-muted)', fontSize: 11 }}>File Name</div>
                  <div style={{ fontWeight: 600, wordBreak: 'break-word' }}>{doc.fileName}</div>
                </div>
                <div>
                  <div style={{ color: 'var(--text-muted)', fontSize: 11 }}>Format</div>
                  <div style={{ fontWeight: 600 }}>{doc.fileFormat}</div>
                </div>
                <div>
                  <div style={{ color: 'var(--text-muted)', fontSize: 11 }}>Active Version</div>
                  <div style={{ fontWeight: 600 }}>{doc.version}</div>
                </div>
                <div>
                  <div style={{ color: 'var(--text-muted)', fontSize: 11 }}>Approval Status</div>
                  <ToneBadge tone={getStatusTone(doc.approvalStatus)}>{doc.approvalStatus}</ToneBadge>
                </div>
                <div>
                  <div style={{ color: 'var(--text-muted)', fontSize: 11 }}>Keywords</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
                    {doc.keywords.map((kw) => (
                      <span
                        key={kw}
                        style={{
                          fontSize: 11,
                          padding: '2px 7px',
                          borderRadius: 999,
                          background: '#FFFFFF',
                          border: '1px solid var(--border-color)',
                        }}
                      >
                        {kw}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: APPLICABILITY & RULE MAPPING */}
      {normalizedTab === 'applicability' && (
        <div className="card" style={{ padding: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
            <div>
              <h3 style={{ fontSize: 16, display: 'flex', alignItems: 'center', gap: 8 }}>
                <SlidersHorizontal size={16} color="var(--gel-blue)" /> Applicability &amp; Rule Mapping
              </h3>
              <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 3 }}>
                A rule is applied to a tender only when its jurisdiction, entity, department, procurement method, and thresholds match — never blindly across all tenders.
              </p>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <ToneBadge tone={getStatusTone(doc.applicability.applicabilityStatus)}>
                {doc.applicability.applicabilityStatus}
              </ToneBadge>
              {canEdit && !editingApplicability && (
                <button className="btn btn-primary btn-sm" onClick={() => setEditingApplicability(true)}>
                  <Edit3 size={14} /> Edit Applicability Mapping
                </button>
              )}
            </div>
          </div>

          {editingApplicability ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="grid-2" style={{ gap: 12 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Applicability Classification</label>
                  <select className="select" value={appStatus} onChange={(e) => setAppStatus(e.target.value as ApplicabilityState)}>
                    <option value="Applicable">Applicable</option>
                    <option value="Not Applicable">Not Applicable</option>
                    <option value="Applicability Requires Review">Applicability Requires Review</option>
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Jurisdiction</label>
                  <input className="input" value={appJurisdiction} onChange={(e) => setAppJurisdiction(e.target.value)} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Issuing Authority</label>
                  <input className="input" value={appAuthority} onChange={(e) => setAppAuthority(e.target.value)} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Applicable Entity</label>
                  <input className="input" value={appEntity} onChange={(e) => setAppEntity(e.target.value)} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Applicable Department</label>
                  <select className="select" value={appDept} onChange={(e) => setAppDept(e.target.value)}>
                    <option value="All Departments">All Departments</option>
                    {accessibleDepartments.map((d) => (
                      <option key={d.id} value={d.name}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Procurement Category (comma-separated)</label>
                  <input className="input" value={appCategories} onChange={(e) => setAppCategories(e.target.value)} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Procurement Method</label>
                  <input className="input" value={appMethod} onChange={(e) => setAppMethod(e.target.value)} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Effective Date</label>
                  <input className="input" value={appEffective} onChange={(e) => setAppEffective(e.target.value)} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Minimum Value (INR Cr)</label>
                  <input className="input" type="number" step="0.1" placeholder="Optional" value={appMinVal} onChange={(e) => setAppMinVal(e.target.value)} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Maximum Value (INR Cr)</label>
                  <input className="input" type="number" step="0.1" placeholder="Optional" value={appMaxVal} onChange={(e) => setAppMaxVal(e.target.value)} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Supersedes Previous Policy Ref</label>
                  <input className="input" placeholder="Optional" value={appSupersedes} onChange={(e) => setAppSupersedes(e.target.value)} />
                </div>
              </div>

              <div style={{ padding: 12, borderRadius: 8, background: 'var(--bg-subtle)', border: '1px solid var(--border-color)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <span style={{ fontSize: 12.5, fontWeight: 700 }}>Structured Applicability Condition Rules ({appRules.length})</span>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() =>
                      setAppRules((prev) => [
                        ...prev,
                        { id: `rule-${Date.now()}`, field: 'procurementCategory', operator: 'equals', value: '', label: 'Custom Condition' },
                      ])
                    }
                  >
                    + Add Condition Rule
                  </button>
                </div>
                {appRules.length === 0 ? (
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>No explicit extra conditions configured.</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {appRules.map((rule, idx) => (
                      <div key={rule.id} style={{ display: 'grid', gridTemplateColumns: '1fr 120px 1fr auto', gap: 8 }}>
                        <select
                          className="select"
                          value={rule.field}
                          onChange={(e) =>
                            setAppRules((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, field: e.target.value as PolicyApplicabilityRule['field'] } : r)),
                            )
                          }
                        >
                          <option value="procurementCategory">Procurement Category</option>
                          <option value="procurementMethod">Procurement Method</option>
                          <option value="department">Department</option>
                          <option value="estimatedValueCr">Estimated Value (Cr)</option>
                          <option value="jurisdiction">Jurisdiction</option>
                          <option value="specialCondition">Special Condition</option>
                        </select>
                        <select
                          className="select"
                          value={rule.operator}
                          onChange={(e) =>
                            setAppRules((prev) =>
                              prev.map((r, i) => (i === idx ? { ...r, operator: e.target.value as PolicyApplicabilityRule['operator'] } : r)),
                            )
                          }
                        >
                          <option value="equals">equals</option>
                          <option value="in">in list</option>
                          <option value="gte">&gt;=</option>
                          <option value="lte">&lt;=</option>
                          <option value="contains">contains</option>
                        </select>
                        <input
                          className="input"
                          placeholder="Value (e.g. Civil Works or 5.0)"
                          value={rule.value}
                          onChange={(e) =>
                            setAppRules((prev) =>
                              prev.map((r, i) =>
                                i === idx ? { ...r, value: e.target.value, label: `${r.field} ${r.operator} ${e.target.value}` } : r,
                              ),
                            )
                          }
                        />
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => setAppRules((prev) => prev.filter((_, i) => i !== idx))}
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Applicable Conditions</label>
                <textarea className="textarea" rows={2} value={appConditions} onChange={(e) => setAppConditions(e.target.value)} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Exemptions or Exclusions</label>
                <textarea className="textarea" rows={2} value={appExemptions} onChange={(e) => setAppExemptions(e.target.value)} />
              </div>

              <div className="grid-2" style={{ gap: 12 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Related Rules (comma-separated)</label>
                  <input className="input" value={appRelated} onChange={(e) => setAppRelated(e.target.value)} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Superseded Rules (comma-separated)</label>
                  <input className="input" value={appSuperseded} onChange={(e) => setAppSuperseded(e.target.value)} />
                </div>
              </div>

              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button className="btn btn-secondary" onClick={() => setEditingApplicability(false)}>
                  Cancel
                </button>
                <button className="btn btn-primary" onClick={handleSaveApplicability}>
                  Save Applicability Mapping
                </button>
              </div>
            </div>
          ) : (
            <div className="grid-2" style={{ gap: 14 }}>
              {[
                { label: 'Jurisdiction', value: doc.jurisdiction },
                { label: 'Issuing Authority', value: doc.issuingAuthority },
                { label: 'Applicable Entity', value: doc.applicability.applicableEntity },
                { label: 'Applicable Department', value: doc.department },
                { label: 'Procurement Category', value: doc.procurementCategories.join(', ') },
                { label: 'Procurement Method', value: doc.applicability.procurementMethod },
                { label: 'Effective Date', value: doc.effectiveDate },
                { label: 'Value Threshold (INR Cr)', value: `${doc.minValueCr != null ? `Min ${doc.minValueCr} Cr` : 'No Min'} / ${doc.maxValueCr != null ? `Max ${doc.maxValueCr} Cr` : 'No Cap'}` },
                { label: 'Supersedes Policy Ref', value: doc.supersedesPolicyRef || doc.applicability.supersedesPolicyRef || 'None' },
                { label: 'Applicability Status', value: doc.applicability.applicabilityStatus },
                {
                  label: 'Configured Condition Rules',
                  value:
                    (doc.applicability.applicabilityRules ?? []).length > 0
                      ? (doc.applicability.applicabilityRules ?? []).map((r) => r.label).join(' • ')
                      : 'Evaluated via category, department, method & effective dates',
                  full: true,
                },
                { label: 'Applicable Conditions', value: doc.applicability.applicableConditions, full: true },
                { label: 'Exemptions or Exclusions', value: doc.applicability.exemptionsOrExclusions, full: true },
                {
                  label: 'Related Rules',
                  value: doc.applicability.relatedRules.length > 0 ? doc.applicability.relatedRules.join(', ') : 'None linked',
                },
                {
                  label: 'Superseded Rules',
                  value: doc.applicability.supersededRules.length > 0 ? doc.applicability.supersededRules.join(', ') : 'None',
                },
              ].map((item) => (
                <div
                  key={item.label}
                  style={{
                    gridColumn: item.full ? '1 / -1' : undefined,
                    padding: '11px 14px',
                    borderRadius: 8,
                    background: 'var(--bg-subtle)',
                    border: '1px solid var(--border-color)',
                  }}
                >
                  <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 4 }}>
                    {item.label}
                  </div>
                  <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-primary)', lineHeight: 1.45 }}>{item.value}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: VERSIONS */}
      {normalizedTab === 'versions' && (
        <div className="card" style={{ padding: 18 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
            <div>
              <h3 style={{ fontSize: 16, display: 'flex', alignItems: 'center', gap: 8 }}>
                <GitBranch size={16} color="var(--gel-blue)" /> Document Version History
              </h3>
              <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 3 }}>
                New versions never overwrite previous editions.{' '}
                {activeApprovedVersion ? (
                  <span>
                    Current Approved Authoritative Version: <strong>{activeApprovedVersion.version}</strong> (Effective {activeApprovedVersion.effectiveDate}).
                  </span>
                ) : (
                  <span>No version of this document is currently approved for active compliance retrieval.</span>
                )}
              </p>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              {doc.versions.length >= 2 && (
                <button className="btn btn-secondary btn-sm" onClick={() => setCompareOpen(true)}>
                  <GitCompare size={14} /> Compare Versions
                </button>
              )}
              {canCreate && (
                <button className="btn btn-primary btn-sm" onClick={() => setVersionModalOpen(true)}>
                  <Upload size={14} /> Upload New Version
                </button>
              )}
            </div>
          </div>

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Version</th>
                  <th>Uploaded Date</th>
                  <th>Uploaded By</th>
                  <th>Change Summary</th>
                  <th>Approval Status</th>
                  <th>Effective Date</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {doc.versions.map((ver, idx) => {
                  const isCurrentApproved = activeApprovedVersion?.version === ver.version;
                  return (
                    <tr key={`${ver.version}-${idx}`}>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <strong>{ver.version}</strong>
                          {isCurrentApproved && <ToneBadge tone="green">Current Approved</ToneBadge>}
                          {ver.version === doc.version && !isCurrentApproved && <ToneBadge tone="blue">Latest Upload</ToneBadge>}
                        </div>
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>{ver.date}</td>
                      <td>{ver.uploadedBy}</td>
                      <td style={{ maxWidth: 340 }}>{ver.notes}</td>
                      <td>
                        <ToneBadge tone={getStatusTone(ver.approvalStatus)}>{ver.approvalStatus}</ToneBadge>
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>{ver.effectiveDate}</td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'inline-flex', gap: 6 }}>
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={() => setInspectedVersion(ver)}
                          >
                            <Eye size={13} /> View Version
                          </button>
                          {doc.versions.length >= 2 && (
                            <button
                              className="btn btn-ghost btn-sm"
                              onClick={() => {
                                setCompareLeftVer(ver.version);
                                setCompareRightVer(doc.versions[0].version === ver.version ? doc.versions[1].version : doc.versions[0].version);
                                setCompareOpen(true);
                              }}
                            >
                              <GitCompare size={13} /> Compare
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 5: APPROVAL HISTORY */}
      {normalizedTab === 'approval' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {(canApprove || canSubmitForApproval) && doc.approvalStatus !== 'Retired' && (
            <div className="card" style={{ padding: 18 }}>
              <h3 style={{ fontSize: 15, marginBottom: 8 }}>Approval Action Bar</h3>
              {canSubmitForApproval && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                  <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
                    This document version (<strong>{doc.version}</strong>) is currently <strong>{doc.approvalStatus}</strong>. Submit it to trigger Reviewer sign-off.
                  </div>
                  <button className="btn btn-primary btn-sm" onClick={() => submitKnowledgeForApproval(doc.id)}>
                    <Send size={14} /> Submit for Approval
                  </button>
                </div>
              )}
              {canApprove && (
                <div style={{ marginTop: canSubmitForApproval ? 12 : 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <textarea
                    className="textarea"
                    rows={2}
                    placeholder="Enter reviewer remarks, approval confirmation, or clarification request..."
                    value={inlineComment}
                    onChange={(e) => setInlineComment(e.target.value)}
                  />
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button
                      className="btn btn-success btn-sm"
                      onClick={() => {
                        if (reviewKnowledgeDoc(doc.id, 'Approved', inlineComment || 'Verified and approved as active authoritative compliance rule.')) {
                          setInlineComment('');
                        }
                      }}
                    >
                      <CheckCircle2 size={14} /> Approve Document
                    </button>
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        if (!inlineComment.trim()) {
                          notify('Please enter clarification details before sending.', 'warning');
                          return;
                        }
                        if (reviewKnowledgeDoc(doc.id, 'Clarification Requested', inlineComment)) {
                          setInlineComment('');
                        }
                      }}
                    >
                      <MessageSquareWarning size={14} /> Request Clarification
                    </button>
                    <button
                      className="btn btn-danger btn-sm"
                      onClick={() => {
                        if (!inlineComment.trim()) {
                          notify('Please state a rejection reason.', 'warning');
                          return;
                        }
                        if (reviewKnowledgeDoc(doc.id, 'Rejected', inlineComment)) {
                          setInlineComment('');
                        }
                      }}
                    >
                      <XCircle size={14} /> Reject
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="card" style={{ padding: 18 }}>
            <h3 style={{ fontSize: 16, display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
              <History size={16} color="var(--gel-blue)" /> Approval &amp; Review History
            </h3>
            {doc.approvalHistory.length === 0 ? (
              <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-secondary)', fontSize: 13 }}>
                <Clock size={26} style={{ margin: '0 auto 8px', opacity: 0.6 }} />
                No formal approval submissions yet for {doc.ruleReference}.
              </div>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Submitted By</th>
                      <th>Reviewer</th>
                      <th>Submission Date</th>
                      <th>Review Date</th>
                      <th>Decision</th>
                      <th>Comments</th>
                      <th>Approval Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {doc.approvalHistory.map((h) => (
                      <tr key={h.id}>
                        <td style={{ fontWeight: 600 }}>{h.submittedBy}</td>
                        <td>{h.reviewer}</td>
                        <td style={{ whiteSpace: 'nowrap' }}>{h.submissionDate}</td>
                        <td style={{ whiteSpace: 'nowrap' }}>{h.reviewDate}</td>
                        <td style={{ fontWeight: 600 }}>{h.decision}</td>
                        <td style={{ maxWidth: 320 }}>{h.comments}</td>
                        <td>
                          <ToneBadge tone={getStatusTone(h.status)}>{h.status}</ToneBadge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Workspace Modals */}
      <EditKnowledgeMetadataModal doc={editModalOpen ? doc : null} onClose={() => setEditModalOpen(false)} />
      <UploadKnowledgeVersionModal doc={versionModalOpen ? doc : null} onClose={() => setVersionModalOpen(false)} />
      <ReviewDecisionModal
        doc={reviewModalDecision ? doc : null}
        initialDecision={reviewModalDecision ?? 'Approved'}
        onClose={() => setReviewModalDecision(null)}
      />
      <RetireConfirmModal doc={retireModalOpen ? doc : null} onClose={() => setRetireModalOpen(false)} />

      {/* View Older Version Snapshot Modal */}
      <Modal
        open={Boolean(inspectedVersion)}
        onClose={() => setInspectedVersion(null)}
        title={inspectedVersion ? `${doc.ruleReference} — Version ${inspectedVersion.version}` : ''}
        subtitle={inspectedVersion ? `Uploaded ${inspectedVersion.date} by ${inspectedVersion.uploadedBy}` : ''}
        footer={
          <button className="btn btn-primary" onClick={() => setInspectedVersion(null)}>
            Close Snapshot
          </button>
        }
      >
        {inspectedVersion && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <ToneBadge tone={getStatusTone(inspectedVersion.approvalStatus)}>{inspectedVersion.approvalStatus}</ToneBadge>
              <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                Effective Date: <strong>{inspectedVersion.effectiveDate}</strong>
              </span>
            </div>
            <div style={{ padding: 12, borderRadius: 8, background: 'var(--bg-subtle)', border: '1px solid var(--border-color)' }}>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 4 }}>CHANGE SUMMARY</div>
              <div style={{ fontSize: 13 }}>{inspectedVersion.notes}</div>
            </div>
            <div style={{ padding: 12, borderRadius: 8, background: '#FFFFFF', border: '1px solid var(--border-color)' }}>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 4 }}>EXTRACTED CONTENT SNAPSHOT</div>
              <div style={{ fontSize: 13, lineHeight: 1.55 }}>
                {inspectedVersion.sampleContent ?? doc.samplePages[0]?.content ?? doc.summary}
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Compare Versions Side-by-Side Modal */}
      <Modal
        open={compareOpen}
        onClose={() => setCompareOpen(false)}
        title={`Compare Versions — ${doc.ruleReference}`}
        subtitle={doc.name}
        size="lg"
        footer={
          <button className="btn btn-primary" onClick={() => setCompareOpen(false)}>
            Close Comparison
          </button>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="grid-2" style={{ gap: 12 }}>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Baseline Version</label>
              <select className="select" value={compareLeftVer} onChange={(e) => setCompareLeftVer(e.target.value)}>
                {doc.versions.map((v) => (
                  <option key={`l-${v.version}`} value={v.version}>
                    {v.version} ({v.approvalStatus} · {v.date})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Comparison Version</label>
              <select className="select" value={compareRightVer} onChange={(e) => setCompareRightVer(e.target.value)}>
                {doc.versions.map((v) => (
                  <option key={`r-${v.version}`} value={v.version}>
                    {v.version} ({v.approvalStatus} · {v.date})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid-2" style={{ gap: 14 }}>
            {[leftVerObj, rightVerObj].map((ver, i) => (
              <div
                key={`${ver?.version}-${i}`}
                style={{
                  padding: 14,
                  borderRadius: 10,
                  border: '1px solid var(--border-color)',
                  background: i === 1 ? 'var(--gel-blue-light)' : 'var(--bg-subtle)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <strong>{ver?.version}</strong>
                  {ver && <ToneBadge tone={getStatusTone(ver.approvalStatus)}>{ver.approvalStatus}</ToneBadge>}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 8 }}>
                  Uploaded {ver?.date} by <strong>{ver?.uploadedBy}</strong> · Effective {ver?.effectiveDate}
                </div>
                <div style={{ background: '#FFFFFF', padding: 10, borderRadius: 6, fontSize: 12.5, marginBottom: 8 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 3 }}>CHANGE SUMMARY</div>
                  {ver?.notes}
                </div>
                <div style={{ background: '#FFFFFF', padding: 10, borderRadius: 6, fontSize: 12.5 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 3 }}>CLAUSE EXTRACT</div>
                  {ver?.sampleContent ?? doc.summary}
                </div>
              </div>
            ))}
          </div>
        </div>
      </Modal>
    </div>
  );
};
