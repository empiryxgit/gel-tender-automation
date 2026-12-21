import React from 'react';
import { Cloud, Database, FileSearch, Server, X } from 'lucide-react';
import { IntegrationStatus } from '../../types';

export const GelLogo: React.FC<{ height?: number; showTagline?: boolean }> = ({
  height = 42,
  showTagline = false,
}) => (
  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
    <img
      src="/images/gel-logo.png"
      alt="Gujarat Energy Limited"
      style={{
        height,
        width: 'auto',
        objectFit: 'contain',
        display: 'block',
        flexShrink: 0,
      }}
    />
    {showTagline && (
      <div style={{ borderLeft: '1px solid var(--border-color)', paddingLeft: 10, lineHeight: 1.2 }}>
        <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--gel-blue-dark)', letterSpacing: '0.02em' }}>
          GUJARAT ENERGY LTD.
        </div>
        <div style={{ fontSize: 10.5, color: 'var(--text-secondary)' }}>Securing India&apos;s Energy Future</div>
      </div>
    )}
  </div>
);

export type BadgeTone = 'blue' | 'green' | 'orange' | 'red' | 'neutral';

export const ToneBadge: React.FC<{ tone: BadgeTone; children: React.ReactNode }> = ({ tone, children }) => (
  <span className={`badge badge-${tone}`}>{children}</span>
);

export function getSeverityTone(severity: string): BadgeTone {
  switch (severity) {
    case 'Critical':
    case 'Fail':
      return 'red';
    case 'Major':
    case 'Review Required':
    case 'Clarification Required':
    case 'Missing Evidence':
      return 'orange';
    case 'Minor':
    case 'Exemption Claimed':
      return 'blue';
    case 'Pass':
    case 'Approved':
    case 'Verified':
    case 'Complete':
    case 'Completed':
    case 'Closed':
    case 'Accepted':
      return 'green';
    default:
      return 'neutral';
  }
}

export function getStatusTone(status: string): BadgeTone {
  if (
    ['Pass', 'Approved', 'Verified', 'Complete', 'Completed', 'Accepted', 'Closed', 'Verified Pass', 'Applicable'].includes(status)
  ) {
    return 'green';
  }
  if (
    [
      'Issue',
      'Critical',
      'Fail',
      'Escalated',
      'Rejected',
      'Flagged for Committee',
    ].includes(status)
  ) {
    return 'red';
  }
  if (
    [
      'Review',
      'Review In Progress',
      'Pending Review',
      'Under Review',
      'Applicability Requires Review',
      'Pending Supplements',
      'Further Review',
      'Clarification Required',
      'Clarification Requested',
      'Clarification Sent',
      'Review Required',
      'Missing Evidence',
      'Under Human Review',
      'Clarification Awaited',
      'Draft',
      'Pending',
    ].includes(status)
  ) {
    return 'orange';
  }
  if (['Analyzing', 'Processing', 'Uploaded', 'In Progress', 'Completed (Simulated AI)', 'Exemption Claimed', 'Accepted Exemption'].includes(status)) {
    return 'blue';
  }
  return 'neutral';
}

export const ProgressBar: React.FC<{ value: number; color?: string; showLabel?: boolean }> = ({
  value,
  color,
  showLabel = true,
}) => {
  const clamped = Math.max(0, Math.min(100, value));
  const barColor =
    color ?? (clamped >= 80 ? 'var(--gel-green)' : clamped >= 50 ? 'var(--gel-blue)' : 'var(--gel-orange)');
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 100 }}>
      <div className="progress-track" style={{ flex: 1 }}>
        <div className="progress-fill" style={{ width: `${clamped}%`, backgroundColor: barColor }} />
      </div>
      {showLabel && (
        <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-primary)', minWidth: 34, textAlign: 'right' }}>
          {clamped}%
        </span>
      )}
    </div>
  );
};

export const KpiCard: React.FC<{
  label: string;
  value: string | number;
  sublabel?: string;
  icon: React.ReactNode;
  accentColor?: string;
  onClick?: () => void;
}> = ({ label, value, sublabel, icon, accentColor = 'var(--gel-blue)', onClick }) => (
  <div
    className="card"
    onClick={onClick}
    style={{
      padding: '16px 18px',
      display: 'flex',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: 12,
      cursor: onClick ? 'pointer' : 'default',
      borderTop: `3px solid ${accentColor}`,
      transition: 'transform 0.12s ease, box-shadow 0.12s ease',
    }}
  >
    <div>
      <div style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-secondary)', marginBottom: 6 }}>{label}</div>
      <div style={{ fontSize: 24, fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1.15 }}>{value}</div>
      {sublabel && <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 6 }}>{sublabel}</div>}
    </div>
    <div
      style={{
        width: 38,
        height: 38,
        borderRadius: 10,
        background: 'var(--bg-subtle)',
        color: accentColor,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
      }}
    >
      {icon}
    </div>
  </div>
);

export const Modal: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  size?: 'md' | 'lg';
  footer?: React.ReactNode;
  children: React.ReactNode;
}> = ({ open, onClose, title, subtitle, size = 'md', footer, children }) => {
  if (!open) return null;
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className={`modal-panel ${size === 'lg' ? 'modal-lg' : ''}`}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="modal-header">
          <div>
            <h3 style={{ fontSize: 16 }}>{title}</h3>
            {subtitle && <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 2 }}>{subtitle}</div>}
          </div>
          <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close modal">
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </div>
  );
};

export const IntegrationStatusBanner: React.FC<{
  backendOnline: boolean;
  status: IntegrationStatus | null;
}> = ({ backendOnline, status }) => {
  if (!backendOnline || !status) {
    return (
      <div
        style={{
          padding: '9px 14px',
          borderRadius: 8,
          background: 'var(--gel-orange-light)',
          border: '1px solid #F3D1AE',
          color: 'var(--gel-orange-dark)',
          fontSize: 12.5,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 8,
        }}
      >
        <span>
          <strong>Backend Offline (Frontend Fallback Active):</strong> Start FastAPI server on port 8000 (`uvicorn app.main:app`) for live PostgreSQL persistence, Blob storage &amp; extraction worker.
        </span>
      </div>
    );
  }

  return (
    <div
      style={{
        padding: '9px 14px',
        borderRadius: 8,
        background: '#F4F8FB',
        border: '1px solid #D0E1EE',
        fontSize: 12,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: 10,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontWeight: 600, color: 'var(--gel-blue-dark)' }}>
          <Server size={14} /> FastAPI Connected
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <Database size={13} color={status.database_mode === 'postgresql' ? 'var(--gel-green)' : 'var(--gel-orange)'} />
          DB: <strong>{status.database_mode === 'postgresql' ? 'Neon PostgreSQL' : 'SQLite Fallback (Mock DB Mode)'}</strong>
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <Cloud size={13} color={status.azure_blob_configured ? 'var(--gel-green)' : 'var(--gel-orange)'} />
          Storage: <strong>{status.azure_blob_configured ? 'Azure Blob Storage' : 'Mock Local Disk Fallback'}</strong>
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <FileSearch size={13} color={status.azure_doc_intel_configured ? 'var(--gel-green)' : 'var(--gel-orange)'} />
          Extraction:{' '}
          <strong>
            {status.azure_doc_intel_configured
              ? 'Azure AI Document Intelligence'
              : 'Explicit Integration Mock / Local Parser (Scanned OCR Requires Azure DI)'}
          </strong>
        </span>
      </div>
      <ToneBadge tone={status.azure_doc_intel_configured && status.azure_blob_configured ? 'green' : 'orange'}>
        {status.azure_doc_intel_configured ? 'Live Azure Services' : 'Explicit Mock Fallbacks Active'}
      </ToneBadge>
    </div>
  );
};
