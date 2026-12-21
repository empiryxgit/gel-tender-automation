import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRightLeft,
  CheckCircle2,
  ClipboardList,
  Eye,
  FolderOpen,
  History,
  MessageSquarePlus,
  PlusCircle,
  Search,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { useAppState } from '../../context/AppStateContext';
import { TaskAssignment } from '../../types';
import { KpiCard, Modal, ProgressBar, ToneBadge, getStatusTone } from '../ui/Badges';

export const DepartmentWorkspace: React.FC = () => {
  const {
    activeRoute,
    effectiveUser,
    users,
    roles,
    accessibleDepartments,
    departmentMetrics,
    selectedDepartmentId,
    setSelectedDepartmentId,
    scopedTenders,
    scopedFindings,
    scopedBidders,
    scopedTasks,
    canViewMenu,
    canDo,
    navigateToRoute,
    assignTask,
    updateTaskStatus,
    reassignTask,
    addTaskRemark,
    deleteTask,
  } = useAppState();

  const activeDeptId =
    selectedDepartmentId === 'ALL' || !accessibleDepartments.some((d) => d.id === selectedDepartmentId)
      ? accessibleDepartments[0]?.id
      : selectedDepartmentId;

  const dept = accessibleDepartments.find((d) => d.id === activeDeptId) ?? accessibleDepartments[0];
  const metric = departmentMetrics.find((m) => m.department.id === dept?.id) ?? departmentMetrics[0];

  const activeTab: 'overview' | 'members' | 'tasks' =
    activeRoute === '/department-workspace/members'
      ? 'members'
      : activeRoute === '/department-workspace/tasks'
        ? 'tasks'
        : canViewMenu('dept-overview')
          ? 'overview'
          : canViewMenu('dept-members')
            ? 'members'
            : 'tasks';

  // Task Filters & Modals
  const [taskSearch, setTaskSearch] = useState('');
  const [taskAssigneeFilter, setTaskAssigneeFilter] = useState('ALL');
  const [taskStatusFilter, setTaskStatusFilter] = useState('ALL');
  const [memberSearch, setMemberSearch] = useState('');

  const [assignOpen, setAssignOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newTenderId, setNewTenderId] = useState('');
  const [newAssignee, setNewAssignee] = useState('');
  const [newDue, setNewDue] = useState('2026-12-24');
  const [newPriority, setNewPriority] = useState<TaskAssignment['priority']>('High');

  const [reassignTarget, setReassignTarget] = useState<TaskAssignment | null>(null);
  const [reassignEmployee, setReassignEmployee] = useState('');
  const [reassignReason, setReassignReason] = useState('');

  const [historyTaskId, setHistoryTaskId] = useState<string | null>(null);
  const [remarkText, setRemarkText] = useState('');

  if (!dept || !metric) {
    return (
      <div className="card card-body">
        No active departments assigned to your user profile.
      </div>
    );
  }

  const deptTenders = scopedTenders.filter((t) => t.departmentId === dept.id);
  const deptTenderIds = new Set(deptTenders.map((t) => t.id));
  const deptFindings = scopedFindings.filter((f) => deptTenderIds.has(f.tenderId));
  const deptBidders = scopedBidders.filter((b) => deptTenderIds.has(b.tenderId));
  const deptTasks = scopedTasks.filter((t) => t.departmentId === dept.id);
  const historyTask = deptTasks.find((t) => t.id === historyTaskId) ?? null;

  // Build unified Department Members combining dept.members + live User Management accounts assigned to dept
  const mergedMembers = useMemo(() => {
    const memberMap = new Map<
      string,
      {
        id: string;
        employeeId: string;
        name: string;
        designation: string;
        assignedRoles: string[];
        reportingManager: string;
        tendersCount: number;
        openTasksCount: number;
        pendingReviewsCount: number;
        status: 'active' | 'inactive';
      }
    >();

    dept.members.forEach((m) => {
      const liveUser = users.find((u) => u.name.toLowerCase() === m.name.toLowerCase());
      const userRoleNames = liveUser
        ? liveUser.roleIds.map((rid) => roles.find((r) => r.id === rid)?.name ?? rid)
        : [m.role];
      const assignedTenders = deptTenders.filter((t) => t.assignedOfficer === m.name).length;
      const openTasks = deptTasks.filter((tk) => tk.assignee === m.name && tk.status !== 'Completed').length;
      memberMap.set(m.name.toLowerCase(), {
        id: m.id,
        employeeId: liveUser?.employeeCode ?? m.employeeId ?? 'GEL-1000',
        name: m.name,
        designation: liveUser?.title ?? m.designation,
        assignedRoles: userRoleNames,
        reportingManager: m.reportingManager ?? dept.headName,
        tendersCount: assignedTenders || m.activeTenders,
        openTasksCount: openTasks,
        pendingReviewsCount: m.pendingReviews,
        status: liveUser?.status ?? m.status ?? 'active',
      });
    });

    users
      .filter((u) => !u.orgWideAccess && u.departmentIds.includes(dept.id))
      .forEach((u) => {
        if (!memberMap.has(u.name.toLowerCase())) {
          const userRoleNames = u.roleIds.map((rid) => roles.find((r) => r.id === rid)?.name ?? rid);
          const assignedTenders = deptTenders.filter((t) => t.assignedOfficer === u.name).length;
          const openTasks = deptTasks.filter((tk) => tk.assignee === u.name && tk.status !== 'Completed').length;
          memberMap.set(u.name.toLowerCase(), {
            id: u.id,
            employeeId: u.employeeCode,
            name: u.name,
            designation: u.title,
            assignedRoles: userRoleNames,
            reportingManager: dept.headName,
            tendersCount: assignedTenders,
            openTasksCount: openTasks,
            pendingReviewsCount: 0,
            status: u.status,
          });
        }
      });

    const list = Array.from(memberMap.values());
    const q = memberSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.employeeId.toLowerCase().includes(q) ||
        m.designation.toLowerCase().includes(q) ||
        m.assignedRoles.some((r) => r.toLowerCase().includes(q)),
    );
  }, [dept, users, roles, deptTenders, deptTasks, memberSearch]);

  const filteredTasks = useMemo(() => {
    const q = taskSearch.trim().toLowerCase();
    return deptTasks.filter((tk) => {
      if (taskAssigneeFilter !== 'ALL' && tk.assignee !== taskAssigneeFilter) return false;
      if (taskStatusFilter !== 'ALL' && tk.status !== taskStatusFilter) return false;
      if (!q) return true;
      const tenderRef = deptTenders.find((t) => t.id === tk.tenderId)?.referenceNo ?? '';
      return (
        tk.title.toLowerCase().includes(q) ||
        (tk.taskRef ?? tk.id).toLowerCase().includes(q) ||
        tk.assignee.toLowerCase().includes(q) ||
        tenderRef.toLowerCase().includes(q)
      );
    });
  }, [deptTasks, deptTenders, taskSearch, taskAssigneeFilter, taskStatusFilter]);

  const completedActivitiesCount =
    metric.completedAnalyses +
    deptTasks.filter((t) => t.status === 'Completed').length +
    deptFindings.filter((f) => ['Accepted', 'Rejected', 'Closed'].includes(f.reviewerStatus)).length;
  const pendingActivitiesCount =
    deptTasks.filter((t) => t.status !== 'Completed').length +
    deptFindings.filter((f) => ['Pending Review', 'Further Review', 'Clarification Requested'].includes(f.reviewerStatus)).length;

  const recentUpdates = deptTenders
    .flatMap((t) => t.activityHistory.map((a) => ({ ...a, tenderRef: t.referenceNo, tenderId: t.id })))
    .slice(0, 6);

  const handleAssign = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    assignTask(dept.id, newTenderId || deptTenders[0]?.id || '', newTitle.trim(), newAssignee, newDue, newPriority);
    setAssignOpen(false);
    setNewTitle('');
  };

  const handleReassignSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!reassignTarget || !reassignEmployee) return;
    if (reassignTask(reassignTarget.id, reassignEmployee, reassignReason)) {
      setReassignTarget(null);
      setReassignReason('');
    }
  };

  const handleAddRemark = (e: React.FormEvent) => {
    e.preventDefault();
    if (!historyTask || !remarkText.trim()) return;
    if (addTaskRemark(historyTask.id, remarkText)) {
      setRemarkText('');
    }
  };

  const assigneeOptions = Array.from(new Set([...mergedMembers.map((m) => m.name), effectiveUser.name]));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
        <div>
          {canViewMenu('management-dashboard') && (
            <button
              className="btn btn-ghost btn-sm"
              style={{ marginBottom: 6, paddingLeft: 0 }}
              onClick={() => navigateToRoute('/dashboard/management', { departmentId: 'ALL' })}
            >
              <ArrowLeft size={14} /> Back to Management Dashboard
            </button>
          )}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h1 style={{ fontSize: 22, fontWeight: 700, color: 'var(--gel-blue-dark)' }}>{dept.name} Department Workspace</h1>
            <ToneBadge tone="blue">{dept.code}</ToneBadge>
            <ToneBadge tone={dept.active ? 'green' : 'red'}>{dept.active ? 'Active' : 'Inactive'}</ToneBadge>
          </div>
          <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', marginTop: 3 }}>
            Department Head: <strong>{dept.headName}</strong> · Last Activity: {dept.lastActivity} · Scoped for {effectiveUser.name}
          </p>
        </div>

        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          {(effectiveUser.orgWideAccess || accessibleDepartments.length > 1) && (
            <select
              className="select select-compact"
              aria-label="Select department workspace"
              value={dept.id}
              onChange={(e) => setSelectedDepartmentId(e.target.value)}
            >
              {accessibleDepartments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          )}

          {canDo('dept-tasks', 'create') && (
            <button
              className="btn btn-primary btn-sm"
              onClick={() => {
                setNewTenderId(deptTenders[0]?.id ?? '');
                setNewAssignee(mergedMembers[1]?.name ?? dept.headName);
                setAssignOpen(true);
              }}
            >
              <PlusCircle size={15} /> Assign Task
            </button>
          )}
        </div>
      </div>

      {/* Submenu Tabs */}
      <div className="card">
        <div className="tabs" role="tablist" aria-label="Department workspace tabs" style={{ padding: '0 16px' }}>
          {canViewMenu('dept-overview') && (
            <button
              role="tab"
              aria-selected={activeTab === 'overview'}
              className={`tab-btn ${activeTab === 'overview' ? 'active' : ''}`}
              onClick={() => navigateToRoute('/department-workspace/overview')}
            >
              Department Overview
            </button>
          )}
          {canViewMenu('dept-members') && (
            <button
              role="tab"
              aria-selected={activeTab === 'members'}
              className={`tab-btn ${activeTab === 'members' ? 'active' : ''}`}
              onClick={() => navigateToRoute('/department-workspace/members')}
            >
              Department Members ({mergedMembers.length})
            </button>
          )}
          {canViewMenu('dept-tasks') && (
            <button
              role="tab"
              aria-selected={activeTab === 'tasks'}
              className={`tab-btn ${activeTab === 'tasks' ? 'active' : ''}`}
              onClick={() => navigateToRoute('/department-workspace/tasks')}
            >
              Department Tasks ({deptTasks.length})
            </button>
          )}
        </div>
      </div>

      {/* TAB 1: DEPARTMENT OVERVIEW */}
      {activeTab === 'overview' && (
        <>
          <div className="grid-kpi">
            <KpiCard
              label="Total Tenders"
              value={deptTenders.length}
              sublabel="Click to view department tenders"
              icon={<FolderOpen size={20} />}
              accentColor="var(--gel-blue)"
              onClick={canViewMenu('tender-list') ? () => navigateToRoute('/tenders/list', { departmentId: dept.id }) : undefined}
            />
            <KpiCard
              label="Completed Activities"
              value={completedActivitiesCount}
              sublabel={`${metric.analysisProgressPct}% analyses · ${deptBidders.length} bidder sets`}
              icon={<CheckCircle2 size={20} />}
              accentColor="var(--gel-green)"
            />
            <KpiCard
              label="Pending Activities"
              value={pendingActivitiesCount}
              sublabel="Open tasks & unclosed reviews"
              icon={<ClipboardList size={20} />}
              accentColor="var(--gel-orange)"
              onClick={canViewMenu('dept-tasks') ? () => navigateToRoute('/department-workspace/tasks') : undefined}
            />
            <KpiCard
              label="Critical Findings"
              value={metric.criticalFindings}
              sublabel="High-severity issues in scope"
              icon={<Users size={20} />}
              accentColor="var(--gel-red)"
              onClick={canViewMenu('analysis-findings') ? () => navigateToRoute('/analysis/findings') : undefined}
            />
          </div>

          <div className="card">
            <div className="card-header">
              <div>
                <h2 style={{ fontSize: 15.5 }}>Department Information &amp; Assigned Officers</h2>
              </div>
              {canViewMenu('dept-members') && (
                <button className="btn btn-secondary btn-sm" onClick={() => navigateToRoute('/department-workspace/members')}>
                  View All Team Members ({mergedMembers.length})
                </button>
              )}
            </div>
            <div className="card-body">
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12, marginBottom: 14 }}>
                <div style={{ padding: 12, borderRadius: 8, background: 'var(--bg-subtle)' }}>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 700 }}>DEPARTMENT HEAD</div>
                  <div style={{ fontSize: 14, fontWeight: 700, marginTop: 2 }}>{dept.headName}</div>
                </div>
                <div style={{ padding: 12, borderRadius: 8, background: 'var(--bg-subtle)' }}>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 700 }}>ASSIGNED OFFICERS</div>
                  <div style={{ fontSize: 14, fontWeight: 700, marginTop: 2 }}>
                    {mergedMembers.map((m) => m.name).join(', ')}
                  </div>
                </div>
                <div style={{ padding: 12, borderRadius: 8, background: 'var(--bg-subtle)' }}>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 700 }}>OVERALL COMPLETION</div>
                  <div style={{ marginTop: 6 }}>
                    <ProgressBar value={metric.overallCompletionPct} />
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Assigned Tenders */}
          <div className="card">
            <div className="card-header">
              <h2 style={{ fontSize: 15.5 }}>Assigned Department Tenders ({deptTenders.length})</h2>
              {canViewMenu('tender-list') && (
                <button className="btn btn-secondary btn-sm" onClick={() => navigateToRoute('/tenders/list', { departmentId: dept.id })}>
                  Open Tender Registry
                </button>
              )}
            </div>
            {deptTenders.length === 0 ? (
              <div className="card-body" style={{ color: 'var(--text-secondary)', textAlign: 'center' }}>
                No tenders currently registered for {dept.name}.
              </div>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Reference</th>
                      <th>Title</th>
                      <th>Category</th>
                      <th>Analysis Status</th>
                      <th>Assigned Officer</th>
                      <th>Deadline</th>
                      {canViewMenu('tender-list') && <th>Actions</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {deptTenders.map((t) => (
                      <tr key={t.id}>
                        <td className="mono" style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{t.referenceNo}</td>
                        <td style={{ minWidth: 240, fontWeight: 500, fontSize: 13 }}>{t.title}</td>
                        <td style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>{t.category}</td>
                        <td><ToneBadge tone={getStatusTone(t.analysisStatus)}>{t.analysisStatus}</ToneBadge></td>
                        <td style={{ fontSize: 12.5, whiteSpace: 'nowrap' }}>{t.assignedOfficer}</td>
                        <td style={{ fontSize: 12.5, whiteSpace: 'nowrap' }}>{t.submissionDeadline}</td>
                        {canViewMenu('tender-list') && (
                          <td>
                            <div style={{ display: 'flex', gap: 6 }}>
                              <button
                                className="btn btn-primary btn-sm"
                                onClick={() => navigateToRoute(`/tenders/view/${t.id}/overview`, { departmentId: dept.id, tenderId: t.id })}
                              >
                                <Eye size={13} /> View Tender
                              </button>
                              {canViewMenu('analysis-overview') && (
                                <button
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => navigateToRoute(`/analysis/workspace/${t.id}/overview`, { departmentId: dept.id, tenderId: t.id })}
                                >
                                  Analysis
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
            )}
          </div>

          {/* Recent Activity */}
          <div className="card">
            <div className="card-header">
              <h2 style={{ fontSize: 15.5 }}>Recent Department Activity</h2>
              {canViewMenu('review-pending') && (
                <button className="btn btn-ghost btn-sm" onClick={() => navigateToRoute('/reviews/pending')}>
                  Open Review Workbench
                </button>
              )}
            </div>
            <div className="card-body">
              <div className="grid-2" style={{ gap: 12 }}>
                {recentUpdates.map((item) => (
                  <div key={item.id} style={{ paddingLeft: 12, borderLeft: '3px solid var(--gel-blue)', fontSize: 12.5 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                      <strong>{item.action}</strong>
                      <span style={{ color: 'var(--text-muted)', fontSize: 11.5 }}>{item.timestamp}</span>
                    </div>
                    <div style={{ color: 'var(--text-secondary)', marginTop: 2 }}>
                      <span className="mono">{item.tenderRef}</span> · {item.actor} — {item.detail}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}

      {/* TAB 2: DEPARTMENT MEMBERS */}
      {activeTab === 'members' && (
        <div className="card">
          <div className="card-header">
            <div>
              <h2 style={{ fontSize: 16 }}>Department Members &amp; Team Workload</h2>
              <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                Inspect employee designations, reporting hierarchy, assigned roles, workload, and active status.
              </span>
            </div>
            <div style={{ position: 'relative', minWidth: 260 }}>
              <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
              <input
                className="input"
                style={{ paddingLeft: 32 }}
                placeholder="Search name, ID, role..."
                value={memberSearch}
                onChange={(e) => setMemberSearch(e.target.value)}
              />
            </div>
          </div>

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Employee ID</th>
                  <th>Employee Name</th>
                  <th>Designation</th>
                  <th>Assigned Roles</th>
                  <th>Reporting Manager</th>
                  <th>Current Workload</th>
                  <th>Status</th>
                  {canViewMenu('dept-tasks') && <th>Action</th>}
                </tr>
              </thead>
              <tbody>
                {mergedMembers.map((m) => (
                  <tr key={m.id}>
                    <td className="mono" style={{ fontWeight: 600 }}>{m.employeeId}</td>
                    <td style={{ fontWeight: 600 }}>{m.name}</td>
                    <td style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>{m.designation}</td>
                    <td>
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                        {m.assignedRoles.map((r) => (
                          <ToneBadge key={r} tone="blue">{r}</ToneBadge>
                        ))}
                      </div>
                    </td>
                    <td>{m.reportingManager}</td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <ToneBadge tone="neutral">{m.tendersCount} tender(s)</ToneBadge>
                        <ToneBadge tone={m.openTasksCount > 0 ? 'orange' : 'green'}>{m.openTasksCount} open task(s)</ToneBadge>
                      </div>
                    </td>
                    <td>
                      <ToneBadge tone={m.status === 'active' ? 'green' : 'red'}>
                        {m.status === 'active' ? 'Active' : 'Inactive'}
                      </ToneBadge>
                    </td>
                    {canViewMenu('dept-tasks') && (
                      <td>
                        <button
                          className="btn btn-secondary btn-sm"
                          onClick={() => {
                            setTaskAssigneeFilter(m.name);
                            navigateToRoute('/department-workspace/tasks');
                          }}
                        >
                          View Tasks
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
                {mergedMembers.length === 0 && (
                  <tr>
                    <td colSpan={8} style={{ textAlign: 'center', padding: 28, color: 'var(--text-secondary)' }}>
                      No team members match &ldquo;{memberSearch}&rdquo;.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: DEPARTMENT TASKS */}
      {activeTab === 'tasks' && (
        <div className="card">
          <div className="card-header">
            <div>
              <h2 style={{ fontSize: 16 }}>Department Task Work Queue ({filteredTasks.length})</h2>
              <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                Assign, reassign, update status, record remarks, and track task audit history.
              </span>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className={`btn btn-sm ${taskAssigneeFilter === effectiveUser.name ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() =>
                  setTaskAssigneeFilter((prev) => (prev === effectiveUser.name ? 'ALL' : effectiveUser.name))
                }
              >
                My Assigned Queue ({deptTasks.filter((t) => t.assignee === effectiveUser.name).length})
              </button>
              {canDo('dept-tasks', 'create') && (
                <button
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    setNewTenderId(deptTenders[0]?.id ?? '');
                    setNewAssignee(mergedMembers[1]?.name ?? dept.headName);
                    setAssignOpen(true);
                  }}
                >
                  <PlusCircle size={14} /> Assign Task
                </button>
              )}
            </div>
          </div>

          {/* Filter Strip */}
          <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border-color)', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10 }}>
            <div style={{ position: 'relative' }}>
              <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
              <input
                className="input"
                style={{ paddingLeft: 32 }}
                placeholder="Search task ref, tender, description..."
                value={taskSearch}
                onChange={(e) => setTaskSearch(e.target.value)}
              />
            </div>
            <select className="select" value={taskAssigneeFilter} onChange={(e) => setTaskAssigneeFilter(e.target.value)}>
              <option value="ALL">All Assigned Employees</option>
              {assigneeOptions.map((name) => (
                <option key={name} value={name}>{name}</option>
              ))}
            </select>
            <select className="select" value={taskStatusFilter} onChange={(e) => setTaskStatusFilter(e.target.value)}>
              <option value="ALL">All Statuses</option>
              <option value="Pending">Pending</option>
              <option value="In Progress">In Progress</option>
              <option value="Escalated">Escalated</option>
              <option value="Completed">Completed</option>
            </select>
          </div>

          {filteredTasks.length === 0 ? (
            <div style={{ padding: 36, textAlign: 'center', color: 'var(--text-secondary)' }}>
              No tasks match the selected filters.
            </div>
          ) : (
            <div className="table-wrap">
              <table className="data-table table-compact">
                <thead>
                  <tr>
                    <th>Task Ref</th>
                    <th>Tender Reference</th>
                    <th>Task Description</th>
                    <th>Assigned Employee</th>
                    <th>Due / Assigned Date</th>
                    <th>Priority</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTasks.map((task) => {
                    const tender = deptTenders.find((t) => t.id === task.tenderId);
                    return (
                      <tr key={task.id}>
                        <td className="mono" style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{task.taskRef ?? task.id}</td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          {tender && canViewMenu('tender-list') ? (
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm mono"
                              style={{ padding: 0, color: 'var(--gel-blue-dark)', fontWeight: 600 }}
                              onClick={() => navigateToRoute(`/tenders/view/${tender.id}/overview`, { tenderId: tender.id })}
                            >
                              {tender.referenceNo}
                            </button>
                          ) : (
                            <span className="mono">{tender?.referenceNo ?? task.tenderId}</span>
                          )}
                        </td>
                        <td style={{ maxWidth: 185, fontWeight: 500 }}>{task.title}</td>
                        <td style={{ whiteSpace: 'nowrap', fontWeight: 600 }}>{task.assignee}</td>
                        <td style={{ whiteSpace: 'nowrap', fontSize: 12 }}>
                          <div>
                            <strong>{task.dueDate}</strong>
                            {(task.isOverdue || (task.status !== 'Completed' && task.dueDate < new Date().toISOString().slice(0, 10))) && (
                              <span style={{ marginLeft: 6 }}><ToneBadge tone="red">OVERDUE</ToneBadge></span>
                            )}
                          </div>
                          <div style={{ color: 'var(--text-muted)', fontSize: 11 }}>Asgn: {task.assignedDate ?? '2026-12-16'}</div>
                        </td>
                        <td>
                          <ToneBadge tone={task.priority === 'Urgent' ? 'red' : task.priority === 'High' ? 'orange' : 'blue'}>
                            {task.priority}
                          </ToneBadge>
                        </td>
                        <td>
                          {canDo('dept-tasks', 'edit') ? (
                            <select
                              className="select select-compact"
                              aria-label={`Status for ${task.taskRef ?? task.id}`}
                              value={task.status}
                              onChange={(e) => updateTaskStatus(task.id, e.target.value as TaskAssignment['status'])}
                            >
                              <option value="Pending">Pending</option>
                              <option value="In Progress">In Progress</option>
                              <option value="Escalated">Escalated</option>
                              <option value="Completed">Completed</option>
                            </select>
                          ) : (
                            <ToneBadge tone={getStatusTone(task.status)}>{task.status}</ToneBadge>
                          )}
                        </td>
                        <td style={{ whiteSpace: 'nowrap' }}>
                          <div style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'stretch', gap: 4 }}>
                            <div style={{ display: 'inline-flex', gap: 4 }}>
                              {canDo('dept-tasks', 'edit') && (
                                <button
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => {
                                    setReassignTarget(task);
                                    setReassignEmployee(task.assignee);
                                    setReassignReason('');
                                  }}
                                >
                                  <ArrowRightLeft size={12} /> Reassign
                                </button>
                              )}
                              {canDo('dept-tasks', 'delete') && (
                                <button className="btn btn-ghost btn-sm" onClick={() => deleteTask(task.id)} aria-label="Delete task">
                                  <Trash2 size={13} color="var(--gel-red)" />
                                </button>
                              )}
                            </div>
                            <button
                              className="btn btn-secondary btn-sm"
                              onClick={() => setHistoryTaskId(task.id)}
                            >
                              <History size={12} /> Remarks ({(task.remarks ?? []).length})
                            </button>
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

      {/* Assign Task Modal */}
      <Modal open={assignOpen} onClose={() => setAssignOpen(false)} title={`Assign Task — ${dept.name}`}>
        <form onSubmit={handleAssign} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>Tender</label>
            <select className="select" value={newTenderId} onChange={(e) => setNewTenderId(e.target.value)}>
              {deptTenders.map((t) => (
                <option key={t.id} value={t.id}>{t.referenceNo} — {t.title}</option>
              ))}
            </select>
          </div>
          <div className="grid-2">
            <div>
              <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>Assign Employee</label>
              <select className="select" value={newAssignee} onChange={(e) => setNewAssignee(e.target.value)}>
                {assigneeOptions.map((name) => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>Priority &amp; Due Date</label>
              <div style={{ display: 'flex', gap: 8 }}>
                <select className="select" value={newPriority} onChange={(e) => setNewPriority(e.target.value as TaskAssignment['priority'])}>
                  <option value="Normal">Normal</option>
                  <option value="High">High</option>
                  <option value="Urgent">Urgent</option>
                </select>
                <input className="input" type="date" value={newDue} onChange={(e) => setNewDue(e.target.value)} />
              </div>
            </div>
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>Task Description *</label>
            <textarea className="textarea" rows={3} value={newTitle} onChange={(e) => setNewTitle(e.target.value)} required />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button type="button" className="btn btn-secondary" onClick={() => setAssignOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-primary"><UserPlus size={14} /> Assign Task</button>
          </div>
        </form>
      </Modal>

      {/* Reassign Task Modal */}
      <Modal
        open={Boolean(reassignTarget)}
        onClose={() => setReassignTarget(null)}
        title={`Reassign Task — ${reassignTarget?.taskRef ?? ''}`}
        subtitle={reassignTarget?.title}
      >
        <form onSubmit={handleReassignSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>New Assigned Employee</label>
            <select className="select" value={reassignEmployee} onChange={(e) => setReassignEmployee(e.target.value)}>
              {assigneeOptions.map((name) => (
                <option key={name} value={name}>{name}</option>
              ))}
            </select>
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>Reassignment Note</label>
            <input
              className="input"
              placeholder="e.g., Workload rebalancing for priority tender deadline"
              value={reassignReason}
              onChange={(e) => setReassignReason(e.target.value)}
            />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button type="button" className="btn btn-secondary" onClick={() => setReassignTarget(null)}>Cancel</button>
            <button type="submit" className="btn btn-primary">Confirm Reassignment</button>
          </div>
        </form>
      </Modal>

      {/* Task Remarks & History Modal */}
      <Modal
        open={Boolean(historyTask)}
        onClose={() => setHistoryTaskId(null)}
        title={`Task Remarks & History — ${historyTask?.taskRef ?? ''}`}
        subtitle={historyTask?.title}
        size="lg"
        footer={
          <button className="btn btn-primary" onClick={() => setHistoryTaskId(null)}>
            Close
          </button>
        }
      >
        {historyTask && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', padding: 12, borderRadius: 8, background: 'var(--bg-subtle)' }}>
              <span>Assignee: <strong>{historyTask.assignee}</strong></span>
              <span>· Assigned: <strong>{historyTask.assignedDate ?? '2026-12-16'}</strong></span>
              <span>· Due: <strong>{historyTask.dueDate}</strong></span>
              <ToneBadge tone={getStatusTone(historyTask.status)}>{historyTask.status}</ToneBadge>
            </div>

            <div>
              <h4 style={{ fontSize: 13.5, marginBottom: 8 }}>Remarks ({(historyTask.remarks ?? []).length})</h4>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 10 }}>
                {(historyTask.remarks ?? []).length === 0 ? (
                  <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>No remarks added yet.</div>
                ) : (
                  (historyTask.remarks ?? []).map((rm) => (
                    <div key={rm.id} style={{ padding: '8px 12px', borderRadius: 8, border: '1px solid var(--border-color)', background: '#FFFFFF' }}>
                      <div style={{ fontSize: 12, fontWeight: 600 }}>
                        {rm.author} <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>· {rm.timestamp}</span>
                      </div>
                      <div style={{ fontSize: 13, marginTop: 3 }}>{rm.text}</div>
                    </div>
                  ))
                )}
              </div>
              {canDo('dept-tasks', 'edit') && (
                <form onSubmit={handleAddRemark} style={{ display: 'flex', gap: 8 }}>
                  <input
                    className="input"
                    placeholder="Add task remark or coordination note..."
                    value={remarkText}
                    onChange={(e) => setRemarkText(e.target.value)}
                  />
                  <button type="submit" className="btn btn-secondary btn-sm">
                    <MessageSquarePlus size={14} /> Add Remark
                  </button>
                </form>
              )}
            </div>

            <div>
              <h4 style={{ fontSize: 13.5, marginBottom: 8 }}>Task Audit History</h4>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {(historyTask.history ?? []).map((h) => (
                  <div key={h.id} style={{ paddingLeft: 10, borderLeft: '3px solid var(--gel-blue)', fontSize: 12.5 }}>
                    <div style={{ fontWeight: 600 }}>
                      {h.action} <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>· {h.timestamp}</span>
                    </div>
                    <div style={{ color: 'var(--text-secondary)' }}>{h.actor} — {h.detail}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
