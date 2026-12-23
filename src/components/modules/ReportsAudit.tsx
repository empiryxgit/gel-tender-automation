import React, { useMemo, useState } from 'react';
import {
  Activity,
  Download,
  Eye,
  FileBarChart2,
  FileSpreadsheet,
  Printer,
  RotateCcw,
} from 'lucide-react';
import { useAppState } from '../../context/AppStateContext';
import { downloadBackendReportCsv } from '../../services/apiClient';
import { computeDepartmentMetrics, triggerMockFileDownload } from '../../services/simulationEngine';
import { GelLogo, Modal, ToneBadge, getSeverityTone, getStatusTone } from '../ui/Badges';

type ReportType =
  | 'Tender Compliance Report'
  | 'Bidder Evaluation Report'
  | 'Department Performance Report'
  | 'Review History Report'
  | 'Audit Activity Report';

function matchesDateWindow(dateStr: string, range: string): boolean {
  if (range === 'ALL') return true;
  const iso = dateStr.match(/(\d{4}-\d{2}-\d{2})/);
  if (!iso) return true;
  const time = Date.parse(iso[1]);
  const base = Date.parse('2026-12-18');
  if (Number.isNaN(time)) return true;
  const days = Math.abs(Math.round((base - time) / (1000 * 60 * 60 * 24)));
  return range === '30D' ? days <= 30 : days <= 90;
}

export const ReportsAudit: React.FC = () => {
  const {
    activeRoute,
    navigateToRoute,
    effectiveUser,
    backendOnline,
    accessibleDepartments,
    scopedTenders,
    scopedFindings,
    scopedBidders,
    scopedTasks,
    scopedAuditLogs,
    activeAuthoritativeKnowledgeDocs,
    canViewMenu,
    canDo,
    recordExportAudit,
    notify,
  } = useAppState();

  const [dateFilter, setDateFilter] = useState<'ALL' | '30D' | '90D'>('ALL');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [tenderFilter, setTenderFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [auditFocus, setAuditFocus] = useState<'ALL' | 'document' | 'analysis' | 'review' | 'export'>('ALL');

  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewReport, setPreviewReport] = useState<ReportType>('Tender Compliance Report');
  const [previewTenderId, setPreviewTenderId] = useState<string | null>(null);

  const activeTab: 'compliance' | 'bidder' | 'department' | 'review-history' | 'audit' =
    activeRoute === '/reports/bidder'
      ? 'bidder'
      : activeRoute === '/reports/department'
        ? 'department'
        : activeRoute === '/reports/review-history'
          ? 'review-history'
          : activeRoute === '/reports/audit'
            ? 'audit'
            : canViewMenu('report-compliance')
              ? 'compliance'
              : canViewMenu('report-bidder')
                ? 'bidder'
                : canViewMenu('report-department')
                  ? 'department'
                  : canViewMenu('review-history')
                    ? 'review-history'
                    : 'audit';

  const currentMenuId =
    activeTab === 'bidder'
      ? 'report-bidder'
      : activeTab === 'department'
        ? 'report-department'
        : activeTab === 'review-history'
          ? 'review-history'
          : activeTab === 'audit'
            ? 'report-audit'
            : 'report-compliance';

  const currentReportType: ReportType =
    activeTab === 'bidder'
      ? 'Bidder Evaluation Report'
      : activeTab === 'department'
        ? 'Department Performance Report'
        : activeTab === 'review-history'
          ? 'Review History Report'
          : activeTab === 'audit'
            ? 'Audit Activity Report'
            : 'Tender Compliance Report';

  const canExportCurrent = canDo(currentMenuId, 'export');

  // Filtered Tenders across shared report filter bar
  const filteredTenders = useMemo(() => {
    return scopedTenders.filter((t) => {
      if (deptFilter !== 'ALL' && t.departmentId !== deptFilter) return false;
      if (tenderFilter !== 'ALL' && t.id !== tenderFilter) return false;
      if (!matchesDateWindow(t.lastUpdated, dateFilter)) return false;
      if (statusFilter === 'Completed' && !['Completed', 'Approved'].includes(t.analysisStatus)) return false;
      if (statusFilter === 'Pending' && ['Completed', 'Approved'].includes(t.analysisStatus)) return false;
      return true;
    });
  }, [scopedTenders, deptFilter, tenderFilter, dateFilter, statusFilter]);

  const filteredTenderIds = useMemo(() => new Set(filteredTenders.map((t) => t.id)), [filteredTenders]);

  const filteredBidders = useMemo(() => {
    return scopedBidders.filter((b) => {
      if (!filteredTenderIds.has(b.tenderId)) return false;
      if (!matchesDateWindow(b.submittedAt, dateFilter)) return false;
      if (statusFilter === 'Completed' && b.evaluationStatus !== 'Approved') return false;
      if (statusFilter === 'Pending' && b.evaluationStatus === 'Approved') return false;
      return true;
    });
  }, [scopedBidders, filteredTenderIds, dateFilter, statusFilter]);

  const filteredDeptMetrics = useMemo(() => {
    const depts = deptFilter === 'ALL' ? accessibleDepartments : accessibleDepartments.filter((d) => d.id === deptFilter);
    return computeDepartmentMetrics(
      depts,
      filteredTenders,
      scopedFindings.filter((f) => filteredTenderIds.has(f.tenderId)),
      filteredBidders,
      scopedTasks,
    );
  }, [accessibleDepartments, deptFilter, filteredTenders, scopedFindings, filteredTenderIds, filteredBidders, scopedTasks]);

  const filteredAuditLogs = useMemo(() => {
    return scopedAuditLogs.filter((log) => {
      if (deptFilter !== 'ALL' && log.departmentId !== deptFilter) return false;
      if (tenderFilter !== 'ALL') {
        const targetRef = scopedTenders.find((t) => t.id === tenderFilter)?.referenceNo;
        if (targetRef && log.tenderRef !== targetRef) return false;
      }
      if (!matchesDateWindow(log.timestamp, dateFilter)) return false;
      const act = log.action.toLowerCase();
      if (auditFocus === 'document' && !act.includes('upload') && !act.includes('doc') && !act.includes('kb')) return false;
      if (auditFocus === 'analysis' && !act.includes('analysis') && !act.includes('scan')) return false;
      if (auditFocus === 'review' && !act.includes('review') && !act.includes('approv') && !act.includes('decision')) return false;
      if (auditFocus === 'export' && !act.includes('export')) return false;
      return true;
    });
  }, [scopedAuditLogs, deptFilter, tenderFilter, scopedTenders, dateFilter, auditFocus]);

  const reportTabs = [
    { id: 'compliance', menuId: 'report-compliance', route: '/reports/compliance', label: 'Compliance Reports' },
    { id: 'bidder', menuId: 'report-bidder', route: '/reports/bidder', label: 'Bidder Reports' },
    { id: 'department', menuId: 'report-department', route: '/reports/department', label: 'Department Reports' },
    { id: 'review-history', menuId: 'review-history', route: '/reports/review-history', label: 'Review History' },
    { id: 'audit', menuId: 'report-audit', route: '/reports/audit', label: 'Audit Reports' },
  ].filter((t) => canViewMenu(t.menuId));

  const handleExcelCsvDownload = async (reportType: ReportType) => {
    if (!canExportCurrent) {
      notify(`Access Denied: Export permission required on ${reportType}.`, 'error');
      return;
    }

    if (backendOnline) {
      const slugMap: Record<ReportType, 'compliance' | 'bidder' | 'department' | 'review-history' | 'audit'> = {
        'Tender Compliance Report': 'compliance',
        'Bidder Evaluation Report': 'bidder',
        'Department Performance Report': 'department',
        'Review History Report': 'review-history',
        'Audit Activity Report': 'audit',
      };
      try {
        await downloadBackendReportCsv(effectiveUser.id, slugMap[reportType], {
          departmentId: deptFilter,
          tenderId: tenderFilter,
          statusFilter,
        });
        notify(`Downloaded database-backed report: GEL_${slugMap[reportType]}_report.csv`, 'success');
        return;
      } catch (err) {
        notify(`Export Error: ${err instanceof Error ? err.message : 'Failed'}`, 'error');
        return;
      }
    }

    let csvContent = '';
    if (reportType === 'Tender Compliance Report') {
      csvContent = [
        ['Tender Reference', 'Department', 'Analysis Date', 'Findings Summary', 'Human Review Status', 'Report Status'],
        ...filteredTenders.map((t) => {
          const deptName = accessibleDepartments.find((d) => d.id === t.departmentId)?.name ?? t.departmentId;
          const tf = scopedFindings.filter((f) => f.tenderId === t.id);
          const crit = tf.filter((f) => f.severity === 'Critical').length;
          return [
            t.referenceNo,
            deptName,
            t.lastUpdated,
            `${tf.length} findings (${crit} critical)`,
            t.analysisStatus,
            t.analysisStatus === 'Approved' ? 'Finalized' : 'Interim Review',
          ];
        }),
      ]
        .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
        .join('\n');
    } else if (reportType === 'Department Performance Report') {
      csvContent = [
        ['Department', 'Total Tenders', 'Completed Analysis', 'Pending Analysis', 'Completed Evaluations', 'Pending Reviews', 'Critical Findings', 'Completion %'],
        ...filteredDeptMetrics.map((m) => [
          m.department.name,
          String(m.totalTenders),
          String(m.completedAnalyses),
          String(m.totalTenders - m.completedAnalyses),
          String(filteredBidders.filter((b) => filteredTenders.some((t) => t.id === b.tenderId && t.departmentId === m.department.id) && b.evaluationStatus === 'Approved').length),
          String(m.pendingReviews),
          String(m.criticalFindings),
          `${m.overallCompletionPct}%`,
        ]),
      ]
        .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
        .join('\n');
    } else if (reportType === 'Bidder Evaluation Report') {
      csvContent = [
        ['Tender', 'Bidder', 'Evaluation Summary', 'Compliance Status', 'Missing Evidence', 'Approval Status'],
        ...filteredBidders.map((b) => {
          const t = scopedTenders.find((item) => item.id === b.tenderId);
          return [
            t?.referenceNo ?? b.tenderId,
            b.bidderName,
            `${b.overallCompliancePct}% criterion readiness`,
            b.missingDocuments.length === 0 ? 'Complete' : 'Evidence Pending',
            b.missingDocuments.join(' | ') || 'None',
            b.evaluationStatus,
          ];
        }),
      ]
        .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
        .join('\n');
    } else {
      csvContent = [
        ['Timestamp', 'User', 'Role', 'Action', 'Tender / Target', 'Department', 'Previous Status', 'New Status'],
        ...filteredAuditLogs.map((a) => [a.timestamp, a.user, a.roleLabel, a.action, a.tenderRef, a.departmentName, a.previousStatus, a.newStatus]),
      ]
        .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
        .join('\n');
    }

    const fileName = `GEL_${reportType.replace(/\s+/g, '_')}.csv`;
    triggerMockFileDownload(fileName, csvContent, 'text/csv;charset=utf-8');
    recordExportAudit(reportType, tenderFilter === 'ALL' ? 'SCOPED-REPORTS' : scopedTenders.find((t) => t.id === tenderFilter)?.referenceNo);
    notify(`Downloaded simulated Excel/CSV: ${fileName}`, 'success');
  };

  const handleSimulatedPdfDownload = (reportType: ReportType) => {
    if (!canExportCurrent) {
      notify(`Access Denied: Export permission required on ${reportType}.`, 'error');
      return;
    }
    const htmlSummary = `<!doctype html>
<html><head><meta charset="utf-8"><title>${reportType} — Gujarat Energy Limited</title>
<style>body{font-family:Arial,sans-serif;padding:32px;color:#253746}h1{color:#00458E}table{width:100%;border-collapse:collapse;margin-top:16px}th,td{border:1px solid #DCE3E8;padding:8px;font-size:12px;text-align:left}th{background:#F0F3F5}</style>
</head><body>
<h1>Gujarat Energy Limited — ${reportType}</h1>
<p><strong>Generated:</strong> 2026-12-20 11:30 IST | Scope: ${deptFilter === 'ALL' ? 'All Authorized Departments' : accessibleDepartments.find((d) => d.id === deptFilter)?.name}</p>
<p><em>Printable Compliance Report — Gujarat Energy Limited.</em></p>
<table><tr><th>Filtered Tenders</th><th>Filtered Bidders</th><th>Audit Events</th><th>Authoritative KB Rules</th></tr>
<tr><td>${filteredTenders.length}</td><td>${filteredBidders.length}</td><td>${filteredAuditLogs.length}</td><td>${activeAuthoritativeKnowledgeDocs.length}</td></tr></table>
</body></html>`;
    const fileName = `GEL_${reportType.replace(/\s+/g, '_')}_Printable.html`;
    triggerMockFileDownload(fileName, htmlSummary, 'text/html;charset=utf-8');
    recordExportAudit(`${reportType} (PDF/Printable)`);
    notify(`Exported simulated PDF/printable report (${fileName})`, 'success');
  };

  const previewTargetTender =
    scopedTenders.find((t) => t.id === (previewTenderId ?? tenderFilter)) ?? filteredTenders[0] ?? scopedTenders[0];
  const previewFindings = scopedFindings.filter((f) => f.tenderId === previewTargetTender?.id);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 700, color: 'var(--gel-blue-dark)' }}>
            Compliance Reports &amp; Audit Center
          </h1>
          <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', marginTop: 2 }}>
            Department-scoped compliance, bidder, department performance, and audit activity reports with permission-controlled exports.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            className="btn btn-primary btn-sm"
            onClick={() => {
              setPreviewReport(currentReportType);
              setPreviewTenderId(null);
              setPreviewOpen(true);
            }}
          >
            <Eye size={14} /> Preview {currentReportType}
          </button>
          {canExportCurrent && (
            <>
              <button className="btn btn-secondary btn-sm" onClick={() => handleSimulatedPdfDownload(currentReportType)}>
                <Download size={14} /> Export PDF / HTML
              </button>
              <button className="btn btn-secondary btn-sm" onClick={() => handleExcelCsvDownload(currentReportType)}>
                <FileSpreadsheet size={14} /> Export Excel / CSV
              </button>
            </>
          )}
        </div>
      </div>

      {/* Submenu Tabs */}
      <div className="card">
        <div className="tabs" role="tablist" aria-label="Report categories" style={{ padding: '0 16px' }}>
          {reportTabs.map((r) => (
            <button
              key={r.menuId}
              role="tab"
              aria-selected={activeTab === r.id}
              className={`tab-btn ${activeTab === r.id ? 'active' : ''}`}
              onClick={() => navigateToRoute(r.route)}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {/* Unified Report Filter Bar */}
      <div className="card card-body" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: 10, alignItems: 'center' }}>
        <select className="select" aria-label="Filter reports by date window" value={dateFilter} onChange={(e) => setDateFilter(e.target.value as typeof dateFilter)}>
          <option value="ALL">Date: All Periods (FY 26–27)</option>
          <option value="30D">Last 30 Days</option>
          <option value="90D">Last 90 Days</option>
        </select>

        <select className="select" aria-label="Filter reports by department" value={deptFilter} onChange={(e) => setDeptFilter(e.target.value)}>
          <option value="ALL">All Authorized Departments</option>
          {accessibleDepartments.map((d) => (
            <option key={d.id} value={d.id}>{d.name}</option>
          ))}
        </select>

        <select className="select" aria-label="Filter reports by tender" value={tenderFilter} onChange={(e) => setTenderFilter(e.target.value)}>
          <option value="ALL">All Scoped Tenders</option>
          {scopedTenders.map((t) => (
            <option key={t.id} value={t.id}>{t.referenceNo}</option>
          ))}
        </select>

        <select className="select" aria-label="Filter reports by status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="ALL">All Completion Statuses</option>
          <option value="Completed">Completed / Approved</option>
          <option value="Pending">In Progress / Pending</option>
        </select>

        {(dateFilter !== 'ALL' || deptFilter !== 'ALL' || tenderFilter !== 'ALL' || statusFilter !== 'ALL') && (
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => {
              setDateFilter('ALL');
              setDeptFilter('ALL');
              setTenderFilter('ALL');
              setStatusFilter('ALL');
            }}
          >
            <RotateCcw size={13} /> Reset Filters
          </button>
        )}
      </div>

      {/* TAB 1: COMPLIANCE REPORTS */}
      {activeTab === 'compliance' && (
        <div className="card">
          <div className="card-header">
            <h2 style={{ fontSize: 16, display: 'flex', alignItems: 'center', gap: 8 }}>
              <FileBarChart2 size={17} color="var(--gel-blue)" /> Tender Compliance Reports ({filteredTenders.length})
            </h2>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Tender Reference</th>
                  <th>Department</th>
                  <th>Analysis Date</th>
                  <th>Findings Summary</th>
                  <th>Human Review Status</th>
                  <th>Report Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredTenders.map((t) => {
                  const deptName = accessibleDepartments.find((d) => d.id === t.departmentId)?.name ?? t.departmentId;
                  const tf = scopedFindings.filter((f) => f.tenderId === t.id);
                  const crit = tf.filter((f) => f.severity === 'Critical' && f.reviewerStatus !== 'Rejected').length;
                  const reportStatus = t.analysisStatus === 'Approved' ? 'Finalized' : 'Interim Review';
                  return (
                    <tr key={t.id}>
                      <td className="mono" style={{ fontWeight: 700 }}>{t.referenceNo}</td>
                      <td>{deptName}</td>
                      <td style={{ whiteSpace: 'nowrap', fontSize: 12.5 }}>{t.lastUpdated}</td>
                      <td>
                        <strong>{tf.length}</strong> finding(s) ·{' '}
                        <ToneBadge tone={crit > 0 ? 'red' : 'green'}>{crit} critical</ToneBadge>
                      </td>
                      <td><ToneBadge tone={getStatusTone(t.analysisStatus)}>{t.analysisStatus}</ToneBadge></td>
                      <td><ToneBadge tone={reportStatus === 'Finalized' ? 'green' : 'orange'}>{reportStatus}</ToneBadge></td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'inline-flex', gap: 6 }}>
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={() => {
                              setPreviewReport('Tender Compliance Report');
                              setPreviewTenderId(t.id);
                              setPreviewOpen(true);
                            }}
                          >
                            <Eye size={13} /> Preview
                          </button>
                          {canExportCurrent && (
                            <button className="btn btn-secondary btn-sm" onClick={() => handleExcelCsvDownload('Tender Compliance Report')}>
                              <Download size={13} /> CSV
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filteredTenders.length === 0 && (
                  <tr>
                    <td colSpan={7} style={{ textAlign: 'center', padding: 28, color: 'var(--text-secondary)' }}>
                      No compliance reports match the selected filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: BIDDER REPORTS */}
      {activeTab === 'bidder' && (
        <div className="card">
          <div className="card-header">
            <h2 style={{ fontSize: 16 }}>Bidder Evaluation Reports ({filteredBidders.length})</h2>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Tender</th>
                  <th>Bidder</th>
                  <th>Evaluation Summary</th>
                  <th>Compliance Status</th>
                  <th>Missing Evidence</th>
                  <th>Approval Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredBidders.map((b) => {
                  const t = scopedTenders.find((item) => item.id === b.tenderId);
                  return (
                    <tr key={b.id}>
                      <td className="mono" style={{ fontWeight: 600 }}>{t?.referenceNo ?? b.tenderId}</td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{b.bidderName}</div>
                        <div className="mono" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{b.vendorCode}</div>
                      </td>
                      <td><strong>{b.overallCompliancePct}%</strong> criteria readiness · {b.technicalDeviations.length} deviation(s)</td>
                      <td>
                        <ToneBadge tone={b.missingDocuments.length === 0 ? 'green' : 'orange'}>
                          {b.missingDocuments.length === 0 ? 'Compliant Docs' : 'Evidence Pending'}
                        </ToneBadge>
                      </td>
                      <td style={{ maxWidth: 210, fontSize: 12.5 }}>{b.missingDocuments.join(', ') || 'None'}</td>
                      <td><ToneBadge tone={getStatusTone(b.evaluationStatus)}>{b.evaluationStatus}</ToneBadge></td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() => {
                            setPreviewReport('Bidder Evaluation Report');
                            setPreviewTenderId(b.tenderId);
                            setPreviewOpen(true);
                          }}
                        >
                          <Eye size={13} /> Preview
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {filteredBidders.length === 0 && (
                  <tr>
                    <td colSpan={7} style={{ textAlign: 'center', padding: 28, color: 'var(--text-secondary)' }}>
                      No bidder reports match the selected filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: DEPARTMENT REPORTS */}
      {activeTab === 'department' && (
        <div className="card">
          <div className="card-header">
            <h2 style={{ fontSize: 16 }}>Department Performance Reports ({filteredDeptMetrics.length})</h2>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Department</th>
                  <th>Total Tenders</th>
                  <th>Completed Analysis</th>
                  <th>Pending Analysis</th>
                  <th>Completed Evaluations</th>
                  <th>Pending Reviews</th>
                  <th>Critical Findings</th>
                  <th>Completion %</th>
                </tr>
              </thead>
              <tbody>
                {filteredDeptMetrics.map((m) => {
                  const deptTenderIdsSet = new Set(
                    filteredTenders.filter((t) => t.departmentId === m.department.id).map((t) => t.id),
                  );
                  const completedEvals = filteredBidders.filter(
                    (b) => deptTenderIdsSet.has(b.tenderId) && b.evaluationStatus === 'Approved',
                  ).length;
                  return (
                    <tr key={m.department.id}>
                      <td>
                        <div style={{ fontWeight: 700 }}>{m.department.name}</div>
                        <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>Head: {m.department.headName}</div>
                      </td>
                      <td><strong>{m.totalTenders}</strong></td>
                      <td>{m.completedAnalyses}</td>
                      <td>{Math.max(0, m.totalTenders - m.completedAnalyses)}</td>
                      <td>{completedEvals}</td>
                      <td><ToneBadge tone={m.pendingReviews > 0 ? 'orange' : 'green'}>{m.pendingReviews}</ToneBadge></td>
                      <td><ToneBadge tone={m.criticalFindings > 0 ? 'red' : 'green'}>{m.criticalFindings}</ToneBadge></td>
                      <td><strong>{m.overallCompletionPct}%</strong></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3B: REVIEW HISTORY REPORT */}
      {activeTab === 'review-history' && (
        <div className="card">
          <div className="card-header">
            <h2 style={{ fontSize: 16 }}>
              Review Decision &amp; Finding Disposition Report ({scopedFindings.filter((f) => filteredTenderIds.has(f.tenderId)).length})
            </h2>
            <ToneBadge tone="green">Database Workflow States</ToneBadge>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Finding ID</th>
                  <th>Tender Ref</th>
                  <th>Category</th>
                  <th>Severity</th>
                  <th>Assigned Reviewer</th>
                  <th>Reviewer Status</th>
                  <th>Remarks</th>
                </tr>
              </thead>
              <tbody>
                {scopedFindings
                  .filter((f) => filteredTenderIds.has(f.tenderId))
                  .map((f) => {
                    const t = scopedTenders.find((x) => x.id === f.tenderId);
                    return (
                      <tr key={f.id}>
                        <td className="mono" style={{ fontWeight: 700 }}>{f.id}</td>
                        <td className="mono">{t?.referenceNo ?? f.tenderId}</td>
                        <td>{f.category}</td>
                        <td><ToneBadge tone={getSeverityTone(f.severity)}>{f.severity}</ToneBadge></td>
                        <td>{f.assignedReviewer}</td>
                        <td><ToneBadge tone={getStatusTone(f.reviewerStatus)}>{f.reviewerStatus}</ToneBadge></td>
                        <td style={{ fontSize: 12.5 }}>{f.reviewerRemarks || '-'}</td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: AUDIT REPORTS */}
      {activeTab === 'audit' && (
        <div className="card">
          <div className="card-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Activity size={18} color="var(--gel-blue)" />
              <h2 style={{ fontSize: 16 }}>Audit Activity Timeline ({filteredAuditLogs.length} Events)</h2>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {[
                { id: 'ALL', label: 'All Events' },
                { id: 'document', label: 'Document Changes' },
                { id: 'analysis', label: 'Analysis Activities' },
                { id: 'review', label: 'Review & Approvals' },
                { id: 'export', label: 'Export History' },
              ].map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  className={`btn btn-sm ${auditFocus === chip.id ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setAuditFocus(chip.id as typeof auditFocus)}
                >
                  {chip.label}
                </button>
              ))}
            </div>
          </div>

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>User</th>
                  <th>Action</th>
                  <th>Tender / Reference</th>
                  <th>Department</th>
                  <th>Previous</th>
                  <th>New Status</th>
                </tr>
              </thead>
              <tbody>
                {filteredAuditLogs.map((log) => (
                  <tr key={log.id}>
                    <td style={{ whiteSpace: 'nowrap', fontSize: 12, color: 'var(--text-secondary)' }}>{log.timestamp}</td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{log.user}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{log.roleLabel}</div>
                    </td>
                    <td style={{ fontWeight: 500 }}>{log.action}</td>
                    <td className="mono">{log.tenderRef}</td>
                    <td>{log.departmentName}</td>
                    <td><ToneBadge tone="neutral">{log.previousStatus}</ToneBadge></td>
                    <td><ToneBadge tone={getStatusTone(log.newStatus)}>{log.newStatus}</ToneBadge></td>
                  </tr>
                ))}
                {filteredAuditLogs.length === 0 && (
                  <tr>
                    <td colSpan={7} style={{ textAlign: 'center', padding: 28, color: 'var(--text-secondary)' }}>
                      No audit records match the selected filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Report Preview Modal */}
      <Modal
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        title={`Report Preview — ${previewReport}`}
        size="lg"
        footer={
          <>
            <button className="btn btn-secondary btn-sm" onClick={() => window.print()}>
              <Printer size={14} /> Print View
            </button>
            {canExportCurrent && (
              <>
                <button className="btn btn-secondary btn-sm" onClick={() => handleSimulatedPdfDownload(previewReport)}>
                  <Download size={14} /> PDF / HTML
                </button>
                <button className="btn btn-primary btn-sm" onClick={() => handleExcelCsvDownload(previewReport)}>
                  <FileSpreadsheet size={14} /> Export CSV
                </button>
              </>
            )}
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '2px solid var(--gel-blue)', paddingBottom: 12 }}>
            <GelLogo height={40} showTagline />
            <div style={{ textAlign: 'right', fontSize: 12, color: 'var(--text-secondary)' }}>
              <div><strong>{previewReport}</strong></div>
              <div>Generated: 2026-12-20 11:30 IST</div>
            </div>
          </div>

          {previewReport === 'Tender Compliance Report' && previewTargetTender && (
            <>
              <div style={{ fontSize: 13 }}>
                <strong>Tender:</strong> <span className="mono">{previewTargetTender.referenceNo}</span> — {previewTargetTender.title}
              </div>
              <table className="data-table">
                <thead>
                  <tr><th>ID</th><th>Category</th><th>Severity</th><th>Clause</th><th>Reviewer Status</th></tr>
                </thead>
                <tbody>
                  {previewFindings.map((f) => (
                    <tr key={f.id}>
                      <td className="mono">{f.id}</td>
                      <td>{f.category}</td>
                      <td><ToneBadge tone={getSeverityTone(f.severity)}>{f.severity}</ToneBadge></td>
                      <td className="mono">{f.clauseNumber} (p.{f.pageNumber})</td>
                      <td><ToneBadge tone={getStatusTone(f.reviewerStatus)}>{f.reviewerStatus}</ToneBadge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div style={{ padding: 12, borderRadius: 8, background: 'var(--bg-subtle)', border: '1px solid var(--border-color)' }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--gel-blue-dark)', marginBottom: 6 }}>
                  Active Authoritative Knowledge Library References ({activeAuthoritativeKnowledgeDocs.length})
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {activeAuthoritativeKnowledgeDocs.map((kb) => (
                    <span key={kb.id} style={{ fontSize: 11.5, padding: '3px 8px', borderRadius: 6, background: '#FFFFFF', border: '1px solid var(--border-color)' }}>
                      <strong>{kb.ruleReference}</strong> ({kb.version}, Eff. {kb.effectiveDate})
                    </span>
                  ))}
                </div>
              </div>
            </>
          )}

          {previewReport === 'Bidder Evaluation Report' && (
            <table className="data-table">
              <thead>
                <tr><th>Bidder</th><th>Vendor Code</th><th>Readiness</th><th>Status</th><th>Deviations</th></tr>
              </thead>
              <tbody>
                {filteredBidders.map((b) => (
                  <tr key={b.id}>
                    <td><strong>{b.bidderName}</strong></td>
                    <td className="mono">{b.vendorCode}</td>
                    <td>{b.overallCompliancePct}%</td>
                    <td><ToneBadge tone={getStatusTone(b.evaluationStatus)}>{b.evaluationStatus}</ToneBadge></td>
                    <td>{b.technicalDeviations.join('; ') || 'None'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {previewReport === 'Department Performance Report' && (
            <table className="data-table">
              <thead>
                <tr><th>Department</th><th>Head</th><th>Tenders</th><th>Analysis %</th><th>Bidder %</th><th>Critical</th><th>Overall %</th></tr>
              </thead>
              <tbody>
                {filteredDeptMetrics.map((m) => (
                  <tr key={m.department.id}>
                    <td><strong>{m.department.name}</strong></td>
                    <td>{m.department.headName}</td>
                    <td>{m.totalTenders}</td>
                    <td>{m.analysisProgressPct}%</td>
                    <td>{m.bidderEvaluationPct}%</td>
                    <td>{m.criticalFindings}</td>
                    <td><strong>{m.overallCompletionPct}%</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {previewReport === 'Audit Activity Report' && (
            <table className="data-table">
              <thead>
                <tr><th>Time</th><th>User</th><th>Action</th><th>Target</th><th>Transition</th></tr>
              </thead>
              <tbody>
                {filteredAuditLogs.map((a) => (
                  <tr key={a.id}>
                    <td>{a.timestamp}</td>
                    <td>{a.user}</td>
                    <td>{a.action}</td>
                    <td className="mono">{a.tenderRef}</td>
                    <td>{a.previousStatus} → <strong>{a.newStatus}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </Modal>
    </div>
  );
};
