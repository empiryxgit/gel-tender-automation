import React from 'react';
import { DepartmentMetrics } from '../../services/simulationEngine';
import { BidderSubmission, ComplianceFinding } from '../../types';

export const DepartmentProgressChart: React.FC<{
  metrics: DepartmentMetrics[];
  onSelectDept?: (deptId: string) => void;
}> = ({ metrics, onSelectDept }) => {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 12, color: 'var(--text-secondary)' }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span style={{ width: 10, height: 10, borderRadius: 2, background: '#0877B9' }} /> Analysis Progress
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span style={{ width: 10, height: 10, borderRadius: 2, background: '#269447' }} /> Bidder Evaluation
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span style={{ width: 10, height: 10, borderRadius: 2, background: '#F28C28' }} /> Overall Completion
        </span>
      </div>
      {metrics.map((m) => (
        <div
          key={m.department.id}
          onClick={() => onSelectDept?.(m.department.id)}
          style={{
            padding: '10px 12px',
            borderRadius: 8,
            border: '1px solid var(--border-color)',
            background: 'var(--bg-hover)',
            cursor: onSelectDept ? 'pointer' : 'default',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontWeight: 600, fontSize: 13 }}>{m.department.name}</span>
            <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              {m.totalTenders} tenders · {m.overallCompletionPct}% overall
            </span>
          </div>
          <div style={{ display: 'grid', gap: 5 }}>
            <BarRow label="Analysis" pct={m.analysisProgressPct} color="#0877B9" />
            <BarRow label="Bidders" pct={m.bidderEvaluationPct} color="#269447" />
            <BarRow label="Overall" pct={m.overallCompletionPct} color="#F28C28" />
          </div>
        </div>
      ))}
    </div>
  );
};

const BarRow: React.FC<{ label: string; pct: number; color: string }> = ({ label, pct, color }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
    <span style={{ width: 58, fontSize: 11.5, color: 'var(--text-secondary)' }}>{label}</span>
    <div style={{ flex: 1, height: 7, background: '#E4EBEF', borderRadius: 99, overflow: 'hidden' }}>
      <div style={{ width: `${pct}%`, height: '100%', background: color, borderRadius: 99, transition: 'width 0.3s ease' }} />
    </div>
    <span style={{ width: 34, fontSize: 11.5, fontWeight: 600, textAlign: 'right' }}>{pct}%</span>
  </div>
);

export const TenderAnalysisTrendChart: React.FC<{ metrics: DepartmentMetrics[] }> = ({ metrics }) => {
  const months = ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const avgSeries = months.map((_, idx) => {
    if (metrics.length === 0) return 0;
    const sum = metrics.reduce((acc, m) => acc + (m.department.monthlyTrend[idx] ?? 50), 0);
    return Math.round(sum / metrics.length);
  });

  const width = 460;
  const height = 190;
  const padL = 36;
  const padR = 16;
  const padT = 16;
  const padB = 28;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const points = avgSeries.map((val, i) => {
    const x = padL + (i / (months.length - 1)) * plotW;
    const y = padT + plotH - (val / 100) * plotH;
    return { x, y, val, label: months[i] };
  });

  const linePath = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${points[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;

  return (
    <svg viewBox={`0 0 ${width} ${height}`} style={{ width: '100%', height: 'auto', display: 'block' }}>
      {[0, 25, 50, 75, 100].map((tick) => {
        const y = padT + plotH - (tick / 100) * plotH;
        return (
          <g key={tick}>
            <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="#E4EBEF" strokeDasharray="3 3" />
            <text x={padL - 6} y={y + 4} textAnchor="end" fontSize="10" fill="#657786">
              {tick}%
            </text>
          </g>
        );
      })}
      <path d={areaPath} fill="rgba(8, 119, 185, 0.12)" />
      <path d={linePath} fill="none" stroke="#0877B9" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      {points.map((p) => (
        <g key={p.label}>
          <circle cx={p.x} cy={p.y} r="4.5" fill="#FFFFFF" stroke="#0877B9" strokeWidth="2.5" />
          <text x={p.x} y={p.y - 9} textAnchor="middle" fontSize="10.5" fontWeight="600" fill="#253746">
            {p.val}%
          </text>
          <text x={p.x} y={height - 8} textAnchor="middle" fontSize="11" fill="#657786">
            {p.label}
          </text>
        </g>
      ))}
    </svg>
  );
};

export const FindingsDistributionChart: React.FC<{ findings: ComplianceFinding[] }> = ({ findings }) => {
  const counts = [
    { label: 'Critical', count: findings.filter((f) => f.severity === 'Critical').length, color: '#D9383A' },
    { label: 'Major', count: findings.filter((f) => f.severity === 'Major').length, color: '#F28C28' },
    { label: 'Minor', count: findings.filter((f) => f.severity === 'Minor').length, color: '#0877B9' },
    { label: 'Suggestion', count: findings.filter((f) => f.severity === 'Suggestion').length, color: '#269447' },
  ];
  const max = Math.max(1, ...counts.map((c) => c.count));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {counts.map((item) => (
        <div key={item.label} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ width: 78, fontSize: 12.5, fontWeight: 500, color: 'var(--text-primary)' }}>{item.label}</div>
          <div style={{ flex: 1, height: 14, background: 'var(--bg-subtle)', borderRadius: 99, overflow: 'hidden' }}>
            <div
              style={{
                width: `${(item.count / max) * 100}%`,
                height: '100%',
                background: item.color,
                borderRadius: 99,
                minWidth: item.count > 0 ? 14 : 0,
              }}
            />
          </div>
          <div style={{ width: 30, textAlign: 'right', fontWeight: 700, fontSize: 13 }}>{item.count}</div>
        </div>
      ))}
    </div>
  );
};

export const BidderEvaluationStatusChart: React.FC<{ bidders: BidderSubmission[]; metrics: DepartmentMetrics[] }> = ({
  bidders,
  metrics,
}) => {
  const passReady = bidders.filter((b) => b.overallCompliancePct >= 85).length;
  const reviewNeeded = bidders.filter((b) => b.overallCompliancePct >= 75 && b.overallCompliancePct < 85).length;
  const attentionNeeded = bidders.filter((b) => b.overallCompliancePct < 75).length;
  const total = Math.max(1, bidders.length);

  const segments = [
    { label: 'High Compliance (>=85%)', count: passReady, color: '#269447' },
    { label: 'Review Required (75–84%)', count: reviewNeeded, color: '#0877B9' },
    { label: 'Clarifications / Gaps (<75%)', count: attentionNeeded, color: '#F28C28' },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div>
        <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 8 }}>
          Evaluated Bidder Packages ({bidders.length} active submissions)
        </div>
        <div style={{ display: 'flex', height: 16, borderRadius: 99, overflow: 'hidden', background: 'var(--bg-subtle)' }}>
          {segments.map((s) =>
            s.count > 0 ? (
              <div
                key={s.label}
                style={{ width: `${(s.count / total) * 100}%`, background: s.color }}
                title={`${s.label}: ${s.count}`}
              />
            ) : null,
          )}
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, marginTop: 10 }}>
          {segments.map((s) => (
            <span key={s.label} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
              <span style={{ width: 9, height: 9, borderRadius: '50%', background: s.color }} />
              {s.label}: <strong>{s.count}</strong>
            </span>
          ))}
        </div>
      </div>

      <div style={{ borderTop: '1px solid var(--border-color)', paddingTop: 12 }}>
        <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 8 }}>
          Department Workload (Active Tenders & Pending Reviews)
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
          {metrics.map((m) => (
            <div
              key={m.department.id}
              style={{ padding: '8px 10px', borderRadius: 8, background: 'var(--bg-subtle)', fontSize: 12 }}
            >
              <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{m.department.code}</div>
              <div style={{ color: 'var(--text-secondary)', marginTop: 2 }}>
                {m.totalTenders} tenders · {m.pendingReviews} reviews
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
