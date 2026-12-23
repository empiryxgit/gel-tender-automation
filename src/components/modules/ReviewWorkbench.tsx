import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Edit3,
  Eye,
  HelpCircle,
  Lock,
  RotateCcw,
  Sparkles,
  Users,
  XCircle,
} from 'lucide-react';
import { useAppState } from '../../context/AppStateContext';
import { triggerMockFileDownload } from '../../services/simulationEngine';
import { ComplianceFinding, ReviewerStatus } from '../../types';
import { Modal, ToneBadge, getSeverityTone, getStatusTone } from '../ui/Badges';

interface ApprovalQueueItem {
  id: string;
  kind: 'finding' | 'kb' | 'bidder' | 'conflict';
  recordRef: string;
  tenderOrDept: string;
  submittedBy: string;
  submissionDate: string;
  summary: string;
  status: string;
  sourceId: string;
  tenderId?: string;
}

export const ReviewWorkbench: React.FC = () => {
  const {
    activeRoute,
    navigateToRoute,
    effectiveUser,
    accessibleDepartments,
    scopedTenders,
    scopedFindings,
    scopedBidders,
    scopedKnowledgeBase,
    canViewMenu,
    canDo,
    updateFindingReview,
    addFindingComment,
    reviewKnowledgeDoc,
    updateBidderCriterionDecision,
    resolvePolicyConflict,
    recordExportAudit,
    notify,
  } = useAppState();

  const [selectedFindingId, setSelectedFindingId] = useState<string>('');
  const [selectedApprovalId, setSelectedApprovalId] = useState<string>('');
  const [assigneeFilterMode, setAssigneeFilterMode] = useState<'ALL' | 'MINE'>('ALL');
  const [remarks, setRemarks] = useState('');
  const [approvalRemarks, setApprovalRemarks] = useState('');

  const [editModalFinding, setEditModalFinding] = useState<ComplianceFinding | null>(null);
  const [editDesc, setEditDesc] = useState('');
  const [editCorrection, setEditCorrection] = useState('');

  const [historyInspectFinding, setHistoryInspectFinding] = useState<ComplianceFinding | null>(null);

  const activeTab: 'pending' | 'approval' | 'history' =
    activeRoute === '/reviews/history'
      ? 'history'
      : activeRoute === '/reviews/approval'
        ? 'approval'
        : canViewMenu('review-pending')
          ? 'pending'
          : canViewMenu('review-approval')
            ? 'approval'
            : 'history';

  const currentMenuId =
    activeTab === 'history'
      ? 'review-history'
      : activeTab === 'approval'
        ? 'review-approval'
        : 'review-pending';

  const pendingFindings = useMemo(() => {
    return scopedFindings.filter((f) => {
      const isPending = ['Pending Review', 'Further Review', 'Clarification Requested'].includes(f.reviewerStatus);
      if (!isPending) return false;
      if (assigneeFilterMode === 'MINE') {
        return f.assignedReviewer.toLowerCase() === effectiveUser.name.toLowerCase();
      }
      return true;
    });
  }, [scopedFindings, assigneeFilterMode, effectiveUser.name]);

  const myAssignedCount = useMemo(
    () =>
      scopedFindings.filter(
        (f) =>
          ['Pending Review', 'Further Review', 'Clarification Requested'].includes(f.reviewerStatus) &&
          f.assignedReviewer.toLowerCase() === effectiveUser.name.toLowerCase(),
      ).length,
    [scopedFindings, effectiveUser.name],
  );

  const allPendingCount = useMemo(
    () =>
      scopedFindings.filter((f) =>
        ['Pending Review', 'Further Review', 'Clarification Requested'].includes(f.reviewerStatus),
      ).length,
    [scopedFindings],
  );

  const approvalQueueItems = useMemo<ApprovalQueueItem[]>(() => {
    const items: ApprovalQueueItem[] = [];

    scopedFindings
      .filter((f) => ['Pending Review', 'Further Review', 'Clarification Requested'].includes(f.reviewerStatus))
      .forEach((f) => {
        const t = scopedTenders.find((item) => item.id === f.tenderId);
        items.push({
          id: `app-fnd-${f.id}`,
          kind: 'finding',
          recordRef: f.id,
          tenderOrDept: t?.referenceNo ?? f.tenderId,
          submittedBy: t?.assignedOfficer ?? 'Compliance Intake',
          submissionDate: t?.lastUpdated ?? '2026-12-18',
          summary: `[${f.severity}] ${f.category}: ${f.description}`,
          status: f.reviewerStatus,
          sourceId: f.id,
        });
      });

    scopedTenders.forEach((t) => {
      (t.policyConflicts ?? [])
        .filter((cf) => ['Requires Review', 'Assigned', 'Escalated'].includes(cf.status))
        .forEach((cf) => {
          items.push({
            id: `app-cnf-${cf.id}`,
            kind: 'conflict',
            recordRef: cf.policyReference,
            tenderOrDept: t.referenceNo,
            submittedBy: cf.assignedReviewer || t.assignedOfficer,
            submissionDate: t.lastUpdated,
            summary: `[Policy Conflict: ${cf.severity}] ${cf.conflictType} — ${cf.description}`,
            status: cf.status,
            sourceId: cf.id,
            tenderId: t.id,
          });
        });
    });

    scopedKnowledgeBase
      .filter((kb) => ['Submitted for Review', 'Under Review', 'Uploaded', 'Clarification Requested'].includes(kb.approvalStatus))
      .forEach((kb) => {
        items.push({
          id: `app-kb-${kb.id}`,
          kind: 'kb',
          recordRef: kb.ruleReference,
          tenderOrDept: kb.department,
          submittedBy: kb.uploadedBy,
          submissionDate: kb.lastUpdated,
          summary: `KB (${kb.version}): ${kb.name}`,
          status: kb.approvalStatus,
          sourceId: kb.id,
        });
      });

    scopedBidders
      .filter((b) => b.evaluationStatus !== 'Approved')
      .forEach((b) => {
        const t = scopedTenders.find((item) => item.id === b.tenderId);
        items.push({
          id: `app-bid-${b.id}`,
          kind: 'bidder',
          recordRef: b.vendorCode,
          tenderOrDept: t?.referenceNo ?? b.tenderId,
          submittedBy: t?.assignedOfficer ?? 'Evaluator',
          submissionDate: b.submittedAt,
          summary: `Bidder Evaluation (${b.overallCompliancePct}%): ${b.bidderName}`,
          status: b.evaluationStatus,
          sourceId: b.id,
        });
      });

    return items;
  }, [scopedFindings, scopedKnowledgeBase, scopedBidders, scopedTenders]);

  const historyFindings = useMemo(
    () => scopedFindings.filter((f) => ['Accepted', 'Rejected', 'Closed'].includes(f.reviewerStatus)),
    [scopedFindings],
  );

  const activeFinding =
    pendingFindings.find((f) => f.id === selectedFindingId) ?? pendingFindings[0];
  const activeTender = scopedTenders.find((t) => t.id === activeFinding?.tenderId);

  const activeApprovalItem =
    approvalQueueItems.find((i) => i.id === selectedApprovalId) ?? approvalQueueItems[0];

  const aiCompletedCount = scopedTenders.filter(
    (t) => t.analysisStatus !== 'Not Started' && t.analysisStatus !== 'Analyzing',
  ).length;
  const humanApprovedCount = scopedTenders.filter((t) => t.analysisStatus === 'Approved').length;

  const applyPendingDecision = (status: ReviewerStatus) => {
    if (!activeFinding) return;
    if ((status === 'Rejected' || status === 'Clarification Requested') && !remarks.trim()) {
      notify('Please enter remarks explaining your rejection or clarification request.', 'warning');
      return;
    }
    const ok = updateFindingReview(
      activeFinding.id,
      {
        reviewerStatus: status,
        reviewerRemarks: remarks.trim() || activeFinding.reviewerRemarks,
      },
      currentMenuId,
    );
    if (ok && remarks.trim()) {
      addFindingComment(activeFinding.id, `[${status}] ${remarks.trim()}`);
      setRemarks('');
    }
  };

  const applyApprovalQueueAction = (action: 'Approve' | 'Reject' | 'Clarification' | 'Return') => {
    if (!activeApprovalItem) return;
    if (action !== 'Approve' && !approvalRemarks.trim()) {
      notify('Comments are required when rejecting, requesting clarification, or returning for correction.', 'warning');
      return;
    }
    const comment = approvalRemarks.trim() || 'Verified and approved by authorized reviewer.';

    if (activeApprovalItem.kind === 'finding') {
      const targetStatus: ReviewerStatus =
        action === 'Approve'
          ? 'Accepted'
          : action === 'Reject'
            ? 'Rejected'
            : action === 'Clarification'
              ? 'Clarification Requested'
              : 'Further Review';
      const ok = updateFindingReview(
        activeApprovalItem.sourceId,
        { reviewerStatus: targetStatus, reviewerRemarks: comment },
        'review-approval',
      );
      if (ok) {
        addFindingComment(activeApprovalItem.sourceId, `[Approval Queue: ${action}] ${comment}`);
        setApprovalRemarks('');
      }
      return;
    }

    if (activeApprovalItem.kind === 'kb') {
      if (!canDo('kb-library', 'approve')) {
        notify('Access Denied: Knowledge Base approval permission required.', 'error');
        return;
      }
      const decision =
        action === 'Approve' ? 'Approved' : action === 'Reject' ? 'Rejected' : 'Clarification Requested';
      if (reviewKnowledgeDoc(activeApprovalItem.sourceId, decision, comment)) {
        setApprovalRemarks('');
      }
      return;
    }

    if (activeApprovalItem.kind === 'conflict' && activeApprovalItem.tenderId) {
      const targetConflictStatus =
        action === 'Approve'
          ? 'Resolved - Policy Enforced'
          : action === 'Return'
            ? 'Escalated'
            : 'Requires Review';
      if (
        resolvePolicyConflict(activeApprovalItem.tenderId, activeApprovalItem.sourceId, {
          status: targetConflictStatus,
          resolutionJustification: comment,
        })
      ) {
        setApprovalRemarks('');
      }
      return;
    }

    if (activeApprovalItem.kind === 'bidder') {
      const bidder = scopedBidders.find((b) => b.id === activeApprovalItem.sourceId);
      const firstCrit = bidder?.criteria[0];
      if (!bidder || !firstCrit) return;
      const decision =
        action === 'Approve'
          ? 'Verified Pass'
          : action === 'Clarification' || action === 'Return'
            ? 'Clarification Sent'
            : 'Flagged for Committee';
      if (updateBidderCriterionDecision(bidder.id, firstCrit.id, decision)) {
        setApprovalRemarks('');
      }
    }
  };

  const handleExportReviews = () => {
    if (!canDo(currentMenuId, 'export')) {
      notify('Access Denied: Export permission required.', 'error');
      return;
    }
    const list = activeTab === 'history' ? historyFindings : pendingFindings;
    const csv = [
      ['Review Ref', 'Finding ID', 'Tender', 'Category', 'Severity', 'Reviewer', 'Status', 'Remarks'],
      ...list.map((f) => [
        `REV-${f.id}`,
        f.id,
        scopedTenders.find((t) => t.id === f.tenderId)?.referenceNo ?? f.tenderId,
        f.category,
        f.severity,
        f.assignedReviewer,
        f.reviewerStatus,
        f.reviewerRemarks ?? '',
      ]),
    ]
      .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    triggerMockFileDownload(`GEL_${activeTab}_Reviews.csv`, csv, 'text/csv;charset=utf-8');
    recordExportAudit(`Review ${activeTab} CSV`);
    notify('Exported review records CSV', 'success');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 700, color: 'var(--gel-blue-dark)' }}>
            Human Review &amp; Approval Workbench
          </h1>
          <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', marginTop: 2 }}>
            Manage assigned pending reviews, multi-module approval decisions, and auditable review history.
          </p>
        </div>

        {canDo(currentMenuId, 'export') && (
          <button className="btn btn-secondary btn-sm" onClick={handleExportReviews}>
            <Download size={14} /> Export Review Records
          </button>
        )}
      </div>

      {/* Submenu Tabs */}
      <div className="card">
        <div className="tabs" role="tablist" aria-label="Review management views" style={{ padding: '0 16px' }}>
          {canViewMenu('review-pending') && (
            <button
              role="tab"
              aria-selected={activeTab === 'pending'}
              className={`tab-btn ${activeTab === 'pending' ? 'active' : ''}`}
              onClick={() => navigateToRoute('/reviews/pending')}
            >
              Pending Reviews ({allPendingCount})
            </button>
          )}
          {canViewMenu('review-approval') && (
            <button
              role="tab"
              aria-selected={activeTab === 'approval'}
              className={`tab-btn ${activeTab === 'approval' ? 'active' : ''}`}
              onClick={() => navigateToRoute('/reviews/approval')}
            >
              Approval Queue ({approvalQueueItems.length})
            </button>
          )}
          {canViewMenu('review-history') && (
            <button
              role="tab"
              aria-selected={activeTab === 'history'}
              className={`tab-btn ${activeTab === 'history' ? 'active' : ''}`}
              onClick={() => navigateToRoute('/reviews/history')}
            >
              Review History ({historyFindings.length})
            </button>
          )}
        </div>
      </div>

      {/* Dual Stage Indicator */}
      <div className="grid-2">
        <div className="card card-body" style={{ borderLeft: '4px solid var(--gel-blue)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>STAGE A: AUTOMATED COMPLIANCE SCAN COMPLETION</div>
            <div style={{ fontSize: 20, fontWeight: 700, marginTop: 4 }}>{aiCompletedCount} / {scopedTenders.length} Scoped Tenders</div>
          </div>
          <Sparkles size={26} color="var(--gel-blue)" />
        </div>

        <div className="card card-body" style={{ borderLeft: '4px solid var(--gel-green)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>STAGE B: HUMAN REVIEW SIGN-OFF</div>
            <div style={{ fontSize: 20, fontWeight: 700, marginTop: 4 }}>{humanApprovedCount} / {scopedTenders.length} Tenders Approved</div>
          </div>
          <ClipboardCheck size={26} color="var(--gel-green)" />
        </div>
      </div>

      {/* =================================================================== */}
      {/* TAB 1: PENDING REVIEWS (ASSIGNED REVIEWER WORK QUEUE)               */}
      {/* =================================================================== */}
      {activeTab === 'pending' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="card">
            <div className="card-header">
              <div>
                <h2 style={{ fontSize: 15.5 }}>Pending Compliance Review Queue ({pendingFindings.length})</h2>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className={`btn btn-sm ${assigneeFilterMode === 'MINE' ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setAssigneeFilterMode('MINE')}
                >
                  Assigned to Me ({myAssignedCount})
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${assigneeFilterMode === 'ALL' ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setAssigneeFilterMode('ALL')}
                >
                  All Scoped Pending ({allPendingCount})
                </button>
              </div>
            </div>

            {pendingFindings.length === 0 ? (
              <div className="card-body" style={{ textAlign: 'center', padding: 32, color: 'var(--text-secondary)' }}>
                No pending compliance review items for the selected filter.
              </div>
            ) : (
              <div className="table-wrap">
                <table className="data-table table-compact">
                  <thead>
                    <tr>
                      <th>Review Ref</th>
                      <th>Tender</th>
                      <th>Finding Ref</th>
                      <th>Department</th>
                      <th>Submitted By</th>
                      <th>Assigned Reviewer</th>
                      <th>Priority</th>
                      <th>Due Date</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pendingFindings.map((f) => {
                      const t = scopedTenders.find((item) => item.id === f.tenderId);
                      const deptName = accessibleDepartments.find((d) => d.id === t?.departmentId)?.name ?? '-';
                      const priority = f.severity === 'Critical' ? 'Urgent' : f.severity === 'Major' ? 'High' : 'Normal';
                      const selected = activeFinding?.id === f.id;
                      return (
                        <tr
                          key={f.id}
                          onClick={() => setSelectedFindingId(f.id)}
                          style={{
                            cursor: 'pointer',
                            background: selected ? 'var(--gel-blue-light)' : undefined,
                          }}
                        >
                          <td className="mono" style={{ fontWeight: 700, color: 'var(--gel-blue-dark)' }}>REV-{f.id}</td>
                          <td className="mono" style={{ whiteSpace: 'nowrap' }}>{t?.referenceNo ?? f.tenderId}</td>
                          <td>
                            <div className="mono" style={{ fontWeight: 600 }}>{f.id}</div>
                            <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>{f.category}</div>
                          </td>
                          <td>{deptName}</td>
                          <td>{t?.assignedOfficer ?? '-'}</td>
                          <td style={{ fontWeight: 600 }}>{f.assignedReviewer}</td>
                          <td>
                            <ToneBadge tone={priority === 'Urgent' ? 'red' : priority === 'High' ? 'orange' : 'blue'}>
                              {priority}
                            </ToneBadge>
                          </td>
                          <td style={{ whiteSpace: 'nowrap' }}>{t?.submissionDeadline ?? '2026-12-22'}</td>
                          <td><ToneBadge tone={getStatusTone(f.reviewerStatus)}>{f.reviewerStatus}</ToneBadge></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {activeFinding && (
            <div className="card">
              <div className="card-header">
                <div>
                  <h2 style={{ fontSize: 15 }}>Review Decision — REV-{activeFinding.id} ({activeFinding.id})</h2>
                  {activeTender && <div className="mono" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{activeTender.referenceNo} · {activeTender.title}</div>}
                </div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <ToneBadge tone={getSeverityTone(activeFinding.severity)}>{activeFinding.severity}</ToneBadge>
                  <ToneBadge tone={getStatusTone(activeFinding.reviewerStatus)}>{activeFinding.reviewerStatus}</ToneBadge>
                  {canDo(currentMenuId, 'edit') && (
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        setEditModalFinding(activeFinding);
                        setEditDesc(activeFinding.description);
                        setEditCorrection(activeFinding.suggestedCorrection);
                      }}
                    >
                      <Edit3 size={14} /> Modify Finding
                    </button>
                  )}
                </div>
              </div>

              <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <p style={{ fontSize: 13.5, fontWeight: 500 }}>{activeFinding.description}</p>
                <div className="grid-2" style={{ gap: 12 }}>
                  <div style={{ padding: 12, borderRadius: 8, background: 'var(--bg-subtle)', borderLeft: '3px solid var(--gel-blue)' }}>
                    <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--gel-blue-dark)', marginBottom: 3 }}>
                      EVIDENCE ({activeFinding.documentRef} · {activeFinding.clauseNumber}, p.{activeFinding.pageNumber})
                    </div>
                    <p style={{ fontSize: 13 }}>{activeFinding.supportingEvidence}</p>
                  </div>

                  <div style={{ padding: 12, borderRadius: 8, background: 'var(--gel-green-light)', borderLeft: '3px solid var(--gel-green)' }}>
                    <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--gel-green-dark)', marginBottom: 3 }}>PROPOSED REMEDIATION</div>
                    <p style={{ fontSize: 13 }}>{activeFinding.suggestedCorrection}</p>
                  </div>
                </div>

                {(canDo(currentMenuId, 'edit') || canDo(currentMenuId, 'approve')) && (
                  <>
                    <textarea
                      className="textarea"
                      rows={2}
                      placeholder="Enter reviewer verification remarks (required for Reject or Clarification)..."
                      value={remarks}
                      onChange={(e) => setRemarks(e.target.value)}
                    />
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      {canDo(currentMenuId, 'approve') && (
                        <>
                          <button className="btn btn-success btn-sm" onClick={() => applyPendingDecision('Accepted')}>
                            <CheckCircle2 size={14} /> Accept Finding
                          </button>
                          <button className="btn btn-danger btn-sm" onClick={() => applyPendingDecision('Rejected')}>
                            <XCircle size={14} /> Reject Finding
                          </button>
                          <button className="btn btn-primary btn-sm" onClick={() => applyPendingDecision('Closed')}>
                            <Lock size={14} /> Close Review Task
                          </button>
                        </>
                      )}
                      {canDo(currentMenuId, 'edit') && (
                        <button className="btn btn-warning btn-sm" onClick={() => applyPendingDecision('Clarification Requested')}>
                          <HelpCircle size={14} /> Request Clarification
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: APPROVAL QUEUE (MULTI-RECORD AUTHORIZED SIGN-OFF QUEUE)      */}
      {/* =================================================================== */}
      {activeTab === 'approval' && (
        <div className="grid-2" style={{ alignItems: 'start' }}>
          <div className="card">
            <div className="card-header">
              <div>
                <h2 style={{ fontSize: 15.5 }}>Records Awaiting Approval Decision ({approvalQueueItems.length})</h2>
                <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                  Compliance findings, Knowledge Library submissions, and bidder evaluations requiring sign-off.
                </span>
              </div>
            </div>
            <div className="table-wrap" style={{ maxHeight: 520, overflowY: 'auto' }}>
              <table className="data-table table-compact">
                <thead>
                  <tr>
                    <th>Record Reference</th>
                    <th>Submitted By</th>
                    <th>Submission Date</th>
                    <th>Review Summary</th>
                    <th>Approval Status</th>
                  </tr>
                </thead>
                <tbody>
                  {approvalQueueItems.map((item) => {
                    const selected = activeApprovalItem?.id === item.id;
                    return (
                      <tr
                        key={item.id}
                        onClick={() => setSelectedApprovalId(item.id)}
                        style={{ cursor: 'pointer', background: selected ? 'var(--gel-blue-light)' : undefined }}
                      >
                        <td>
                          <div className="mono" style={{ fontWeight: 700, color: 'var(--gel-blue-dark)' }}>{item.recordRef}</div>
                          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                            {item.kind === 'kb' ? 'Knowledge Doc' : item.kind === 'bidder' ? 'Bidder Eval' : 'Tender Finding'} · {item.tenderOrDept}
                          </div>
                        </td>
                        <td>{item.submittedBy}</td>
                        <td style={{ whiteSpace: 'nowrap', fontSize: 12 }}>{item.submissionDate}</td>
                        <td style={{ maxWidth: 220, fontSize: 12 }}>{item.summary}</td>
                        <td><ToneBadge tone={getStatusTone(item.status)}>{item.status}</ToneBadge></td>
                      </tr>
                    );
                  })}
                  {approvalQueueItems.length === 0 && (
                    <tr>
                      <td colSpan={5} style={{ textAlign: 'center', padding: 28, color: 'var(--text-secondary)' }}>
                        All scoped approval items have been decided.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <h2 style={{ fontSize: 15 }}>
                {activeApprovalItem ? `Approval Decision — ${activeApprovalItem.recordRef}` : 'Select Record'}
              </h2>
              {activeApprovalItem && <ToneBadge tone={getStatusTone(activeApprovalItem.status)}>{activeApprovalItem.status}</ToneBadge>}
            </div>

            {activeApprovalItem ? (
              <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: 'var(--text-secondary)' }}>
                  {activeApprovalItem.kind === 'kb' ? <BookOpen size={15} color="var(--gel-blue)" /> : activeApprovalItem.kind === 'bidder' ? <Users size={15} color="var(--gel-blue)" /> : <ClipboardCheck size={15} color="var(--gel-blue)" />}
                  <span>Context: <strong>{activeApprovalItem.tenderOrDept}</strong> · Submitted by <strong>{activeApprovalItem.submittedBy}</strong></span>
                </div>

                <div style={{ padding: 12, borderRadius: 8, background: 'var(--bg-subtle)', border: '1px solid var(--border-color)', fontSize: 13 }}>
                  {activeApprovalItem.summary}
                </div>

                {(canDo('review-approval', 'approve') || canDo('review-approval', 'edit')) && (
                  <>
                    <div>
                      <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>
                        Approval / Decision Comments (required for Reject, Clarification, or Return)
                      </label>
                      <textarea
                        className="textarea"
                        rows={3}
                        placeholder="Record approval remarks, conditions, or return-for-correction details..."
                        value={approvalRemarks}
                        onChange={(e) => setApprovalRemarks(e.target.value)}
                      />
                    </div>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      {canDo('review-approval', 'approve') && (
                        <>
                          <button className="btn btn-success btn-sm" onClick={() => applyApprovalQueueAction('Approve')}>
                            <CheckCircle2 size={14} /> Approve
                          </button>
                          <button className="btn btn-danger btn-sm" onClick={() => applyApprovalQueueAction('Reject')}>
                            <XCircle size={14} /> Reject
                          </button>
                        </>
                      )}
                      {canDo('review-approval', 'edit') && (
                        <>
                          <button className="btn btn-warning btn-sm" onClick={() => applyApprovalQueueAction('Clarification')}>
                            <HelpCircle size={14} /> Request Clarification
                          </button>
                          <button className="btn btn-secondary btn-sm" onClick={() => applyApprovalQueueAction('Return')}>
                            <RotateCcw size={14} /> Return for Correction
                          </button>
                        </>
                      )}
                    </div>
                  </>
                )}
              </div>
            ) : (
              <div className="card-body" style={{ color: 'var(--text-secondary)' }}>Select a record from the Approval Queue to review.</div>
            )}
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 3: REVIEW HISTORY                                               */}
      {/* =================================================================== */}
      {activeTab === 'history' && (
        <div className="card">
          <div className="card-header">
            <div>
              <h2 style={{ fontSize: 16 }}>Completed Review History ({historyFindings.length})</h2>
              <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                Click any record to inspect complete evidence, status transition, and reviewer comments.
              </span>
            </div>
          </div>

          {historyFindings.length === 0 ? (
            <div className="card-body" style={{ textAlign: 'center', padding: 36, color: 'var(--text-secondary)' }}>
              No completed review decisions recorded yet.
            </div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Review Reference</th>
                    <th>Tender</th>
                    <th>Reviewer</th>
                    <th>Previous Status</th>
                    <th>Final Status</th>
                    <th>Decision Date</th>
                    <th>Remarks</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {historyFindings.map((f) => {
                    const t = scopedTenders.find((item) => item.id === f.tenderId);
                    return (
                      <tr key={f.id} style={{ cursor: 'pointer' }} onClick={() => setHistoryInspectFinding(f)}>
                        <td className="mono" style={{ fontWeight: 700, color: 'var(--gel-blue-dark)' }}>REV-{f.id}</td>
                        <td className="mono" style={{ whiteSpace: 'nowrap' }}>{t?.referenceNo ?? f.tenderId}</td>
                        <td style={{ fontWeight: 600 }}>{f.assignedReviewer}</td>
                        <td><ToneBadge tone="orange">Pending Review</ToneBadge></td>
                        <td><ToneBadge tone={getStatusTone(f.reviewerStatus)}>{f.reviewerStatus}</ToneBadge></td>
                        <td style={{ whiteSpace: 'nowrap' }}>{t?.lastUpdated ?? '2026-12-18'}</td>
                        <td style={{ maxWidth: 260, fontSize: 12.5 }}>
                          {f.reviewerRemarks ?? 'Verified against supporting tender clause evidence.'}
                        </td>
                        <td>
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              setHistoryInspectFinding(f);
                            }}
                          >
                            <Eye size={13} /> View Full History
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

      {/* Modify Finding Modal */}
      <Modal open={Boolean(editModalFinding)} onClose={() => setEditModalFinding(null)} title={`Modify Finding — ${editModalFinding?.id ?? ''}`}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!editModalFinding) return;
            updateFindingReview(editModalFinding.id, { description: editDesc, suggestedCorrection: editCorrection }, currentMenuId);
            setEditModalFinding(null);
          }}
          style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
        >
          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Finding Description</label>
            <textarea className="textarea" rows={3} value={editDesc} onChange={(e) => setEditDesc(e.target.value)} required />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Suggested Remediation</label>
            <textarea className="textarea" rows={3} value={editCorrection} onChange={(e) => setEditCorrection(e.target.value)} required />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="btn btn-secondary" onClick={() => setEditModalFinding(null)}>Cancel</button>
            <button type="submit" className="btn btn-primary">Save Modification</button>
          </div>
        </form>
      </Modal>

      {/* Complete Review History Modal */}
      <Modal
        open={Boolean(historyInspectFinding)}
        onClose={() => setHistoryInspectFinding(null)}
        title={historyInspectFinding ? `Complete Review History — REV-${historyInspectFinding.id}` : ''}
        subtitle={historyInspectFinding ? `${historyInspectFinding.category} (${historyInspectFinding.clauseNumber}, p.${historyInspectFinding.pageNumber})` : ''}
        size="lg"
        footer={
          <button className="btn btn-primary btn-sm" onClick={() => setHistoryInspectFinding(null)}>Close History</button>
        }
      >
        {historyInspectFinding && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <ToneBadge tone={getSeverityTone(historyInspectFinding.severity)}>{historyInspectFinding.severity}</ToneBadge>
              <span>Transition: <strong>Pending Review → {historyInspectFinding.reviewerStatus}</strong></span>
            </div>
            <div style={{ padding: 12, borderRadius: 8, background: 'var(--bg-subtle)', borderLeft: '3px solid var(--gel-blue)' }}>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--gel-blue-dark)' }}>EVIDENCE ({historyInspectFinding.documentRef})</div>
              <div style={{ fontSize: 13, marginTop: 4 }}>{historyInspectFinding.supportingEvidence}</div>
            </div>
            <div style={{ padding: 12, borderRadius: 8, background: 'var(--gel-green-light)' }}>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--gel-green-dark)' }}>REVIEWER DECISION &amp; REMARKS ({historyInspectFinding.assignedReviewer})</div>
              <div style={{ fontSize: 13, marginTop: 4 }}>{historyInspectFinding.reviewerRemarks ?? 'Approved/Closed as recorded.'}</div>
            </div>
            <div>
              <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>Comment Thread ({historyInspectFinding.comments.length})</div>
              {historyInspectFinding.comments.length === 0 ? (
                <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>No additional comments logged.</div>
              ) : (
                historyInspectFinding.comments.map((c) => (
                  <div key={c.id} style={{ padding: '8px 10px', background: 'var(--bg-hover)', borderRadius: 6, fontSize: 12.5, marginBottom: 6 }}>
                    <strong>{c.author}</strong> · <span style={{ color: 'var(--text-muted)' }}>{c.timestamp}</span>
                    <div>{c.text}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
