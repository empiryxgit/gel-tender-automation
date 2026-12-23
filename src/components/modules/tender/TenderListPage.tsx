import React, { useMemo, useState } from 'react';
import {
  Download,
  ExternalLink,
  FilterX,
  FolderOpen,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { DEFAULT_TENDER_LIST_FILTERS, useAppState } from '../../../context/AppStateContext';
import { triggerMockFileDownload } from '../../../services/simulationEngine';
import { Tender } from '../../../types';
import { Modal, ToneBadge, getStatusTone } from '../../ui/Badges';

const DEMO_TODAY_MS = new Date('2026-12-18T00:00:00Z').getTime();

function matchesDeadlineFilter(deadlineIso: string, filter: string): boolean {
  if (filter === 'ALL') return true;
  const dueMs = new Date(`${deadlineIso}T00:00:00Z`).getTime();
  const diffDays = Math.round((dueMs - DEMO_TODAY_MS) / (1000 * 60 * 60 * 24));
  if (filter === '30') return diffDays <= 30;
  if (filter === '60') return diffDays > 30 && diffDays <= 60;
  if (filter === '60+') return diffDays > 60;
  return true;
}

export const TenderListPage: React.FC = () => {
  const {
    scopedTenders,
    accessibleDepartments,
    selectedDepartmentId,
    tenderListFilters,
    setTenderListFilters,
    canDo,
    navigateToRoute,
    registerExistingTender,
    deleteTenderRecord,
    recordExportAudit,
    notify,
  } = useAppState();

  const [registerOpen, setRegisterOpen] = useState(false);
  const [confirmDeleteTender, setConfirmDeleteTender] = useState<Tender | null>(null);

  // Register existing tender form
  const [regRef, setRegRef] = useState('');
  const [regTitle, setRegTitle] = useState('');
  const [regDeptId, setRegDeptId] = useState(accessibleDepartments[0]?.id ?? '');
  const [regCategory, setRegCategory] = useState('Civil Works');
  const [regProcType, setRegProcType] = useState('Works');
  const [regProcMethod, setRegProcMethod] = useState('Open e-Tender');
  const [regVal, setRegVal] = useState('');
  const [regPubDate, setRegPubDate] = useState('2026-12-10');
  const [regDeadline, setRegDeadline] = useState('');
  const [regLocation, setRegLocation] = useState('Gujarat State');
  const [regSpecial, setRegSpecial] = useState('');
  const [regOfficer, setRegOfficer] = useState('');

  const officerOptions = useMemo(() => {
    const names = new Set(scopedTenders.map((t) => t.assignedOfficer));
    return Array.from(names).sort();
  }, [scopedTenders]);

  const effectiveDeptFilter =
    tenderListFilters.departmentId !== 'ALL'
      ? tenderListFilters.departmentId
      : selectedDepartmentId;

  const filteredTenders = useMemo(() => {
    return scopedTenders.filter((t) => {
      if (effectiveDeptFilter !== 'ALL' && t.departmentId !== effectiveDeptFilter) return false;
      if (tenderListFilters.docStatus !== 'ALL' && t.documentStatus !== tenderListFilters.docStatus) return false;
      if (tenderListFilters.analysisStatus !== 'ALL' && t.analysisStatus !== tenderListFilters.analysisStatus) return false;
      if (tenderListFilters.officer !== 'ALL' && t.assignedOfficer !== tenderListFilters.officer) return false;
      if (!matchesDeadlineFilter(t.submissionDeadline, tenderListFilters.deadline)) return false;

      if (tenderListFilters.search.trim()) {
        const q = tenderListFilters.search.toLowerCase();
        return (
          t.referenceNo.toLowerCase().includes(q) ||
          t.title.toLowerCase().includes(q) ||
          t.assignedOfficer.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [scopedTenders, effectiveDeptFilter, tenderListFilters]);

  const hasActiveFilters =
    Boolean(tenderListFilters.search.trim()) ||
    tenderListFilters.departmentId !== 'ALL' ||
    tenderListFilters.docStatus !== 'ALL' ||
    tenderListFilters.analysisStatus !== 'ALL' ||
    tenderListFilters.officer !== 'ALL' ||
    tenderListFilters.deadline !== 'ALL';

  const handleExport = () => {
    if (!canDo('tender-list', 'export')) {
      notify('Access Denied: Export permission required.', 'error');
      return;
    }
    const csv = [
      ['Tender Reference', 'Tender Title', 'Department', 'Deadline', 'Assigned Officer', 'Document Status', 'Analysis Status', 'Last Updated'],
      ...filteredTenders.map((t) => [
        t.referenceNo,
        t.title,
        accessibleDepartments.find((d) => d.id === t.departmentId)?.name ?? t.departmentId,
        t.submissionDeadline,
        t.assignedOfficer,
        t.documentStatus,
        t.analysisStatus,
        t.lastUpdated,
      ]),
    ]
      .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    triggerMockFileDownload('GEL_Existing_Tender_Documents.csv', csv, 'text/csv;charset=utf-8');
    recordExportAudit('Existing Tender Documents CSV');
    notify(`Exported ${filteredTenders.length} tender record(s)`, 'success');
  };

  const [savingTender, setSavingTender] = useState(false);

  const handleRegisterTender = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!regTitle.trim() || savingTender) return;
    setSavingTender(true);
    try {
      const createdId = await registerExistingTender({
        referenceNo: regRef.trim(),
        title: regTitle.trim(),
        departmentId: regDeptId,
        category: regCategory,
        procurementCategory: regCategory,
        procurementType: regProcType,
        procurementMethod: regProcMethod,
        estimatedValueCr: Number(regVal) || 10,
        publicationDate: regPubDate,
        submissionDeadline: regDeadline,
        locationJurisdiction: regLocation.trim() || 'Gujarat State',
        specialConditionsText: regSpecial.trim(),
        assignedOfficer: regOfficer,
      });
      if (createdId) {
        setRegisterOpen(false);
        setRegTitle('');
        setRegSpecial('');
        navigateToRoute(`/tenders/view/${createdId}/documents`, { tenderId: createdId });
      }
    } finally {
      setSavingTender(false);
    }
  };

  const openTenderWorkspace = (tender: Tender) => {
    navigateToRoute(`/tenders/view/${tender.id}/overview`, { tenderId: tender.id });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Page Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 700, color: 'var(--gel-blue-dark)' }}>
            Existing Tender Documents
          </h1>
          <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', marginTop: 3 }}>
            View and manage existing tender records, documents, analysis and bidder evaluations.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {canDo('tender-list', 'create') && (
            <button
              className="btn btn-primary btn-sm"
              onClick={() => {
                setRegDeptId(accessibleDepartments[0]?.id ?? 'dept-elec');
                setRegisterOpen(true);
              }}
            >
              <Plus size={15} /> Add Existing Tender Record
            </button>
          )}
          {canDo('tender-list', 'export') && (
            <button className="btn btn-secondary btn-sm" onClick={handleExport}>
              <Download size={15} /> Export
            </button>
          )}
        </div>
      </div>

      {/* Filters Bar */}
      <div className="card card-body" style={{ padding: 16 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: 10, alignItems: 'center' }}>
          <div style={{ position: 'relative', gridColumn: 'span 2' }}>
            <Search size={15} color="var(--text-muted)" style={{ position: 'absolute', left: 10, top: 10 }} />
            <input
              className="input"
              style={{ paddingLeft: 32 }}
              placeholder="Search by tender reference, title or assigned officer..."
              value={tenderListFilters.search}
              onChange={(e) => setTenderListFilters((prev) => ({ ...prev, search: e.target.value }))}
            />
          </div>

          <select
            className="select"
            aria-label="Filter by department"
            value={tenderListFilters.departmentId}
            onChange={(e) => setTenderListFilters((prev) => ({ ...prev, departmentId: e.target.value }))}
          >
            <option value="ALL">All Authorized Departments</option>
            {accessibleDepartments.map((d) => (
              <option key={d.id} value={d.id}>{d.name}</option>
            ))}
          </select>

          <select
            className="select"
            aria-label="Filter by document status"
            value={tenderListFilters.docStatus}
            onChange={(e) => setTenderListFilters((prev) => ({ ...prev, docStatus: e.target.value }))}
          >
            <option value="ALL">All Document Statuses</option>
            <option value="Complete">Complete</option>
            <option value="Verified">Verified</option>
            <option value="Pending Supplements">Pending Supplements</option>
            <option value="Draft Intake">Draft Intake</option>
          </select>

          <select
            className="select"
            aria-label="Filter by analysis status"
            value={tenderListFilters.analysisStatus}
            onChange={(e) => setTenderListFilters((prev) => ({ ...prev, analysisStatus: e.target.value }))}
          >
            <option value="ALL">All Analysis Statuses</option>
            <option value="Not Started">Not Started</option>
            <option value="Analyzing">Analyzing</option>
            <option value="Completed">Completed</option>
            <option value="Review In Progress">Review In Progress</option>
            <option value="Approved">Approved</option>
          </select>

          <select
            className="select"
            aria-label="Filter by assigned officer"
            value={tenderListFilters.officer}
            onChange={(e) => setTenderListFilters((prev) => ({ ...prev, officer: e.target.value }))}
          >
            <option value="ALL">All Assigned Officers</option>
            {officerOptions.map((o) => (
              <option key={o} value={o}>{o}</option>
            ))}
          </select>

          <select
            className="select"
            aria-label="Filter by deadline"
            value={tenderListFilters.deadline}
            onChange={(e) => setTenderListFilters((prev) => ({ ...prev, deadline: e.target.value }))}
          >
            <option value="ALL">All Deadlines</option>
            <option value="30">Due Within 30 Days</option>
            <option value="60">Due in 30–60 Days</option>
            <option value="60+">Beyond 60 Days</option>
          </select>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 12, flexWrap: 'wrap', gap: 8 }}>
          <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
            Showing <strong>{filteredTenders.length}</strong> of <strong>{scopedTenders.length}</strong> authorized tender records
          </span>
          {hasActiveFilters && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setTenderListFilters(DEFAULT_TENDER_LIST_FILTERS)}
            >
              <FilterX size={14} /> Clear Filters
            </button>
          )}
        </div>
      </div>

      {/* Clean Tender Listing Table */}
      <div className="card">
        <div className="table-wrap">
          <table className="data-table table-compact">
            <thead>
              <tr>
                <th>Tender Reference</th>
                <th>Tender Title</th>
                <th>Department</th>
                <th>Deadline</th>
                <th>Assigned Officer</th>
                <th>Document Status</th>
                <th>Analysis Status</th>
                <th>Last Updated</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {filteredTenders.map((t) => {
                const dept = accessibleDepartments.find((d) => d.id === t.departmentId);
                return (
                  <tr
                    key={t.id}
                    onClick={() => openTenderWorkspace(t)}
                    style={{ cursor: 'pointer' }}
                  >
                    <td className="mono" style={{ fontWeight: 700, color: 'var(--gel-blue-dark)', whiteSpace: 'nowrap' }}>
                      {t.referenceNo}
                    </td>
                    <td style={{ minWidth: 200, maxWidth: 260, fontWeight: 500 }}>{t.title}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <ToneBadge tone="neutral">{dept?.name ?? t.departmentId}</ToneBadge>
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>{t.submissionDeadline}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{t.assignedOfficer}</td>
                    <td><ToneBadge tone={getStatusTone(t.documentStatus)}>{t.documentStatus}</ToneBadge></td>
                    <td><ToneBadge tone={getStatusTone(t.analysisStatus)}>{t.analysisStatus}</ToneBadge></td>
                    <td style={{ fontSize: 12, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>{t.lastUpdated}</td>
                    <td onClick={(e) => e.stopPropagation()} style={{ whiteSpace: 'nowrap' }}>
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => openTenderWorkspace(t)}
                        >
                          <ExternalLink size={13} /> View Tender
                        </button>
                        {canDo('tender-list', 'delete') && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => setConfirmDeleteTender(t)}
                          >
                            <Trash2 size={13} color="var(--gel-red)" /> Delete
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}

              {filteredTenders.length === 0 && (
                <tr>
                  <td colSpan={9} style={{ textAlign: 'center', padding: 40 }}>
                    <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'center', gap: 8, color: 'var(--text-secondary)' }}>
                      <FolderOpen size={28} color="var(--text-muted)" />
                      <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>No Matching Tenders Found</div>
                      <div style={{ fontSize: 12.5 }}>
                        Adjust your search or filters, or select another authorized department.
                      </div>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Existing Tender Record Modal */}
      <Modal
        open={registerOpen}
        onClose={() => setRegisterOpen(false)}
        title="Add Existing Tender Record"
        subtitle="Register an existing tender package for compliance verification (no tender publishing)"
      >
        <form onSubmit={handleRegisterTender} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="grid-2">
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Tender Reference Number</label>
              <input className="input" placeholder="e.g., GEL/TND/2026-27/001" value={regRef} onChange={(e) => setRegRef(e.target.value)} required />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Department</label>
              <select className="select" value={regDeptId} onChange={(e) => setRegDeptId(e.target.value)}>
                {accessibleDepartments.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Tender Title</label>
            <input className="input" value={regTitle} onChange={(e) => setRegTitle(e.target.value)} placeholder="e.g., 11kV Distribution Transformer Compliance Intake" required />
          </div>
          <div className="grid-3">
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Procurement Category</label>
              <select className="select" value={regCategory} onChange={(e) => setRegCategory(e.target.value)}>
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
              <select className="select" value={regProcType} onChange={(e) => setRegProcType(e.target.value)}>
                <option value="Works">Works</option>
                <option value="Services">Services</option>
                <option value="Goods">Goods</option>
                <option value="Consultancy">Consultancy</option>
              </select>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Procurement Method</label>
              <select className="select" value={regProcMethod} onChange={(e) => setRegProcMethod(e.target.value)}>
                <option value="Open e-Tender">Open e-Tender</option>
                <option value="Limited Tender">Limited Tender</option>
                <option value="Single Source / Proprietary">Single Source / Proprietary</option>
                <option value="Rate Contract">Rate Contract</option>
              </select>
            </div>
          </div>
          <div className="grid-3">
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Est. Value (INR Cr)</label>
              <input className="input" value={regVal} onChange={(e) => setRegVal(e.target.value)} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Publication Date</label>
              <input className="input" type="date" value={regPubDate} onChange={(e) => setRegPubDate(e.target.value)} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Closing Date / Deadline</label>
              <input className="input" type="date" value={regDeadline} onChange={(e) => setRegDeadline(e.target.value)} />
            </div>
          </div>
          <div className="grid-2">
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Location / Jurisdiction</label>
              <input className="input" value={regLocation} onChange={(e) => setRegLocation(e.target.value)} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Assigned Officer</label>
              <input className="input" value={regOfficer} onChange={(e) => setRegOfficer(e.target.value)} required />
            </div>
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Special Tender Conditions (Optional)</label>
            <textarea className="textarea" rows={2} value={regSpecial} onChange={(e) => setRegSpecial(e.target.value)} placeholder="e.g., Requested EMD waiver or Single-Source OEM justification" />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
            <button type="button" className="btn btn-secondary" disabled={savingTender} onClick={() => setRegisterOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={savingTender}>
              {savingTender ? 'Saving Tender...' : 'Save Tender Record'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation Dialog */}
      <Modal
        open={Boolean(confirmDeleteTender)}
        onClose={() => setConfirmDeleteTender(null)}
        title="Confirm Delete Tender Record"
        subtitle="This action removes the selected tender record and its associated documents."
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setConfirmDeleteTender(null)}>Cancel</button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                if (confirmDeleteTender) deleteTenderRecord(confirmDeleteTender.id);
                setConfirmDeleteTender(null);
              }}
            >
              Confirm Delete
            </button>
          </>
        }
      >
        <p style={{ fontSize: 13.5 }}>
          Are you sure you want to remove tender <strong className="mono">{confirmDeleteTender?.referenceNo}</strong> ({confirmDeleteTender?.title})?
        </p>
      </Modal>
    </div>
  );
};
