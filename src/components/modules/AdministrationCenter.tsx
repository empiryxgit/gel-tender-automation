import React, { useMemo, useState } from 'react';
import {
  Activity,
  Building2,
  Check,
  Download,
  Edit3,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Plus,
  RotateCcw,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { MENU_CATALOG } from '../../config/menuCatalog';
import { useAppState } from '../../context/AppStateContext';
import { analyzeUserAccess } from '../../services/permissionEngine';
import { triggerMockFileDownload } from '../../services/simulationEngine';
import { ALL_PERMISSION_ACTIONS, Department, MenuPermission, PermissionAction, Role, User } from '../../types';
import { Modal, ToneBadge, getStatusTone } from '../ui/Badges';

export const AdministrationCenter: React.FC = () => {
  const {
    activeRoute,
    navigateToRoute,
    users,
    roles,
    departments,
    allAuditLogs,
    loggedInUser,
    canDo,
    createUser,
    updateUser,
    deleteUser,
    createRole,
    updateRole,
    deleteRole,
    createDepartment,
    updateDepartment,
    startPreviewAsUser,
    resetDemoData,
    recordExportAudit,
    notify,
  } = useAppState();

  const currentTab =
    activeRoute === '/admin/roles'
      ? 'roles'
      : activeRoute === '/admin/permissions'
        ? 'permissions'
        : activeRoute === '/admin/access-mapping'
          ? 'access'
          : activeRoute === '/admin/departments'
            ? 'departments'
            : activeRoute === '/admin/audit'
              ? 'audit'
              : 'users';

  // --- User Modal State ---
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [uName, setUName] = useState('');
  const [uTitle, setUTitle] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uEmpCode, setUEmpCode] = useState('');
  const [uStatus, setUStatus] = useState<'active' | 'inactive'>('active');
  const [uOrgWide, setUOrgWide] = useState(false);
  const [uDeptIds, setUDeptIds] = useState<string[]>([]);
  const [uRoleIds, setURoleIds] = useState<string[]>([]);
  const [uPassword, setUPassword] = useState('');
  const [showUPassword, setShowUPassword] = useState(false);

  // --- Role Editor State ---
  const [selectedRoleId, setSelectedRoleId] = useState<string>(roles[3]?.id ?? roles[0]?.id ?? '');
  const [roleModalOpen, setRoleModalOpen] = useState(false);
  const [newRoleName, setNewRoleName] = useState('');
  const [newRoleDesc, setNewRoleDesc] = useState('');
  const [draftRolePerms, setDraftRolePerms] = useState<MenuPermission[] | null>(null);

  // --- User Access Inspector State ---
  const [inspectUserId, setInspectUserId] = useState<string>(users[3]?.id ?? users[0]?.id ?? '');

  // --- Department Modal State ---
  const [deptModalOpen, setDeptModalOpen] = useState(false);
  const [editingDept, setEditingDept] = useState<Department | null>(null);
  const [dCode, setDCode] = useState('');
  const [dName, setDName] = useState('');
  const [dHead, setDHead] = useState('');

  // --- Audit filter ---
  const [auditCat, setAuditCat] = useState<'ALL' | 'workflow' | 'admin' | 'security'>('ALL');
  const [auditSearch, setAuditSearch] = useState('');

  const activeRole: Role | undefined = roles.find((r) => r.id === selectedRoleId) ?? roles[0];
  const workingPerms: MenuPermission[] = useMemo(
    () => draftRolePerms ?? activeRole?.permissions ?? [],
    [draftRolePerms, activeRole],
  );

  const inspectedUser = users.find((u) => u.id === inspectUserId) ?? users[0];
  const inspectedAnalysis = useMemo(
    () => (inspectedUser ? analyzeUserAccess(inspectedUser, roles, departments) : null),
    [inspectedUser, roles, departments],
  );

  const openCreateUserModal = () => {
    setEditingUser(null);
    setUName('');
    setUTitle('Procurement Officer');
    setUEmail('');
    setUEmpCode(`GEL-${Math.floor(1400 + Math.random() * 500)}`);
    setUStatus('active');
    setUOrgWide(false);
    setUDeptIds(departments[0] ? [departments[0].id] : []);
    setURoleIds(roles[0] ? [roles[0].id] : []);
    setUPassword('');
    setShowUPassword(false);
    setUserModalOpen(true);
  };

  const openEditUserModal = (user: User) => {
    setEditingUser(user);
    setUName(user.name);
    setUTitle(user.title);
    setUEmail(user.email);
    setUEmpCode(user.employeeCode);
    setUStatus(user.status);
    setUOrgWide(Boolean(user.orgWideAccess));
    setUDeptIds([...user.departmentIds]);
    setURoleIds([...user.roleIds]);
    setUPassword('');
    setShowUPassword(false);
    setUserModalOpen(true);
  };

  const handleSaveUser = (e: React.FormEvent) => {
    e.preventDefault();
    if (!uName.trim()) return;
    if (!editingUser && uPassword.trim().length < 6) {
      notify('Please set an initial password of at least 6 characters for the new user.', 'warning');
      return;
    }
    const emailVal = uEmail.trim() || `${uName.toLowerCase().replace(/\s+/g, '.')}@gujarat-energy.com`;
    if (editingUser) {
      updateUser(editingUser.id, {
        name: uName.trim(),
        title: uTitle.trim(),
        email: emailVal,
        employeeCode: uEmpCode.trim(),
        status: uStatus,
        orgWideAccess: uOrgWide,
        departmentIds: uDeptIds,
        roleIds: uRoleIds,
        password: uPassword.trim() || undefined,
      });
    } else {
      createUser({
        name: uName.trim(),
        title: uTitle.trim(),
        email: emailVal,
        employeeCode: uEmpCode.trim(),
        status: uStatus,
        orgWideAccess: uOrgWide,
        departmentIds: uDeptIds,
        roleIds: uRoleIds,
        password: uPassword.trim(),
      });
    }
    setUPassword('');
    setUserModalOpen(false);
  };

  const togglePermAction = (menuId: string, action: PermissionAction) => {
    const base = [...workingPerms];
    const idx = base.findIndex((p) => p.menuId === menuId);
    if (idx === -1) {
      const actions: PermissionAction[] = action === 'view' ? ['view'] : ['view', action];
      base.push({ menuId, actions });
    } else {
      const current = new Set(base[idx].actions);
      if (current.has(action)) {
        current.delete(action);
        // Removing 'view' clears all other actions for that submenu
        if (action === 'view') {
          current.clear();
        }
      } else {
        current.add(action);
        if (action !== 'view') current.add('view');
      }
      if (current.size === 0) {
        base.splice(idx, 1);
      } else {
        base[idx] = { menuId, actions: Array.from(current) };
      }
    }
    setDraftRolePerms(base);
  };

  const handleSaveRolePermissions = () => {
    if (!activeRole) return;
    const ok = updateRole(activeRole.id, { permissions: workingPerms });
    if (ok) {
      setDraftRolePerms(null);
    }
  };

  const handleCreateRole = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRoleName.trim()) return;
    const ok = createRole({
      name: newRoleName.trim(),
      description: newRoleDesc.trim() || 'Custom GEL governance role',
      permissions: [
        { menuId: 'department-dashboard', actions: ['view'] },
        { menuId: 'tender-list', actions: ['view'] },
      ],
    });
    if (ok) {
      setRoleModalOpen(false);
      setNewRoleName('');
      setNewRoleDesc('');
    }
  };

  const openCreateDeptModal = () => {
    setEditingDept(null);
    setDCode('');
    setDName('');
    setDHead('');
    setDeptModalOpen(true);
  };

  const openEditDeptModal = (dept: Department) => {
    setEditingDept(dept);
    setDCode(dept.code);
    setDName(dept.name);
    setDHead(dept.headName);
    setDeptModalOpen(true);
  };

  const handleSaveDepartment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!dCode.trim() || !dName.trim()) return;
    if (editingDept) {
      updateDepartment(editingDept.id, {
        code: dCode.trim().toUpperCase(),
        name: dName.trim(),
        headName: dHead.trim() || editingDept.headName,
      });
    } else {
      createDepartment({ code: dCode.trim(), name: dName.trim(), headName: dHead.trim() || 'Assigned Head' });
    }
    setDeptModalOpen(false);
    setEditingDept(null);
    setDCode('');
    setDName('');
    setDHead('');
  };

  const filteredAudit = allAuditLogs.filter((a) => {
    if (auditCat !== 'ALL' && (a.category ?? 'workflow') !== auditCat) return false;
    const q = auditSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      a.action.toLowerCase().includes(q) ||
      a.user.toLowerCase().includes(q) ||
      a.tenderRef.toLowerCase().includes(q) ||
      a.departmentName.toLowerCase().includes(q)
    );
  });

  const exportAuditLogs = () => {
    if (!canDo('admin-audit', 'export')) {
      notify('Access Denied: Export permission required on Audit Logs.', 'error');
      return;
    }
    const csv = [
      ['Timestamp', 'Category', 'User', 'Role', 'Action', 'Target', 'Department', 'Previous', 'New'],
      ...filteredAudit.map((a) => [
        a.timestamp,
        a.category ?? 'workflow',
        a.user,
        a.roleLabel,
        a.action,
        a.tenderRef,
        a.departmentName,
        a.previousStatus,
        a.newStatus,
      ]),
    ]
      .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    triggerMockFileDownload('GEL_Admin_Audit_Logs.csv', csv, 'text/csv;charset=utf-8');
    recordExportAudit('Admin Security & Workflow Audit Log');
    notify('Exported Admin Audit Logs CSV', 'success');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 700, color: 'var(--gel-blue-dark)' }}>
            Super Admin Control Center
          </h1>
          <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', marginTop: 2 }}>
            Centralized user provisioning, multi-role RBAC configuration, submenu permission matrix, department scoping, and live User Access Preview.
          </p>
        </div>

        <button className="btn btn-secondary btn-sm" onClick={resetDemoData}>
          <RotateCcw size={14} /> Reset Prototype Baseline
        </button>
      </div>

      {/* Submenu Navigation Tabs */}
      <div className="card">
        <div className="tabs" style={{ padding: '0 16px', flexWrap: 'wrap' }}>
          {canDo('admin-departments', 'view') && (
            <button className={`tab-btn ${currentTab === 'departments' ? 'active' : ''}`} onClick={() => navigateToRoute('/admin/departments')}>
              <Building2 size={15} /> Departments ({departments.length})
            </button>
          )}
          {canDo('admin-users', 'view') && (
            <button className={`tab-btn ${currentTab === 'users' ? 'active' : ''}`} onClick={() => navigateToRoute('/admin/users')}>
              <Users size={15} /> User Management ({users.length})
            </button>
          )}
          {canDo('admin-roles', 'view') && (
            <button className={`tab-btn ${currentTab === 'roles' ? 'active' : ''}`} onClick={() => navigateToRoute('/admin/roles')}>
              <ShieldCheck size={15} /> Role Management ({roles.length})
            </button>
          )}
          {canDo('admin-permissions', 'view') && (
            <button className={`tab-btn ${currentTab === 'permissions' ? 'active' : ''}`} onClick={() => navigateToRoute('/admin/permissions')}>
              <KeyRound size={15} /> Menu Permissions
            </button>
          )}
          {canDo('admin-access-mapping', 'view') && (
            <button className={`tab-btn ${currentTab === 'access' ? 'active' : ''}`} onClick={() => navigateToRoute('/admin/access-mapping')}>
              <Eye size={15} /> User Access Mapping &amp; Preview
            </button>
          )}
          {canDo('admin-audit', 'view') && (
            <button className={`tab-btn ${currentTab === 'audit' ? 'active' : ''}`} onClick={() => navigateToRoute('/admin/audit')}>
              <Activity size={15} /> Audit Logs ({allAuditLogs.length})
            </button>
          )}
        </div>
      </div>

      {/* TAB 1: USER MANAGEMENT */}
      {currentTab === 'users' && (
        <div className="card">
          <div className="card-header">
            <div>
              <h2 style={{ fontSize: 16 }}>User Accounts &amp; Multi-Role / Department Assignments</h2>
              <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                Inactive users are blocked from entering the prototype. Multi-role assignments combine permissions with OR inheritance.
              </span>
            </div>
            {canDo('admin-users', 'create') && (
              <button className="btn btn-primary btn-sm" onClick={openCreateUserModal}>
                <UserPlus size={15} /> Add User
              </button>
            )}
          </div>

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>User</th>
                  <th>Emp Code</th>
                  <th>Assigned Departments</th>
                  <th>Assigned Roles</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{u.name}</div>
                      <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{u.title} · {u.email}</div>
                    </td>
                    <td className="mono">{u.employeeCode}</td>
                    <td>
                      {u.orgWideAccess ? (
                        <ToneBadge tone="blue">Organization-Wide (All)</ToneBadge>
                      ) : (
                        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                          {u.departmentIds.map((did) => {
                            const d = departments.find((item) => item.id === did);
                            return <ToneBadge key={did} tone="neutral">{d?.name ?? did}</ToneBadge>;
                          })}
                          {u.departmentIds.length === 0 && <ToneBadge tone="red">No Dept</ToneBadge>}
                        </div>
                      )}
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                        {u.roleIds.map((rid) => {
                          const r = roles.find((item) => item.id === rid);
                          return <ToneBadge key={rid} tone="blue">{r?.name ?? rid}</ToneBadge>;
                        })}
                        {u.roleIds.length === 0 && <ToneBadge tone="red">No Role</ToneBadge>}
                      </div>
                    </td>
                    <td>
                      <ToneBadge tone={u.status === 'active' ? 'green' : 'red'}>
                        {u.status === 'active' ? 'Active' : 'Inactive'}
                      </ToneBadge>
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {canDo('admin-users', 'edit') && (
                          <button className="btn btn-secondary btn-sm" onClick={() => openEditUserModal(u)}>
                            <Edit3 size={13} /> Edit
                          </button>
                        )}
                        {canDo('admin-users', 'edit') && u.id !== loggedInUser.id && (
                          <button
                            className={`btn btn-sm ${u.status === 'active' ? 'btn-warning' : 'btn-success'}`}
                            onClick={() => updateUser(u.id, { status: u.status === 'active' ? 'inactive' : 'active' })}
                          >
                            {u.status === 'active' ? 'Deactivate' : 'Activate'}
                          </button>
                        )}
                        {canDo('admin-access-mapping', 'view') && u.status === 'active' && (
                          <button
                            className="btn btn-primary btn-sm"
                            onClick={() => startPreviewAsUser(u.id)}
                          >
                            <Eye size={13} /> Preview
                          </button>
                        )}
                        {canDo('admin-users', 'delete') && u.id !== loggedInUser.id && (
                          <button className="btn btn-ghost btn-sm" onClick={() => deleteUser(u.id)} aria-label="Delete user">
                            <Trash2 size={14} color="var(--gel-red)" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2 & TAB 3: ROLE MANAGEMENT & MENU PERMISSION MATRIX */}
      {(currentTab === 'roles' || currentTab === 'permissions') && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="card card-body" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <label style={{ fontSize: 13, fontWeight: 600 }}>Configure Role:</label>
              <select
                className="select select-compact"
                value={activeRole?.id ?? ''}
                onChange={(e) => {
                  setSelectedRoleId(e.target.value);
                  setDraftRolePerms(null);
                }}
              >
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.permissions.length} submenus)
                  </option>
                ))}
              </select>
              {draftRolePerms && <ToneBadge tone="orange">Unsaved Changes</ToneBadge>}
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {canDo('admin-roles', 'create') && currentTab === 'roles' && (
                <button className="btn btn-secondary btn-sm" onClick={() => setRoleModalOpen(true)}>
                  <Plus size={14} /> Create New Role
                </button>
              )}
              {canDo('admin-roles', 'delete') && currentTab === 'roles' && activeRole && activeRole.id !== 'role-super-admin' && (
                <button className="btn btn-danger btn-sm" onClick={() => deleteRole(activeRole.id)}>
                  <Trash2 size={14} /> Delete Role
                </button>
              )}
              {(canDo('admin-roles', 'edit') || canDo('admin-permissions', 'edit')) && (
                <button className="btn btn-primary btn-sm" onClick={handleSaveRolePermissions}>
                  <Check size={14} /> Save Role Permissions
                </button>
              )}
            </div>
          </div>

          {activeRole && (
            <div className="card">
              <div className="card-header">
                <div>
                  <h2 style={{ fontSize: 16 }}>Submenu &amp; Action Permission Matrix — {activeRole.name}</h2>
                  <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 2 }}>{activeRole.description}</p>
                </div>
                <ToneBadge tone="blue">
                  Assigned to {users.filter((u) => u.roleIds.includes(activeRole.id)).length} user(s)
                </ToneBadge>
              </div>

              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Module</th>
                      <th>Submenu</th>
                      {ALL_PERMISSION_ACTIONS.map((act) => (
                        <th key={act} style={{ textAlign: 'center' }}>{act.toUpperCase()}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {MENU_CATALOG.map((mod) =>
                      mod.submenus.map((sub, idx) => {
                        const existing = workingPerms.find((p) => p.menuId === sub.id);
                        const activeSet = new Set(existing?.actions ?? []);
                        return (
                          <tr key={sub.id}>
                            <td style={{ fontWeight: idx === 0 ? 700 : 400, color: idx === 0 ? 'var(--gel-blue-dark)' : 'var(--text-muted)' }}>
                              {idx === 0 ? mod.label : '↳'}
                            </td>
                            <td>
                              <div style={{ fontWeight: 600, fontSize: 13 }}>{sub.label}</div>
                              <div className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>{sub.id}</div>
                            </td>
                            {ALL_PERMISSION_ACTIONS.map((act) => {
                              const supported = sub.supportedActions.includes(act);
                              const checked = activeSet.has(act);
                              return (
                                <td key={act} style={{ textAlign: 'center' }}>
                                  {supported ? (
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      disabled={!canDo('admin-roles', 'edit') && !canDo('admin-permissions', 'edit')}
                                      onChange={() => togglePermAction(sub.id, act)}
                                      aria-label={`${sub.label} ${act}`}
                                      style={{ width: 16, height: 16, cursor: 'pointer', accentColor: 'var(--gel-blue)' }}
                                    />
                                  ) : (
                                    <span style={{ color: '#CBD5DC' }}>—</span>
                                  )}
                                </td>
                              );
                            })}
                          </tr>
                        );
                      }),
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: USER ACCESS MAPPING & PREVIEW */}
      {currentTab === 'access' && inspectedUser && inspectedAnalysis && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="card card-body" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <label style={{ fontSize: 13.5, fontWeight: 700 }}>Inspect User Access:</label>
              <select
                className="select select-compact"
                value={inspectedUser.id}
                onChange={(e) => setInspectUserId(e.target.value)}
              >
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} — {u.title} ({u.status})
                  </option>
                ))}
              </select>
              <ToneBadge tone={inspectedUser.status === 'active' ? 'green' : 'red'}>
                {inspectedUser.status.toUpperCase()}
              </ToneBadge>
            </div>

            <button
              className="btn btn-primary"
              disabled={inspectedUser.status !== 'active'}
              onClick={() => startPreviewAsUser(inspectedUser.id)}
            >
              <Eye size={16} /> Preview as {inspectedUser.name}
            </button>
          </div>

          {/* 1, 2, 3: User Info, Assigned Departments, Assigned Roles */}
          <div className="grid-3">
            <div className="card card-body">
              <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 6 }}>1. USER INFORMATION</div>
              <div style={{ fontSize: 16, fontWeight: 700 }}>{inspectedUser.name}</div>
              <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{inspectedUser.title}</div>
              <div className="mono" style={{ fontSize: 12, marginTop: 6 }}>{inspectedUser.email} · {inspectedUser.employeeCode}</div>
            </div>

            <div className="card card-body">
              <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 6 }}>2. ASSIGNED DEPARTMENTS</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {inspectedUser.orgWideAccess ? (
                  <ToneBadge tone="blue">Organization-Wide (All {departments.length} Departments)</ToneBadge>
                ) : (
                  inspectedAnalysis.accessibleDepts.map((d) => (
                    <ToneBadge key={d.id} tone="green">{d.code} — {d.name}</ToneBadge>
                  ))
                )}
                {inspectedAnalysis.accessibleDepts.length === 0 && !inspectedUser.orgWideAccess && (
                  <ToneBadge tone="red">No Active Departments</ToneBadge>
                )}
              </div>
            </div>

            <div className="card card-body">
              <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 6 }}>3. ASSIGNED ROLES (OR INHERITANCE)</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {inspectedAnalysis.assignedRoles.map((r) => (
                  <ToneBadge key={r.id} tone="blue">{r.name}</ToneBadge>
                ))}
                {inspectedAnalysis.assignedRoles.length === 0 && <ToneBadge tone="red">No Roles Assigned</ToneBadge>}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 8 }}>
                Accessible Modules: <strong>{inspectedAnalysis.accessibleModules.length}</strong> · Accessible Submenus: <strong>{inspectedAnalysis.accessibleSubmenus.length}</strong> · Restricted: <strong>{inspectedAnalysis.restrictedSubmenus.length}</strong>
              </div>
            </div>
          </div>

          {/* 4 & 10: Per-Role Breakdown + Actual Dynamic Sidebar Preview */}
          <div className="grid-2" style={{ alignItems: 'start' }}>
            <div className="card">
              <div className="card-header">
                <h3 style={{ fontSize: 15 }}>4. Permissions Inherited Per Role</h3>
              </div>
              <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {inspectedAnalysis.inheritedBreakdown.map(({ role, permissions }) => (
                  <div key={role.id} style={{ padding: 12, borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-hover)' }}>
                    <div style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--gel-blue-dark)' }}>{role.name}</div>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 8 }}>
                      Grants access across {permissions.length} submenu definitions
                    </div>
                    <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                      {permissions.slice(0, 12).map((p) => (
                        <span key={p.menuId} style={{ fontSize: 11, padding: '2px 7px', borderRadius: 4, background: '#FFF', border: '1px solid var(--border-color)' }}>
                          <strong>{p.menuId}</strong>: {p.actions.join(', ')}
                        </span>
                      ))}
                      {permissions.length > 12 && (
                        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>+{permissions.length - 12} more</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="card">
              <div className="card-header">
                <h3 style={{ fontSize: 15 }}>10. Live Dynamic Sidebar Preview</h3>
                <ToneBadge tone="blue">{inspectedAnalysis.sidebar.length} Parent Menus Visible</ToneBadge>
              </div>
              <div className="card-body">
                {inspectedUser.status !== 'active' ? (
                  <div style={{ color: 'var(--gel-red-dark)', fontSize: 13 }}>
                    User is Inactive — sidebar is blocked and login is denied.
                  </div>
                ) : (
                  <div style={{ border: '1px solid var(--border-color)', borderRadius: 8, padding: 12, background: 'var(--bg-hover)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {inspectedAnalysis.sidebar.map(({ module, visibleSubmenus }, idx) => {
                      const showStage =
                        Boolean(module.journeyStage) &&
                        (idx === 0 || inspectedAnalysis.sidebar[idx - 1].module.journeyStage !== module.journeyStage);
                      return (
                        <div key={module.id}>
                          {showStage && (
                            <div style={{ fontSize: 10, fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-muted)', marginTop: idx === 0 ? 0 : 6, marginBottom: 4 }}>
                              {module.journeyStage}
                            </div>
                          )}
                          <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--gel-blue-dark)' }}>{module.label}</div>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', paddingLeft: 14, marginTop: 4 }}>
                            {visibleSubmenus.map((sub) => (
                              <ToneBadge key={sub.id} tone="green">{sub.label}</ToneBadge>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* 5, 6, 7, 8, 9: Combined Effective Permissions Table & Restricted Menus */}
          <div className="card">
            <div className="card-header">
              <h3 style={{ fontSize: 15 }}>5–9. Combined Effective Permissions, Available Actions &amp; Restricted Submenus</h3>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Module</th>
                    <th>Submenu</th>
                    <th>Access Status</th>
                    <th>Combined Effective Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {inspectedAnalysis.actionsByModule.map(({ module, submenus }) =>
                    submenus.map(({ submenu, actions }) => {
                      const hasView = actions.includes('view');
                      return (
                        <tr key={submenu.id}>
                          <td style={{ fontWeight: 600 }}>{module.label}</td>
                          <td>{submenu.label}</td>
                          <td>
                            {hasView ? (
                              <ToneBadge tone="green">Accessible</ToneBadge>
                            ) : (
                              <ToneBadge tone="red"><Lock size={11} /> Restricted</ToneBadge>
                            )}
                          </td>
                          <td>
                            {actions.length > 0 ? (
                              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                                {actions.map((a) => (
                                  <ToneBadge key={a} tone="blue">{a}</ToneBadge>
                                ))}
                              </div>
                            ) : (
                              <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>No actions permitted</span>
                            )}
                          </td>
                        </tr>
                      );
                    }),
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: DEPARTMENT MANAGEMENT */}
      {currentTab === 'departments' && (
        <div className="card">
          <div className="card-header">
            <h2 style={{ fontSize: 16 }}>Department Management</h2>
            {canDo('admin-departments', 'create') && (
              <button className="btn btn-primary btn-sm" onClick={openCreateDeptModal}>
                <Plus size={14} /> Add Department
              </button>
            )}
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Department Name</th>
                  <th>Department Head</th>
                  <th>Members</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {departments.map((d) => (
                  <tr key={d.id}>
                    <td className="mono" style={{ fontWeight: 700 }}>{d.code}</td>
                    <td style={{ fontWeight: 600 }}>{d.name}</td>
                    <td>{d.headName}</td>
                    <td>{d.members.length}</td>
                    <td><ToneBadge tone={d.active ? 'green' : 'red'}>{d.active ? 'Active' : 'Inactive'}</ToneBadge></td>
                    <td>
                      {canDo('admin-departments', 'edit') && (
                        <div style={{ display: 'inline-flex', gap: 6 }}>
                          <button className="btn btn-secondary btn-sm" onClick={() => openEditDeptModal(d)}>
                            <Edit3 size={13} /> Edit
                          </button>
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={() => updateDepartment(d.id, { active: !d.active })}
                          >
                            {d.active ? 'Disable' : 'Enable'}
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 6: ADMIN AUDIT LOGS */}
      {currentTab === 'audit' && (
        <div className="card">
          <div className="card-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <h2 style={{ fontSize: 16 }}>Security, Role &amp; Workflow Audit Logs ({filteredAudit.length})</h2>
              <input
                className="input"
                style={{ width: 230 }}
                placeholder="Search action, user, ref..."
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
              />
              <select className="select select-compact" value={auditCat} onChange={(e) => setAuditCat(e.target.value as typeof auditCat)}>
                <option value="ALL">All Categories</option>
                <option value="admin">Admin &amp; RBAC Changes</option>
                <option value="security">Access Guard Events</option>
                <option value="workflow">Workflow Actions</option>
              </select>
            </div>
            {canDo('admin-audit', 'export') && (
              <button className="btn btn-secondary btn-sm" onClick={exportAuditLogs}>
                <Download size={14} /> Export Audit Logs
              </button>
            )}
          </div>

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Category</th>
                  <th>User / Role</th>
                  <th>Action</th>
                  <th>Reference</th>
                  <th>Department</th>
                  <th>Transition</th>
                </tr>
              </thead>
              <tbody>
                {filteredAudit.map((a) => (
                  <tr key={a.id}>
                    <td style={{ whiteSpace: 'nowrap', fontSize: 12 }}>{a.timestamp}</td>
                    <td>
                      <ToneBadge tone={a.category === 'security' ? 'red' : a.category === 'admin' ? 'blue' : 'neutral'}>
                        {a.category ?? 'workflow'}
                      </ToneBadge>
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{a.user}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{a.roleLabel}</div>
                    </td>
                    <td>{a.action}</td>
                    <td className="mono">{a.tenderRef}</td>
                    <td>{a.departmentName}</td>
                    <td>
                      {a.previousStatus} → <ToneBadge tone={getStatusTone(a.newStatus)}>{a.newStatus}</ToneBadge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create / Edit User Modal */}
      <Modal
        open={userModalOpen}
        onClose={() => setUserModalOpen(false)}
        title={editingUser ? `Edit User — ${editingUser.name}` : 'Create New User'}
        subtitle="Assign one or more roles (OR inheritance) and authorized departments"
        size="lg"
      >
        <form onSubmit={handleSaveUser} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="grid-2">
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Full Name</label>
              <input className="input" value={uName} onChange={(e) => setUName(e.target.value)} placeholder="e.g., Meera Patel" required />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Job Title</label>
              <input className="input" value={uTitle} onChange={(e) => setUTitle(e.target.value)} required />
            </div>
          </div>

          <div className="grid-3">
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Corporate Email</label>
              <input className="input" value={uEmail} onChange={(e) => setUEmail(e.target.value)} placeholder="name@gujarat-energy.com" />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Employee Code</label>
              <input className="input" value={uEmpCode} onChange={(e) => setUEmpCode(e.target.value)} required />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Account Status</label>
              <select className="select" value={uStatus} onChange={(e) => setUStatus(e.target.value as 'active' | 'inactive')}>
                <option value="active">Active</option>
                <option value="inactive">Inactive (Login Blocked)</option>
              </select>
            </div>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
              {editingUser ? 'Reset Login Password (Optional)' : 'Initial Login Password *'}
            </label>
            <div style={{ position: 'relative' }}>
              <input
                className="input"
                type={showUPassword ? 'text' : 'password'}
                value={uPassword}
                onChange={(e) => setUPassword(e.target.value)}
                minLength={!editingUser ? 6 : undefined}
                required={!editingUser}
                placeholder={editingUser ? 'Leave blank to keep existing password' : 'Minimum 6 characters'}
                style={{ paddingRight: 38 }}
              />
              <button
                type="button"
                onClick={() => setShowUPassword((v) => !v)}
                aria-label={showUPassword ? 'Hide password' : 'Show password'}
                style={{
                  position: 'absolute',
                  right: 10,
                  top: 8,
                  background: 'none',
                  border: 'none',
                  color: 'var(--text-muted)',
                  cursor: 'pointer',
                  padding: 4,
                }}
              >
                {showUPassword ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
          </div>

          <div>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 600, marginBottom: 8, cursor: 'pointer' }}>
              <input type="checkbox" checked={uOrgWide} onChange={(e) => setUOrgWide(e.target.checked)} />
              Grant Organization-Wide Department Visibility (Super Admin scope)
            </label>
            {!uOrgWide && (
              <div>
                <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6 }}>Assigned Departments</div>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  {departments.map((d) => {
                    const checked = uDeptIds.includes(d.id);
                    return (
                      <label
                        key={d.id}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          padding: '6px 10px',
                          borderRadius: 6,
                          border: checked ? '1px solid var(--gel-blue)' : '1px solid var(--border-color)',
                          background: checked ? 'var(--gel-blue-light)' : 'var(--bg-surface)',
                          cursor: 'pointer',
                          fontSize: 12.5,
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setUDeptIds((prev) => (checked ? prev.filter((x) => x !== d.id) : [...prev, d.id]))
                          }
                        />
                        {d.name} ({d.code})
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div>
            <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6 }}>Assigned Roles (Multi-Role OR Inheritance)</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 8 }}>
              {roles.map((r) => {
                const checked = uRoleIds.includes(r.id);
                return (
                  <label
                    key={r.id}
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: 8,
                      padding: '8px 10px',
                      borderRadius: 8,
                      border: checked ? '1.5px solid var(--gel-blue)' : '1px solid var(--border-color)',
                      background: checked ? 'var(--gel-blue-light)' : 'var(--bg-surface)',
                      cursor: 'pointer',
                      fontSize: 12.5,
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setURoleIds((prev) => (checked ? prev.filter((x) => x !== r.id) : [...prev, r.id]))
                      }
                    />
                    <div>
                      <div style={{ fontWeight: 600 }}>{r.name}</div>
                      <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{r.permissions.length} menu rules</div>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button type="button" className="btn btn-secondary" onClick={() => setUserModalOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-primary"><UserCheck size={14} /> Save User</button>
          </div>
        </form>
      </Modal>

      {/* Create Role Modal */}
      <Modal open={roleModalOpen} onClose={() => setRoleModalOpen(false)} title="Create New Role">
        <form onSubmit={handleCreateRole} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Role Name</label>
            <input className="input" value={newRoleName} onChange={(e) => setNewRoleName(e.target.value)} placeholder="e.g., Evaluation Committee Member" required />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Description</label>
            <textarea className="textarea" rows={3} value={newRoleDesc} onChange={(e) => setNewRoleDesc(e.target.value)} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button type="button" className="btn btn-secondary" onClick={() => setRoleModalOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-primary">Create Role</button>
          </div>
        </form>
      </Modal>

      {/* Create / Edit Department Modal */}
      <Modal
        open={deptModalOpen}
        onClose={() => {
          setDeptModalOpen(false);
          setEditingDept(null);
        }}
        title={editingDept ? `Edit Department — ${editingDept.name}` : 'Add New Department'}
      >
        <form onSubmit={handleSaveDepartment} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="grid-2">
            <div>
              <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Department Code</label>
              <input className="input" value={dCode} onChange={(e) => setDCode(e.target.value)} placeholder="e.g., HSE" required />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Department Name</label>
              <input className="input" value={dName} onChange={(e) => setDName(e.target.value)} placeholder="e.g., HSE & Safety" required />
            </div>
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Department Head</label>
            <input className="input" value={dHead} onChange={(e) => setDHead(e.target.value)} placeholder="e.g., Ashok Chavda" required />
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setDeptModalOpen(false);
                setEditingDept(null);
              }}
            >
              Cancel
            </button>
            <button type="submit" className="btn btn-primary">
              {editingDept ? 'Save Department' : 'Create Department'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
