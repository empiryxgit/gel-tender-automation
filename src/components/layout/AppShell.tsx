import React, { useState } from 'react';
import {
  Bell,
  BookOpen,
  Building2,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  Eye,
  FileBarChart2,
  FileSearch,
  FolderKanban,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareText,
  Scale,
  ShieldAlert,
  ShieldCheck,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { useAppState } from '../../context/AppStateContext';
import { resolveRouteTarget } from '../../services/permissionEngine';
import { GelLogo, ToneBadge } from '../ui/Badges';
import { AccessDeniedPage } from './AccessDeniedPage';

function renderModuleIcon(iconName: string) {
  switch (iconName) {
    case 'LayoutDashboard':
      return <LayoutDashboard size={17} />;
    case 'Building2':
      return <Building2 size={17} />;
    case 'FolderKanban':
      return <FolderKanban size={17} />;
    case 'FileSearch':
      return <FileSearch size={17} />;
    case 'Users':
      return <Users size={17} />;
    case 'BookOpen':
      return <BookOpen size={17} />;
    case 'MessageSquareText':
      return <MessageSquareText size={17} />;
    case 'ClipboardCheck':
      return <ClipboardCheck size={17} />;
    case 'FileBarChart2':
      return <FileBarChart2 size={17} />;
    case 'ShieldCheck':
      return <ShieldCheck size={17} />;
    default:
      return <LayoutDashboard size={17} />;
  }
}

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    users,
    loggedInUser,
    effectiveUser,
    effectiveUserRoles,
    isPreviewMode,
    sidebarItems,
    activeRoute,
    isCurrentRouteAllowed,
    accessibleDepartments,
    selectedDepartmentId,
    setSelectedDepartmentId,
    scopedTenders,
    scopedFindings,
    scopedBidders,
    scopedKnowledgeBase,
    notifications,
    toasts,
    navigateToRoute,
    switchDemoUser,
    exitPreviewMode,
    markNotificationRead,
    markAllNotificationsRead,
    logout,
  } = useAppState();

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  const pendingReviewsCount = scopedFindings.filter((f) =>
    ['Pending Review', 'Further Review', 'Clarification Requested'].includes(f.reviewerStatus),
  ).length;
  const unreadCount = notifications.filter((n) => !n.read).length;

  const currentTarget = resolveRouteTarget(activeRoute);
  const activeDept = accessibleDepartments.find((d) => d.id === selectedDepartmentId);
  const activeTenderBreadcrumb = currentTarget.tenderId
    ? scopedTenders.find((t) => t.id === currentTarget.tenderId)
    : undefined;
  const activeKbBreadcrumb = currentTarget.kbDocId
    ? scopedKnowledgeBase.find((d) => d.id === currentTarget.kbDocId)
    : undefined;
  const activeAnalysisBreadcrumb = currentTarget.analysisTenderId
    ? scopedTenders.find((t) => t.id === currentTarget.analysisTenderId)
    : undefined;
  const activeBidderTenderBreadcrumb = currentTarget.bidderTenderId
    ? scopedTenders.find((t) => t.id === currentTarget.bidderTenderId)
    : undefined;
  const activeBidderNameBreadcrumb = currentTarget.bidderId
    ? scopedBidders.find((b) => b.id === currentTarget.bidderId)?.bidderName
    : undefined;

  const handleModuleClick = (route: string) => {
    navigateToRoute(route);
    setSidebarOpen(false);
  };

  return (
    <div className="app-shell">
      <div
        className={`sidebar-backdrop ${sidebarOpen ? 'open' : ''}`}
        onClick={() => setSidebarOpen(false)}
      />

      {/* Dynamic Permission-Driven Sidebar */}
      <aside className={`app-sidebar ${sidebarOpen ? 'open' : ''}`}>
        <div
          style={{
            padding: '14px 16px',
            borderBottom: '1px solid var(--border-color)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            minHeight: 'var(--topbar-height)',
          }}
        >
          <GelLogo height={34} />
          <button
            className="btn btn-ghost btn-sm mobile-menu-btn"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close sidebar"
          >
            <X size={18} />
          </button>
        </div>

        <div style={{ padding: '10px 14px 8px', borderBottom: '1px solid var(--border-color)', background: 'var(--bg-hover)' }}>
          <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--gel-blue-dark)' }}>
            Tender Compliance Assistant
          </div>
          
        </div>

        <nav style={{ flex: 1, padding: '10px 10px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 3 }}>
          {sidebarItems.map(({ module, visibleSubmenus }, idx) => {
            const isModuleActive = currentTarget.module?.id === module.id;
            const showStageHeader =
              Boolean(module.journeyStage) &&
              (idx === 0 || sidebarItems[idx - 1].module.journeyStage !== module.journeyStage);
            const displayLabel = module.id === 'knowledge-base' ? 'Knowledge Library' : module.label;
            const targetRoute =
              isModuleActive && visibleSubmenus.some((s) => s.route === activeRoute)
                ? activeRoute
                : visibleSubmenus[0].route;

            return (
              <div key={module.id} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                {showStageHeader && (
                  <div
                    style={{
                      fontSize: 10,
                      fontWeight: 700,
                      letterSpacing: '0.06em',
                      textTransform: 'uppercase',
                      color: 'var(--text-muted)',
                      padding: idx === 0 ? '2px 10px 4px' : '10px 10px 4px',
                      borderTop: idx === 0 ? 'none' : '1px solid var(--border-color)',
                      marginTop: idx === 0 ? 0 : 4,
                    }}
                  >
                    {module.journeyStage}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => handleModuleClick(targetRoute)}
                  aria-current={isModuleActive ? 'page' : undefined}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    width: '100%',
                    padding: '9px 11px',
                    borderRadius: 8,
                    border: 'none',
                    background: isModuleActive ? 'var(--gel-blue)' : 'transparent',
                    color: isModuleActive ? '#FFFFFF' : 'var(--text-primary)',
                    fontWeight: isModuleActive ? 600 : 500,
                    fontSize: 13.25,
                    cursor: 'pointer',
                    textAlign: 'left',
                    transition: 'background-color 0.14s ease, color 0.14s ease',
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                    {renderModuleIcon(module.iconName)}
                    <span>{displayLabel}</span>
                  </span>
                  {module.id === 'review-workbench' && pendingReviewsCount > 0 && (
                    <span
                      style={{
                        padding: '1px 7px',
                        borderRadius: 99,
                        fontSize: 10.5,
                        fontWeight: 700,
                        background: isModuleActive ? 'rgba(255,255,255,0.22)' : 'var(--gel-orange-light)',
                        color: isModuleActive ? '#FFFFFF' : 'var(--gel-orange-dark)',
                      }}
                    >
                      {pendingReviewsCount}
                    </span>
                  )}
                </button>
              </div>
            );
          })}

          {sidebarItems.length === 0 && (
            <div style={{ padding: 14, fontSize: 12.5, color: 'var(--gel-red-dark)' }}>
              No menus permitted for current role configuration.
            </div>
          )}
        </nav>

        <div style={{ padding: 12, borderTop: '1px solid var(--border-color)', background: 'var(--bg-hover)' }}>
          <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--text-secondary)', marginBottom: 4 }}>
            EFFECTIVE ROLES ({effectiveUserRoles.length})
          </div>
          <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary)' }}>
            {effectiveUserRoles.map((r) => r.name).join(' + ') || 'None'}
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 4 }}>
            Depts: {effectiveUser.orgWideAccess ? 'All (Org-Wide)' : accessibleDepartments.map((d) => d.name).join(', ') || 'None'}
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="app-main">
        {/* Preview Mode Banner */}
        {isPreviewMode && (
          <div
            style={{
              background: '#1E3A5F',
              color: '#FFFFFF',
              padding: '9px 24px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
              fontSize: 13,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Eye size={16} color="#F28C28" />
              <span>
                <strong>Preview Mode – Viewing application as {effectiveUser.name}</strong>{' '}
                <span style={{ opacity: 0.85 }}>
                  ({effectiveUserRoles.map((r) => r.name).join(' + ')} ·{' '}
                  {effectiveUser.orgWideAccess ? 'Org-Wide' : accessibleDepartments.map((d) => d.name).join(', ')})
                </span>
              </span>
            </div>
            <button
              className="btn btn-sm"
              style={{ background: '#F28C28', color: '#FFFFFF', fontWeight: 600 }}
              onClick={exitPreviewMode}
            >
              Exit Preview
            </button>
          </div>
        )}

        {/* Topbar */}
        <header className="app-topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
            <button
              className="btn btn-secondary btn-sm mobile-menu-btn"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation"
            >
              <Menu size={18} />
            </button>

            <nav aria-label="Breadcrumb" style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, flexWrap: 'wrap' }}>
              <span style={{ color: 'var(--text-secondary)' }}>Gujarat Energy Ltd.</span>
              {currentTarget.module && (
                <>
                  <ChevronRight size={14} color="var(--text-muted)" />
                  <span style={{ color: 'var(--text-secondary)' }}>{currentTarget.module.label}</span>
                </>
              )}
              {currentTarget.submenu && (
                <>
                  <ChevronRight size={14} color="var(--text-muted)" />
                  <span
                    style={{
                      fontWeight:
                        activeTenderBreadcrumb || activeKbBreadcrumb || activeAnalysisBreadcrumb || activeBidderTenderBreadcrumb
                          ? 500
                          : 600,
                      color:
                        activeTenderBreadcrumb || activeKbBreadcrumb || activeAnalysisBreadcrumb || activeBidderTenderBreadcrumb
                          ? 'var(--text-secondary)'
                          : 'var(--text-primary)',
                      cursor:
                        activeTenderBreadcrumb || activeKbBreadcrumb || activeAnalysisBreadcrumb || activeBidderTenderBreadcrumb
                          ? 'pointer'
                          : 'default',
                    }}
                    onClick={() =>
                      (activeTenderBreadcrumb || activeKbBreadcrumb || activeAnalysisBreadcrumb || activeBidderTenderBreadcrumb) &&
                      navigateToRoute(currentTarget.submenu!.route)
                    }
                  >
                    {currentTarget.submenu.label}
                  </span>
                </>
              )}
              {activeTenderBreadcrumb && (
                <>
                  <ChevronRight size={14} color="var(--text-muted)" />
                  <span className="mono" style={{ fontWeight: 700, color: 'var(--gel-blue-dark)' }}>
                    {activeTenderBreadcrumb.referenceNo}
                  </span>
                </>
              )}
              {activeKbBreadcrumb && (
                <>
                  <ChevronRight size={14} color="var(--text-muted)" />
                  <span className="mono" style={{ fontWeight: 700, color: 'var(--gel-blue-dark)' }}>
                    {activeKbBreadcrumb.ruleReference}
                  </span>
                </>
              )}
              {activeAnalysisBreadcrumb && (
                <>
                  <ChevronRight size={14} color="var(--text-muted)" />
                  <span className="mono" style={{ fontWeight: 700, color: 'var(--gel-blue-dark)' }}>
                    {activeAnalysisBreadcrumb.referenceNo}
                  </span>
                </>
              )}
              {activeBidderTenderBreadcrumb && (
                <>
                  <ChevronRight size={14} color="var(--text-muted)" />
                  <span className="mono" style={{ fontWeight: 700, color: 'var(--gel-blue-dark)' }}>
                    {activeBidderNameBreadcrumb ?? activeBidderTenderBreadcrumb.referenceNo}
                  </span>
                </>
              )}
              {activeDept &&
                selectedDepartmentId !== 'ALL' &&
                !activeTenderBreadcrumb &&
                !activeKbBreadcrumb &&
                !activeAnalysisBreadcrumb &&
                !activeBidderTenderBreadcrumb && (
                <>
                  <ChevronRight size={14} color="var(--text-muted)" />
                  <ToneBadge tone="blue">{activeDept.name}</ToneBadge>
                </>
              )}
            </nav>
          </div>

          <div className="topbar-controls">
            {/* Department Scope Selector */}
            <select
              className="select select-compact"
              style={{ maxWidth: 205 }}
              aria-label="Department selector"
              value={selectedDepartmentId}
              disabled={accessibleDepartments.length <= 1 && !effectiveUser.orgWideAccess}
              onChange={(e) => setSelectedDepartmentId(e.target.value)}
            >
              {(effectiveUser.orgWideAccess || accessibleDepartments.length > 1) && (
                <option value="ALL">
                  {effectiveUser.orgWideAccess
                    ? `All Departments (${accessibleDepartments.length})`
                    : `Assigned Depts (${accessibleDepartments.length})`}
                </option>
              )}
              {accessibleDepartments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.code} — {d.name}
                </option>
              ))}
            </select>

            {/* Demo User Switcher */}
            {!isPreviewMode && (
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  background: 'var(--gel-orange-light)',
                  border: '1px solid #F6CFA1',
                  borderRadius: 8,
                  padding: '3px 8px',
                }}
                title="Demo-only user switcher"
              >
                <UserCog size={14} color="var(--gel-orange-dark)" />
                <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--gel-orange-dark)' }}>DEMO USER:</span>
                <select
                  aria-label="Demo User Switcher"
                  value={loggedInUser.id}
                  onChange={(e) => switchDemoUser(e.target.value)}
                  style={{
                    border: 'none',
                    background: 'transparent',
                    fontSize: 12.5,
                    fontWeight: 600,
                    color: 'var(--text-primary)',
                    outline: 'none',
                    cursor: 'pointer',
                    maxWidth: 185,
                  }}
                >
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} {u.status === 'inactive' ? '(Inactive)' : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Notifications */}
            <div style={{ position: 'relative' }}>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setNotifOpen((v) => !v);
                  setProfileOpen(false);
                }}
                aria-label="Notifications"
                style={{ position: 'relative' }}
              >
                <Bell size={16} />
                {unreadCount > 0 && (
                  <span
                    style={{
                      position: 'absolute',
                      top: -5,
                      right: -5,
                      background: 'var(--gel-red)',
                      color: '#fff',
                      fontSize: 10,
                      fontWeight: 700,
                      width: 17,
                      height: 17,
                      borderRadius: '50%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div
                  className="card"
                  style={{
                    position: 'absolute',
                    right: 0,
                    top: 'calc(100% + 8px)',
                    width: 350,
                    maxWidth: '90vw',
                    zIndex: 60,
                    boxShadow: 'var(--shadow-lg)',
                  }}
                >
                  <div className="card-header" style={{ padding: '12px 14px' }}>
                    <strong style={{ fontSize: 13.5 }}>Notifications ({unreadCount} unread)</strong>
                    <button className="btn btn-ghost btn-sm" onClick={markAllNotificationsRead}>
                      Mark all read
                    </button>
                  </div>
                  <div style={{ maxHeight: 320, overflowY: 'auto' }}>
                    {notifications.map((n) => (
                      <div
                        key={n.id}
                        onClick={() => {
                          markNotificationRead(n.id);
                          if (n.targetRoute) {
                            navigateToRoute(n.targetRoute, { tenderId: n.targetTenderId });
                            setNotifOpen(false);
                          }
                        }}
                        style={{
                          padding: '11px 14px',
                          borderBottom: '1px solid var(--border-color)',
                          background: n.read ? 'var(--bg-surface)' : 'var(--gel-blue-light)',
                          cursor: 'pointer',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                          <span style={{ fontSize: 12.5, fontWeight: 600 }}>{n.title}</span>
                          <span style={{ fontSize: 11, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{n.timestamp}</span>
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 3 }}>{n.detail}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Profile */}
            <div style={{ position: 'relative' }}>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setProfileOpen((v) => !v);
                  setNotifOpen(false);
                }}
              >
                <span
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: '50%',
                    background: 'var(--gel-blue)',
                    color: '#fff',
                    fontSize: 11,
                    fontWeight: 700,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {effectiveUser.initials}
                </span>
                <span style={{ fontWeight: 600 }}>{effectiveUser.name}</span>
              </button>

              {profileOpen && (
                <div
                  className="card"
                  style={{
                    position: 'absolute',
                    right: 0,
                    top: 'calc(100% + 8px)',
                    width: 290,
                    padding: 14,
                    zIndex: 60,
                    boxShadow: 'var(--shadow-lg)',
                  }}
                >
                  <div style={{ fontWeight: 700, fontSize: 14 }}>{effectiveUser.name}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{effectiveUser.title}</div>
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 6 }}>
                    {effectiveUserRoles.map((r) => (
                      <ToneBadge key={r.id} tone="blue">{r.name}</ToneBadge>
                    ))}
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 8 }}>
                    {effectiveUser.email} · {effectiveUser.employeeCode}
                  </div>
                  <hr style={{ border: 'none', borderTop: '1px solid var(--border-color)', margin: '12px 0' }} />
                  {isPreviewMode ? (
                    <button
                      className="btn btn-warning btn-sm"
                      style={{ width: '100%' }}
                      onClick={() => {
                        setProfileOpen(false);
                        exitPreviewMode();
                      }}
                    >
                      Exit User Preview Mode
                    </button>
                  ) : (
                    <button
                      className="btn btn-secondary btn-sm"
                      style={{ width: '100%' }}
                      onClick={() => {
                        setProfileOpen(false);
                        logout();
                      }}
                    >
                      <LogOut size={14} /> Sign Out / Switch Login
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Body */}
        <main className="app-content">
          {!isCurrentRouteAllowed ? (
            <AccessDeniedPage attemptedRoute={activeRoute} />
          ) : (
            <>
              {effectiveUserRoles.some((r) => r.name.includes('Auditor')) &&
                effectiveUserRoles.length === 1 && (
                  <div className="ai-notice" style={{ marginBottom: 16 }}>
                    <ShieldAlert size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                    <span>
                      <strong>Auditor Read-Only View:</strong> Actions are governed dynamically by your assigned role permissions and department scope ({accessibleDepartments.map((d) => d.name).join(', ')}).
                    </span>
                  </div>
                )}
              {children}
            </>
          )}
        </main>
      </div>

      {/* Live Toast Feed */}
      <div className="toast-container">
        {toasts.map((t) => (
          <div key={t.id} className={`toast-item ${t.tone}`}>
            {t.tone === 'success' ? (
              <CheckCircle2 size={16} color="#5CD685" />
            ) : (
              <Scale size={16} color={t.tone === 'error' ? '#FF7B7D' : '#6AC4F8'} />
            )}
            <span>{t.text}</span>
          </div>
        ))}
      </div>
    </div>
  );
};
