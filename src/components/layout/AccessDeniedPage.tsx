import React from 'react';
import { ArrowLeft, ShieldBan } from 'lucide-react';
import { useAppState } from '../../context/AppStateContext';
import { getDefaultRouteForUser } from '../../services/permissionEngine';

export const AccessDeniedPage: React.FC<{ attemptedRoute: string }> = ({ attemptedRoute }) => {
  const { effectiveUser, effectiveUserRoles, effectivePermissions, isPreviewMode, exitPreviewMode, navigateToRoute } =
    useAppState();

  const fallbackRoute = getDefaultRouteForUser(effectivePermissions);

  return (
    <div style={{ maxWidth: 640, margin: '48px auto', textAlign: 'center' }}>
      <div className="card card-body" style={{ padding: 36, borderTop: '4px solid var(--gel-red)' }}>
        <div
          style={{
            width: 56,
            height: 56,
            borderRadius: '50%',
            background: 'var(--gel-red-light)',
            color: 'var(--gel-red)',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: 16,
          }}
        >
          <ShieldBan size={28} />
        </div>
        <h1 style={{ fontSize: 22, color: 'var(--gel-red-dark)', marginBottom: 8 }}>
          Access Denied — Restricted Route
        </h1>
        <p style={{ fontSize: 14, color: 'var(--text-secondary)', marginBottom: 16 }}>
          User <strong>{effectiveUser.name}</strong> ({effectiveUserRoles.map((r) => r.name).join(', ') || 'No Roles'}) does not have <strong>View</strong> permission for{' '}
          <span className="mono">{attemptedRoute}</span>.
        </p>

        <div style={{ display: 'flex', justifyContent: 'center', gap: 10, flexWrap: 'wrap' }}>
          {fallbackRoute !== '/access-denied' && (
            <button className="btn btn-primary" onClick={() => navigateToRoute(fallbackRoute)}>
              <ArrowLeft size={15} /> Go to Authorized Workspace
            </button>
          )}
          {isPreviewMode && (
            <button className="btn btn-secondary" onClick={exitPreviewMode}>
              Exit Preview Mode
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
