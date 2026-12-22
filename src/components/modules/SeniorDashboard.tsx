import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  Clock,
  Eye,
  FileCheck2,
  FileWarning,
  FolderKanban,
  MessageSquareText,
  Send,
  ShieldAlert,
  TrendingUp,
  Users,
} from 'lucide-react';
import { useAppState } from '../../context/AppStateContext';
import { computeDepartmentMetrics } from '../../services/simulationEngine';
import { KpiCard, Modal, ProgressBar, ToneBadge, getStatusTone } from '../ui/Badges';
import {
  BidderEvaluationStatusChart,
  DepartmentProgressChart,
  FindingsDistributionChart,
  TenderAnalysisTrendChart,
} from '../ui/Charts';

function matchesDateWindow(dateStr: string, range: '30D' | '90D' | 'FY26-27'): boolean {
  if (range === 'FY26-27') return true;
  const isoMatch = dateStr.match(/(\d{4}-\d{2}-\d{2})/);
  if (!isoMatch) return true;
  const time = Date.parse(isoMatch[1]);
  const baseline = Date.parse('2026-12-18');
  if (Number.isNaN(time)) return true;
  const diffDays = Math.abs(Math.round((baseline - time) / (1000 * 60 * 60 * 24)));
  return range === '30D' ? diffDays <= 30 : diffDays <= 90;
}

export const SeniorDashboard: React.FC = () => {
  const {
    activeRoute,
    effectiveUser,
    accessibleDepartments,
    scopedTenders,
    scopedFindings,
    scopedBidders,
    scopedTasks,
    scopedAuditLogs,
    backendOnline,
    backendDashboard,
    selectedDepartmentId,
    setSelectedDepartmentId,
    setFindingsFilterPreset,
    canDo,
    canViewMenu,
    navigateToRoute,
    assignTask,
    escalateDepartmentIssue,
    assignTenderToDepartment,
  } = useAppState();

  const canMgmt = canViewMenu('management-dashboard');
  const canDept = canViewMenu('department-dashboard');
  const isDeptDashMode = activeRoute === '/dashboard/department' || !canMgmt;
  const activeMenuId = isDeptDashMode ? 'department-dashboard' : 'management-dashboard';

  const [dateRange, setDateRange] = useState<'30D' | '90D' | 'FY26-27'>('FY26-27');
  const [assignModalDeptId, setAssignModalDeptId] = useState<string | null>(null);
  const [escalateModalDeptId, setEscalateModalDeptId] = useState<string | null>(null);
  const [assignTenderTargetId, setAssignTenderTargetId] = useState<string | null>(null);
  const [targetDeptForTender, setTargetDeptForTender] = useState('');
  const [targetOfficerForTender, setTargetOfficerForTender] = useState('');
  const [taskTitle, setTaskTitle] = useState('');
  const [taskAssignee, setTaskAssignee] = useState('');
  const [taskTenderId, setTaskTenderId] = useState('');
  const [escalationReason, setEscalationReason] = useState('');

  const filteredTenders = useMemo(() => {
    return scopedTenders.filter((t) => {
      if (selectedDepartmentId !== 'ALL' && t.departmentId !== selectedDepartmentId) return false;
      if (!matchesDateWindow(t.lastUpdated, dateRange)) return false;
      return true;
    });
  }, [scopedTenders, selectedDepartmentId, dateRange]);

  const filteredTenderIds = useMemo(() => new Set(filteredTenders.map((t) => t.id)), [filteredTenders]);
  const filteredFindings = useMemo(
    () => scopedFindings.filter((f) => filteredTenderIds.has(f.tenderId)),
    [scopedFindings, filteredTenderIds],
  );
  const filteredBidders = useMemo(
    () => scopedBidders.filter((b) => filteredTenderIds.has(b.tenderId)),
    [scopedBidders, filteredTenderIds],
  );
  const filteredTasks = useMemo(
    () =>
      scopedTasks.filter((t) => {
        if (selectedDepartmentId !== 'ALL' && t.departmentId !== selectedDepartmentId) return false;
        return matchesDateWindow(t.assignedDate ?? t.dueDate, dateRange);
      }),
    [scopedTasks, selectedDepartmentId, dateRange],
  );

  const visibleDepartments = useMemo(() => {
    if (selectedDepartmentId === 'ALL') return accessibleDepartments;
    return accessibleDepartments.filter((d) => d.id === selectedDepartmentId);
  }, [accessibleDepartments, selectedDepartmentId]);

  const visibleMetrics = useMemo(
    () => computeDepartmentMetrics(visibleDepartments, filteredTenders, filteredFindings, filteredBidders, filteredTasks),
    [visibleDepartments, filteredTenders, filteredFindings, filteredBidders, filteredTasks],
  );

  const useServerKpis = Boolean(backendOnline && backendDashboard && selectedDepartmentId === 'ALL' && dateRange === 'FY26-27');
  const totalDepts = useServerKpis ? backendDashboard!.kpis.totalDepartments : accessibleDepartments.length;
  const activeDepts = useServerKpis ? backendDashboard!.kpis.activeDepartments : accessibleDepartments.filter((d) => d.active).length;
  const totalTenders = useServerKpis ? backendDashboard!.kpis.totalTenders : filteredTenders.length;
  const completedAnalysis = useServerKpis
    ? backendDashboard!.kpis.analysisCompleted
    : filteredTenders.filter(
        (t) => t.analysisStatus === 'Completed' || t.analysisStatus === 'Approved' || t.analysisStatus === 'Review In Progress',
      ).length;
  const inProgressAnalysis = useServerKpis
    ? backendDashboard!.kpis.analysisInProgress
    : filteredTenders.filter(
        (t) => t.analysisStatus === 'Analyzing' || t.analysisStatus === 'Review In Progress' || t.analysisStatus === 'Not Started',
      ).length;
  const pendingBidderEval = useServerKpis
    ? backendDashboard!.kpis.pendingBidderEvaluations
    : filteredBidders.filter((b) => b.evaluationStatus !== 'Approved').length;
  const findingsAwaitingReview = useServerKpis
    ? backendDashboard!.kpis.pendingReviews
    : filteredFindings.filter((f) => ['Pending Review', 'Further Review', 'Clarification Requested'].includes(f.reviewerStatus)).length;
  const criticalFindings = useServerKpis
    ? backendDashboard!.kpis.criticalFindings
    : filteredFindings.filter((f) => f.severity === 'Critical' && !['Rejected', 'Closed'].includes(f.reviewerStatus)).length;
  const overdueTasks = useServerKpis
    ? backendDashboard!.kpis.overdueTasks
    : visibleMetrics.reduce((acc, m) => acc + m.overdueTasks, 0);

  // Aggregate Officer / Team Workload from scoped tenders & tasks
  const officerWorkload = useMemo(() => {
    const map = new Map<
      string,
      { name: string; department: string; role: string; tenders: number; openTasks: number; pendingFindings: number }
    >();
    visibleDepartments.forEach((dept) => {
      dept.members.forEach((m) => {
        const assignedTendersCount = filteredTenders.filter((t) => t.assignedOfficer === m.name).length;
        const openTasksCount = filteredTasks.filter((tk) => tk.assignee === m.name && tk.status !== 'Completed').length;
        const pendingFindingsCount = filteredFindings.filter(
          (f) =>
            f.assignedReviewer === m.name &&
            ['Pending Review', 'Further Review', 'Clarification Requested'].includes(f.reviewerStatus),
        ).length;
        map.set(m.id, {
          name: m.name,
          department: dept.name,
          role: m.role,
          tenders: assignedTendersCount || m.activeTenders,
          openTasks: openTasksCount,
          pendingFindings: pendingFindingsCount,
        });
      });
    });
    return Array.from(map.values());
  }, [visibleDepartments, filteredTenders, filteredTasks, filteredFindings]);

  const recentActivities = useMemo(() => {
    const deptIds = new Set(visibleDepartments.map((d) => d.id));
    return scopedAuditLogs.filter((a) => deptIds.has(a.departmentId)).slice(0, 6);
  }, [scopedAuditLogs, visibleDepartments]);

  const openAssignModal = (deptId: string) => {
    const dept = accessibleDepartments.find((d) => d.id === deptId);
    const firstTender = scopedTenders.find((t) => t.departmentId === deptId);
    setAssignModalDeptId(deptId);
    setTaskAssignee(dept?.members[1]?.name ?? dept?.headName ?? '');
    setTaskTenderId(firstTender?.id ?? scopedTenders[0]?.id ?? '');
    setTaskTitle('Complete pending compliance finding verification & submit review closure');
  };

  const handleAssignSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignModalDeptId || !taskTitle.trim()) return;
    assignTask(assignModalDeptId, taskTenderId, taskTitle.trim(), taskAssignee, '2026-12-22', 'High');
    setAssignModalDeptId(null);
  };

  const handleEscalateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!escalateModalDeptId || !escalationReason.trim()) return;
    escalateDepartmentIssue(escalateModalDeptId, escalationReason.trim());
    setEscalateModalDeptId(null);
    setEscalationReason('');
  };

  const canAssignTasks = canDo('dept-tasks', 'create');
  const canEscalate = canDo('dept-tasks', 'edit');

  const goCriticalFindings = () => {
    if (!canViewMenu('analysis-findings')) return;
    setFindingsFilterPreset({ severity: 'Critical', reviewerStatus: 'ALL', search: '' });
    navigateToRoute('/analysis/findings');
  };

  const goPendingReviews = () => {
    if (canViewMenu('review-pending')) {
      navigateToRoute('/reviews/pending');
    } else if (canViewMenu('analysis-findings')) {
      setFindingsFilterPreset({ severity: 'ALL', reviewerStatus: 'Pending Review', search: '' });
      navigateToRoute('/analysis/findings');
    }
  };

  const focusedDept = visibleDepartments[0];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Header & Filters */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <h1 style={{ fontSize: 22, fontWeight: 700, color: 'var(--gel-blue-dark)' }}>
              {isDeptDashMode ? 'Department Compliance Dashboard' : 'Organization-Wide Compliance Dashboard'}
            </h1>
            <ToneBadge tone="green">Database Workflow States (No AI Estimates)</ToneBadge>
          </div>
          <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', marginTop: 2 }}>
            {isDeptDashMode && focusedDept
              ? `${focusedDept.name} Department (${focusedDept.code}) · Head: ${focusedDept.headName} · ${totalTenders} tenders in ${dateRange}.`
              : `Scoped for ${effectiveUser.name} · ${visibleDepartments.length} department(s) · ${totalTenders} tender(s) in ${dateRange}.`}
          </p>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <select
            className="select select-compact"
            value={selectedDepartmentId}
            disabled={accessibleDepartments.length <= 1 && !effectiveUser.orgWideAccess}
            onChange={(e) => setSelectedDepartmentId(e.target.value)}
            aria-label="Filter dashboard by department"
          >
            {(effectiveUser.orgWideAccess || accessibleDepartments.length > 1) && (
              <option value="ALL">Authorized Departments ({accessibleDepartments.length})</option>
            )}
            {accessibleDepartments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>

          <select
            className="select select-compact"
            value={dateRange}
            onChange={(e) => setDateRange(e.target.value as typeof dateRange)}
            aria-label="Filter dashboard by period"
          >
            <option value="30D">Last 30 Days</option>
            <option value="90D">Last 90 Days</option>
            <option value="FY26-27">FY 2026–27 (All)</option>
          </select>

          {canViewMenu('ai-chat') && (
            <button className="btn btn-secondary btn-sm" onClick={() => navigateToRoute('/ai-assistant/chat')}>
              <MessageSquareText size={14} /> Urja Samvaad
            </button>
          )}

          {canViewMenu('report-compliance') && canDo(activeMenuId, 'export') && (
            <button className="btn btn-primary btn-sm" onClick={() => navigateToRoute('/reports/compliance')}>
              Generate Report
            </button>
          )}
        </div>
      </div>

      {/* Mode Switcher Tabs only when user holds both Management + Department Dashboard permissions */}
      {canMgmt && canDept && (
        <div className="card">
          <div className="tabs" style={{ padding: '0 16px' }}>
            <button
              className={`tab-btn ${!isDeptDashMode ? 'active' : ''}`}
              onClick={() => navigateToRoute('/dashboard/management')}
            >
              Management Dashboard
            </button>
            <button
              className={`tab-btn ${isDeptDashMode ? 'active' : ''}`}
              onClick={() => navigateToRoute('/dashboard/department')}
            >
              Department Dashboard
            </button>
          </div>
        </div>
      )}

      {/* Clickable KPI Cards */}
      <div className="grid-kpi">
        {!isDeptDashMode ? (
          <KpiCard
            label="Accessible Departments"
            value={`${activeDepts} / ${totalDepts}`}
            sublabel={effectiveUser.orgWideAccess ? 'Click to inspect workspace' : 'Assigned department scope'}
            icon={<Building2 size={20} />}
            accentColor="var(--gel-blue)"
            onClick={canViewMenu('dept-overview') ? () => navigateToRoute('/department-workspace/overview') : undefined}
          />
        ) : (
          <KpiCard
            label="Pending Assignments"
            value={filteredTasks.filter((t) => t.status !== 'Completed').length}
            sublabel="Open tasks in department queue"
            icon={<Building2 size={20} />}
            accentColor="var(--gel-blue)"
            onClick={canViewMenu('dept-tasks') ? () => navigateToRoute('/department-workspace/tasks') : undefined}
          />
        )}

        <KpiCard
          label="Scoped Tenders"
          value={totalTenders}
          sublabel="Click to view tender registry"
          icon={<FolderKanban size={20} />}
          accentColor="var(--gel-blue-dark)"
          onClick={canViewMenu('tender-list') ? () => navigateToRoute('/tenders/list') : undefined}
        />

        <KpiCard
          label="Tender Analysis Completed"
          value={completedAnalysis}
          sublabel={`${totalTenders ? Math.round((completedAnalysis / totalTenders) * 100) : 0}% of ${totalTenders} tenders scanned`}
          icon={<FileCheck2 size={20} />}
          accentColor="var(--gel-green)"
          onClick={canViewMenu('analysis-overview') ? () => navigateToRoute('/analysis/overview') : undefined}
        />

        <KpiCard
          label="Analysis In Progress / Pending"
          value={inProgressAnalysis}
          sublabel="Click to open analysis work queue"
          icon={<TrendingUp size={20} />}
          accentColor="var(--gel-blue)"
          onClick={canViewMenu('analysis-overview') ? () => navigateToRoute('/analysis/overview') : undefined}
        />

        <KpiCard
          label="Pending Bidder Evaluations"
          value={pendingBidderEval}
          sublabel={`${filteredBidders.length} scoped bidder submissions`}
          icon={<Users size={20} />}
          accentColor="var(--gel-orange)"
          onClick={
            canViewMenu('bidder-evaluation-matrix')
              ? () => navigateToRoute('/bidders/evaluation')
              : canViewMenu('bidder-list')
                ? () => navigateToRoute('/bidders/list')
                : undefined
          }
        />

        <KpiCard
          label="Findings Awaiting Review"
          value={findingsAwaitingReview}
          sublabel="Click to open pending reviews"
          icon={<FileWarning size={20} />}
          accentColor="var(--gel-orange)"
          onClick={goPendingReviews}
        />

        <KpiCard
          label="Critical Compliance Findings"
          value={criticalFindings}
          sublabel="Click to view critical findings"
          icon={<ShieldAlert size={20} />}
          accentColor="var(--gel-red)"
          onClick={canViewMenu('analysis-findings') ? goCriticalFindings : undefined}
        />

        <KpiCard
          label="Overdue Review Tasks"
          value={overdueTasks}
          sublabel="Click to view department tasks"
          icon={<Clock size={20} />}
          accentColor="var(--gel-red)"
          onClick={canViewMenu('dept-tasks') ? () => navigateToRoute('/department-workspace/tasks') : undefined}
        />
      </div>

      {/* Department-Wise Progress Table */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 style={{ fontSize: 16 }}>
              {isDeptDashMode ? 'Department Compliance Summary' : 'Department-Wise Compliance Progress'}
            </h2>
          </div>
          <ToneBadge tone="blue">{visibleMetrics.length} Department(s) Visible</ToneBadge>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Department</th>
                <th>Department Head</th>
                <th>Tenders</th>
                <th>Analysis Progress</th>
                <th>Bidder Evaluation</th>
                <th>Pending Reviews</th>
                <th>Critical Findings</th>
                <th>Overdue</th>
                <th>Overall Completion</th>
                <th>Last Activity</th>
                {(canViewMenu('dept-overview') || canAssignTasks || canEscalate) && <th>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {visibleMetrics.map((m) => (
                <tr key={m.department.id}>
                  <td>
                    <div
                      style={{
                        fontWeight: 600,
                        color: 'var(--gel-blue-dark)',
                        cursor: canViewMenu('dept-overview') ? 'pointer' : 'default',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                      }}
                      onClick={() =>
                        canViewMenu('dept-overview') &&
                        navigateToRoute('/department-workspace/overview', { departmentId: m.department.id })
                      }
                    >
                      {m.department.name}
                      {canViewMenu('dept-overview') && <ArrowUpRight size={14} />}
                    </div>
                    <div className="mono" style={{ color: 'var(--text-muted)', fontSize: 11.5 }}>{m.department.code}</div>
                  </td>
                  <td>{m.department.headName}</td>
                  <td><strong>{m.totalTenders}</strong></td>
                  <td style={{ minWidth: 120 }}><ProgressBar value={m.analysisProgressPct} color="var(--gel-blue)" /></td>
                  <td style={{ minWidth: 120 }}><ProgressBar value={m.bidderEvaluationPct} color="var(--gel-green)" /></td>
                  <td><ToneBadge tone={m.pendingReviews > 0 ? 'orange' : 'green'}>{m.pendingReviews} pending</ToneBadge></td>
                  <td><ToneBadge tone={m.criticalFindings > 0 ? 'red' : 'green'}>{m.criticalFindings} critical</ToneBadge></td>
                  <td><ToneBadge tone={m.overdueTasks > 0 ? 'red' : 'neutral'}>{m.overdueTasks}</ToneBadge></td>
                  <td style={{ minWidth: 120 }}><ProgressBar value={m.overallCompletionPct} /></td>
                  <td style={{ fontSize: 12, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>{m.department.lastActivity}</td>
                  {(canViewMenu('dept-overview') || canAssignTasks || canEscalate) && (
                    <td>
                      <div style={{ display: 'flex', gap: 6 }}>
                        {canViewMenu('dept-overview') && (
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={() => navigateToRoute('/department-workspace/overview', { departmentId: m.department.id })}
                          >
                            Open Workspace
                          </button>
                        )}
                        {canAssignTasks && (
                          <button className="btn btn-secondary btn-sm" onClick={() => openAssignModal(m.department.id)}>
                            Assign
                          </button>
                        )}
                        {canEscalate && (
                          <button
                            className="btn btn-ghost btn-sm"
                            onClick={() => {
                              setEscalateModalDeptId(m.department.id);
                              setEscalationReason(`Overdue compliance items (${m.overdueTasks}) require priority review closure.`);
                            }}
                            title="Escalate to Department Head"
                          >
                            <AlertTriangle size={14} color="var(--gel-orange)" />
                          </button>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Active Tenders Table (Click tender -> open Tender Workspace) */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 style={{ fontSize: 15.5 }}>
              {isDeptDashMode ? 'Assigned Department Tenders' : 'Active Tenders Requiring Attention'} ({filteredTenders.length})
            </h2>
          </div>
          {canViewMenu('tender-list') && (
            <button className="btn btn-secondary btn-sm" onClick={() => navigateToRoute('/tenders/list')}>
              View All Tenders
            </button>
          )}
        </div>
        {filteredTenders.length === 0 ? (
          <div className="card-body" style={{ color: 'var(--text-secondary)', textAlign: 'center' }}>
            No tenders match the current department or date window filter.
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Tender Reference</th>
                  <th>Title</th>
                  <th>Department</th>
                  <th>Assigned Officer</th>
                  <th>Analysis Status</th>
                  <th>Deadline</th>
                  {canViewMenu('tender-list') && <th>Action</th>}
                </tr>
              </thead>
              <tbody>
                {filteredTenders.map((t) => {
                  const deptName = accessibleDepartments.find((d) => d.id === t.departmentId)?.name ?? t.departmentId;
                  return (
                    <tr key={t.id}>
                      <td className="mono" style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{t.referenceNo}</td>
                      <td style={{ fontWeight: 500, fontSize: 13 }}>{t.title}</td>
                      <td>{deptName}</td>
                      <td>{t.assignedOfficer}</td>
                      <td><ToneBadge tone={getStatusTone(t.analysisStatus)}>{t.analysisStatus}</ToneBadge></td>
                      <td style={{ whiteSpace: 'nowrap' }}>{t.submissionDeadline}</td>
                      {canViewMenu('tender-list') && (
                        <td style={{ whiteSpace: 'nowrap' }}>
                          <div style={{ display: 'inline-flex', gap: 6 }}>
                            <button
                              className="btn btn-secondary btn-sm"
                              onClick={() => navigateToRoute(`/tenders/view/${t.id}/overview`, { tenderId: t.id, departmentId: t.departmentId })}
                            >
                              <Eye size={13} /> View Tender
                            </button>
                            {(canDo('tender-list', 'edit') || canDo('dept-tasks', 'edit') || canDo('management-dashboard', 'create')) && (
                              <button
                                className="btn btn-ghost btn-sm"
                                onClick={() => {
                                  setAssignTenderTargetId(t.id);
                                  setTargetDeptForTender(t.departmentId);
                                  setTargetOfficerForTender(t.assignedOfficer);
                                }}
                              >
                                Assign Dept
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Charts */}
      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <div>
              <h3 style={{ fontSize: 15 }}>Department-Wise Progress Comparison</h3>
              <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Scoped to {visibleMetrics.length} department(s)</span>
            </div>
          </div>
          <div className="card-body">
            <DepartmentProgressChart
              metrics={visibleMetrics}
              onSelectDept={
                canViewMenu('dept-overview')
                  ? (deptId) => navigateToRoute('/department-workspace/overview', { departmentId: deptId })
                  : undefined
              }
            />
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div className="card">
            <div className="card-header">
              <div>
                <h3 style={{ fontSize: 15 }}>Tender Analysis Completion Trend</h3>
                <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>6-month simulated throughput (%)</span>
              </div>
              <ToneBadge tone={filteredTenders.length > 0 ? 'green' : 'neutral'}>
                <CheckCircle2 size={12} />{' '}
                {filteredTenders.length === 0
                  ? '0% (No Data)'
                  : `${Math.round(
                      (filteredTenders.filter((t) => t.analysisStatus === 'Completed' || t.analysisStatus === 'Approved').length /
                        filteredTenders.length) *
                        100,
                    )}% Completed`}
              </ToneBadge>
            </div>
            <div className="card-body">
              <TenderAnalysisTrendChart metrics={visibleMetrics} />
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <h3 style={{ fontSize: 15 }}>Critical &amp; Severity Findings Distribution</h3>
            </div>
            <div className="card-body">
              <FindingsDistributionChart findings={filteredFindings} />
            </div>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <h3 style={{ fontSize: 15 }}>Bidder Evaluation Status &amp; Department Workload</h3>
        </div>
        <div className="card-body">
          <BidderEvaluationStatusChart bidders={filteredBidders} metrics={visibleMetrics} />
        </div>
      </div>

      {/* Officer-Wise Workload & Recent Activities */}
      <div className="grid-2">
        <div className="card">
          <div className="card-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Users size={16} color="var(--gel-blue)" />
              <h3 style={{ fontSize: 15 }}>Officer-Wise Workload ({officerWorkload.length})</h3>
            </div>
            {canViewMenu('dept-members') && (
              <button className="btn btn-ghost btn-sm" onClick={() => navigateToRoute('/department-workspace/members')}>
                View Team
              </button>
            )}
          </div>
          <div className="table-wrap">
            <table className="data-table table-compact">
              <thead>
                <tr>
                  <th>Officer</th>
                  <th>Department</th>
                  <th>Tenders</th>
                  <th>Open Tasks</th>
                  <th>Pending Reviews</th>
                </tr>
              </thead>
              <tbody>
                {officerWorkload.map((o) => (
                  <tr key={`${o.department}-${o.name}`}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{o.name}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{o.role}</div>
                    </td>
                    <td>{o.department}</td>
                    <td><strong>{o.tenders}</strong></td>
                    <td><ToneBadge tone={o.openTasks > 0 ? 'orange' : 'neutral'}>{o.openTasks}</ToneBadge></td>
                    <td><ToneBadge tone={o.pendingFindings > 0 ? 'blue' : 'green'}>{o.pendingFindings}</ToneBadge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Activity size={16} color="var(--gel-blue)" />
              <h3 style={{ fontSize: 15 }}>Recent Compliance Activities</h3>
            </div>
            {canViewMenu('report-audit') && (
              <button className="btn btn-ghost btn-sm" onClick={() => navigateToRoute('/reports/audit')}>
                Audit Log
              </button>
            )}
          </div>
          <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {recentActivities.length === 0 ? (
              <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>No recent activities recorded.</div>
            ) : (
              recentActivities.map((act) => (
                <div
                  key={act.id}
                  style={{
                    padding: '9px 12px',
                    borderRadius: 8,
                    background: 'var(--bg-subtle)',
                    borderLeft: '3px solid var(--gel-blue)',
                    fontSize: 12.5,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontWeight: 600 }}>
                    <span>{act.action}</span>
                    <span style={{ color: 'var(--text-muted)', fontWeight: 500, fontSize: 11 }}>{act.timestamp}</span>
                  </div>
                  <div style={{ color: 'var(--text-secondary)', marginTop: 2 }}>
                    {act.user} · <span className="mono">{act.tenderRef}</span> ({act.departmentName})
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Task Assignment Modal */}
      <Modal
        open={Boolean(assignModalDeptId)}
        onClose={() => setAssignModalDeptId(null)}
        title="Simulate Task Assignment"
      >
        <form onSubmit={handleAssignSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>Target Tender</label>
            <select className="select" value={taskTenderId} onChange={(e) => setTaskTenderId(e.target.value)}>
              {scopedTenders
                .filter((t) => !assignModalDeptId || t.departmentId === assignModalDeptId)
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.referenceNo} — {t.title}
                  </option>
                ))}
            </select>
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>Assign To</label>
            <input className="input" value={taskAssignee} onChange={(e) => setTaskAssignee(e.target.value)} required />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>Task Description</label>
            <textarea className="textarea" rows={3} value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} required />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button type="button" className="btn btn-secondary" onClick={() => setAssignModalDeptId(null)}>Cancel</button>
            <button type="submit" className="btn btn-primary"><Send size={14} /> Assign Task</button>
          </div>
        </form>
      </Modal>

      {/* Escalation Modal */}
      <Modal
        open={Boolean(escalateModalDeptId)}
        onClose={() => setEscalateModalDeptId(null)}
        title="Escalate Department Review Bottleneck"
      >
        <form onSubmit={handleEscalateSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <textarea className="textarea" rows={3} value={escalationReason} onChange={(e) => setEscalationReason(e.target.value)} required />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button type="button" className="btn btn-secondary" onClick={() => setEscalateModalDeptId(null)}>Cancel</button>
            <button type="submit" className="btn btn-warning"><AlertTriangle size={14} /> Send Escalation</button>
          </div>
        </form>
      </Modal>

      {/* Assign Tender to Department Modal */}
      <Modal
        open={Boolean(assignTenderTargetId)}
        onClose={() => setAssignTenderTargetId(null)}
        title="Assign Tender to Department & Officer"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!assignTenderTargetId || !targetDeptForTender) return;
            assignTenderToDepartment(assignTenderTargetId, targetDeptForTender, targetOfficerForTender, 'Assigned via Dashboard Workflow');
            setAssignTenderTargetId(null);
          }}
          style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
        >
          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>Target Department</label>
            <select className="select" value={targetDeptForTender} onChange={(e) => setTargetDeptForTender(e.target.value)}>
              {accessibleDepartments.map((d) => (
                <option key={d.id} value={d.id}>{d.name} ({d.code})</option>
              ))}
            </select>
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>Assigned Officer</label>
            <input className="input" value={targetOfficerForTender} onChange={(e) => setTargetOfficerForTender(e.target.value)} required />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button type="button" className="btn btn-secondary" onClick={() => setAssignTenderTargetId(null)}>Cancel</button>
            <button type="submit" className="btn btn-primary"><Send size={14} /> Assign &amp; Recalculate</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
