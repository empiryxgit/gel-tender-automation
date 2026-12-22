import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Edit3,
  Eye,
  FileText,
  Filter,
  GitBranch,
  HelpCircle,
  MoreHorizontal,
  Plus,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { useAppState } from '../../../context/AppStateContext';
import { downloadBackendDocument } from '../../../services/apiClient';
import { triggerMockFileDownload } from '../../../services/simulationEngine';
import { KnowledgeDocument } from '../../../types';
import { KpiCard, ToneBadge, getStatusTone } from '../../ui/Badges';
import {
  KB_CATEGORY_TABS,
  POLICY_CATEGORIES,
  getExpiryBucket,
  getVersionStatusBucket,
  matchesKbCategory,
  resolveDocPolicyCategory,
} from './knowledgeHelpers';
import {
  EditKnowledgeMetadataModal,
  PolicyRulesGuideModal,
  RetireConfirmModal,
  ReviewDecisionModal,
  UploadKnowledgeModal,
} from './KnowledgeModals';

const PAGE_SIZE = 5;

export const KnowledgeLibraryPage: React.FC = () => {
  const {
    scopedKnowledgeBase,
    policyDashboardStats,
    accessibleDepartments,
    effectiveUser,
    backendOnline,
    kbListFilters,
    setKbListFilters,
    navigateToRoute,
    canDo,
    submitKnowledgeForApproval,
    recordExportAudit,
    notify,
  } = useAppState();

  const canCreate = canDo('kb-library', 'create');
  const canEdit = canDo('kb-library', 'edit');
  const canDelete = canDo('kb-library', 'delete');
  const canApprove = canDo('kb-library', 'approve');
  const canExport = canDo('kb-library', 'export');

  const [docTypeExact, setDocTypeExact] = useState<string>('ALL');
  const [page, setPage] = useState(1);
  const [openMenuDocId, setOpenMenuDocId] = useState<string | null>(null);

  const [guideOpen, setGuideOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [editingDoc, setEditingDoc] = useState<KnowledgeDocument | null>(null);
  const [reviewingState, setReviewingState] = useState<{
    doc: KnowledgeDocument;
    decision: 'Approved' | 'Active' | 'Rejected' | 'Clarification Requested';
  } | null>(null);
  const [retireDoc, setRetireDoc] = useState<KnowledgeDocument | null>(null);

  // Close row dropdown menu on outside click
  useEffect(() => {
    if (!openMenuDocId) return;
    const handler = () => setOpenMenuDocId(null);
    window.addEventListener('click', handler);
    return () => window.removeEventListener('click', handler);
  }, [openMenuDocId]);

  const uniqueAuthorities = useMemo(
    () => Array.from(new Set(scopedKnowledgeBase.map((d) => d.issuingAuthority))).sort(),
    [scopedKnowledgeBase],
  );

  const categoryCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const tab of KB_CATEGORY_TABS) {
      map[tab.id] = scopedKnowledgeBase.filter((d) => matchesKbCategory(d, tab.id)).length;
    }
    return map;
  }, [scopedKnowledgeBase]);

  const filteredDocs = useMemo(() => {
    const q = kbListFilters.search.trim().toLowerCase();
    return scopedKnowledgeBase.filter((doc) => {
      if (!matchesKbCategory(doc, kbListFilters.category)) return false;
      if (docTypeExact !== 'ALL' && resolveDocPolicyCategory(doc) !== docTypeExact && doc.docType !== docTypeExact) return false;
      if (kbListFilters.department !== 'ALL' && doc.department !== kbListFilters.department) return false;
      if (kbListFilters.issuingAuthority !== 'ALL' && doc.issuingAuthority !== kbListFilters.issuingAuthority) return false;
      if (kbListFilters.approvalStatus !== 'ALL' && doc.approvalStatus !== kbListFilters.approvalStatus) return false;
      if (kbListFilters.versionStatus !== 'ALL' && getVersionStatusBucket(doc) !== kbListFilters.versionStatus) {
        return false;
      }
      if (kbListFilters.effectiveDate !== 'ALL') {
        if (kbListFilters.effectiveDate === '2026' && !doc.effectiveDate.startsWith('2026')) return false;
        if (kbListFilters.effectiveDate === '2025' && !doc.effectiveDate.startsWith('2025')) return false;
        if (kbListFilters.effectiveDate === 'Earlier' && (doc.effectiveDate.startsWith('2026') || doc.effectiveDate.startsWith('2025'))) {
          return false;
        }
      }
      if (kbListFilters.expiryWindow !== 'ALL' && getExpiryBucket(doc.expiryDate) !== kbListFilters.expiryWindow) {
        return false;
      }
      if (!q) return true;
      return (
        doc.name.toLowerCase().includes(q) ||
        doc.ruleReference.toLowerCase().includes(q) ||
        doc.issuingAuthority.toLowerCase().includes(q) ||
        doc.department.toLowerCase().includes(q) ||
        doc.summary.toLowerCase().includes(q) ||
        doc.keywords.some((k) => k.toLowerCase().includes(q))
      );
    });
  }, [scopedKnowledgeBase, kbListFilters, docTypeExact]);

  const totalPages = Math.max(1, Math.ceil(filteredDocs.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedDocs = filteredDocs.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  useEffect(() => {
    setPage(1);
  }, [kbListFilters, docTypeExact]);

  const hasActiveFilters =
    kbListFilters.search !== '' ||
    kbListFilters.category !== 'ALL' ||
    docTypeExact !== 'ALL' ||
    kbListFilters.department !== 'ALL' ||
    kbListFilters.issuingAuthority !== 'ALL' ||
    kbListFilters.approvalStatus !== 'ALL' ||
    kbListFilters.versionStatus !== 'ALL' ||
    kbListFilters.effectiveDate !== 'ALL' ||
    kbListFilters.expiryWindow !== 'ALL';

  const resetFilters = () => {
    setDocTypeExact('ALL');
    setKbListFilters({
      search: '',
      category: 'ALL',
      department: 'ALL',
      issuingAuthority: 'ALL',
      approvalStatus: 'ALL',
      versionStatus: 'ALL',
      effectiveDate: 'ALL',
      expiryWindow: 'ALL',
    });
  };

  const handleExportLibrary = () => {
    if (!canExport) return;
    triggerMockFileDownload(
      'GEL_Procurement_Knowledge_Library.csv',
      [
        ['Rule Reference', 'Document Name', 'Category', 'Issuing Authority', 'Department', 'Version', 'Effective Date', 'Approval Status'].join(','),
        ...filteredDocs.map((d) =>
          [
            `"${d.ruleReference}"`,
            `"${d.name.replace(/"/g, '""')}"`,
            `"${d.docType}"`,
            `"${d.issuingAuthority.replace(/"/g, '""')}"`,
            `"${d.department}"`,
            `"${d.version}"`,
            `"${d.effectiveDate}"`,
            `"${d.approvalStatus}"`,
          ].join(','),
        ),
      ].join('\n'),
    );
    recordExportAudit(`Knowledge Library Export (${filteredDocs.length} documents)`, 'KB-LIBRARY');
    notify(`Exported ${filteredDocs.length} knowledge document records`, 'success');
  };

  const handleDownloadSingleDoc = async (doc: KnowledgeDocument) => {
    if (!canExport) return;
    if (backendOnline) {
      try {
        await downloadBackendDocument(effectiveUser.id, `/knowledge/${encodeURIComponent(doc.id)}/download`, doc.fileName);
        recordExportAudit(`Downloaded KB Document (${doc.version})`, doc.ruleReference);
        notify(`Downloaded ${doc.fileName} (${doc.version}) from backend storage`, 'success');
        return;
      } catch (err) {
        notify(`Download failed: ${err instanceof Error ? err.message : 'Unknown error'}`, 'error');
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

  const openWorkspace = (docId: string, tab = 'overview') => {
    navigateToRoute(`/knowledge-base/view/${docId}/${tab}`);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Page Header */}
      <div
        className="page-header"
        style={{
          marginBottom: 0,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          flexWrap: 'wrap',
          gap: 12,
        }}
      >
        <div style={{ flex: '1 1 420px' }}>
          <h1 className="page-title">Centralized Policy Library (Knowledge Base)</h1>
          <p className="page-subtitle">
            Manage global, category-specific, department-specific, statutory, and internal GEL procurement policies with tender-specific applicability evaluation.
          </p>
        </div>
        <div className="page-actions" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            className="btn btn-secondary"
            onClick={() => setGuideOpen(true)}
            style={{ borderColor: '#B8DCF2', background: 'var(--gel-blue-light)', color: 'var(--gel-blue-dark)' }}
          >
            <HelpCircle size={15} /> Policy &amp; Rules Guide
          </button>
          {canExport && (
            <button className="btn btn-secondary" onClick={handleExportLibrary}>
              <Download size={15} /> Export Documents
            </button>
          )}
          {canCreate && (
            <button className="btn btn-primary" onClick={() => setUploadOpen(true)}>
              <Plus size={15} /> Upload Document
            </button>
          )}
        </div>
      </div>

      {/* Policy Applicability Dashboard Summary Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: 12 }}>
        <KpiCard
          label="Total Policies"
          value={policyDashboardStats.totalPolicies}
          sublabel="Centralized library inventory"
          icon={<BookOpen size={19} />}
          accentColor="var(--gel-blue)"
          onClick={() => resetFilters()}
        />
        <KpiCard
          label="Active Policies"
          value={policyDashboardStats.activePolicies}
          sublabel="Approved & Active authoritative rules"
          icon={<ShieldCheck size={19} />}
          accentColor="var(--gel-green)"
          onClick={() => setKbListFilters((prev) => ({ ...prev, approvalStatus: 'Active' }))}
        />
        <KpiCard
          label="Draft Policies"
          value={policyDashboardStats.draftPolicies}
          sublabel="Excluded until approved"
          icon={<Edit3 size={19} />}
          accentColor="#64748B"
          onClick={() => setKbListFilters((prev) => ({ ...prev, approvalStatus: 'Draft' }))}
        />
        <KpiCard
          label="Pending Approval"
          value={policyDashboardStats.pendingApprovalPolicies}
          sublabel="Submitted for Reviewer sign-off"
          icon={<Clock size={19} />}
          accentColor="var(--gel-orange)"
          onClick={() => setKbListFilters((prev) => ({ ...prev, approvalStatus: 'Submitted for Review' }))}
        />
        <KpiCard
          label="Expired / Superseded"
          value={policyDashboardStats.expiredOrSupersededPolicies}
          sublabel="Historical & archived versions"
          icon={<FileText size={19} />}
          accentColor="#475569"
          onClick={() => setKbListFilters((prev) => ({ ...prev, versionStatus: 'Superseded / Retired', approvalStatus: 'ALL' }))}
        />
        <KpiCard
          label="Requiring Applicability Review"
          value={policyDashboardStats.requiringApplicabilityReview}
          sublabel="Flagged across active tenders"
          icon={<Sparkles size={19} />}
          accentColor="#B95D0C"
          onClick={() => navigateToRoute('/tenders/view/tnd-scn-c-special/policy-applicability')}
        />
      </div>

      {/* Category Tabs + Search & Multi-Filters */}
      <div className="card" style={{ padding: 16 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
            borderBottom: '1px solid var(--border-color)',
            paddingBottom: 12,
            marginBottom: 14,
          }}
        >
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }} role="tablist" aria-label="Knowledge document categories">
            {KB_CATEGORY_TABS.map((tab) => {
              const active = kbListFilters.category === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`btn btn-sm ${active ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setKbListFilters((prev) => ({ ...prev, category: tab.id }))}
                >
                  <span>{tab.label}</span>
                  <span
                    style={{
                      fontSize: 11,
                      padding: '1px 6px',
                      borderRadius: 999,
                      background: active ? 'rgba(255,255,255,0.22)' : 'var(--bg-subtle)',
                      color: active ? '#FFFFFF' : 'var(--text-secondary)',
                      fontWeight: 700,
                    }}
                  >
                    {categoryCounts[tab.id] ?? 0}
                  </span>
                </button>
              );
            })}
          </div>
          {hasActiveFilters && (
            <button className="btn btn-ghost btn-sm" onClick={resetFilters}>
              <RotateCcw size={13} /> Clear All Filters
            </button>
          )}
        </div>

        {/* Search + 7 Filters */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 10, marginBottom: 10 }}>
          <div style={{ position: 'relative' }}>
            <Search
              size={14}
              style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }}
            />
            <input
              className="input"
              style={{ paddingLeft: 32 }}
              placeholder="Search document name, rule reference, authority, dept, or keywords..."
              value={kbListFilters.search}
              onChange={(e) => setKbListFilters((prev) => ({ ...prev, search: e.target.value }))}
            />
          </div>

          <select
            className="select"
            aria-label="Filter by policy category"
            value={docTypeExact}
            onChange={(e) => setDocTypeExact(e.target.value)}
          >
            <option value="ALL">All Policy Categories</option>
            {POLICY_CATEGORIES.map((pc) => (
              <option key={pc} value={pc}>
                {pc}
              </option>
            ))}
          </select>

          <select
            className="select"
            aria-label="Filter by department"
            value={kbListFilters.department}
            onChange={(e) => setKbListFilters((prev) => ({ ...prev, department: e.target.value }))}
          >
            <option value="ALL">All Accessible Departments</option>
            <option value="All Departments">Organization-Wide (All Depts)</option>
            {accessibleDepartments.map((d) => (
              <option key={d.id} value={d.name}>
                {d.name}
              </option>
            ))}
          </select>

          <select
            className="select"
            aria-label="Filter by issuing authority"
            value={kbListFilters.issuingAuthority}
            onChange={(e) => setKbListFilters((prev) => ({ ...prev, issuingAuthority: e.target.value }))}
          >
            <option value="ALL">All Issuing Authorities</option>
            {uniqueAuthorities.map((auth) => (
              <option key={auth} value={auth}>
                {auth}
              </option>
            ))}
          </select>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: 10 }}>
          <select
            className="select"
            aria-label="Filter by approval status"
            value={kbListFilters.approvalStatus}
            onChange={(e) => setKbListFilters((prev) => ({ ...prev, approvalStatus: e.target.value }))}
          >
            <option value="ALL">All Lifecycle Statuses</option>
            <option value="Active">Active</option>
            <option value="Approved">Approved</option>
            <option value="Draft">Draft</option>
            <option value="Submitted for Review">Submitted for Review</option>
            <option value="Under Review">Under Review</option>
            <option value="Clarification Requested">Clarification Requested</option>
            <option value="Superseded">Superseded</option>
            <option value="Expired">Expired</option>
            <option value="Archived">Archived</option>
            <option value="Rejected">Rejected</option>
            <option value="Retired">Retired</option>
          </select>

          <select
            className="select"
            aria-label="Filter by version status"
            value={kbListFilters.versionStatus}
            onChange={(e) => setKbListFilters((prev) => ({ ...prev, versionStatus: e.target.value }))}
          >
            <option value="ALL">All Version Statuses</option>
            <option value="Current Approved">Current Approved</option>
            <option value="Under Review / Pending">Under Review / Pending</option>
            <option value="Superseded / Retired">Superseded / Retired</option>
          </select>

          <select
            className="select"
            aria-label="Filter by effective date"
            value={kbListFilters.effectiveDate}
            onChange={(e) => setKbListFilters((prev) => ({ ...prev, effectiveDate: e.target.value }))}
          >
            <option value="ALL">All Effective Dates</option>
            <option value="2026">Effective 2026</option>
            <option value="2025">Effective 2025</option>
            <option value="Earlier">2024 &amp; Earlier</option>
          </select>

          <select
            className="select"
            aria-label="Filter by expiry or review date"
            value={kbListFilters.expiryWindow}
            onChange={(e) => setKbListFilters((prev) => ({ ...prev, expiryWindow: e.target.value }))}
          >
            <option value="ALL">All Expiry / Review Windows</option>
            <option value="Expiring Soon">Expiring Within 90 Days</option>
            <option value="Active (>90d)">Active (&gt;90 Days / Ongoing)</option>
            <option value="Expired">Review Overdue / Expired</option>
          </select>
        </div>
      </div>

      {/* Document Listing Table */}
      <div className="card" style={{ overflow: 'visible' }}>
        <div
          style={{
            padding: '12px 16px',
            borderBottom: '1px solid var(--border-color)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 8,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5, fontWeight: 700 }}>
            <Filter size={15} color="var(--gel-blue)" />
            <span>
              Knowledge Documents ({filteredDocs.length} matching of {scopedKnowledgeBase.length})
            </span>
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
            Only <strong>Approved</strong> &amp; <strong>Applicable</strong> documents act as authoritative RAG compliance rules.
          </div>
        </div>

        {paginatedDocs.length === 0 ? (
          <div style={{ padding: '48px 24px', textAlign: 'center' }}>
            <FileText size={34} color="var(--text-muted)" style={{ margin: '0 auto 10px' }} />
            <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 4 }}>No matching knowledge documents found</div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 14 }}>
              Try adjusting your search query, category tab, or department filters.
            </div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
              {hasActiveFilters && (
                <button className="btn btn-secondary btn-sm" onClick={resetFilters}>
                  Reset All Filters
                </button>
              )}
              {canCreate && (
                <button className="btn btn-primary btn-sm" onClick={() => setUploadOpen(true)}>
                  <Upload size={14} /> Upload New Document
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="table-wrap" style={{ overflowX: 'auto' }}>
            <table className="data-table table-compact">
              <thead>
                <tr>
                  <th style={{ minWidth: 165, maxWidth: 195 }}>Document Name</th>
                  <th>Category</th>
                  <th>Rule / Reference Number</th>
                  <th style={{ maxWidth: 145 }}>Issuing Authority</th>
                  <th>Applicable Department</th>
                  <th>Version</th>
                  <th style={{ width: 92 }}>Effective Date</th>
                  <th>Approval Status</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {paginatedDocs.map((doc) => {
                  const canSubmit = canEdit && ['Uploaded', 'Draft', 'Clarification Requested', 'Rejected'].includes(doc.approvalStatus);
                  const canReview = canApprove && doc.approvalStatus !== 'Retired';

                  return (
                    <tr key={doc.id}>
                      <td style={{ maxWidth: 195 }}>
                        <button
                          type="button"
                          onClick={() => openWorkspace(doc.id, 'overview')}
                          style={{
                            background: 'none',
                            border: 'none',
                            padding: 0,
                            textAlign: 'left',
                            fontWeight: 600,
                            fontSize: 13,
                            color: 'var(--gel-blue-dark)',
                            cursor: 'pointer',
                            lineHeight: 1.35,
                          }}
                        >
                          {doc.name}
                        </button>
                        <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
                          {doc.fileFormat} · Owner: {doc.owner}
                          {doc.processingStatus && doc.processingStatus !== 'Processed' && (
                            <span style={{ marginLeft: 6, fontWeight: 600, color: doc.processingStatus === 'Failed' ? 'var(--gel-red)' : 'var(--gel-blue-dark)' }}>
                              · [{doc.processingStatus}]
                            </span>
                          )}
                        </div>
                      </td>
                      <td>
                        <ToneBadge tone="blue">{resolveDocPolicyCategory(doc)}</ToneBadge>
                        {doc.minValueCr != null && (
                          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 3 }}>
                            Threshold &ge; INR {doc.minValueCr} Cr
                          </div>
                        )}
                      </td>
                      <td>
                        <span style={{ fontFamily: 'ui-monospace, monospace', fontSize: 12, fontWeight: 600 }}>
                          {doc.ruleReference}
                        </span>
                      </td>
                      <td style={{ fontSize: 12, maxWidth: 145 }}>{doc.issuingAuthority}</td>
                      <td>
                        <span style={{ fontSize: 12, fontWeight: 500 }}>{doc.department}</span>
                      </td>
                      <td>
                        <ToneBadge tone="neutral">{doc.version}</ToneBadge>
                      </td>
                      <td style={{ fontSize: 12.5, whiteSpace: 'nowrap' }}>{doc.effectiveDate}</td>
                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 3, alignItems: 'flex-start' }}>
                          <ToneBadge tone={getStatusTone(doc.approvalStatus)}>{doc.approvalStatus}</ToneBadge>
                          {(doc.approvalStatus === 'Approved' || doc.approvalStatus === 'Active') && (
                            <span style={{ fontSize: 10.5, color: 'var(--gel-green-dark)', fontWeight: 600 }}>
                              Authoritative
                            </span>
                          )}
                        </div>
                      </td>
                      <td style={{ textAlign: 'right', whiteSpace: 'nowrap', position: 'relative' }}>
                        <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'stretch', gap: 4, minWidth: 112 }}>
                          <button
                            className="btn btn-secondary btn-sm"
                            style={{ justifyContent: 'center' }}
                            onClick={() => openWorkspace(doc.id, 'overview')}
                          >
                            <Eye size={13} /> View Document
                          </button>
                          <div style={{ position: 'relative' }} onClick={(e) => e.stopPropagation()}>
                            <button
                              className="btn btn-secondary btn-sm"
                              style={{ width: '100%', justifyContent: 'center' }}
                              aria-label={`More actions for ${doc.name}`}
                              aria-expanded={openMenuDocId === doc.id}
                              onClick={() => setOpenMenuDocId((prev) => (prev === doc.id ? null : doc.id))}
                            >
                              <MoreHorizontal size={14} /> Actions
                            </button>
                            {openMenuDocId === doc.id && (
                              <div
                                role="menu"
                                style={{
                                  position: 'absolute',
                                  right: 0,
                                  top: 'calc(100% + 4px)',
                                  minWidth: 205,
                                  background: '#FFFFFF',
                                  border: '1px solid var(--border-color)',
                                  borderRadius: 10,
                                  boxShadow: '0 10px 26px rgba(15, 23, 42, 0.14)',
                                  padding: 6,
                                  zIndex: 40,
                                  display: 'flex',
                                  flexDirection: 'column',
                                  gap: 2,
                                  textAlign: 'left',
                                }}
                              >
                                <button
                                  type="button"
                                  role="menuitem"
                                  className="btn btn-ghost btn-sm"
                                  style={{ justifyContent: 'flex-start' }}
                                  onClick={() => {
                                    setOpenMenuDocId(null);
                                    openWorkspace(doc.id, 'versions');
                                  }}
                                >
                                  <GitBranch size={13} /> View Versions
                                </button>
                                {canEdit && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    className="btn btn-ghost btn-sm"
                                    style={{ justifyContent: 'flex-start' }}
                                    onClick={() => {
                                      setOpenMenuDocId(null);
                                      setEditingDoc(doc);
                                    }}
                                  >
                                    <Edit3 size={13} /> Edit Metadata
                                  </button>
                                )}
                                {canSubmit && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    className="btn btn-ghost btn-sm"
                                    style={{ justifyContent: 'flex-start', color: 'var(--gel-blue-dark)' }}
                                    onClick={() => {
                                      setOpenMenuDocId(null);
                                      submitKnowledgeForApproval(doc.id);
                                    }}
                                  >
                                    <Send size={13} /> Submit for Approval
                                  </button>
                                )}
                                {canReview && (
                                  <>
                                    <button
                                      type="button"
                                      role="menuitem"
                                      className="btn btn-ghost btn-sm"
                                      style={{ justifyContent: 'flex-start', color: 'var(--gel-green-dark)' }}
                                      onClick={() => {
                                        setOpenMenuDocId(null);
                                        setReviewingState({ doc, decision: 'Approved' });
                                      }}
                                    >
                                      <CheckCircle2 size={13} /> Approve
                                    </button>
                                    <button
                                      type="button"
                                      role="menuitem"
                                      className="btn btn-ghost btn-sm"
                                      style={{ justifyContent: 'flex-start', color: 'var(--gel-red)' }}
                                      onClick={() => {
                                        setOpenMenuDocId(null);
                                        setReviewingState({ doc, decision: 'Rejected' });
                                      }}
                                    >
                                      <Trash2 size={13} /> Reject
                                    </button>
                                  </>
                                )}
                                {canExport && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    className="btn btn-ghost btn-sm"
                                    style={{ justifyContent: 'flex-start' }}
                                    onClick={() => {
                                      setOpenMenuDocId(null);
                                      handleDownloadSingleDoc(doc);
                                    }}
                                  >
                                    <Download size={13} /> Download
                                  </button>
                                )}
                                {canDelete && doc.approvalStatus !== 'Retired' && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    className="btn btn-ghost btn-sm"
                                    style={{ justifyContent: 'flex-start', color: 'var(--gel-orange-dark)' }}
                                    onClick={() => {
                                      setOpenMenuDocId(null);
                                      setRetireDoc(doc);
                                    }}
                                  >
                                    <Trash2 size={13} /> Retire Document
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination Footer */}
        {filteredDocs.length > 0 && (
          <div
            style={{
              padding: '12px 16px',
              borderTop: '1px solid var(--border-color)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 10,
              fontSize: 12.5,
              color: 'var(--text-secondary)',
            }}
          >
            <div>
              Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filteredDocs.length)} of {filteredDocs.length} documents
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <button
                className="btn btn-secondary btn-sm"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft size={14} /> Previous
              </button>
              <span style={{ padding: '0 8px', fontWeight: 600, color: 'var(--text-primary)' }}>
                Page {safePage} of {totalPages}
              </span>
              <button
                className="btn btn-secondary btn-sm"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Next <ChevronRight size={14} />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Modals */}
      <PolicyRulesGuideModal open={guideOpen} onClose={() => setGuideOpen(false)} />
      <UploadKnowledgeModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        onUploaded={(newId) => openWorkspace(newId, 'overview')}
      />
      <EditKnowledgeMetadataModal doc={editingDoc} onClose={() => setEditingDoc(null)} />
      <ReviewDecisionModal
        doc={reviewingState?.doc ?? null}
        initialDecision={reviewingState?.decision}
        onClose={() => setReviewingState(null)}
      />
      <RetireConfirmModal doc={retireDoc} onClose={() => setRetireDoc(null)} />
    </div>
  );
};
