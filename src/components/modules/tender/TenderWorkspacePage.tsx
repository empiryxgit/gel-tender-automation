import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ClipboardCheck,
  Columns,
  Download,
  Edit3,
  Eye,
  FileBarChart2,
  FileSearch,
  FileSpreadsheet,
  FileText,
  HelpCircle,
  History,
  LayoutList,
  Loader2,
  Lock,
  Play,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
  Users,
  XCircle,
} from 'lucide-react';
import { useAppState } from '../../../context/AppStateContext';
import { downloadBackendDocument, fetchTenderDocExtractionApi } from '../../../services/apiClient';
import { triggerMockFileDownload } from '../../../services/simulationEngine';
import {
  BidderSubmission,
  ComplianceFinding,
  DocumentExtractionResult,
  DocumentFormat,
  ReviewerDecision,
  TenderDocument,
} from '../../../types';
import { Modal, ProgressBar, ToneBadge, getSeverityTone, getStatusTone } from '../../ui/Badges';
import { HighlightedText } from '../../ui/HighlightedText';
import { TenderPolicyApplicabilityTab } from './TenderPolicyApplicabilityTab';

type WorkspaceTab = 'overview' | 'documents' | 'policy-applicability' | 'analysis' | 'bidders' | 'reviews' | 'activity';

const CHECK_CARDS: { title: string; categories: string[] }[] = [
  { title: 'Formatting & Structure', categories: ['Formatting & Structure'] },
  { title: 'Completeness & Missing Sections', categories: ['Document Completeness', 'Missing Sections'] },
  { title: 'Clause & Date/Amount Consistency', categories: ['Clause Consistency', 'Contradictory Dates & Amounts'] },
  { title: 'Specifications & Brand Neutrality', categories: ['Ambiguous Specifications', 'Technical Specifications', 'Restrictive / Brand-Specific Specs'] },
  { title: 'Eligibility & Evaluation Method', categories: ['Eligibility Criteria', 'Evaluation Methodology'] },
  { title: 'Procurement Rules & Policies', categories: ['Procurement Rule Compliance'] },
];

export const TenderWorkspacePage: React.FC<{ tenderId: string; initialTab?: string }> = ({
  tenderId,
  initialTab,
}) => {
  const {
    scopedTenders,
    scopedFindings,
    scopedBidders,
    scopedTasks,
    accessibleDepartments,
    effectiveUser,
    backendOnline,
    analyzingTenderId,
    documentPreviewFocus,
    setDocumentPreviewFocus,
    canViewMenu,
    canDo,
    navigateToRoute,
    updateTenderMetadata,
    uploadTenderDocument,
    uploadTenderDocumentsBatch,
    deleteTenderDocument,
    runSimulatedAnalysis,
    updateFindingReview,
    uploadSimulatedBidder,
    updateBidderCriterionDecision,
    recordExportAudit,
    notify,
  } = useAppState();

  const tender = scopedTenders.find((t) => t.id === tenderId) ?? scopedTenders[0];
  const validTabs: WorkspaceTab[] = ['overview', 'documents', 'policy-applicability', 'analysis', 'bidders', 'reviews', 'activity'];
  const activeTab: WorkspaceTab = validTabs.includes(initialTab as WorkspaceTab)
    ? (initialTab as WorkspaceTab)
    : 'overview';

  // Modals & local UI states
  const [editMetaOpen, setEditMetaOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<TenderDocument | null>(null);
  const [versionDoc, setVersionDoc] = useState<TenderDocument | null>(null);
  const [confirmRemoveDoc, setConfirmRemoveDoc] = useState<TenderDocument | null>(null);
  const [selectedFinding, setSelectedFinding] = useState<ComplianceFinding | null>(null);

  const [bidderUploadOpen, setBidderUploadOpen] = useState(false);
  const [viewBidder, setViewBidder] = useState<BidderSubmission | null>(null);
  const [compareOpen, setCompareOpen] = useState(false);
  const [runningEvalId, setRunningEvalId] = useState<string | null>(null);

  // Filters in Compliance Analysis tab
  const [severityFilter, setSeverityFilter] = useState('ALL');
  const [findingStatusFilter, setFindingStatusFilter] = useState('ALL');

  // Review remarks per finding
  const [reviewRemarks, setReviewRemarks] = useState('');

  // Edit metadata form
  const [editCategory, setEditCategory] = useState('');
  const [editOfficer, setEditOfficer] = useState('');
  const [editDeadline, setEditDeadline] = useState('');
  const [editDocStatus, setEditDocStatus] = useState('');

  // Upload document form
  const [uploadFileName, setUploadFileName] = useState('GEL_Corrigendum_Addendum_Specs.pdf');
  const [uploadFormat, setUploadFormat] = useState<DocumentFormat>('PDF');
  const [uploadSize, setUploadSize] = useState('1.6 MB');
  const [uploadNotes, setUploadNotes] = useState('Updated technical annexure and commercial compliance schedule');
  const [uploadFileObj, setUploadFileObj] = useState<File | null>(null);
  const [uploadFiles, setUploadFiles] = useState<File[]>([]);
  const [uploadingBatch, setUploadingBatch] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{ done: number; total: number } | null>(null);
  const [uploadTargetDocId, setUploadTargetDocId] = useState<string | undefined>(undefined);

  // Real backend extracted contents for View Document modal
  const [previewExtraction, setPreviewExtraction] = useState<DocumentExtractionResult | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  useEffect(() => {
    if (!previewDoc || !tender || !backendOnline) {
      setPreviewExtraction(null);
      setPreviewError(null);
      return;
    }
    let cancelled = false;
    setPreviewLoading(true);
    setPreviewError(null);
    fetchTenderDocExtractionApi(effectiveUser.id, tender.id, previewDoc.id, previewDoc.currentVersion)
      .then((res) => {
        if (!cancelled) setPreviewExtraction(res);
      })
      .catch((err) => {
        if (!cancelled) setPreviewError(err instanceof Error ? err.message : 'Failed to fetch extraction');
      })
      .finally(() => {
        if (!cancelled) setPreviewLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [previewDoc, tender?.id, effectiveUser.id, backendOnline, previewDoc?.processingStatus, previewDoc?.currentVersion]);

  useEffect(() => {
    if (
      tender &&
      documentPreviewFocus?.targetType === 'tender_doc' &&
      documentPreviewFocus.tenderId === tender.id
    ) {
      const targetDoc =
        tender.documents.find((d) => d.id === documentPreviewFocus.docId) ??
        tender.documents.find(
          (d) =>
            documentPreviewFocus.docName &&
            d.name.toLowerCase() === documentPreviewFocus.docName.toLowerCase(),
        );
      if (targetDoc && previewDoc?.id !== targetDoc.id) {
        setPreviewDoc(targetDoc);
      }
    }
  }, [tender, documentPreviewFocus, previewDoc?.id]);

  // Upload bidder form
  const [newBidderName, setNewBidderName] = useState('Apex Energy Infrastructure Ltd.');
  const [newBidderFile, setNewBidderFile] = useState('Apex_Energy_Technical_Commercial_Bid.pdf');

  const tenderFindings = useMemo(
    () => (tender ? scopedFindings.filter((f) => f.tenderId === tender.id) : []),
    [scopedFindings, tender],
  );

  const filteredFindings = useMemo(() => {
    return tenderFindings.filter((f) => {
      if (severityFilter !== 'ALL' && f.severity !== severityFilter) return false;
      if (findingStatusFilter !== 'ALL' && f.reviewerStatus !== findingStatusFilter) return false;
      return true;
    });
  }, [tenderFindings, severityFilter, findingStatusFilter]);

  const tenderBidders = useMemo(
    () => (tender ? scopedBidders.filter((b) => b.tenderId === tender.id) : []),
    [scopedBidders, tender],
  );

  const tenderTasks = useMemo(
    () => (tender ? scopedTasks.filter((t) => t.tenderId === tender.id) : []),
    [scopedTasks, tender],
  );

  if (!tender) {
    return (
      <div className="card card-body" style={{ textAlign: 'center', padding: 40 }}>
        <h2 style={{ fontSize: 18, marginBottom: 8 }}>Tender Record Unavailable</h2>
        <p style={{ color: 'var(--text-secondary)', marginBottom: 16 }}>
          This tender is either missing or outside your authorized department scope.
        </p>
        <button className="btn btn-primary btn-sm" onClick={() => navigateToRoute('/tenders/list')}>
          <ArrowLeft size={14} /> Return to Tender List
        </button>
      </div>
    );
  }

  const dept = accessibleDepartments.find((d) => d.id === tender.departmentId);
  const resolvedCount = tenderFindings.filter((f) =>
    ['Accepted', 'Rejected', 'Closed'].includes(f.reviewerStatus),
  ).length;
  const reviewPct = tenderFindings.length === 0 ? 0 : Math.round((resolvedCount / tenderFindings.length) * 100);
  const pendingReviewFindings = tenderFindings.filter((f) =>
    ['Pending Review', 'Further Review', 'Clarification Requested'].includes(f.reviewerStatus),
  );
  const completedReviewFindings = tenderFindings.filter((f) =>
    ['Accepted', 'Rejected', 'Closed'].includes(f.reviewerStatus),
  );

  const switchTab = (tab: WorkspaceTab) => {
    navigateToRoute(`/tenders/view/${tender.id}/${tab}`, { tenderId: tender.id });
  };

  const canUploadDocs = canDo('tender-list', 'create');
  const canEditMeta = canDo('tender-list', 'edit');
  const canDeleteDocs = canDo('tender-list', 'delete');
  const canRunAnalysis = canDo('analysis-overview', 'create');
  const canUploadBidder = canDo('bidder-submissions', 'create') || canDo('bidder-list', 'create');
  const canCompareBidders = canViewMenu('bidder-comparison');
  const canApproveReviews = canDo('review-pending', 'approve') || canDo('analysis-findings', 'approve');
  const canEditReviews = canDo('review-pending', 'edit') || canDo('analysis-findings', 'edit');
  const canViewReport = canViewMenu('report-compliance');

  const formatBytesLabel = (bytes: number): string => {
    const kb = bytes / 1024;
    return kb >= 1024 ? `${(kb / 1024).toFixed(2)} MB` : `${Math.max(1, Math.round(kb))} KB`;
  };

  const detectFormatFromName = (name: string): DocumentFormat => {
    const ext = name.split('.').pop()?.toUpperCase();
    if (ext === 'DOCX' || ext === 'DOC') return 'DOCX';
    if (ext === 'XLSX' || ext === 'XLS') return 'XLSX';
    return 'PDF';
  };

  const handleSimulatedFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? []);
    if (picked.length === 0) return;

    if (uploadTargetDocId) {
      const file = picked[0];
      setUploadFileObj(file);
      setUploadFileName(file.name);
      setUploadFormat(detectFormatFromName(file.name));
      setUploadSize(formatBytesLabel(file.size));
    } else {
      setUploadFiles((prev) => {
        const seen = new Set(prev.map((f) => `${f.name}-${f.size}`));
        const next = [...prev];
        for (const f of picked) {
          if (!seen.has(`${f.name}-${f.size}`)) {
            next.push(f);
            seen.add(`${f.name}-${f.size}`);
          }
        }
        return next;
      });
      const first = picked[0];
      setUploadFileObj(first);
      setUploadFileName(first.name);
      setUploadFormat(detectFormatFromName(first.name));
      setUploadSize(formatBytesLabel(first.size));
    }
    e.target.value = '';
  };

  const openNewUploadModal = (targetDoc?: TenderDocument) => {
    setUploadFileObj(null);
    setUploadFiles([]);
    setUploadProgress(null);
    setUploadingBatch(false);
    if (targetDoc) {
      setUploadTargetDocId(targetDoc.id);
      setUploadFileName(targetDoc.name);
      setUploadFormat(targetDoc.format);
      setUploadNotes(`Revised upload for ${targetDoc.name} (new version)`);
    } else {
      setUploadTargetDocId(undefined);
      setUploadFileName('GEL_Corrigendum_Addendum_Specs.pdf');
      setUploadFormat('PDF');
      setUploadNotes('Initial tender package / technical annexure and commercial compliance schedule');
    }
    setUploadOpen(true);
  };

  const handleRunBidderEvaluation = (bidder: BidderSubmission) => {
    setRunningEvalId(bidder.id);
    setTimeout(() => {
      setRunningEvalId(null);
      notify(`Refreshed simulated evaluation for ${bidder.bidderName} (${bidder.overallCompliancePct}% readiness)`, 'success');
    }, 650);
  };

  const allCriterionNames = Array.from(
    new Set(tenderBidders.flatMap((b) => b.criteria.map((c) => c.criterionName))),
  );

  // 4-step workflow progress state
  const step1Done = tender.documents.length > 0;
  const step2Done = ['Completed', 'Review In Progress', 'Approved'].includes(tender.analysisStatus);
  const step3Done = tenderBidders.length > 0;
  const step4Done = tender.analysisStatus === 'Approved' || (tenderFindings.length > 0 && pendingReviewFindings.length === 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Top Return & Breadcrumb Bar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => navigateToRoute('/tenders/list')}
          >
            <ArrowLeft size={14} /> Back to Tender List
          </button>
          <span style={{ color: 'var(--text-muted)' }}>|</span>
          <span style={{ color: 'var(--text-secondary)', cursor: 'pointer' }} onClick={() => navigateToRoute('/dashboard/management')}>
            Home
          </span>
          <span style={{ color: 'var(--text-muted)' }}>&gt;</span>
          <span style={{ color: 'var(--text-secondary)', cursor: 'pointer' }} onClick={() => navigateToRoute('/tenders/list')}>
            Tender Management
          </span>
          <span style={{ color: 'var(--text-muted)' }}>&gt;</span>
          <span style={{ color: 'var(--text-secondary)', cursor: 'pointer' }} onClick={() => navigateToRoute('/tenders/list')}>
            Tender List
          </span>
          <span style={{ color: 'var(--text-muted)' }}>&gt;</span>
          <span className="mono" style={{ fontWeight: 700, color: 'var(--gel-blue-dark)' }}>{tender.referenceNo}</span>
        </div>
      </div>

      {/* Dedicated Tender Header Card */}
      <div className="card">
        <div className="card-body" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 16 }}>
          <div style={{ flex: '1 1 540px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
              <span className="mono" style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--gel-blue-dark)', background: 'var(--gel-blue-light)', padding: '3px 9px', borderRadius: 6 }}>
                {tender.referenceNo}
              </span>
              <ToneBadge tone="neutral">{dept?.name ?? tender.departmentId}</ToneBadge>
              <ToneBadge tone={getStatusTone(tender.documentStatus)}>Doc: {tender.documentStatus}</ToneBadge>
              <ToneBadge tone={getStatusTone(tender.analysisStatus)}>Analysis: {tender.analysisStatus}</ToneBadge>
            </div>

            <h1 style={{ fontSize: 20, fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1.3 }}>
              {tender.title}
            </h1>

            <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', marginTop: 10, fontSize: 13, color: 'var(--text-secondary)' }}>
              <span>Category: <strong style={{ color: 'var(--text-primary)' }}>{tender.category}</strong></span>
              <span>Deadline: <strong style={{ color: 'var(--text-primary)' }}>{tender.submissionDeadline}</strong></span>
              <span>Assigned Officer: <strong style={{ color: 'var(--text-primary)' }}>{tender.assignedOfficer}</strong></span>
              <span>Est. Value: <strong style={{ color: 'var(--text-primary)' }}>INR {tender.estimatedValueCr} Cr</strong></span>
            </div>
          </div>

          {/* Clearly Labeled Permitted Actions */}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {canEditMeta && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setEditCategory(tender.category);
                  setEditOfficer(tender.assignedOfficer);
                  setEditDeadline(tender.submissionDeadline);
                  setEditDocStatus(tender.documentStatus);
                  setEditMetaOpen(true);
                }}
              >
                <Edit3 size={14} /> Edit Metadata
              </button>
            )}
            {canUploadDocs && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => openNewUploadModal()}>
                <Upload size={14} /> Upload Documents
              </button>
            )}
            {canRunAnalysis && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={analyzingTenderId === tender.id}
                onClick={() => {
                  runSimulatedAnalysis(tender.id);
                  switchTab('analysis');
                }}
              >
                {analyzingTenderId === tender.id ? <Loader2 size={14} className="spin" /> : <Play size={14} />}
                {analyzingTenderId === tender.id ? 'Running Analysis...' : 'Run Compliance Analysis'}
              </button>
            )}
            {canViewReport && (
              <button
                type="button"
                className="btn btn-success btn-sm"
                onClick={() => navigateToRoute('/reports/compliance', { tenderId: tender.id })}
              >
                <FileBarChart2 size={14} /> View Report
              </button>
            )}
          </div>
        </div>

        {/* 7 Workspace Tabs */}
        <div className="tabs" style={{ padding: '0 20px', borderTop: '1px solid var(--border-color)', background: 'var(--bg-hover)' }}>
          <button type="button" className={`tab-btn ${activeTab === 'overview' ? 'active' : ''}`} onClick={() => switchTab('overview')}>
            <LayoutList size={15} /> Overview
          </button>
          <button type="button" className={`tab-btn ${activeTab === 'documents' ? 'active' : ''}`} onClick={() => switchTab('documents')}>
            <FileText size={15} /> Documents ({tender.documents.length})
          </button>
          <button type="button" className={`tab-btn ${activeTab === 'policy-applicability' ? 'active' : ''}`} onClick={() => switchTab('policy-applicability')}>
            <ShieldCheck size={15} /> Policy Applicability ({(tender.policyMappings ?? []).filter((m) => m.applicabilityStatus === 'Applicable').length} Applicable)
          </button>
          <button type="button" className={`tab-btn ${activeTab === 'analysis' ? 'active' : ''}`} onClick={() => switchTab('analysis')}>
            <FileSearch size={15} /> Compliance Analysis ({tenderFindings.length})
          </button>
          <button type="button" className={`tab-btn ${activeTab === 'bidders' ? 'active' : ''}`} onClick={() => switchTab('bidders')}>
            <Users size={15} /> Bidder Evaluation ({tenderBidders.length})
          </button>
          <button type="button" className={`tab-btn ${activeTab === 'reviews' ? 'active' : ''}`} onClick={() => switchTab('reviews')}>
            <ClipboardCheck size={15} /> Reviews ({pendingReviewFindings.length} open)
          </button>
          <button type="button" className={`tab-btn ${activeTab === 'activity' ? 'active' : ''}`} onClick={() => switchTab('activity')}>
            <Activity size={15} /> Activity History ({tender.activityHistory.length})
          </button>
        </div>
      </div>

      {/* TAB 1: OVERVIEW */}
      {activeTab === 'overview' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {/* Workflow Progress Indicator */}
          <div className="card card-body">
            <h2 style={{ fontSize: 15, marginBottom: 12 }}>Compliance Workflow Progress</h2>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: 12 }}>
              {[
                { label: '1. Document Intake', done: step1Done, detail: `${tender.documents.length} file(s) uploaded`, tab: 'documents' as WorkspaceTab },
                {
                  label: '2. Policy Mapping',
                  done: (tender.policyMappings ?? []).some((m) => m.applicabilityStatus === 'Applicable') && !(tender.policyConflicts ?? []).some((c) => c.status === 'Requires Review'),
                  detail: `${(tender.policyMappings ?? []).filter((m) => m.applicabilityStatus === 'Applicable').length} Applicable · ${(tender.policyConflicts ?? []).filter((c) => c.status === 'Requires Review').length} open conflicts`,
                  tab: 'policy-applicability' as WorkspaceTab,
                },
                { label: '3. Compliance Analysis', done: step2Done, detail: tender.analysisStatus, tab: 'analysis' as WorkspaceTab },
                { label: '4. Bidder Evaluation', done: step3Done, detail: `${tenderBidders.length} bidder package(s)`, tab: 'bidders' as WorkspaceTab },
                { label: '5. Human Review Sign-Off', done: step4Done, detail: `${resolvedCount}/${tenderFindings.length} findings closed`, tab: 'reviews' as WorkspaceTab },
              ].map((step) => (
                <button
                  key={step.label}
                  type="button"
                  onClick={() => switchTab(step.tab)}
                  style={{
                    textAlign: 'left',
                    padding: '12px 14px',
                    borderRadius: 10,
                    border: step.done ? '1.5px solid var(--gel-green)' : '1px solid var(--border-color)',
                    background: step.done ? 'var(--gel-green-light)' : 'var(--bg-hover)',
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                    <span style={{ fontSize: 13, fontWeight: 700, color: step.done ? 'var(--gel-green-dark)' : 'var(--text-primary)' }}>
                      {step.label}
                    </span>
                    <CheckCircle2 size={16} color={step.done ? 'var(--gel-green)' : '#C0CCD5'} />
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{step.detail}</div>
                </button>
              ))}
            </div>
          </div>

          <div className="grid-2">
            {/* Tender Info & Status Breakdown */}
            <div className="card card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <h2 style={{ fontSize: 15.5 }}>Tender &amp; Status Summary</h2>
              <div style={{ display: 'grid', gap: 8, fontSize: 13.5, background: 'var(--bg-hover)', padding: 14, borderRadius: 8, border: '1px solid var(--border-color)' }}>
                <div><strong>Department:</strong> {dept?.name} ({dept?.code})</div>
                <div><strong>Assigned Officer:</strong> {tender.assignedOfficer}</div>
                <div><strong>Document Processing Status:</strong> <ToneBadge tone={getStatusTone(tender.documentStatus)}>{tender.documentStatus} ({tender.documents.length} files indexed)</ToneBadge></div>
                <div><strong>Compliance Analysis Status:</strong> <ToneBadge tone={getStatusTone(tender.analysisStatus)}>{tender.analysisStatus}</ToneBadge></div>
                <div><strong>Bidder Evaluation Status:</strong> {tenderBidders.length > 0 ? `${tenderBidders.length} submission(s) evaluated` : 'Awaiting bidder uploads'}</div>
              </div>
              <div>
                <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
                  Human Review Progress ({resolvedCount} of {tenderFindings.length} findings resolved)
                </div>
                <ProgressBar value={reviewPct} />
              </div>
            </div>

            {/* Key Findings Summary */}
            <div className="card card-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h2 style={{ fontSize: 15.5 }}>Key Findings Summary</h2>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => switchTab('analysis')}>
                  Open All Findings
                </button>
              </div>
              {tenderFindings.slice(0, 4).map((f) => (
                <div
                  key={f.id}
                  onClick={() => {
                    setSelectedFinding(f);
                    switchTab('analysis');
                  }}
                  style={{
                    padding: '10px 12px',
                    borderRadius: 8,
                    border: '1px solid var(--border-color)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 10,
                    cursor: 'pointer',
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 600 }}>
                      <span className="mono">{f.id}</span> · {f.category}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {f.description}
                    </div>
                  </div>
                  <ToneBadge tone={getSeverityTone(f.severity)}>{f.severity}</ToneBadge>
                </div>
              ))}
              {tenderFindings.length === 0 && (
                <div style={{ padding: 18, textAlign: 'center', color: 'var(--text-secondary)', fontSize: 13 }}>
                  No findings generated yet. Run Compliance Analysis to scan uploaded documents.
                </div>
              )}
            </div>
          </div>

          {/* Recent Activity */}
          <div className="card card-body">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h2 style={{ fontSize: 15.5 }}>Recent Activity</h2>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => switchTab('activity')}>
                Full Timeline
              </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {tender.activityHistory.slice(0, 4).map((act) => (
                <div key={act.id} style={{ paddingLeft: 12, borderLeft: '3px solid var(--gel-blue)', fontSize: 13 }}>
                  <strong>{act.action}</strong> · <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>{act.timestamp}</span>
                  <div style={{ color: 'var(--text-secondary)', fontSize: 12.5 }}>{act.actor} — {act.detail}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: DOCUMENTS */}
      {activeTab === 'documents' && (
        <div className="card">
          <div className="card-header">
            <div>
              <h2 style={{ fontSize: 16 }}>Tender Documents ({tender.documents.length})</h2>
              <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                Manage uploaded files, inspect extracted text &amp; BOQ tables, and track background extraction status for {tender.referenceNo}.
              </span>
            </div>
            {canUploadDocs && (
              <button type="button" className="btn btn-primary btn-sm" onClick={() => openNewUploadModal()}>
                <Upload size={14} /> Upload Document(s)
              </button>
            )}
          </div>

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Document Name</th>
                  <th>File Format</th>
                  <th>Version</th>
                  <th>Page Count</th>
                  <th>File Size</th>
                  <th>Uploaded By</th>
                  <th>Upload Date</th>
                  <th>Processing Status</th>
                  <th>Available Actions</th>
                </tr>
              </thead>
              <tbody>
                {tender.documents.map((doc) => {
                  const pStatus = doc.processingStatus ?? 'Processed';
                  const pTone =
                    pStatus === 'Failed'
                      ? 'red'
                      : pStatus === 'Uploaded' || pStatus === 'Processing'
                        ? 'blue'
                        : 'green';
                  return (
                  <tr key={doc.id}>
                    <td style={{ fontWeight: 600 }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                        {doc.format === 'XLSX' ? (
                          <FileSpreadsheet size={16} color="var(--gel-green)" />
                        ) : (
                          <FileText size={16} color="var(--gel-blue)" />
                        )}
                        <span>{doc.name}</span>
                      </span>
                    </td>
                    <td><ToneBadge tone={doc.format === 'XLSX' ? 'green' : 'blue'}>{doc.format}</ToneBadge></td>
                    <td className="mono">{doc.currentVersion}</td>
                    <td>{doc.pages}</td>
                    <td>{doc.size}</td>
                    <td>{doc.uploadedBy}</td>
                    <td style={{ fontSize: 12, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>{doc.uploadedAt}</td>
                    <td>
                      <ToneBadge tone={pTone}>{pStatus}</ToneBadge>
                      {doc.errorMessage && (
                        <div style={{ fontSize: 11, color: 'var(--gel-red-dark)', maxWidth: 180, marginTop: 4 }}>
                          {doc.errorMessage}
                        </div>
                      )}
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setPreviewDoc(doc)}>
                          <Eye size={13} /> View Document
                        </button>
                        {canUploadDocs && (
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => openNewUploadModal(doc)}>
                            <Upload size={13} /> New Version
                          </button>
                        )}
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setVersionDoc(doc)}>
                          <History size={13} /> Versions ({doc.versions.length})
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={async () => {
                            if (backendOnline) {
                              try {
                                await downloadBackendDocument(
                                  effectiveUser.id,
                                  `/tenders/${encodeURIComponent(tender.id)}/documents/${encodeURIComponent(doc.id)}/download`,
                                  doc.name,
                                );
                                notify(`Downloaded ${doc.name}`, 'success');
                                return;
                              } catch (err) {
                                notify(`Download error: ${err instanceof Error ? err.message : 'Failed'}`, 'error');
                                return;
                              }
                            }
                            triggerMockFileDownload(
                              `${doc.name}.txt`,
                              `Gujarat Energy Limited — Document Extract\nTender: ${tender.referenceNo}\nFile: ${doc.name}\nVersion: ${doc.currentVersion}\nPages: ${doc.pages}\n`,
                            );
                            notify(`Downloaded ${doc.name}`, 'success');
                          }}
                        >
                          <Download size={13} /> Download
                        </button>
                        {canDeleteDocs && (
                          <button type="button" className="btn btn-danger btn-sm" onClick={() => setConfirmRemoveDoc(doc)}>
                            <Trash2 size={13} /> Remove
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                  );
                })}
                {tender.documents.length === 0 && (
                  <tr>
                    <td colSpan={9} style={{ textAlign: 'center', padding: 36, color: 'var(--text-secondary)' }}>
                      No documents uploaded for this tender yet.
                      {canUploadDocs && (
                        <div style={{ marginTop: 10 }}>
                          <button type="button" className="btn btn-primary btn-sm" onClick={() => openNewUploadModal()}>
                            <Upload size={14} /> Upload Tender Documents
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: POLICY APPLICABILITY */}
      {activeTab === 'policy-applicability' && (
        <TenderPolicyApplicabilityTab tender={tender} />
      )}

      {/* TAB 4: COMPLIANCE ANALYSIS */}
      {activeTab === 'analysis' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {tender.analysisNeedsRevalidation && (
            <div className="card card-body" style={{ background: 'var(--gel-orange-light)', borderColor: '#F3D1AE', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <span style={{ fontSize: 13, color: 'var(--gel-orange-dark)', fontWeight: 600 }}>
                Tender classification or policy applicability changed after the last analysis. Re-run Compliance Analysis to validate against updated Applicable policies.
              </span>
              {canRunAnalysis && (
                <button type="button" className="btn btn-primary btn-sm" onClick={() => runSimulatedAnalysis(tender.id)}>
                  Re-Run Compliance Analysis
                </button>
              )}
            </div>
          )}

          <div className="card card-body" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
            <div>
              <h2 style={{ fontSize: 16 }}>Compliance Analysis — {tender.referenceNo}</h2>
              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                Status: <strong>{tender.analysisStatus}</strong> · Evaluating against{' '}
                <strong>{(tender.policyMappings ?? []).filter((m) => m.applicabilityStatus === 'Applicable').length} Applicable policy(ies)</strong>
                {(tender.policyMappings ?? []).some((m) => m.applicabilityStatus === 'Requires Confirmation') && (
                  <span style={{ color: 'var(--gel-orange-dark)', fontWeight: 600 }}>
                    {' '}· {(tender.policyMappings ?? []).filter((m) => m.applicabilityStatus === 'Requires Confirmation').length} policy pending confirmation
                  </span>
                )}
              </div>
            </div>

            {canRunAnalysis && (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={analyzingTenderId === tender.id}
                  onClick={() => runSimulatedAnalysis(tender.id)}
                >
                  {analyzingTenderId === tender.id ? <Loader2 size={14} /> : <Play size={14} />}
                  {analyzingTenderId === tender.id ? 'Analyzing Tender Documents...' : 'Run Full Analysis'}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => navigateToRoute(`/analysis/workspace/${tender.id}/overview`)}
                >
                  <FileSearch size={14} /> Full Analysis &amp; Section Re-Scan
                </button>
              </div>
            )}
          </div>

          {analyzingTenderId === tender.id && (
            <div className="demo-banner">
              <span>Running simulated compliance verification across completeness, formatting, clause consistency, and procurement rules...</span>
            </div>
          )}

          {/* 6 Check Cards */}
          <div className="grid-3">
            {CHECK_CARDS.map((card) => {
              const matched = tenderFindings.filter((f) => card.categories.includes(f.category));
              const hasCrit = matched.some((m) => m.severity === 'Critical');
              return (
                <div key={card.title} className="card card-body" style={{ padding: 14 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 6 }}>{card.title}</div>
                  <ToneBadge tone={hasCrit ? 'red' : matched.length > 0 ? 'orange' : 'green'}>
                    {matched.length === 0 ? 'Passed (0 Issues)' : `${matched.length} Finding(s)`}
                  </ToneBadge>
                </div>
              );
            })}
          </div>

          {/* Findings Table with Severity & Status Filters */}
          <div className="card">
            <div className="card-header">
              <h3 style={{ fontSize: 15.5 }}>Compliance Findings ({filteredFindings.length})</h3>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <select className="select select-compact" value={severityFilter} onChange={(e) => setSeverityFilter(e.target.value)}>
                  <option value="ALL">All Severities</option>
                  <option value="Critical">Critical</option>
                  <option value="Major">Major</option>
                  <option value="Minor">Minor</option>
                  <option value="Suggestion">Suggestion</option>
                </select>
                <select className="select select-compact" value={findingStatusFilter} onChange={(e) => setFindingStatusFilter(e.target.value)}>
                  <option value="ALL">All Review Statuses</option>
                  <option value="Pending Review">Pending Review</option>
                  <option value="Accepted">Accepted</option>
                  <option value="Rejected">Rejected</option>
                  <option value="Clarification Requested">Clarification Requested</option>
                  <option value="Further Review">Further Review</option>
                  <option value="Closed">Closed</option>
                </select>
              </div>
            </div>

            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Finding ID</th>
                    <th>Severity</th>
                    <th>Status</th>
                    <th>Category</th>
                    <th>Document &amp; Clause</th>
                    <th>Rule Ref &amp; Confidence</th>
                    <th>Review Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredFindings.map((f) => (
                    <tr key={f.id}>
                      <td className="mono" style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{f.id}</td>
                      <td><ToneBadge tone={getSeverityTone(f.severity)}>{f.severity}</ToneBadge></td>
                      <td>
                        <ToneBadge tone={f.status === 'Pass' ? 'green' : f.status === 'Issue' ? 'red' : 'orange'}>
                          {f.status}
                        </ToneBadge>
                      </td>
                      <td>{f.category}</td>
                      <td style={{ fontSize: 12 }}>
                        <div className="mono"><strong>{f.clauseNumber}</strong> (p.{f.pageNumber})</div>
                        <div style={{ color: 'var(--text-muted)' }}>{f.documentRef}</div>
                      </td>
                      <td style={{ fontSize: 12 }}>
                        <div className="mono">{f.applicableRuleRef || 'Internal Check'}</div>
                        <div style={{ color: 'var(--text-muted)' }}>
                          {f.applicablePolicyVersion ? `${f.applicablePolicyVersion} · ` : ''}{f.confidenceScore}% confidence
                        </div>
                      </td>
                      <td><ToneBadge tone={getStatusTone(f.reviewerStatus)}>{f.reviewerStatus}</ToneBadge></td>
                      <td>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSelectedFinding(f)}>
                          <Eye size={13} /> Inspect Details
                        </button>
                      </td>
                    </tr>
                  ))}
                  {filteredFindings.length === 0 && (
                    <tr>
                      <td colSpan={8} style={{ textAlign: 'center', padding: 32, color: 'var(--text-secondary)' }}>
                        No findings match the current filters.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Analysis History */}
          <div className="card card-body">
            <h3 style={{ fontSize: 15, marginBottom: 10 }}>Analysis History</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {tender.activityHistory
                .filter((a) => a.action.toLowerCase().includes('analysis') || a.action.toLowerCase().includes('finding'))
                .map((a) => (
                  <div key={a.id} style={{ fontSize: 12.5, paddingLeft: 10, borderLeft: '3px solid var(--gel-blue)' }}>
                    <strong>{a.action}</strong> ({a.timestamp}) — {a.detail}
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: BIDDER EVALUATION */}
      {activeTab === 'bidders' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="card card-body" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
            <div>
              <h2 style={{ fontSize: 16 }}>Bidder Submissions &amp; Evaluation ({tenderBidders.length})</h2>
              <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                Advisory compliance scoring — simulated AI never automatically disqualifies any bidder.
              </span>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {canUploadBidder && (
                <button type="button" className="btn btn-primary btn-sm" onClick={() => setBidderUploadOpen(true)}>
                  <Upload size={14} /> Upload Bidder Submission
                </button>
              )}
              {canCompareBidders && tenderBidders.length > 0 && (
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setCompareOpen(true)}>
                  <Columns size={14} /> Compare Bidders
                </button>
              )}
            </div>
          </div>

          <div className="card">
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Bidder Organization</th>
                    <th>Submission Status</th>
                    <th>Document Completeness</th>
                    <th>Technical Compliance</th>
                    <th>Missing Evidence</th>
                    <th>Evaluation Progress</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {tenderBidders.map((b) => (
                    <tr key={b.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{b.bidderName}</div>
                        <div className="mono" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{b.vendorCode} · {b.fileName}</div>
                      </td>
                      <td><ToneBadge tone={getStatusTone(b.evaluationStatus)}>{b.evaluationStatus}</ToneBadge></td>
                      <td>
                        <ToneBadge tone={b.missingDocuments.length === 0 ? 'green' : 'orange'}>
                          {b.missingDocuments.length === 0 ? 'Complete' : `${b.missingDocuments.length} Missing`}
                        </ToneBadge>
                      </td>
                      <td style={{ minWidth: 140 }}><ProgressBar value={b.overallCompliancePct} /></td>
                      <td style={{ fontSize: 12, color: 'var(--text-secondary)', maxWidth: 220 }}>
                        {b.missingDocuments.join(', ') || 'None'}
                      </td>
                      <td style={{ fontSize: 12.5 }}>
                        {b.criteria.filter((c) => c.reviewerDecision !== 'Pending').length} / {b.criteria.length} reviewed
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          <button type="button" className="btn btn-primary btn-sm" onClick={() => setViewBidder(b)}>
                            <Eye size={13} /> View Evaluation
                          </button>
                          {canUploadBidder && (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              disabled={runningEvalId === b.id}
                              onClick={() => handleRunBidderEvaluation(b)}
                            >
                              <RefreshCw size={13} /> {runningEvalId === b.id ? 'Running...' : 'Run Evaluation'}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {tenderBidders.length === 0 && (
                    <tr>
                      <td colSpan={7} style={{ textAlign: 'center', padding: 36, color: 'var(--text-secondary)' }}>
                        No bidder submissions uploaded for this tender yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: REVIEWS */}
      {activeTab === 'reviews' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {/* Pending Review Tasks */}
          <div className="card card-body">
            <h2 style={{ fontSize: 15.5, marginBottom: 10 }}>Assigned Review Tasks ({tenderTasks.length})</h2>
            {tenderTasks.length > 0 ? (
              <div style={{ display: 'grid', gap: 8 }}>
                {tenderTasks.map((tsk) => (
                  <div key={tsk.id} style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 13 }}>{tsk.title}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Assignee: {tsk.assignee} · Due: {tsk.dueDate}</div>
                    </div>
                    <ToneBadge tone={getStatusTone(tsk.status)}>{tsk.status}</ToneBadge>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>No open review tasks assigned for this tender.</div>
            )}
          </div>

          {/* Findings Awaiting Approval */}
          <div className="card card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <h2 style={{ fontSize: 15.5 }}>Findings Awaiting Review &amp; Approval ({pendingReviewFindings.length})</h2>
            {(canEditReviews || canApproveReviews) && pendingReviewFindings.length > 0 && (
              <input
                className="input"
                placeholder="Optional reviewer remarks for your next Accept / Reject / Clarification action..."
                value={reviewRemarks}
                onChange={(e) => setReviewRemarks(e.target.value)}
              />
            )}
            {pendingReviewFindings.map((f) => (
              <div key={f.id} style={{ padding: 14, borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-hover)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <div>
                    <span className="mono" style={{ fontWeight: 700, color: 'var(--gel-blue-dark)' }}>{f.id}</span> · <strong>{f.category}</strong> ({f.clauseNumber}, p.{f.pageNumber})
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <ToneBadge tone={getSeverityTone(f.severity)}>{f.severity}</ToneBadge>
                    <ToneBadge tone={getStatusTone(f.reviewerStatus)}>{f.reviewerStatus}</ToneBadge>
                  </div>
                </div>
                <p style={{ fontSize: 13, marginTop: 6 }}>{f.description}</p>
                {f.reviewerRemarks && (
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
                    <strong>Remarks:</strong> {f.reviewerRemarks}
                  </div>
                )}

                {(canApproveReviews || canEditReviews) && (
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
                    {canApproveReviews && (
                      <>
                        <button
                          type="button"
                          className="btn btn-success btn-sm"
                          onClick={() => {
                            updateFindingReview(f.id, { reviewerStatus: 'Accepted', reviewerRemarks: reviewRemarks.trim() || f.reviewerRemarks }, 'review-pending');
                            setReviewRemarks('');
                          }}
                        >
                          <CheckCircle2 size={13} /> Accept
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => {
                            updateFindingReview(f.id, { reviewerStatus: 'Rejected', reviewerRemarks: reviewRemarks.trim() || f.reviewerRemarks }, 'review-pending');
                            setReviewRemarks('');
                          }}
                        >
                          <XCircle size={13} /> Reject
                        </button>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => {
                            updateFindingReview(f.id, { reviewerStatus: 'Closed', reviewerRemarks: reviewRemarks.trim() || 'Approved & Closed' }, 'review-pending');
                            setReviewRemarks('');
                          }}
                        >
                          <Lock size={13} /> Approve
                        </button>
                      </>
                    )}
                    {canEditReviews && (
                      <button
                        type="button"
                        className="btn btn-warning btn-sm"
                        onClick={() => {
                          updateFindingReview(f.id, { reviewerStatus: 'Clarification Requested', reviewerRemarks: reviewRemarks.trim() || 'Clarification requested' }, 'review-pending');
                          setReviewRemarks('');
                        }}
                      >
                        <HelpCircle size={13} /> Request Clarification
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))}
            {pendingReviewFindings.length === 0 && (
              <div style={{ fontSize: 13, color: 'var(--gel-green-dark)' }}>All findings for this tender have been reviewed.</div>
            )}
          </div>

          {/* Review History */}
          <div className="card card-body">
            <h2 style={{ fontSize: 15.5, marginBottom: 10 }}>Review History ({completedReviewFindings.length})</h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {completedReviewFindings.map((f) => (
                <div key={f.id} style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <div>
                    <span className="mono" style={{ fontWeight: 700 }}>{f.id}</span> · {f.category}
                    {f.reviewerRemarks && <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Remarks: {f.reviewerRemarks}</div>}
                  </div>
                  <ToneBadge tone={getStatusTone(f.reviewerStatus)}>{f.reviewerStatus}</ToneBadge>
                </div>
              ))}
              {completedReviewFindings.length === 0 && (
                <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>No completed reviews recorded yet.</div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 6: ACTIVITY */}
      {activeTab === 'activity' && (
        <div className="card card-body">
          <h2 style={{ fontSize: 16, marginBottom: 14 }}>Chronological Activity Timeline — {tender.referenceNo}</h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {tender.activityHistory.map((act) => (
              <div key={act.id} style={{ paddingLeft: 14, borderLeft: '3px solid var(--gel-blue)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                  <strong style={{ fontSize: 13.5 }}>{act.action}</strong>
                  <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{act.timestamp}</span>
                </div>
                <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 2 }}>
                  User: <strong>{act.actor}</strong> — {act.detail}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* MODALS */}
      {/* Edit Metadata Modal */}
      <Modal open={editMetaOpen} onClose={() => setEditMetaOpen(false)} title="Edit Tender Metadata">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            updateTenderMetadata(tender.id, {
              category: editCategory,
              assignedOfficer: editOfficer,
              submissionDeadline: editDeadline,
              documentStatus: editDocStatus as typeof tender.documentStatus,
            });
            setEditMetaOpen(false);
          }}
          style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
        >
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Category</label>
            <input className="input" value={editCategory} onChange={(e) => setEditCategory(e.target.value)} required />
          </div>
          <div className="grid-2">
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Assigned Officer</label>
              <input className="input" value={editOfficer} onChange={(e) => setEditOfficer(e.target.value)} required />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Submission Deadline</label>
              <input className="input" type="date" value={editDeadline} onChange={(e) => setEditDeadline(e.target.value)} required />
            </div>
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Document Status</label>
            <select className="select" value={editDocStatus} onChange={(e) => setEditDocStatus(e.target.value)}>
              <option value="Draft Intake">Draft Intake</option>
              <option value="Pending Supplements">Pending Supplements</option>
              <option value="Complete">Complete</option>
              <option value="Verified">Verified</option>
            </select>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="btn btn-secondary" onClick={() => setEditMetaOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-primary">Save Metadata</button>
          </div>
        </form>
      </Modal>

      {/* Upload Document / New Version Modal */}
      <Modal
        open={uploadOpen}
        onClose={() => {
          if (!uploadingBatch) setUploadOpen(false);
        }}
        title={uploadTargetDocId ? 'Upload New Document Version' : 'Upload Tender Documents'}
        subtitle={`Tender: ${tender.referenceNo} (Select single or multiple PDF, DOCX, XLSX files)`}
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (uploadingBatch) return;

            if (!uploadTargetDocId && uploadFiles.length > 0) {
              setUploadingBatch(true);
              setUploadProgress({ done: 0, total: uploadFiles.length });
              try {
                const result = await uploadTenderDocumentsBatch(
                  tender.id,
                  uploadFiles,
                  uploadNotes,
                  (done, total) => setUploadProgress({ done, total }),
                );
                if (result.uploaded > 0) {
                  setUploadOpen(false);
                  setUploadFiles([]);
                  setUploadFileObj(null);
                  setUploadTargetDocId(undefined);
                }
              } finally {
                setUploadingBatch(false);
                setUploadProgress(null);
              }
              return;
            }

            if (!uploadFileName.trim()) return;
            setUploadingBatch(true);
            try {
              const fileToSend =
                uploadFileObj ??
                new File(
                  [`%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R /Contents 4 0 R >> endobj\n4 0 obj << /Length 64 >> stream\nBT /F1 12 Tf 72 720 Td (${tender.referenceNo} - ${uploadFileName.trim()}) Tj ET\nendstream endobj\nxref\n0 5\n0000000000 65535 f \ntrailer << /Size 5 /Root 1 0 R >>\nstartxref\n0\n%%EOF`],
                  uploadFileName.trim(),
                  { type: 'application/pdf' },
                );
              const ok = await uploadTenderDocument(
                tender.id,
                uploadFileName.trim(),
                uploadFormat,
                uploadSize,
                uploadNotes,
                fileToSend,
                uploadTargetDocId,
              );
              if (ok) {
                setUploadOpen(false);
                setUploadFiles([]);
                setUploadFileObj(null);
                setUploadTargetDocId(undefined);
              }
            } finally {
              setUploadingBatch(false);
              setUploadProgress(null);
            }
          }}
          style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
        >
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
              {uploadTargetDocId
                ? 'Choose Revised File from Computer (PDF, DOCX, XLSX)'
                : 'Choose One or Multiple Files from Computer (PDF, DOCX, XLSX)'}
            </label>
            <input
              type="file"
              accept=".pdf,.docx,.doc,.xlsx,.xls"
              multiple={!uploadTargetDocId}
              disabled={uploadingBatch}
              onChange={handleSimulatedFilePick}
            />
            {uploadTargetDocId && uploadFileObj && (
              <div style={{ fontSize: 12, color: 'var(--gel-green-dark)', marginTop: 4, fontWeight: 600 }}>
                Ready to upload: {uploadFileObj.name} ({uploadSize})
              </div>
            )}
            {!uploadTargetDocId && uploadFiles.length > 0 && (
              <div style={{ marginTop: 8, border: '1px solid var(--border-color)', borderRadius: 8, background: 'var(--bg-hover)', padding: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--gel-blue-dark)' }}>
                    {uploadFiles.length} {uploadFiles.length === 1 ? 'file' : 'files'} queued for upload
                  </span>
                  {!uploadingBatch && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setUploadFiles([])}
                    >
                      Clear All
                    </button>
                  )}
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 170, overflowY: 'auto' }}>
                  {uploadFiles.map((f, idx) => (
                    <div
                      key={`${f.name}-${f.size}-${idx}`}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 8,
                        padding: '6px 8px',
                        background: '#FFFFFF',
                        borderRadius: 6,
                        border: '1px solid var(--border-color)',
                        fontSize: 12,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                        <ToneBadge tone={detectFormatFromName(f.name) === 'XLSX' ? 'green' : 'blue'}>
                          {detectFormatFromName(f.name)}
                        </ToneBadge>
                        <span style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.name}</span>
                        <span style={{ color: 'var(--text-secondary)', flexShrink: 0 }}>{formatBytesLabel(f.size)}</span>
                      </div>
                      {!uploadingBatch && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => setUploadFiles((prev) => prev.filter((_, i) => i !== idx))}
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
          {(!uploadFiles.length || uploadTargetDocId) && (
            <div className="grid-2">
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Document File Name</label>
                <input className="input" value={uploadFileName} onChange={(e) => setUploadFileName(e.target.value)} required={Boolean(uploadTargetDocId || uploadFiles.length === 0)} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>File Format</label>
                <select className="select" value={uploadFormat} onChange={(e) => setUploadFormat(e.target.value as DocumentFormat)}>
                  <option value="PDF">PDF (.pdf)</option>
                  <option value="DOCX">Word (.docx)</option>
                  <option value="XLSX">Excel (.xlsx)</option>
                </select>
              </div>
            </div>
          )}
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Revision / Upload Notes</label>
            <input className="input" value={uploadNotes} disabled={uploadingBatch} onChange={(e) => setUploadNotes(e.target.value)} />
          </div>
          {uploadProgress && (
            <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--gel-blue-dark)' }}>
              Uploading {uploadProgress.done} of {uploadProgress.total} documents...
            </div>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="btn btn-secondary" disabled={uploadingBatch} onClick={() => setUploadOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={uploadingBatch}>
              {uploadingBatch ? <Loader2 size={14} className="spin" /> : <Upload size={14} />}
              {uploadingBatch
                ? uploadProgress
                  ? `Uploading ${uploadProgress.done}/${uploadProgress.total}...`
                  : 'Uploading...'
                : uploadTargetDocId
                  ? 'Upload New Version'
                  : uploadFiles.length > 1
                    ? `Upload & Process (${uploadFiles.length} Files)`
                    : 'Upload & Process'}
            </button>
          </div>
        </form>
      </Modal>

      {/* View Document Extracted Contents Modal */}
      <Modal
        open={Boolean(previewDoc)}
        onClose={() => {
          setPreviewDoc(null);
          if (documentPreviewFocus?.targetType === 'tender_doc') {
            setDocumentPreviewFocus(null);
          }
        }}
        title={`Document Viewer & Extraction — ${previewDoc?.name ?? ''}`}
        subtitle={`${previewDoc?.format ?? ''} · ${previewDoc?.currentVersion ?? ''} · ${previewDoc?.pages ?? 0} pages`}
        size="lg"
      >
        {previewDoc && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ padding: 12, borderRadius: 8, background: 'var(--bg-hover)', border: '1px solid var(--border-color)', fontSize: 12.5, display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <div>
                <div><strong>Tender Reference:</strong> <span className="mono">{tender.referenceNo}</span> · <strong>Uploaded By:</strong> {previewDoc.uploadedBy} ({previewDoc.uploadedAt})</div>
                <div><strong>Format:</strong> {previewDoc.format} · <strong>Version:</strong> {previewDoc.currentVersion}</div>
              </div>
              <ToneBadge tone={getStatusTone(previewExtraction?.status ?? previewDoc.processingStatus ?? 'Processed')}>
                {previewExtraction?.status ?? previewDoc.processingStatus ?? 'Processed'}
              </ToneBadge>
            </div>

            {previewExtraction?.isMockExtraction && (
              <div className="ai-notice">
                <AlertCircle size={16} style={{ flexShrink: 0 }} />
                <span>
                  <strong>Explicit Integration Mock Notice:</strong> Azure AI Document Intelligence credentials are not configured; pages shown below were parsed via local fallback (`pypdf`/`python-docx`/`openpyxl`) or seeded NIT index. <strong>Scanned image PDFs require live Azure DI for OCR.</strong>
                </span>
              </div>
            )}

            {(previewExtraction?.status === 'Failed' || previewError || previewDoc.errorMessage) && (
              <div style={{ padding: 12, borderRadius: 8, background: 'var(--gel-red-light)', border: '1px solid #F3B3B4', color: 'var(--gel-red-dark)', fontSize: 13 }}>
                <strong>Extraction Failed:</strong> {previewExtraction?.errorMessage ?? previewError ?? previewDoc.errorMessage}
              </div>
            )}

            {previewLoading ? (
              <div style={{ padding: 20, textAlign: 'center', color: 'var(--text-secondary)' }}>Loading extracted pages &amp; BOQ tables from database...</div>
            ) : previewExtraction ? (
              <>
                {previewExtraction.pages.map((p) => {
                  const isFocused =
                    documentPreviewFocus?.targetType === 'tender_doc' &&
                    documentPreviewFocus.tenderId === tender.id &&
                    (documentPreviewFocus.docId === previewDoc.id ||
                      documentPreviewFocus.docName?.toLowerCase() === previewDoc.name.toLowerCase()) &&
                    documentPreviewFocus.pageNumber === p.pageNumber;
                  return (
                    <div
                      key={p.pageNumber}
                      style={{
                        padding: 12,
                        borderRadius: 8,
                        border: isFocused ? '2px solid #F28C28' : '1px solid var(--border-color)',
                        background: isFocused
                          ? '#FFFBEB'
                          : p.isScannedFallback
                            ? 'var(--gel-orange-light)'
                            : '#FFFFFF',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                        <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--gel-blue-dark)' }}>
                          Page {p.pageNumber} · {p.heading}
                        </span>
                        <div style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                          {isFocused && (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => setDocumentPreviewFocus(null)}
                            >
                              Clear Highlight
                            </button>
                          )}
                          {p.isScannedFallback && <ToneBadge tone="orange">Scanned Page (Azure OCR Required)</ToneBadge>}
                        </div>
                      </div>
                      <pre style={{ margin: 0, whiteSpace: 'pre-wrap', fontFamily: 'inherit', fontSize: 12.5, lineHeight: 1.55 }}>
                        <HighlightedText
                          text={p.content}
                          highlightSnippet={isFocused ? documentPreviewFocus?.highlightText : undefined}
                          autoScroll={isFocused}
                        />
                      </pre>
                    </div>
                  );
                })}
                {previewExtraction.tables.map((tbl) => (
                  <div key={tbl.tableIndex} style={{ border: '1px solid var(--border-color)', borderRadius: 8, overflow: 'hidden' }}>
                    <div style={{ padding: '8px 12px', background: 'var(--bg-subtle)', fontSize: 12.5, fontWeight: 700 }}>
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
              </>
            ) : (
              <div style={{ padding: 14, borderRadius: 8, border: '1px solid var(--border-color)', fontSize: 13, lineHeight: 1.6 }}>
                <strong>Offline Fallback Preview:</strong> Start the FastAPI backend to load stored page-by-page extractions and BOQ tables.
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Version History Modal */}
      <Modal
        open={Boolean(versionDoc)}
        onClose={() => setVersionDoc(null)}
        title={`Document Version History — ${versionDoc?.name ?? ''}`}
        footer={
          canUploadDocs && versionDoc ? (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                const target = versionDoc;
                setVersionDoc(null);
                openNewUploadModal(target);
              }}
            >
              <Upload size={14} /> Upload New Version
            </button>
          ) : undefined
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {versionDoc?.versions.map((v) => (
            <div key={v.version} style={{ padding: 12, borderRadius: 8, border: '1px solid var(--border-color)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4, gap: 8 }}>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <ToneBadge tone="blue">{v.version}</ToneBadge>
                  {v.processingStatus && <ToneBadge tone={getStatusTone(v.processingStatus)}>{v.processingStatus}</ToneBadge>}
                </div>
                <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{v.uploadedAt} · {v.size}</span>
              </div>
              <div style={{ fontSize: 13, fontWeight: 500 }}>{v.notes}</div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>Uploaded by {v.uploadedBy}</div>
              {v.errorMessage && <div style={{ fontSize: 11.5, color: 'var(--gel-red-dark)', marginTop: 4 }}>{v.errorMessage}</div>}
            </div>
          ))}
        </div>
      </Modal>

      {/* Confirm Remove Document Modal */}
      <Modal
        open={Boolean(confirmRemoveDoc)}
        onClose={() => setConfirmRemoveDoc(null)}
        title="Confirm Remove Document"
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setConfirmRemoveDoc(null)}>Cancel</button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                if (confirmRemoveDoc) deleteTenderDocument(tender.id, confirmRemoveDoc.id);
                setConfirmRemoveDoc(null);
              }}
            >
              Confirm Remove
            </button>
          </>
        }
      >
        <p style={{ fontSize: 13.5 }}>
          Remove <strong>{confirmRemoveDoc?.name}</strong> from tender <span className="mono">{tender.referenceNo}</span>?
        </p>
      </Modal>

      {/* Finding Detail & Evidence Modal */}
      <Modal
        open={Boolean(selectedFinding)}
        onClose={() => setSelectedFinding(null)}
        title={`Finding ${selectedFinding?.id ?? ''} — ${selectedFinding?.category ?? ''}`}
        subtitle={`${selectedFinding?.documentRef ?? ''} · Clause ${selectedFinding?.clauseNumber ?? ''} (p.${selectedFinding?.pageNumber ?? ''})`}
      >
        {selectedFinding && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <ToneBadge tone={getSeverityTone(selectedFinding.severity)}>{selectedFinding.severity}</ToneBadge>
              <ToneBadge tone={selectedFinding.status === 'Pass' ? 'green' : selectedFinding.status === 'Issue' ? 'red' : 'orange'}>
                Status: {selectedFinding.status}
              </ToneBadge>
              <ToneBadge tone={getStatusTone(selectedFinding.reviewerStatus)}>{selectedFinding.reviewerStatus}</ToneBadge>
              <ToneBadge tone="neutral">AI Confidence: {selectedFinding.confidenceScore}%</ToneBadge>
            </div>
            <div>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 4 }}>EXPLANATION</div>
              <p style={{ fontSize: 13.5 }}>{selectedFinding.explanation || selectedFinding.description}</p>
            </div>
            <div style={{ fontSize: 12.5 }}>
              <strong>Applicable Rule Reference:</strong>{' '}
              <span className="mono">{selectedFinding.applicableRuleRef || 'Internal Tender Structure & Consistency Check'}</span>
            </div>
            <div style={{ padding: 12, borderRadius: 8, background: 'var(--bg-subtle)', borderLeft: '3px solid var(--gel-blue)' }}>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--gel-blue-dark)', marginBottom: 4 }}>SUPPORTING EVIDENCE</div>
              <p style={{ fontSize: 13 }}>{selectedFinding.supportingEvidence}</p>
            </div>
            <div style={{ padding: 12, borderRadius: 8, background: 'var(--gel-green-light)', borderLeft: '3px solid var(--gel-green)' }}>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--gel-green-dark)', marginBottom: 4 }}>SUGGESTED CORRECTION</div>
              <p style={{ fontSize: 13 }}>{selectedFinding.suggestedCorrection}</p>
            </div>
          </div>
        )}
      </Modal>

      {/* Upload Bidder Modal */}
      <Modal open={bidderUploadOpen} onClose={() => setBidderUploadOpen(false)} title="Upload Bidder Submission" subtitle={`Tender: ${tender.referenceNo}`}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!newBidderName.trim()) return;
            const ok = uploadSimulatedBidder(tender.id, newBidderName.trim(), newBidderFile.trim());
            if (ok) setBidderUploadOpen(false);
          }}
          style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
        >
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Bidder Organization Name</label>
            <input className="input" value={newBidderName} onChange={(e) => setNewBidderName(e.target.value)} required />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Submission File Name</label>
            <input className="input" value={newBidderFile} onChange={(e) => setNewBidderFile(e.target.value)} required />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="btn btn-secondary" onClick={() => setBidderUploadOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-primary"><Upload size={14} /> Upload &amp; Evaluate</button>
          </div>
        </form>
      </Modal>

      {/* View Bidder Evaluation Modal */}
      <Modal
        open={Boolean(viewBidder)}
        onClose={() => setViewBidder(null)}
        title={`Bidder Evaluation — ${viewBidder?.bidderName ?? ''}`}
        subtitle={`${viewBidder?.vendorCode ?? ''} · Simulated AI never automatically disqualifies any bidder`}
        size="lg"
      >
        {viewBidder && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="ai-notice">
              <ShieldCheck size={16} style={{ flexShrink: 0 }} />
              <span>All automated criterion flags require formal Evaluation Committee verification.</span>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Criterion</th>
                    <th>Clause</th>
                    <th>Submitted Info</th>
                    <th>AI Status</th>
                    <th>Reviewer Decision</th>
                  </tr>
                </thead>
                <tbody>
                  {viewBidder.criteria.map((c) => (
                    <tr key={c.id}>
                      <td><strong>{c.criterionName}</strong></td>
                      <td className="mono">{c.tenderClause}</td>
                      <td style={{ fontSize: 12.5 }}>{c.submittedInfo}</td>
                      <td><ToneBadge tone={getStatusTone(c.status)}>{c.status}</ToneBadge></td>
                      <td>
                        {canDo('bidder-evaluation-matrix', 'edit') || canDo('bidder-evaluation-matrix', 'approve') ? (
                          <select
                            className="select select-compact"
                            value={c.reviewerDecision}
                            onChange={(e) => {
                              updateBidderCriterionDecision(viewBidder.id, c.id, e.target.value as ReviewerDecision);
                              setViewBidder((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      criteria: prev.criteria.map((item) =>
                                        item.id === c.id ? { ...item, reviewerDecision: e.target.value as ReviewerDecision } : item,
                                      ),
                                    }
                                  : null,
                              );
                            }}
                          >
                            <option value="Pending">Pending</option>
                            {canDo('bidder-evaluation-matrix', 'approve') && (
                              <>
                                <option value="Verified Pass">Verified Pass</option>
                                <option value="Accepted Exemption">Accepted Exemption</option>
                              </>
                            )}
                            <option value="Clarification Sent">Clarification Sent</option>
                            <option value="Flagged for Committee">Flagged for Committee</option>
                          </select>
                        ) : (
                          <ToneBadge tone={getStatusTone(c.reviewerDecision)}>{c.reviewerDecision}</ToneBadge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>

      {/* Compare Bidders Modal */}
      <Modal
        open={compareOpen}
        onClose={() => setCompareOpen(false)}
        title={`Side-by-Side Bidder Comparison — ${tender.referenceNo}`}
        size="lg"
        footer={
          canDo('bidder-comparison', 'export') && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                const csv = [
                  ['Bidder', 'Vendor Code', 'Compliance %', 'Missing Docs', 'Deviations'],
                  ...tenderBidders.map((b) => [b.bidderName, b.vendorCode, `${b.overallCompliancePct}%`, b.missingDocuments.join('; '), b.technicalDeviations.join('; ')]),
                ]
                  .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
                  .join('\n');
                triggerMockFileDownload(`${tender.referenceNo.replace(/\//g, '_')}_Bidder_Comparison.csv`, csv, 'text/csv;charset=utf-8');
                recordExportAudit('Bidder Comparison CSV', tender.referenceNo);
                notify('Exported bidder comparison CSV', 'success');
              }}
            >
              <Download size={14} /> Export Comparison
            </button>
          )
        }
      >
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Criterion</th>
                {tenderBidders.map((b) => (
                  <th key={b.id}>
                    <div>{b.bidderName}</div>
                    <div style={{ fontSize: 11, color: 'var(--gel-blue-dark)' }}>{b.overallCompliancePct}% Readiness</div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {allCriterionNames.map((crit) => (
                <tr key={crit}>
                  <td style={{ fontWeight: 600 }}>{crit}</td>
                  {tenderBidders.map((b) => {
                    const match = b.criteria.find((c) => c.criterionName === crit);
                    return (
                      <td key={b.id}>
                        {match ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            <ToneBadge tone={getStatusTone(match.status)}>{match.status}</ToneBadge>
                            <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{match.submittedInfo}</span>
                          </div>
                        ) : (
                          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Not evaluated</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Modal>

      {/* Unused icon suppress */}
      <span style={{ display: 'none' }}><AlertCircle size={1} /></span>
    </div>
  );
};
