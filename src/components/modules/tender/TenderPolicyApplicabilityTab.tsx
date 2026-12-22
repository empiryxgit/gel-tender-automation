import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Edit3,
  Eye,
  FileSearch,
  History,
  HelpCircle,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { useAppState } from '../../../context/AppStateContext';
import {
  KnowledgeDocument,
  PolicyApplicabilityStatus,
  PolicyConflict,
  PolicyConflictStatus,
  Tender,
  TenderPolicyMapping,
} from '../../../types';
import { Modal, ToneBadge, getStatusTone } from '../../ui/Badges';

export const TenderPolicyApplicabilityTab: React.FC<{ tender: Tender }> = ({ tender }) => {
  const {
    knowledgeBase,
    canDo,
    navigateToRoute,
    updateTenderClassification,
    extractTenderConditions,
    evaluateTenderPolicies,
    decideTenderPolicy,
    addTenderCondition,
    updateTenderCondition,
    resolvePolicyConflict,
    notify,
  } = useAppState();

  const canEditTender = canDo('tender-list', 'edit');
  const canApproveDecision = canDo('analysis-findings', 'approve') || canDo('review-approval', 'approve');

  // Classification editing
  const [editingClass, setEditingClass] = useState(false);
  const [procCat, setProcCat] = useState(tender.procurementCategory || tender.category);
  const [procType, setProcType] = useState(tender.procurementType || 'Works');
  const [procMethod, setProcMethod] = useState(tender.procurementMethod || 'Open e-Tender');
  const [estVal, setEstVal] = useState(String(tender.estimatedValueCr));
  const [pubDate, setPubDate] = useState(tender.publicationDate || '2026-12-10');
  const [closeDate, setCloseDate] = useState(tender.submissionDeadline);
  const [jurisdiction, setJurisdiction] = useState(tender.locationJurisdiction || 'Gujarat State');
  const [specialCond, setSpecialCond] = useState(tender.specialConditionsText || '');

  // Filters & Modals
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [inspectConditionsMapping, setInspectConditionsMapping] = useState<TenderPolicyMapping | null>(null);
  const [decisionModal, setDecisionModal] = useState<{
    mapping: TenderPolicyMapping;
    targetStatus: PolicyApplicabilityStatus;
  } | null>(null);
  const [decisionReason, setDecisionReason] = useState('');
  const [decisionOverrideRef, setDecisionOverrideRef] = useState('');

  const [conflictModal, setConflictModal] = useState<PolicyConflict | null>(null);
  const [conflictStatus, setConflictStatus] = useState<PolicyConflictStatus>('Resolved - Policy Enforced');
  const [conflictJustification, setConflictJustification] = useState('');

  const [addCondOpen, setAddCondOpen] = useState(false);
  const [condDesc, setCondDesc] = useState('');
  const [condClause, setCondClause] = useState('');
  const [condPage, setCondPage] = useState('12');
  const [condCat, setCondCat] = useState('Technical Qualification');
  const [condVal, setCondVal] = useState('');
  const [condEvidence, setCondEvidence] = useState('');

  const mappings = tender.policyMappings ?? [];
  const conditions = tender.tenderConditions ?? [];
  const conflicts = tender.policyConflicts ?? [];
  const audits = tender.policyDecisionAudits ?? [];

  const summary = useMemo(() => {
    const applicable = mappings.filter((m) => m.applicabilityStatus === 'Applicable').length;
    const notApplicable = mappings.filter((m) => m.applicabilityStatus === 'Not Applicable').length;
    const requiresConfirmation = mappings.filter((m) => m.applicabilityStatus === 'Requires Confirmation').length;
    const overridden = mappings.filter((m) => m.applicabilityStatus === 'Overridden / Superseded').length;
    const openConflicts = conflicts.filter((c) => c.status === 'Requires Review' || c.status === 'Assigned' || c.status === 'Escalated').length;
    return {
      totalEvaluated: mappings.length,
      applicable,
      notApplicable,
      requiresConfirmation,
      overridden,
      openConflicts,
      conditionsCount: conditions.length,
      mappingComplete: requiresConfirmation === 0 && openConflicts === 0 && Boolean(tender.classificationConfirmed),
    };
  }, [mappings, conflicts, conditions.length, tender.classificationConfirmed]);

  const filteredMappings = useMemo(
    () => mappings.filter((m) => statusFilter === 'ALL' || m.applicabilityStatus === statusFilter),
    [mappings, statusFilter],
  );

  const findPolicyDoc = (policyId: string): KnowledgeDocument | undefined =>
    knowledgeBase.find((k) => k.id === policyId);

  const handleSaveClassification = () => {
    const parsedVal = Number(estVal);
    if (Number.isNaN(parsedVal) || parsedVal < 0) {
      notify('Enter a valid Estimated Tender Value in INR Cr.', 'warning');
      return;
    }
    const ok = updateTenderClassification(tender.id, {
      procurementCategory: procCat,
      procurementType: procType,
      procurementMethod: procMethod,
      estimatedValueCr: parsedVal,
      publicationDate: pubDate,
      submissionDeadline: closeDate,
      locationJurisdiction: jurisdiction,
      specialConditionsText: specialCond,
      classificationConfirmed: true,
    });
    if (ok) setEditingClass(false);
  };

  const openDecisionDialog = (mapping: TenderPolicyMapping, targetStatus: PolicyApplicabilityStatus) => {
    setDecisionModal({ mapping, targetStatus });
    setDecisionReason('');
    setDecisionOverrideRef(mapping.overrideReference ?? '');
  };

  const handleCommitDecision = () => {
    if (!decisionModal) return;
    if (!decisionReason.trim()) {
      notify('Please enter an audit justification reason for changing policy applicability.', 'warning');
      return;
    }
    const ok = decideTenderPolicy(tender.id, decisionModal.mapping.id, {
      applicabilityStatus: decisionModal.targetStatus,
      reason: decisionReason.trim(),
      overrideReference: decisionOverrideRef.trim() || undefined,
      reviewerComments: decisionReason.trim(),
    });
    if (ok) setDecisionModal(null);
  };

  const handleCommitConflict = () => {
    if (!conflictModal) return;
    if (!conflictJustification.trim()) {
      notify('Please record human reviewer justification for conflict resolution.', 'warning');
      return;
    }
    const ok = resolvePolicyConflict(tender.id, conflictModal.id, {
      status: conflictStatus,
      resolutionJustification: conflictJustification.trim(),
    });
    if (ok) {
      setConflictModal(null);
      setConflictJustification('');
    }
  };

  const handleCreateCondition = (e: React.FormEvent) => {
    e.preventDefault();
    if (!condDesc.trim() || !condClause.trim()) {
      notify('Requirement description and clause reference are required.', 'warning');
      return;
    }
    const ok = addTenderCondition(tender.id, {
      requirementDescription: condDesc.trim(),
      clauseReference: condClause.trim(),
      pageNumber: Math.max(1, Number(condPage) || 1),
      category: condCat,
      extractedValue: condVal.trim() || 'Specified in Clause',
      evidence: condEvidence.trim() || condDesc.trim(),
      sourceDocName: tender.documents[0]?.name ?? `${tender.referenceNo}.pdf`,
    });
    if (ok) {
      setAddCondOpen(false);
      setCondDesc('');
      setCondClause('');
      setCondVal('');
      setCondEvidence('');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Revalidation Alert Banner */}
      {tender.analysisNeedsRevalidation && (
        <div
          className="card card-body"
          style={{
            background: 'var(--gel-orange-light)',
            borderColor: '#F3D1AE',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: 'var(--gel-orange-dark)', fontSize: 13 }}>
            <AlertTriangle size={18} />
            <span>
              <strong>Compliance Analysis Re-Validation Recommended:</strong> Tender classification or policy applicability changed after the last scan. Re-run Compliance Analysis so updated rules reflect accurately.
            </span>
          </div>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => navigateToRoute(`/tenders/view/${tender.id}/analysis`)}
          >
            Go to Compliance Analysis
          </button>
        </div>
      )}

      {/* Mapping Summary Stats */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
        <div className="card card-body" style={{ padding: 12 }}>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600 }}>TOTAL POLICIES EVALUATED</div>
          <div style={{ fontSize: 22, fontWeight: 700, marginTop: 4 }}>{summary.totalEvaluated}</div>
        </div>
        <div className="card card-body" style={{ padding: 12, borderLeft: '4px solid var(--gel-green)' }}>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600 }}>APPLICABLE POLICIES</div>
          <div style={{ fontSize: 22, fontWeight: 700, color: 'var(--gel-green-dark)', marginTop: 4 }}>{summary.applicable}</div>
        </div>
        <div className="card card-body" style={{ padding: 12 }}>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600 }}>NOT APPLICABLE</div>
          <div style={{ fontSize: 22, fontWeight: 700, color: 'var(--text-secondary)', marginTop: 4 }}>{summary.notApplicable}</div>
        </div>
        <div className="card card-body" style={{ padding: 12, borderLeft: '4px solid var(--gel-orange)' }}>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600 }}>PENDING CONFIRMATION</div>
          <div style={{ fontSize: 22, fontWeight: 700, color: 'var(--gel-orange-dark)', marginTop: 4 }}>{summary.requiresConfirmation}</div>
        </div>
        <div className="card card-body" style={{ padding: 12, borderLeft: summary.openConflicts > 0 ? '4px solid var(--gel-red)' : undefined }}>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600 }}>POLICY CONFLICTS</div>
          <div style={{ fontSize: 22, fontWeight: 700, color: summary.openConflicts > 0 ? 'var(--gel-red)' : 'var(--text-primary)', marginTop: 4 }}>
            {summary.openConflicts} Open / {conflicts.length}
          </div>
        </div>
        <div className="card card-body" style={{ padding: 12 }}>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600 }}>TENDER CONDITIONS</div>
          <div style={{ fontSize: 22, fontWeight: 700, marginTop: 4 }}>{summary.conditionsCount}</div>
        </div>
        <div className="card card-body" style={{ padding: 12 }}>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600 }}>MAPPING STATUS</div>
          <div style={{ marginTop: 6 }}>
            <ToneBadge tone={summary.mappingComplete ? 'green' : 'orange'}>
              {summary.mappingComplete ? 'Confirmed & Complete' : 'Action Required'}
            </ToneBadge>
          </div>
        </div>
      </div>

      {/* 1. Tender Classification Confirmation Panel */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 style={{ fontSize: 15.5, display: 'flex', alignItems: 'center', gap: 8 }}>
              <ShieldCheck size={16} color="var(--gel-blue)" />
              Tender Classification &amp; Extracted Profile
            </h2>
            <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              Confirm category, method, value threshold, jurisdiction &amp; special conditions before automated policy compliance runs.
            </span>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <ToneBadge tone={tender.classificationConfirmed ? 'green' : 'orange'}>
              {tender.classificationConfirmed ? 'Classification Confirmed' : 'Review Required'}
            </ToneBadge>
            {canEditTender && (
              <>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => extractTenderConditions(tender.id)}>
                  <Sparkles size={13} /> Extract Conditions
                </button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => evaluateTenderPolicies(tender.id)}>
                  <RefreshCw size={13} /> Re-Evaluate Policies
                </button>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => setEditingClass((v) => !v)}>
                  <Edit3 size={13} /> {editingClass ? 'Cancel Edit' : 'Review / Edit Classification'}
                </button>
              </>
            )}
          </div>
        </div>

        <div className="card-body">
          {editingClass ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="grid-4" style={{ gap: 12 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Procurement Category</label>
                  <select className="select" value={procCat} onChange={(e) => setProcCat(e.target.value)}>
                    <option value="Civil Works">Civil Works</option>
                    <option value="IT Services">IT Services</option>
                    <option value="Special Procurement">Special Procurement</option>
                    <option value="Electrical & Metering">Electrical &amp; Metering</option>
                    <option value="Mechanical">Mechanical</option>
                    <option value="General">General</option>
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Procurement Type</label>
                  <select className="select" value={procType} onChange={(e) => setProcType(e.target.value)}>
                    <option value="Works">Works</option>
                    <option value="Services">Services</option>
                    <option value="Goods">Goods</option>
                    <option value="Consultancy">Consultancy</option>
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Procurement Method</label>
                  <select className="select" value={procMethod} onChange={(e) => setProcMethod(e.target.value)}>
                    <option value="Open e-Tender">Open e-Tender</option>
                    <option value="Limited Tender">Limited Tender</option>
                    <option value="Single Source / Proprietary">Single Source / Proprietary</option>
                    <option value="Rate Contract">Rate Contract</option>
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Estimated Value (INR Cr)</label>
                  <input className="input" type="number" step="0.01" value={estVal} onChange={(e) => setEstVal(e.target.value)} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Publication Date</label>
                  <input className="input" type="date" value={pubDate} onChange={(e) => setPubDate(e.target.value)} />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Closing Date</label>
                  <input className="input" type="date" value={closeDate} onChange={(e) => setCloseDate(e.target.value)} />
                </div>
                <div style={{ gridColumn: 'span 2' }}>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Applicable Location / Jurisdiction</label>
                  <input className="input" value={jurisdiction} onChange={(e) => setJurisdiction(e.target.value)} />
                </div>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Special Tender Conditions &amp; Exemption Requests</label>
                <textarea className="textarea" rows={2} value={specialCond} onChange={(e) => setSpecialCond(e.target.value)} />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditingClass(false)}>Cancel</button>
                <button type="button" className="btn btn-primary btn-sm" onClick={handleSaveClassification}>
                  <CheckCircle2 size={14} /> Confirm Classification &amp; Re-Evaluate Policies
                </button>
              </div>
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, fontSize: 12.5 }}>
              <div><span style={{ color: 'var(--text-muted)' }}>Category:</span> <strong>{tender.procurementCategory || tender.category}</strong></div>
              <div><span style={{ color: 'var(--text-muted)' }}>Type:</span> <strong>{tender.procurementType || 'Works / Goods'}</strong></div>
              <div><span style={{ color: 'var(--text-muted)' }}>Method:</span> <strong>{tender.procurementMethod || 'Open e-Tender'}</strong></div>
              <div><span style={{ color: 'var(--text-muted)' }}>Est. Value:</span> <strong>INR {tender.estimatedValueCr} Cr</strong></div>
              <div><span style={{ color: 'var(--text-muted)' }}>Publication:</span> <strong>{tender.publicationDate || '2026-12-10'}</strong></div>
              <div><span style={{ color: 'var(--text-muted)' }}>Jurisdiction:</span> <strong>{tender.locationJurisdiction || 'Gujarat State'}</strong></div>
              <div style={{ gridColumn: '1 / -1' }}>
                <span style={{ color: 'var(--text-muted)' }}>Special Tender Conditions:</span>{' '}
                <span>{tender.specialConditionsText || 'None specified'}</span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 2. Policy Conflicts & Human Resolution Panel */}
      {conflicts.length > 0 && (
        <div className="card" style={{ borderColor: summary.openConflicts > 0 ? '#F3B4B4' : 'var(--border-color)' }}>
          <div className="card-header" style={{ background: summary.openConflicts > 0 ? '#FEF2F2' : undefined }}>
            <div>
              <h3 style={{ fontSize: 15.5, display: 'flex', alignItems: 'center', gap: 8, color: summary.openConflicts > 0 ? 'var(--gel-red)' : 'var(--text-primary)' }}>
                <AlertTriangle size={16} /> Policy Conflict Management ({conflicts.length})
              </h3>
              <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                Detected contradictions between tender conditions and authoritative policies. Mandatory statutory requirements cannot be auto-waived.
              </span>
            </div>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Conflict Type &amp; Severity</th>
                  <th>Conflicting Policy &amp; Source</th>
                  <th>Tender Clause &amp; Source</th>
                  <th>Description</th>
                  <th>Status &amp; Decision</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {conflicts.map((cf) => (
                  <tr key={cf.id}>
                    <td>
                      <div style={{ fontWeight: 600, fontSize: 12.5 }}>{cf.conflictType}</div>
                      <ToneBadge tone={cf.severity === 'Critical' ? 'red' : 'orange'}>{cf.severity}</ToneBadge>
                    </td>
                    <td style={{ fontSize: 12 }}>
                      <div style={{ fontWeight: 600 }}>{cf.policyName}</div>
                      <div className="mono" style={{ color: 'var(--text-muted)' }}>{cf.policyReference} · {cf.policySourceRef}</div>
                    </td>
                    <td style={{ fontSize: 12 }}>
                      <div style={{ fontWeight: 600 }}>{cf.tenderClauseRef}</div>
                      <div className="mono" style={{ color: 'var(--text-muted)' }}>{cf.tenderSourceRef}</div>
                    </td>
                    <td style={{ fontSize: 12.5, maxWidth: 280 }}>
                      {cf.description}
                      {cf.resolutionJustification && (
                        <div style={{ marginTop: 4, fontSize: 11.5, color: 'var(--gel-green-dark)' }}>
                          Decision ({cf.resolvedBy}): {cf.resolutionJustification}
                        </div>
                      )}
                    </td>
                    <td>
                      <ToneBadge tone={getStatusTone(cf.status)}>{cf.status}</ToneBadge>
                      {cf.assignedReviewer && (
                        <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 3 }}>Reviewer: {cf.assignedReviewer}</div>
                      )}
                    </td>
                    <td>
                      {canApproveDecision ? (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => {
                            setConflictModal(cf);
                            setConflictStatus(cf.status === 'Requires Review' ? 'Resolved - Policy Enforced' : cf.status);
                            setConflictJustification(cf.resolutionJustification || '');
                          }}
                        >
                          <ClipboardCheck size={13} /> Review Conflict
                        </button>
                      ) : (
                        <span style={{ fontSize: 11.5, color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <Lock size={12} /> Reviewer Role Required
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 3. Policy Applicability Matrix Table */}
      <div className="card">
        <div className="card-header">
          <div>
            <h3 style={{ fontSize: 15.5 }}>Policy Applicability Evaluation Matrix ({filteredMappings.length} of {mappings.length})</h3>
            <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              Only <strong>Applicable</strong> policies feed into Tender Compliance Analysis &amp; Bidder Evaluation. <strong>Not Applicable</strong> policies are excluded from scoring.
            </span>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {(['ALL', 'Applicable', 'Requires Confirmation', 'Not Applicable', 'Overridden / Superseded'] as const).map((st) => (
              <button
                key={st}
                type="button"
                className={`btn btn-sm ${statusFilter === st ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setStatusFilter(st)}
              >
                {st === 'ALL' ? 'All' : st}
              </button>
            ))}
          </div>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Policy Name</th>
                <th>Category</th>
                <th>Applicability</th>
                <th>Reason &amp; Decision Context</th>
                <th>Effective Version</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {filteredMappings.map((m) => {
                const polDoc = findPolicyDoc(m.policyId);
                return (
                  <tr key={m.id}>
                    <td style={{ minWidth: 200 }}>
                      <div style={{ fontWeight: 600, fontSize: 13 }}>{m.policyName}</div>
                      <div className="mono" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{m.policyReference}</div>
                    </td>
                    <td><ToneBadge tone="blue">{m.policyCategory}</ToneBadge></td>
                    <td>
                      <ToneBadge tone={getStatusTone(m.applicabilityStatus)}>{m.applicabilityStatus}</ToneBadge>
                      {m.lastReviewedBy && (
                        <div style={{ fontSize: 11, color: 'var(--gel-blue-dark)', marginTop: 3 }}>
                          Manual: {m.lastReviewedBy}
                        </div>
                      )}
                    </td>
                    <td style={{ fontSize: 12.5, maxWidth: 320 }}>
                      <div>{m.reason}</div>
                      {m.overrideReference && (
                        <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
                          Ref: {m.overrideReference}
                        </div>
                      )}
                    </td>
                    <td><ToneBadge tone="neutral">{m.policyVersion}</ToneBadge></td>
                    <td>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, minWidth: 230 }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => navigateToRoute(`/knowledge-base/view/${m.policyId}/overview`)}
                        >
                          <Eye size={12} /> View Policy
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => setInspectConditionsMapping(m)}
                        >
                          <FileSearch size={12} /> Conditions
                        </button>
                        {polDoc && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => navigateToRoute(`/knowledge-base/view/${m.policyId}/preview`)}
                          >
                            Source
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => navigateToRoute(`/knowledge-base/view/${m.policyId}/versions`)}
                        >
                          <History size={12} /> History
                        </button>
                        {canEditTender && m.applicabilityStatus !== 'Applicable' && (
                          <button
                            type="button"
                            className="btn btn-success btn-sm"
                            onClick={() => openDecisionDialog(m, 'Applicable')}
                          >
                            <CheckCircle2 size={12} /> Confirm Applicable
                          </button>
                        )}
                        {canEditTender && m.applicabilityStatus !== 'Not Applicable' && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => openDecisionDialog(m, 'Not Applicable')}
                          >
                            <XCircle size={12} /> Mark Not Applicable
                          </button>
                        )}
                        {canEditTender && m.applicabilityStatus !== 'Requires Confirmation' && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => openDecisionDialog(m, 'Requires Confirmation')}
                          >
                            <HelpCircle size={12} /> Request Review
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

      {/* 4. Tender-Specific Conditions Section (Strictly isolated from Global Policy Library) */}
      <div className="card">
        <div className="card-header">
          <div>
            <h3 style={{ fontSize: 15.5 }}>Tender-Specific Conditions &amp; Requirements ({conditions.length})</h3>
            <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              Extracted exclusively for {tender.referenceNo}. Maintained separately from the centralized Policy Library and never reused across other tenders.
            </span>
          </div>
          {canEditTender && (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setAddCondOpen(true)}>
              <Plus size={14} /> Add Tender Condition
            </button>
          )}
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Category</th>
                <th>Requirement Description</th>
                <th>Clause &amp; Page</th>
                <th>Extracted Value &amp; Evidence</th>
                <th>Verification Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {conditions.map((c) => (
                <tr key={c.id}>
                  <td><ToneBadge tone="blue">{c.category}</ToneBadge></td>
                  <td style={{ fontSize: 12.5, maxWidth: 260, fontWeight: 500 }}>{c.requirementDescription}</td>
                  <td style={{ fontSize: 12 }}>
                    <div className="mono" style={{ fontWeight: 600 }}>{c.clauseReference}</div>
                    <div style={{ color: 'var(--text-muted)' }}>Page {c.pageNumber} · {c.sourceDocName}</div>
                  </td>
                  <td style={{ fontSize: 12, maxWidth: 280 }}>
                    <div style={{ fontWeight: 600 }}>{c.extractedValue}</div>
                    <div style={{ color: 'var(--text-secondary)', marginTop: 2 }}>{c.evidence}</div>
                  </td>
                  <td><ToneBadge tone={getStatusTone(c.verificationStatus)}>{c.verificationStatus}</ToneBadge></td>
                  <td>
                    {canEditTender && c.verificationStatus !== 'Verified' && (
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-success btn-sm"
                          onClick={() => updateTenderCondition(tender.id, c.id, { verificationStatus: 'Verified' })}
                        >
                          Verify
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => updateTenderCondition(tender.id, c.id, { verificationStatus: 'Clarification Required' })}
                        >
                          Flag
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
              {conditions.length === 0 && (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', padding: 28, color: 'var(--text-secondary)' }}>
                    No tender-specific conditions extracted yet. Click <strong>Extract Conditions</strong> above or add one manually.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 5. Policy Decision Audit Trail */}
      {audits.length > 0 && (
        <div className="card">
          <div className="card-header">
            <h3 style={{ fontSize: 15 }}>Policy Applicability Decision Audit Trail ({audits.length})</h3>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Policy</th>
                  <th>User &amp; Role</th>
                  <th>Action</th>
                  <th>Transition</th>
                  <th>Justification</th>
                  <th>Timestamp</th>
                </tr>
              </thead>
              <tbody>
                {audits.map((a) => (
                  <tr key={a.id}>
                    <td style={{ fontWeight: 600, fontSize: 12.5 }}>{a.policyName}</td>
                    <td style={{ fontSize: 12 }}>{a.userName} ({a.userRole})</td>
                    <td style={{ fontSize: 12 }}>{a.action}</td>
                    <td style={{ fontSize: 12 }}>
                      {a.previousStatus} &rarr; <strong>{a.newStatus}</strong>
                    </td>
                    <td style={{ fontSize: 12 }}>{a.reason}</td>
                    <td style={{ fontSize: 12, whiteSpace: 'nowrap' }}>{a.timestamp}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Inspect Applicability Conditions Modal */}
      <Modal
        open={Boolean(inspectConditionsMapping)}
        onClose={() => setInspectConditionsMapping(null)}
        title={`Applicability Evaluation — ${inspectConditionsMapping?.policyReference ?? ''}`}
        subtitle={inspectConditionsMapping?.policyName}
        footer={<button type="button" className="btn btn-primary" onClick={() => setInspectConditionsMapping(null)}>Close</button>}
      >
        {inspectConditionsMapping && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div>
              <strong>Status:</strong>{' '}
              <ToneBadge tone={getStatusTone(inspectConditionsMapping.applicabilityStatus)}>
                {inspectConditionsMapping.applicabilityStatus}
              </ToneBadge>
            </div>
            <div style={{ fontSize: 13 }}>{inspectConditionsMapping.reason}</div>
            <div>
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--gel-green-dark)', marginBottom: 4 }}>Matched Conditions</div>
              {(inspectConditionsMapping.matchedConditions ?? []).length === 0 ? (
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>None</div>
              ) : (
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5 }}>
                  {inspectConditionsMapping.matchedConditions.map((mc, i) => <li key={i}>{mc}</li>)}
                </ul>
              )}
            </div>
            <div>
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--gel-red)', marginBottom: 4 }}>Failed / Exclusion Criteria</div>
              {(inspectConditionsMapping.failedConditions ?? []).length === 0 ? (
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>None</div>
              ) : (
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5 }}>
                  {inspectConditionsMapping.failedConditions.map((fc, i) => <li key={i}>{fc}</li>)}
                </ul>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Manual Applicability Decision Modal */}
      <Modal
        open={Boolean(decisionModal)}
        onClose={() => setDecisionModal(null)}
        title={`Set Policy Applicability: ${decisionModal?.targetStatus ?? ''}`}
        subtitle={`${decisionModal?.mapping.policyName ?? ''} (${decisionModal?.mapping.policyReference ?? ''})`}
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setDecisionModal(null)}>Cancel</button>
            <button type="button" className="btn btn-primary" onClick={handleCommitDecision}>Save Audit Decision</button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Mandatory Justification Reason *</label>
            <textarea
              className="textarea"
              rows={3}
              placeholder="Explain why this policy is Applicable, Not Applicable, or Requires Review for this tender..."
              value={decisionReason}
              onChange={(e) => setDecisionReason(e.target.value)}
            />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Approval / Exception Reference (Optional)</label>
            <input
              className="input"
              placeholder="e.g., Finance Concurrence Memo #GEL/FIN/2026/88"
              value={decisionOverrideRef}
              onChange={(e) => setDecisionOverrideRef(e.target.value)}
            />
          </div>
        </div>
      </Modal>

      {/* Policy Conflict Resolution Modal */}
      <Modal
        open={Boolean(conflictModal)}
        onClose={() => setConflictModal(null)}
        title={`Review Policy Conflict — ${conflictModal?.policyReference ?? ''}`}
        subtitle={conflictModal?.conflictType}
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setConflictModal(null)}>Cancel</button>
            <button type="button" className="btn btn-primary" onClick={handleCommitConflict}>Record Reviewer Decision</button>
          </>
        }
      >
        {conflictModal && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ padding: 10, borderRadius: 8, background: 'var(--bg-subtle)', fontSize: 12.5 }}>
              <strong>Conflict:</strong> {conflictModal.description}
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Resolution Decision</label>
              <select
                className="select"
                value={conflictStatus}
                onChange={(e) => setConflictStatus(e.target.value as PolicyConflictStatus)}
              >
                <option value="Resolved - Policy Enforced">Resolved - Policy Enforced (Corrigendum Required)</option>
                <option value="Resolved - Authorized Exception">Resolved - Authorized Exception (Supporting Memo Attached)</option>
                <option value="Escalated">Escalated to Competent Authority</option>
                <option value="Requires Review">Keep Pending Review</option>
              </select>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Supporting Justification *</label>
              <textarea
                className="textarea"
                rows={3}
                placeholder="Document authority approval, corrigendum plan, or statutory basis..."
                value={conflictJustification}
                onChange={(e) => setConflictJustification(e.target.value)}
              />
            </div>
          </div>
        )}
      </Modal>

      {/* Add Tender-Specific Condition Modal */}
      <Modal
        open={addCondOpen}
        onClose={() => setAddCondOpen(false)}
        title="Add Tender-Specific Condition"
        subtitle={`Scoped strictly to ${tender.referenceNo} (never saved as a global policy)`}
      >
        <form onSubmit={handleCreateCondition} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="grid-2">
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Category</label>
              <select className="select" value={condCat} onChange={(e) => setCondCat(e.target.value)}>
                <option value="Annual Turnover">Annual Turnover</option>
                <option value="Project Experience">Project Experience</option>
                <option value="Technical Qualification">Technical Qualification</option>
                <option value="Certifications">Certifications</option>
                <option value="EMD / Bid Security">EMD / Bid Security</option>
                <option value="Delivery Timeline">Delivery Timeline</option>
                <option value="Eligibility">Eligibility</option>
              </select>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Clause Reference *</label>
              <input className="input" placeholder="e.g., NIT Clause 6.4" value={condClause} onChange={(e) => setCondClause(e.target.value)} required />
            </div>
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Requirement Description *</label>
            <input className="input" value={condDesc} onChange={(e) => setCondDesc(e.target.value)} required />
          </div>
          <div className="grid-2">
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Extracted Value</label>
              <input className="input" placeholder="e.g., INR 15.00 Cr Turnover" value={condVal} onChange={(e) => setCondVal(e.target.value)} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Page Number</label>
              <input className="input" type="number" min={1} value={condPage} onChange={(e) => setCondPage(e.target.value)} />
            </div>
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Source Evidence Quote</label>
            <textarea className="textarea" rows={2} value={condEvidence} onChange={(e) => setCondEvidence(e.target.value)} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="btn btn-secondary" onClick={() => setAddCondOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-primary">Save Condition</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
