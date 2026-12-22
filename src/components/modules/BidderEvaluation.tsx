import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ClipboardList,
  Columns,
  Download,
  Eye,
  FileText,
  FileWarning,
  Home,
  Lock,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlock,
  Upload,
  Users,
} from 'lucide-react';
import { useAppState } from '../../context/AppStateContext';
import {
  fetchBidderDocExtractionApi,
  fetchFinancialEnvelopeApi,
  fetchTenderRequirementMatrixApi,
} from '../../services/apiClient';
import { resolveRouteTarget } from '../../services/permissionEngine';
import { triggerMockFileDownload } from '../../services/simulationEngine';
import {
  BidderCriterionEvaluation,
  BidderCriterionStatus,
  BidderSubmission,
  DocumentExtractionResult,
  ReviewerDecision,
  TenderRequirementItem,
} from '../../types';
import { Modal, ProgressBar, ToneBadge, getStatusTone } from '../ui/Badges';

function extractConciseValue(submittedInfo: string, extractedValue?: string): string {
  if (extractedValue && extractedValue.trim()) return extractedValue;
  const inr = submittedInfo.match(/INR\s*[\d.,]+\s*(?:Cr|Crores?|Lakhs?)?/i);
  if (inr) return inr[0];
  const yr = submittedInfo.match(/\b(19|20)\d{2}\b/);
  if (yr) return `Reg/Year ${yr[0]}`;
  if (submittedInfo.toLowerCase().includes('udyam')) return 'Udyam / MSE Claim';
  if (submittedInfo.toLowerCase().includes('iec') || submittedInfo.toLowerCase().includes('api')) return 'Tech Standard Cited';
  return submittedInfo.length > 36 ? `${submittedInfo.slice(0, 34)}...` : submittedInfo;
}

export const BidderEvaluation: React.FC = () => {
  const {
    activeRoute,
    navigateToRoute,
    effectiveUser,
    backendOnline,
    accessibleDepartments,
    scopedTenders,
    scopedBidders,
    selectedTenderId,
    setSelectedTenderId,
    canViewMenu,
    canDo,
    uploadSimulatedBidder,
    deleteBidderSubmission,
    reevaluateBidder,
    updateBidderCriterionDecision,
    commitBidderHumanDecision,
    recordExportAudit,
    notify,
  } = useAppState();

  const routeTarget = resolveRouteTarget(activeRoute);
  const workspaceTenderId = routeTarget.bidderTenderId;
  const workspaceBidderId = routeTarget.bidderId;

  const [selectedBidderId, setSelectedBidderId] = useState<string>('');
  const [listSearch, setListSearch] = useState('');
  const [listDeptFilter, setListDeptFilter] = useState('ALL');
  const [listStatusFilter, setListStatusFilter] = useState('ALL');
  const [envelopeView, setEnvelopeView] = useState<'Envelope-I' | 'Envelope-II'>('Envelope-I');

  const [uploadOpen, setUploadOpen] = useState(false);
  const [newBidderName, setNewBidderName] = useState('Apex Energy Infrastructure Ltd.');
  const [newBidderFile, setNewBidderFile] = useState('Apex_Energy_Technical_Commercial_Bid.pdf');
  const [newBidderFileObj, setNewBidderFileObj] = useState<File | null>(null);
  const [newBidderEnvelope, setNewBidderEnvelope] = useState<'Envelope-I' | 'Envelope-II'>('Envelope-I');
  const [newBidderExistingId, setNewBidderExistingId] = useState('');
  const [newBidderTenderId, setNewBidderTenderId] = useState('');

  const [matrixOpen, setMatrixOpen] = useState(false);
  const [matrixItems, setMatrixItems] = useState<TenderRequirementItem[]>([]);
  const [loadingMatrix, setLoadingMatrix] = useState(false);

  const [committeeNotes, setCommitteeNotes] = useState('');

  const [financialData, setFinancialData] = useState<{
    unlocked: boolean;
    reason?: string;
    error?: string;
    items: Awaited<ReturnType<typeof fetchFinancialEnvelopeApi>>['items'];
  } | null>(null);
  const [loadingFinancial, setLoadingFinancial] = useState(false);

  const [inspectedSubmission, setInspectedSubmission] = useState<BidderSubmission | null>(null);
  const [inspectedEvidence, setInspectedEvidence] = useState<{
    bidder: BidderSubmission;
    criterion: BidderCriterionEvaluation;
  } | null>(null);
  const [evidenceExtraction, setEvidenceExtraction] = useState<DocumentExtractionResult | null>(null);
  const [loadingEvidenceDoc, setLoadingEvidenceDoc] = useState(false);
  const [evidenceComment, setEvidenceComment] = useState('');

  const activeTab: 'list' | 'submissions' | 'evaluation' | 'compare' = workspaceBidderId
    ? 'evaluation'
    : activeRoute === '/bidders/comparison'
      ? 'compare'
      : activeRoute === '/bidders/submissions'
        ? 'submissions'
        : activeRoute === '/bidders/evaluation'
          ? 'evaluation'
          : canViewMenu('bidder-list')
            ? 'list'
            : canViewMenu('bidder-submissions')
              ? 'submissions'
              : canViewMenu('bidder-evaluation-matrix')
                ? 'evaluation'
                : 'compare';

  const activeTender =
    (workspaceTenderId ? scopedTenders.find((t) => t.id === workspaceTenderId) : undefined) ??
    scopedTenders.find((t) => t.id === selectedTenderId) ??
    scopedTenders[0];

  const tenderBidders = useMemo(
    () => scopedBidders.filter((b) => b.tenderId === activeTender?.id),
    [scopedBidders, activeTender?.id],
  );

  const activeBidder =
    (workspaceBidderId ? tenderBidders.find((b) => b.id === workspaceBidderId) : undefined) ??
    tenderBidders.find((b) => b.id === selectedBidderId) ??
    tenderBidders[0];

  const filteredAllBidders = useMemo(() => {
    const q = listSearch.trim().toLowerCase();
    return scopedBidders.filter((b) => {
      const t = scopedTenders.find((item) => item.id === b.tenderId);
      if (listDeptFilter !== 'ALL' && t?.departmentId !== listDeptFilter) return false;
      if (listStatusFilter !== 'ALL' && b.evaluationStatus !== listStatusFilter) return false;
      if (!q) return true;
      return (
        b.bidderName.toLowerCase().includes(q) ||
        b.vendorCode.toLowerCase().includes(q) ||
        (t?.referenceNo.toLowerCase().includes(q) ?? false) ||
        b.fileName.toLowerCase().includes(q)
      );
    });
  }, [scopedBidders, scopedTenders, listSearch, listDeptFilter, listStatusFilter]);

  const canUpload = canDo('bidder-submissions', 'create') || canDo('bidder-list', 'create');
  const canExport =
    canDo('bidder-comparison', 'export') ||
    canDo('bidder-evaluation-matrix', 'export') ||
    canDo('bidder-list', 'export');

  const canOpenEnvelopeII =
    canDo('bidder-evaluation-matrix', 'approve') ||
    (tenderBidders.length > 0 && tenderBidders.every((b) => b.evaluationStatus === 'Approved'));

  const handleUploadBidder = (e: React.FormEvent) => {
    e.preventDefault();
    const targetTenderId = newBidderTenderId || activeTender?.id;
    if (!targetTenderId || !newBidderName.trim()) return;
    const ok = uploadSimulatedBidder(
      targetTenderId,
      newBidderName.trim(),
      newBidderFileObj?.name ?? newBidderFile.trim(),
      newBidderFileObj,
      newBidderEnvelope,
      newBidderExistingId || undefined,
    );
    if (ok) {
      setSelectedTenderId(targetTenderId);
      setNewBidderFileObj(null);
      setNewBidderExistingId('');
      setUploadOpen(false);
    }
  };

  const openRequirementMatrixModal = async () => {
    if (!activeTender) return;
    setMatrixOpen(true);
    if (!backendOnline) return;
    setLoadingMatrix(true);
    try {
      const res = await fetchTenderRequirementMatrixApi(effectiveUser.id, activeTender.id);
      setMatrixItems(res.items);
    } catch {
      setMatrixItems([]);
    } finally {
      setLoadingMatrix(false);
    }
  };

  const handleOpenEnvelopeII = async () => {
    setEnvelopeView('Envelope-II');
    if (!activeTender || !backendOnline) return;
    setLoadingFinancial(true);
    try {
      const res = await fetchFinancialEnvelopeApi(effectiveUser.id, activeTender.id);
      setFinancialData({ unlocked: true, reason: res.unlockReason, items: res.items });
    } catch (err) {
      setFinancialData({
        unlocked: false,
        error: err instanceof Error ? err.message : 'Envelope-II Financial Bids remain sealed.',
        items: [],
      });
    } finally {
      setLoadingFinancial(false);
    }
  };

  useEffect(() => {
    if (envelopeView === 'Envelope-II' && activeTender && backendOnline) {
      handleOpenEnvelopeII();
    }
  }, [activeTender?.id, effectiveUser.id]);

  useEffect(() => {
    setCommitteeNotes(activeBidder?.humanCommitteeNotes ?? '');
  }, [activeBidder?.id, activeBidder?.humanCommitteeNotes]);

  useEffect(() => {
    setEvidenceExtraction(null);
    setEvidenceComment(inspectedEvidence?.criterion.reviewerComment ?? '');
  }, [inspectedEvidence?.criterion.id]);

  const handleDownloadEvaluationReport = () => {
    if (!activeTender) return;
    if (!canExport) {
      notify('Access Denied: Export permission required.', 'error');
      return;
    }
    const rows = tenderBidders.map((b) => [
      b.vendorCode,
      b.bidderName,
      `${b.overallCompliancePct}%`,
      b.evaluationStatus,
      b.missingDocuments.join(' | ') || 'None',
      b.technicalDeviations.join(' | ') || 'None',
    ]);
    const csv = [
      ['Tender Reference', activeTender.referenceNo],
      ['Disclaimer', 'Simulated AI Assistive Matrix — Final bidder qualification rests solely with GEL Evaluation Committee'],
      [],
      ['Vendor Code', 'Bidder Name', 'Simulated Compliance %', 'Status', 'Missing Documents', 'Technical Deviations'],
      ...rows,
    ]
      .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');

    triggerMockFileDownload(`${activeTender.referenceNo.replace(/\//g, '_')}_Bidder_Evaluation.csv`, csv, 'text/csv;charset=utf-8');
    recordExportAudit('Bidder Evaluation Report CSV', activeTender.referenceNo);
    notify(`Downloaded Bidder Evaluation Report for ${activeTender.referenceNo}`, 'success');
  };

  const openBidderWorkspace = (bidder: BidderSubmission) => {
    setSelectedTenderId(bidder.tenderId);
    setSelectedBidderId(bidder.id);
    navigateToRoute(`/bidders/workspace/${bidder.tenderId}/${bidder.id}`, { tenderId: bidder.tenderId });
  };

  const comparisonCriteria = useMemo(() => {
    const names = new Set<string>();
    tenderBidders.forEach((b) => b.criteria.forEach((c) => names.add(c.criterionName)));
    return Array.from(names);
  }, [tenderBidders]);

  if (scopedTenders.length === 0) {
    return <div className="card card-body">No tenders accessible in your assigned departments.</div>;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Workspace Breadcrumb when opened from Bidder List */}
      {workspaceBidderId && activeBidder && activeTender && (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <nav style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: 'var(--text-secondary)' }}>
            <button type="button" onClick={() => navigateToRoute('/dashboard/management')} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--gel-blue-dark)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <Home size={13} /> Home
            </button>
            <span>/</span>
            <span>Bidder Evaluation</span>
            <span>/</span>
            <button type="button" onClick={() => navigateToRoute('/bidders/list')} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--gel-blue-dark)' }}>
              Bidder List
            </button>
            <span>/</span>
            <strong style={{ color: 'var(--text-primary)' }}>{activeBidder.bidderName} ({activeTender.referenceNo})</strong>
          </nav>

          <button className="btn btn-secondary btn-sm" onClick={() => navigateToRoute('/bidders/list')}>
            <ArrowLeft size={14} /> Back to Bidder List
          </button>
        </div>
      )}

      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 700, color: 'var(--gel-blue-dark)' }}>
            {workspaceBidderId && activeBidder
              ? `Bidder Evaluation Workspace — ${activeBidder.bidderName}`
              : 'Bidder Submission & Evaluation'}
          </h1>
          <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', marginTop: 2 }}>
            Department-scoped bidder registry, submission packages, requirement-wise evidence matrix, and two-envelope comparison.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          {activeTender && (
            <button className="btn btn-secondary btn-sm" onClick={openRequirementMatrixModal}>
              <ClipboardList size={14} /> Requirement Matrix (13 Checks)
            </button>
          )}
          {canUpload && (
            <button
              className="btn btn-primary btn-sm"
              onClick={() => {
                setNewBidderTenderId(activeTender?.id ?? scopedTenders[0]?.id ?? '');
                setNewBidderEnvelope('Envelope-I');
                setNewBidderFileObj(null);
                setUploadOpen(true);
              }}
            >
              <Upload size={14} /> Upload Bidder Submission
            </button>
          )}
          {canExport && tenderBidders.length > 0 && (
            <button className="btn btn-secondary btn-sm" onClick={handleDownloadEvaluationReport}>
              <Download size={14} /> Export Report (CSV)
            </button>
          )}
        </div>
      </div>

      {/* Phase 5 End-to-End Evaluation Workflow Indicator */}
      <div className="card card-body" style={{ padding: '10px 14px' }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', fontSize: 12 }}>
          <strong style={{ color: 'var(--gel-blue-dark)' }}>Evaluation Workflow:</strong>
          {[
            '1. Tender Selection',
            '2. Requirement Matrix',
            '3. Upload (Env-I/II)',
            '4. Extraction & Evidence Mapping',
            '5. Compliance Check',
            '6. Human Review',
            '7. Bidder Comparison',
          ].map((step, i) => (
            <span key={step} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <ToneBadge tone={i === 3 || i === 4 ? 'blue' : 'neutral'}>{step}</ToneBadge>
              {i < 6 && <span style={{ color: 'var(--text-muted)' }}>→</span>}
            </span>
          ))}
        </div>
      </div>

      {/* Submenu Tabs (Hidden inside dedicated Level 2 bidder workspace unless user navigates back) */}
      {!workspaceBidderId && (
        <div className="card">
          <div className="tabs" role="tablist" aria-label="Bidder evaluation views" style={{ padding: '0 16px' }}>
            {canViewMenu('bidder-list') && (
              <button
                role="tab"
                aria-selected={activeTab === 'list'}
                className={`tab-btn ${activeTab === 'list' ? 'active' : ''}`}
                onClick={() => navigateToRoute('/bidders/list')}
              >
                <Users size={15} /> Bidder List ({scopedBidders.length})
              </button>
            )}
            {canViewMenu('bidder-submissions') && (
              <button
                role="tab"
                aria-selected={activeTab === 'submissions'}
                className={`tab-btn ${activeTab === 'submissions' ? 'active' : ''}`}
                onClick={() => navigateToRoute('/bidders/submissions')}
              >
                Bidder Submissions ({scopedBidders.length})
              </button>
            )}
            {canViewMenu('bidder-evaluation-matrix') && (
              <button
                role="tab"
                aria-selected={activeTab === 'evaluation'}
                className={`tab-btn ${activeTab === 'evaluation' ? 'active' : ''}`}
                onClick={() => navigateToRoute('/bidders/evaluation')}
              >
                Bidder Evaluation
              </button>
            )}
            {canViewMenu('bidder-comparison') && (
              <button
                role="tab"
                aria-selected={activeTab === 'compare'}
                className={`tab-btn ${activeTab === 'compare' ? 'active' : ''}`}
                onClick={() => navigateToRoute('/bidders/comparison')}
              >
                <Columns size={15} /> Bidder Comparison
              </button>
            )}
          </div>
        </div>
      )}

      <div className="ai-notice">
        <ShieldCheck size={18} style={{ flexShrink: 0, marginTop: 1 }} />
        <div>
          <strong>Human Evaluation Governance Rule:</strong> Simulated AI never automatically rejects or declares a winning bidder. All criterion checks and two-envelope evaluations require authorized human committee review.
        </div>
      </div>

      {/* =================================================================== */}
      {/* TAB 1: BIDDER LIST (CROSS-TENDER AUTHORIZED WORK QUEUE)             */}
      {/* =================================================================== */}
      {activeTab === 'list' && (
        <div className="card">
          <div className="card-header">
            <div>
              <h2 style={{ fontSize: 16 }}>Authorized Bidder Registry ({filteredAllBidders.length})</h2>
              <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                Click any bidder row or View Workspace to open its requirement-wise evaluation for that tender.
              </span>
            </div>
          </div>

          <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border-color)', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10 }}>
            <div style={{ position: 'relative' }}>
              <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
              <input
                className="input"
                style={{ paddingLeft: 32 }}
                placeholder="Search bidder name, code, tender..."
                value={listSearch}
                onChange={(e) => setListSearch(e.target.value)}
              />
            </div>
            <select className="select" value={listDeptFilter} onChange={(e) => setListDeptFilter(e.target.value)}>
              <option value="ALL">All Authorized Departments</option>
              {accessibleDepartments.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
            <select className="select" value={listStatusFilter} onChange={(e) => setListStatusFilter(e.target.value)}>
              <option value="ALL">All Evaluation Statuses</option>
              <option value="Completed (Simulated AI)">Completed (Simulated AI)</option>
              <option value="Under Human Review">Under Human Review</option>
              <option value="Clarification Awaited">Clarification Awaited</option>
              <option value="Approved">Approved</option>
            </select>
          </div>

          {filteredAllBidders.length === 0 ? (
            <div className="card-body" style={{ textAlign: 'center', padding: 36, color: 'var(--text-secondary)' }}>
              No bidder records match the selected filters.
            </div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Bidder Name</th>
                    <th>Tender Reference</th>
                    <th>Department</th>
                    <th>Submission Date</th>
                    <th>Document Completeness</th>
                    <th>Evaluation Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredAllBidders.map((b) => {
                    const tender = scopedTenders.find((t) => t.id === b.tenderId);
                    const deptName = accessibleDepartments.find((d) => d.id === tender?.departmentId)?.name ?? '-';
                    return (
                      <tr key={b.id} style={{ cursor: 'pointer' }} onClick={() => openBidderWorkspace(b)}>
                        <td>
                          <div style={{ fontWeight: 700, color: 'var(--gel-blue-dark)' }}>{b.bidderName}</div>
                          <div className="mono" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{b.vendorCode}</div>
                        </td>
                        <td className="mono" style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{tender?.referenceNo ?? b.tenderId}</td>
                        <td>{deptName}</td>
                        <td style={{ whiteSpace: 'nowrap', fontSize: 12.5 }}>{b.submittedAt}</td>
                        <td style={{ minWidth: 150 }}>
                          <ProgressBar value={b.overallCompliancePct} />
                          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                            {b.missingDocuments.length} missing doc(s) · {b.technicalDeviations.length} deviation(s)
                          </div>
                        </td>
                        <td><ToneBadge tone={getStatusTone(b.evaluationStatus)}>{b.evaluationStatus}</ToneBadge></td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          <div style={{ display: 'inline-flex', gap: 6 }} onClick={(e) => e.stopPropagation()}>
                            <button className="btn btn-primary btn-sm" onClick={() => openBidderWorkspace(b)}>
                              <Eye size={13} /> Open Workspace
                            </button>
                            {canDo('bidder-list', 'delete') && (
                              <button
                                className="btn btn-ghost btn-sm"
                                onClick={() => deleteBidderSubmission(b.id)}
                                aria-label={`Delete ${b.bidderName}`}
                              >
                                <Trash2 size={14} color="var(--gel-red)" />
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
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: BIDDER SUBMISSIONS INTAKE & DOCUMENT INSPECTION              */}
      {/* =================================================================== */}
      {activeTab === 'submissions' && (
        <div className="card">
          <div className="card-header">
            <div>
              <h2 style={{ fontSize: 16 }}>Bidder Submission Packages ({filteredAllBidders.length})</h2>
              <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                Upload, verify enclosed bid volumes, and inspect submitted files across authorized tenders.
              </span>
            </div>
            {canUpload && (
              <button
                className="btn btn-primary btn-sm"
                onClick={() => {
                  setNewBidderTenderId(activeTender?.id ?? scopedTenders[0]?.id ?? '');
                  setUploadOpen(true);
                }}
              >
                <Upload size={14} /> Upload Submission Package
              </button>
            )}
          </div>

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Tender Reference</th>
                  <th>Bidder Name</th>
                  <th>Uploaded Documents</th>
                  <th>Submission Status</th>
                  <th>Doc Count</th>
                  <th>Upload Date</th>
                  <th>Assigned Evaluator</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredAllBidders.map((b) => {
                  const tender = scopedTenders.find((t) => t.id === b.tenderId);
                  const enclosedDocsCount = Math.max(3, b.criteria.length + 1 - b.missingDocuments.length);
                  return (
                    <tr key={b.id}>
                      <td className="mono" style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{tender?.referenceNo ?? b.tenderId}</td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{b.bidderName}</div>
                        <div className="mono" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{b.vendorCode}</div>
                      </td>
                      <td>
                        <div style={{ fontSize: 12.5, fontWeight: 600 }}>{b.fileName}</div>
                        <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                          Incorporation, Financials (UDIN), BEC/Tech Matrix{b.missingDocuments.length > 0 ? ` · Missing: ${b.missingDocuments[0]}` : ''}
                        </div>
                      </td>
                      <td>
                        <ToneBadge tone={b.missingDocuments.length > 0 ? 'orange' : 'green'}>
                          {b.missingDocuments.length > 0 ? 'Pending Clarifications' : 'Complete Package'}
                        </ToneBadge>
                      </td>
                      <td><strong>{enclosedDocsCount} files</strong></td>
                      <td style={{ whiteSpace: 'nowrap', fontSize: 12.5 }}>{b.submittedAt}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>{tender?.assignedOfficer ?? 'Committee Pool'}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'inline-flex', gap: 6 }}>
                          <button className="btn btn-secondary btn-sm" onClick={() => setInspectedSubmission(b)}>
                            <FileText size={13} /> Inspect Docs
                          </button>
                          <button className="btn btn-primary btn-sm" onClick={() => openBidderWorkspace(b)}>
                            Evaluate
                          </button>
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

      {/* =================================================================== */}
      {/* TAB 3: REQUIREMENT-WISE BIDDER EVALUATION WORKSPACE                 */}
      {/* =================================================================== */}
      {activeTab === 'evaluation' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Tender + Bidder Picker */}
          <div className="card card-body" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              <div>
                <label style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-muted)', display: 'block', marginBottom: 3 }}>TENDER CONTEXT</label>
                <select
                  className="select select-compact"
                  value={activeTender?.id ?? ''}
                  onChange={(e) => {
                    setSelectedTenderId(e.target.value);
                    setSelectedBidderId('');
                  }}
                >
                  {scopedTenders.map((t) => (
                    <option key={t.id} value={t.id}>{t.referenceNo} — {t.title.slice(0, 42)}...</option>
                  ))}
                </select>
              </div>
              <div>
                <label style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-muted)', display: 'block', marginBottom: 3 }}>SELECTED BIDDER</label>
                <select
                  className="select select-compact"
                  value={activeBidder?.id ?? ''}
                  onChange={(e) => setSelectedBidderId(e.target.value)}
                  disabled={tenderBidders.length === 0}
                >
                  {tenderBidders.map((b) => (
                    <option key={b.id} value={b.id}>{b.bidderName} ({b.overallCompliancePct}%)</option>
                  ))}
                </select>
              </div>
            </div>

            {activeBidder && (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <ToneBadge tone={getStatusTone(activeBidder.evaluationStatus)}>{activeBidder.evaluationStatus}</ToneBadge>
                <ToneBadge tone={activeBidder.isAzureAiUsed ? 'green' : 'neutral'}>
                  {activeBidder.isAzureAiUsed ? 'Azure OpenAI' : activeBidder.analysisMode === 'seeded_baseline' ? 'Seeded NIT Baseline' : 'Deterministic Engine'}
                </ToneBadge>
                <ToneBadge tone={activeBidder.missingDocuments.length > 0 ? 'orange' : 'green'}>
                  <FileWarning size={12} /> {activeBidder.missingDocuments.length} Missing Docs
                </ToneBadge>
                <ToneBadge tone={activeBidder.technicalDeviations.length > 0 ? 'orange' : 'green'}>
                  <AlertTriangle size={12} /> {activeBidder.technicalDeviations.length} Deviations
                </ToneBadge>
                {canDo('bidder-evaluation-matrix', 'edit') && (
                  <button className="btn btn-secondary btn-sm" onClick={() => reevaluateBidder(activeBidder.id)}>
                    <RefreshCw size={13} /> Re-map Evidence
                  </button>
                )}
              </div>
            )}
          </div>

          {activeBidder ? (
            <div className="card card-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div className="grid-2">
                <div style={{ padding: 14, borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-hover)' }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--gel-orange-dark)', marginBottom: 6 }}>MISSING DOCUMENT INDICATORS</div>
                  {activeBidder.missingDocuments.length > 0 ? (
                    <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
                      {activeBidder.missingDocuments.map((d) => <li key={d}>{d}</li>)}
                    </ul>
                  ) : (
                    <span style={{ fontSize: 13, color: 'var(--gel-green-dark)' }}>All mandatory checklist documents detected.</span>
                  )}
                </div>

                <div style={{ padding: 14, borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-hover)' }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--gel-blue-dark)', marginBottom: 6 }}>TECHNICAL &amp; COMMERCIAL DEVIATION SUMMARY</div>
                  {activeBidder.technicalDeviations.length > 0 ? (
                    <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
                      {activeBidder.technicalDeviations.map((d) => <li key={d}>{d}</li>)}
                    </ul>
                  ) : (
                    <span style={{ fontSize: 13, color: 'var(--gel-green-dark)' }}>No deviations declared.</span>
                  )}
                </div>
              </div>

              <div className="table-wrap">
                <table className="data-table table-compact">
                  <thead>
                    <tr>
                      <th>Tender Requirement &amp; Clause</th>
                      <th>Bidder Evidence Excerpt</th>
                      <th>Extracted Value</th>
                      <th>Source Document &amp; Page</th>
                      <th>Evaluation Status</th>
                      <th>Explanation &amp; Confidence</th>
                      <th>Reviewer Decision</th>
                      <th>Evidence</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeBidder.criteria.map((c) => (
                      <tr key={c.id}>
                        <td style={{ minWidth: 180 }}>
                          <div style={{ fontWeight: 600 }}>{c.criterionName}</div>
                          <div className="mono" style={{ fontSize: 11, color: 'var(--gel-blue-dark)' }}>
                            {c.tenderClause} {c.applicablePolicyRef ? `· ${c.applicablePolicyRef}` : ''}
                          </div>
                          <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 2 }}>{c.requirement}</div>
                        </td>
                        <td style={{ minWidth: 180, fontSize: 12 }}>{c.submittedInfo}</td>
                        <td><ToneBadge tone="neutral">{extractConciseValue(c.submittedInfo, c.extractedValue)}</ToneBadge></td>
                        <td style={{ fontSize: 12, minWidth: 145 }}>
                          <div style={{ fontWeight: 500 }}>{c.evidenceRef}</div>
                          <div style={{ color: 'var(--text-muted)' }}>{c.pageNumber ? `Page ${c.pageNumber}` : 'Missing Page Ref'}</div>
                        </td>
                        <td>
                          {canDo('bidder-evaluation-matrix', 'edit') ? (
                            <select
                              className="select select-compact"
                              value={c.status}
                              onChange={(e) =>
                                updateBidderCriterionDecision(activeBidder.id, c.id, c.reviewerDecision, e.target.value as BidderCriterionStatus)
                              }
                            >
                              <option value="Pass">Pass</option>
                              <option value="Fail">Fail</option>
                              <option value="Review Required">Review Required</option>
                              <option value="Clarification Required">Clarification Required</option>
                              <option value="Missing Evidence">Missing Evidence</option>
                              <option value="Exemption Claimed">Exemption Claimed</option>
                              <option value="Not Applicable">Not Applicable</option>
                            </select>
                          ) : (
                            <ToneBadge tone={getStatusTone(c.status)}>{c.status}</ToneBadge>
                          )}
                        </td>
                        <td style={{ minWidth: 175, fontSize: 12, color: 'var(--text-secondary)' }}>
                          <div>{c.explanation}</div>
                          <div className="mono" style={{ fontSize: 11, color: 'var(--gel-blue-dark)', marginTop: 2 }}>
                            Confidence: {c.confidenceScore ?? 90}%
                          </div>
                        </td>
                        <td>
                          {canDo('bidder-evaluation-matrix', 'approve') || canDo('bidder-evaluation-matrix', 'edit') ? (
                            <select
                              className="select select-compact"
                              value={c.reviewerDecision}
                              onChange={(e) =>
                                updateBidderCriterionDecision(activeBidder.id, c.id, e.target.value as ReviewerDecision)
                              }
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
                          {c.reviewerComment && (
                            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 3 }}>Note: {c.reviewerComment}</div>
                          )}
                        </td>
                        <td>
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={() => setInspectedEvidence({ bidder: activeBidder, criterion: c })}
                          >
                            <Eye size={13} /> Inspect
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Human Decision Workflow Panel */}
              {(canDo('bidder-evaluation-matrix', 'edit') || canDo('bidder-evaluation-matrix', 'approve')) && (
                <div style={{ padding: 14, borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-subtle)', display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--gel-blue-dark)' }}>
                    Human Committee Determination — {activeBidder.bidderName}
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    <input
                      className="input"
                      style={{ flex: 1, minWidth: 260 }}
                      placeholder="Committee justification / clarification remarks..."
                      value={committeeNotes}
                      onChange={(e) => setCommitteeNotes(e.target.value)}
                    />
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => commitBidderHumanDecision(activeBidder.id, 'Clarification Awaited', committeeNotes)}
                    >
                      Mark Clarification Awaited
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => commitBidderHumanDecision(activeBidder.id, 'Under Human Review', committeeNotes)}
                    >
                      Keep Under Review
                    </button>
                    {canDo('bidder-evaluation-matrix', 'approve') && (
                      <button
                        type="button"
                        className="btn btn-success btn-sm"
                        onClick={() => commitBidderHumanDecision(activeBidder.id, 'Approved', committeeNotes)}
                      >
                        <CheckCircle2 size={14} /> Approve Envelope-I Technical Compliance
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="card card-body" style={{ textAlign: 'center', padding: 36 }}>
              <h3 style={{ marginBottom: 6 }}>No Bidders Found for {activeTender?.referenceNo}</h3>
              <p style={{ color: 'var(--text-secondary)', marginBottom: 14 }}>
                Select a different tender or upload a simulated bidder package.
              </p>
              {canUpload && (
                <button className="btn btn-primary" onClick={() => setUploadOpen(true)}>
                  <Upload size={14} /> Upload Bidder Submission
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 4: SIDE-BY-SIDE BIDDER COMPARISON (TENDER-SCOPED + 2-ENVELOPE)  */}
      {/* =================================================================== */}
      {activeTab === 'compare' && canViewMenu('bidder-comparison') && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="card card-body" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
            <div>
              <label style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-muted)', display: 'block', marginBottom: 3 }}>
                SELECT TENDER TO COMPARE BIDDERS
              </label>
              <select
                className="select select-compact"
                aria-label="Select tender for comparison"
                value={activeTender?.id ?? ''}
                onChange={(e) => setSelectedTenderId(e.target.value)}
              >
                {scopedTenders.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.referenceNo} — {t.title.slice(0, 48)} ({scopedBidders.filter((b) => b.tenderId === t.id).length} bidders)
                  </option>
                ))}
              </select>
            </div>

            {/* Two-Envelope Separation Toggle */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className={`btn btn-sm ${envelopeView === 'Envelope-I' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setEnvelopeView('Envelope-I')}
              >
                <Unlock size={13} /> Envelope I: Techno-Commercial Qualification
              </button>
              <button
                type="button"
                className={`btn btn-sm ${envelopeView === 'Envelope-II' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={handleOpenEnvelopeII}
              >
                {canOpenEnvelopeII ? <Unlock size={13} /> : <Lock size={13} />} Envelope II: Financial Qualification
              </button>
            </div>
          </div>

          {tenderBidders.length === 0 ? (
            <div className="card card-body" style={{ textAlign: 'center', padding: 36, color: 'var(--text-secondary)' }}>
              No bidder submissions available for <strong>{activeTender?.referenceNo}</strong> to compare. Select a tender with bidder packages.
            </div>
          ) : envelopeView === 'Envelope-II' ? (
            <div className="card card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {loadingFinancial ? (
                <div style={{ padding: 24, textAlign: 'center', fontSize: 13 }}>Verifying Two-Envelope Role &amp; Stage Security Gate...</div>
              ) : backendOnline && financialData && !financialData.unlocked ? (
                <div style={{ padding: 16, borderRadius: 8, background: 'var(--gel-red-light)', border: '1px solid #F3B3B4', color: 'var(--gel-red-dark)', display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                  <ShieldAlert size={20} style={{ flexShrink: 0, marginTop: 2 }} />
                  <div>
                    <strong>Envelope-II Financial Bids Sealed (HTTP 403 Access Denied):</strong>{' '}
                    {financialData.error}
                  </div>
                </div>
              ) : (
                <>
                  <div style={{ padding: '10px 14px', borderRadius: 8, background: 'var(--gel-orange-light)', border: '1px solid #F3D1AE', fontSize: 12.5, color: 'var(--gel-orange-dark)' }}>
                    <strong>Two-Envelope Governance Active ({financialData?.reason ?? (canOpenEnvelopeII ? 'Committee Authorized' : 'Protected Stage')}):</strong> Commercial financial quotes remain segregated from Envelope-I technical evaluation.
                  </div>
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Financial / Commercial Check</th>
                          {tenderBidders.map((b) => (
                            <th key={b.id}>{b.bidderName}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {['Financial Turnover', 'EMD / Bid Security'].map((critName) => (
                          <tr key={critName}>
                            <td style={{ fontWeight: 600 }}>{critName}</td>
                            {tenderBidders.map((b) => {
                              const match = b.criteria.find(
                                (c) =>
                                  c.criterionName === critName ||
                                  (critName === 'EMD / Bid Security' && c.criterionName.includes('EMD')),
                              );
                              return (
                                <td key={b.id}>
                                  {match ? (
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                                      <ToneBadge tone={getStatusTone(match.status)}>{match.status}</ToneBadge>
                                      <span style={{ fontSize: 12.5 }}>{match.submittedInfo}</span>
                                    </div>
                                  ) : (
                                    <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>Pending verification</span>
                                  )}
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                        <tr>
                          <td style={{ fontWeight: 600 }}>Price Bid Envelope (Envelope-II BOQ)</td>
                          {tenderBidders.map((b) => {
                            const fItem = financialData?.items.find((x) => x.bidderId === b.id);
                            return (
                              <td key={b.id}>
                                {fItem?.financialBidSummary?.quotedTotalLabel ? (
                                  <div>
                                    <ToneBadge tone="green">{fItem.financialBidSummary.quotedTotalLabel}</ToneBadge>
                                    <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 4 }}>
                                      Docs: {(fItem.financialEnvelopeDocs ?? []).join(', ') || 'Metadata recorded'}
                                    </div>
                                  </div>
                                ) : (
                                  <ToneBadge tone="neutral">{b.hasEnvelopeIIUploaded ? 'Uploaded (Pending Committee Open)' : 'No Envelope-II File'}</ToneBadge>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          ) : (
            <div className="card card-body">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
                <h2 style={{ fontSize: 16 }}>
                  Side-by-Side Comparison — {activeTender?.referenceNo} ({tenderBidders.length} Bidders)
                </h2>
                <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  Advisory matrix only — human committee determines final qualification.
                </span>
              </div>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Comparison Dimension</th>
                      {tenderBidders.map((b) => (
                        <th key={b.id}>
                          <div>{b.bidderName}</div>
                          <div style={{ fontSize: 11, fontWeight: 500, color: 'var(--gel-blue-dark)' }}>
                            {b.overallCompliancePct}% Readiness · {b.evaluationStatus}
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {comparisonCriteria.map((critName) => (
                      <tr key={critName}>
                        <td style={{ fontWeight: 600 }}>{critName}</td>
                        {tenderBidders.map((b) => {
                          const match = b.criteria.find((c) => c.criterionName === critName);
                          return (
                            <td key={b.id} style={{ minWidth: 205 }}>
                              {match ? (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                                  <div><ToneBadge tone={getStatusTone(match.status)}>{match.status}</ToneBadge></div>
                                  <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{match.submittedInfo}</span>
                                  <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Reviewer: <strong>{match.reviewerDecision}</strong></span>
                                </div>
                              ) : (
                                <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>Not evaluated</span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                    <tr>
                      <td style={{ fontWeight: 600 }}>Missing Documents</td>
                      {tenderBidders.map((b) => (
                        <td key={b.id} style={{ fontSize: 12 }}>
                          {b.missingDocuments.length ? b.missingDocuments.join('; ') : 'None detected'}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td style={{ fontWeight: 600 }}>Technical Deviations</td>
                      {tenderBidders.map((b) => (
                        <td key={b.id} style={{ fontSize: 12 }}>
                          {b.technicalDeviations.length ? b.technicalDeviations.join('; ') : 'None declared'}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td style={{ fontWeight: 600 }}>Overall Evaluation Status</td>
                      {tenderBidders.map((b) => (
                        <td key={b.id}>
                          <ToneBadge tone={getStatusTone(b.evaluationStatus)}>{b.evaluationStatus}</ToneBadge>
                        </td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Upload Bidder Modal */}
      <Modal open={uploadOpen} onClose={() => setUploadOpen(false)} title="Upload Bidder Submission Package">
        <form onSubmit={handleUploadBidder} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>Target Existing Tender</label>
            <select
              className="select"
              value={newBidderTenderId || activeTender?.id || ''}
              onChange={(e) => setNewBidderTenderId(e.target.value)}
            >
              {scopedTenders.map((t) => (
                <option key={t.id} value={t.id}>{t.referenceNo} — {t.title}</option>
              ))}
            </select>
          </div>
          <div className="grid-2" style={{ gap: 10 }}>
            <div>
              <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>Envelope Type (2-Envelope Security)</label>
              <select
                className="select"
                value={newBidderEnvelope}
                onChange={(e) => setNewBidderEnvelope(e.target.value as 'Envelope-I' | 'Envelope-II')}
              >
                <option value="Envelope-I">Envelope-I (Techno-Commercial)</option>
                <option value="Envelope-II">Envelope-II (Financial Price BOQ — Sealed)</option>
              </select>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>Attach To Existing Bidder (optional)</label>
              <select
                className="select"
                value={newBidderExistingId}
                onChange={(e) => {
                  setNewBidderExistingId(e.target.value);
                  const found = scopedBidders.find((b) => b.id === e.target.value);
                  if (found) setNewBidderName(found.bidderName);
                }}
              >
                <option value="">-- New Bidder Organization --</option>
                {scopedBidders
                  .filter((b) => b.tenderId === (newBidderTenderId || activeTender?.id))
                  .map((b) => (
                    <option key={b.id} value={b.id}>{b.bidderName}</option>
                  ))}
              </select>
            </div>
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>Bidder Organization Name *</label>
            <input className="input" value={newBidderName} onChange={(e) => setNewBidderName(e.target.value)} required />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>Select Bid Document (PDF / DOCX / XLSX)</label>
            <input
              type="file"
              accept=".pdf,.docx,.doc,.xlsx,.xls"
              className="input"
              onChange={(e) => {
                const f = e.target.files?.[0] ?? null;
                setNewBidderFileObj(f);
                if (f) setNewBidderFile(f.name);
              }}
            />
          </div>
          {!newBidderFileObj && (
            <div>
              <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>Or Fallback File Name *</label>
              <input className="input" value={newBidderFile} onChange={(e) => setNewBidderFile(e.target.value)} required />
            </div>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button type="button" className="btn btn-secondary" onClick={() => setUploadOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-primary"><Upload size={14} /> Upload, Extract &amp; Map</button>
          </div>
        </form>
      </Modal>

      {/* Tender Requirement Matrix Modal (13 Standardized Checks) */}
      <Modal
        open={matrixOpen}
        onClose={() => setMatrixOpen(false)}
        title={`Tender Requirement Matrix — ${activeTender?.referenceNo ?? ''}`}
        subtitle="13 standardized qualification, commercial, statutory, technical, and deviation checks applied to every bidder."
        size="lg"
        footer={<button className="btn btn-primary btn-sm" onClick={() => setMatrixOpen(false)}>Close Matrix</button>}
      >
        {loadingMatrix ? (
          <div style={{ padding: 24, textAlign: 'center', fontSize: 13 }}>Loading tender requirement matrix...</div>
        ) : (
          <div className="table-wrap">
            <table className="data-table table-compact">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Criterion Check</th>
                  <th>Tender Clause</th>
                  <th>Requirement Description</th>
                  <th>Expected Bidder Evidence</th>
                </tr>
              </thead>
              <tbody>
                {matrixItems.map((m, idx) => (
                  <tr key={m.criterionName}>
                    <td>{idx + 1}</td>
                    <td style={{ fontWeight: 700 }}>{m.criterionName}</td>
                    <td className="mono">{m.tenderClause}</td>
                    <td style={{ fontSize: 12.5 }}>{m.requirement}</td>
                    <td style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{m.expectedEvidence}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Modal>

      {/* Submission Document Package Inspector Modal */}
      <Modal
        open={Boolean(inspectedSubmission)}
        onClose={() => setInspectedSubmission(null)}
        title={inspectedSubmission ? `Submitted Package — ${inspectedSubmission.bidderName}` : ''}
        subtitle={inspectedSubmission ? `${inspectedSubmission.vendorCode} · ${inspectedSubmission.fileName}` : ''}
        footer={
          <>
            {inspectedSubmission && (
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  const target = inspectedSubmission;
                  setInspectedSubmission(null);
                  openBidderWorkspace(target);
                }}
              >
                Open Evaluation Matrix
              </button>
            )}
            <button className="btn btn-primary btn-sm" onClick={() => setInspectedSubmission(null)}>Close</button>
          </>
        }
      >
        {inspectedSubmission && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
              Uploaded at <strong>{inspectedSubmission.submittedAt}</strong> · Primary file: <span className="mono">{inspectedSubmission.fileName}</span>
            </div>
            <div style={{ padding: 12, borderRadius: 8, background: 'var(--bg-subtle)', border: '1px solid var(--border-color)' }}>
              <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>DETECTED EVIDENCE VOLUMES</div>
              {inspectedSubmission.criteria.map((c) => (
                <div key={c.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '5px 0', borderBottom: '1px solid var(--border-color)', fontSize: 12.5 }}>
                  <span><strong>{c.evidenceRef}</strong> ({c.criterionName})</span>
                  <span>{c.pageNumber ? `p.${c.pageNumber}` : 'Missing'} · <ToneBadge tone={getStatusTone(c.status)}>{c.status}</ToneBadge></span>
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>

      {/* Criterion Original Evidence Context Modal */}
      <Modal
        open={Boolean(inspectedEvidence)}
        onClose={() => setInspectedEvidence(null)}
        title={inspectedEvidence ? `Source Evidence — ${inspectedEvidence.criterion.criterionName}` : ''}
        subtitle={inspectedEvidence ? `${inspectedEvidence.bidder.bidderName} · ${inspectedEvidence.criterion.evidenceRef}` : ''}
        size="lg"
        footer={
          <button className="btn btn-primary btn-sm" onClick={() => setInspectedEvidence(null)}>Close Evidence</button>
        }
      >
        {inspectedEvidence && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <ToneBadge tone={getStatusTone(inspectedEvidence.criterion.status)}>{inspectedEvidence.criterion.status}</ToneBadge>
              <span className="mono" style={{ fontSize: 12 }}>Clause {inspectedEvidence.criterion.tenderClause}</span>
              <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                Page {inspectedEvidence.criterion.pageNumber ?? 'Missing'}
              </span>
              <ToneBadge tone="neutral">AI Confidence: {inspectedEvidence.criterion.confidenceScore ?? 90}%</ToneBadge>
              {inspectedEvidence.criterion.extractedValue && (
                <ToneBadge tone="blue">Extracted: {inspectedEvidence.criterion.extractedValue}</ToneBadge>
              )}
            </div>
            <div style={{ padding: 12, borderRadius: 8, background: 'var(--bg-subtle)', borderLeft: '3px solid var(--gel-blue)' }}>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--gel-blue-dark)', marginBottom: 4 }}>
                TENDER REQUIREMENT ({inspectedEvidence.criterion.tenderClause})
              </div>
              <div style={{ fontSize: 13 }}>{inspectedEvidence.criterion.requirement}</div>
            </div>
            <div style={{ padding: 14, borderRadius: 8, background: '#FFFFFF', border: '1px solid var(--border-color)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, flexWrap: 'wrap', gap: 8 }}>
                <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-muted)' }}>
                  EXTRACTED BIDDER EVIDENCE ({inspectedEvidence.criterion.evidenceRef}, p.{inspectedEvidence.criterion.pageNumber ?? '-'})
                </span>
                {backendOnline && inspectedEvidence.criterion.sourceDocId && !evidenceExtraction && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={loadingEvidenceDoc}
                    onClick={async () => {
                      setLoadingEvidenceDoc(true);
                      try {
                        const res = await fetchBidderDocExtractionApi(
                          effectiveUser.id,
                          inspectedEvidence.bidder.id,
                          inspectedEvidence.criterion.sourceDocId!,
                        );
                        setEvidenceExtraction(res);
                      } catch {
                        notify('Source document extraction unavailable.', 'error');
                      } finally {
                        setLoadingEvidenceDoc(false);
                      }
                    }}
                  >
                    {loadingEvidenceDoc ? 'Loading...' : 'Verify Against Extracted Source Page'}
                  </button>
                )}
              </div>
              <div style={{ fontSize: 13, lineHeight: 1.55 }}>{inspectedEvidence.criterion.submittedInfo}</div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 8 }}>
                <strong>Evaluation Explanation:</strong> {inspectedEvidence.criterion.explanation}
              </div>
              {evidenceExtraction && (
                <div style={{ marginTop: 10, padding: 10, borderRadius: 6, background: 'var(--bg-subtle)', border: '1px solid var(--border-color)', fontSize: 12 }}>
                  {(() => {
                    const pg =
                      evidenceExtraction.pages.find((x) => x.pageNumber === inspectedEvidence.criterion.pageNumber) ??
                      evidenceExtraction.pages[0];
                    return pg ? (
                      <>
                        <div style={{ fontWeight: 700, color: 'var(--gel-green-dark)', marginBottom: 4 }}>
                          Verified Extracted Page ({evidenceExtraction.fileName} — Page {pg.pageNumber}: {pg.heading})
                        </div>
                        <pre style={{ margin: 0, whiteSpace: 'pre-wrap', fontFamily: 'inherit', maxHeight: 150, overflowY: 'auto' }}>
                          {pg.content}
                        </pre>
                      </>
                    ) : null;
                  })()}
                </div>
              )}
            </div>

            {(canDo('bidder-evaluation-matrix', 'edit') || canDo('bidder-evaluation-matrix', 'approve')) && (
              <div style={{ padding: 12, borderRadius: 8, background: 'var(--bg-hover)', border: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontSize: 12, fontWeight: 700 }}>Reviewer Remarks &amp; Decision</div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    className="input"
                    placeholder="Add reviewer verification remark..."
                    value={evidenceComment}
                    onChange={(e) => setEvidenceComment(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      updateBidderCriterionDecision(
                        inspectedEvidence.bidder.id,
                        inspectedEvidence.criterion.id,
                        inspectedEvidence.criterion.reviewerDecision,
                        inspectedEvidence.criterion.status,
                        evidenceComment,
                      );
                    }}
                  >
                    Save Comment
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};
