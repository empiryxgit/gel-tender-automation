import React from 'react';

/**
 * Clean corporate vector illustration depicting Gujarat Energy Limited's
 * Tender Compliance Assistant pipeline:
 * Tender Documents (PDF/DOCX/XLSX) -> Rule & Clause Compliance Engine -> Human Review & Bidder Comparison.
 */
export const ComplianceHeroVector: React.FC = () => (
  <svg
    viewBox="0 0 640 310"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    style={{ width: '100%', maxWidth: 600, height: 'auto', display: 'block' }}
    role="img"
    aria-label="Vector diagram illustrating tender document intake, AI rule compliance verification, and human approval workflow"
  >
    {/* Subtle technical blueprint grid background */}
    <defs>
      <pattern id="gel-grid" width="24" height="24" patternUnits="userSpaceOnUse">
        <path d="M 24 0 L 0 0 0 24" fill="none" stroke="#D5E3EE" strokeWidth="0.7" />
      </pattern>
      <linearGradient id="engine-grad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#00458E" />
        <stop offset="100%" stopColor="#0877B9" />
      </linearGradient>
    </defs>

    <rect x="8" y="8" width="624" height="294" rx="16" fill="#FFFFFF" stroke="#D4E1EC" strokeWidth="1.2" />
    <rect x="8" y="8" width="624" height="294" rx="16" fill="url(#gel-grid)" opacity="0.45" />

    {/* Connecting Pipeline Flow Lines */}
    <path d="M 186 125 L 244 125" stroke="#0877B9" strokeWidth="2.2" strokeDasharray="5 4" />
    <polygon points="242,120 252,125 242,130" fill="#0877B9" />
    <path d="M 388 125 L 444 125" stroke="#269447" strokeWidth="2.2" strokeDasharray="5 4" />
    <polygon points="442,120 452,125 442,130" fill="#269447" />

    {/* Bottom Feedback Loop (Knowledge Base -> Compliance Engine) */}
    <path d="M 320 198 L 320 232" stroke="#F28C28" strokeWidth="2" strokeDasharray="4 3" />
    <polygon points="315,200 320,190 325,200" fill="#F28C28" />

    {/* STAGE 1: TENDER & BIDDER DOCUMENTS */}
    <g>
      {/* Back sheet */}
      <rect x="46" y="48" width="128" height="148" rx="10" fill="#F4F8FB" stroke="#C5D6E4" strokeWidth="1.2" />
      {/* Front document */}
      <rect x="34" y="60" width="136" height="154" rx="10" fill="#FFFFFF" stroke="#0877B9" strokeWidth="1.5" />
      <rect x="34" y="60" width="136" height="30" rx="10" fill="#E8F4FB" />
      <rect x="34" y="80" width="136" height="10" fill="#E8F4FB" />
      <circle cx="50" cy="75" r="5" fill="#0877B9" />
      <text x="62" y="79" fontSize="10" fontWeight="700" fill="#00458E" fontFamily="Inter, sans-serif">
        TENDER &amp; BIDS
      </text>

      {/* Document clause lines */}
      <rect x="48" y="102" width="106" height="7" rx="3.5" fill="#DCE6EE" />
      <rect x="48" y="116" width="84" height="7" rx="3.5" fill="#DCE6EE" />
      <rect x="48" y="132" width="106" height="18" rx="4" fill="#FEF3E7" stroke="#F28C28" strokeWidth="1" />
      <rect x="54" y="138" width="68" height="5" rx="2.5" fill="#F28C28" />
      <rect x="48" y="158" width="96" height="7" rx="3.5" fill="#DCE6EE" />
      <rect x="48" y="172" width="72" height="7" rx="3.5" fill="#DCE6EE" />

      {/* Format pills */}
      <rect x="46" y="191" width="32" height="14" rx="4" fill="#E8F4FB" />
      <text x="53" y="201" fontSize="8" fontWeight="700" fill="#0877B9" fontFamily="Inter, sans-serif">PDF</text>
      <rect x="83" y="191" width="36" height="14" rx="4" fill="#E9F6EE" />
      <text x="89" y="201" fontSize="8" fontWeight="700" fill="#269447" fontFamily="Inter, sans-serif">DOCX</text>
      <rect x="124" y="191" width="34" height="14" rx="4" fill="#FEF3E7" />
      <text x="130" y="201" fontSize="8" fontWeight="700" fill="#C96A12" fontFamily="Inter, sans-serif">XLSX</text>
    </g>

    {/* STAGE 2: INTELLIGENT COMPLIANCE ENGINE */}
    <g>
      <rect x="252" y="54" width="136" height="136" rx="16" fill="url(#engine-grad)" />
      {/* Shield emblem */}
      <path
        d="M 320 74 L 348 85 V 111 C 348 130 335 144 320 150 C 305 144 292 130 292 111 V 85 L 320 74 Z"
        fill="rgba(255,255,255,0.14)"
        stroke="#FFFFFF"
        strokeWidth="1.8"
      />
      {/* Checkmark inside shield */}
      <path
        d="M 308 111 L 316 119 L 333 101"
        stroke="#5CD685"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <text x="320" y="169" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#FFFFFF" fontFamily="Inter, sans-serif">
        COMPLIANCE ENGINE
      </text>
      <text x="320" y="182" textAnchor="middle" fontSize="8.5" fill="#CFE7F7" fontFamily="Inter, sans-serif">
        Clause · Spec · Risk Scan
      </text>
    </g>

    {/* KNOWLEDGE BASE ANCHOR */}
    <g>
      <rect x="218" y="232" width="204" height="48" rx="10" fill="#FFFFFF" stroke="#F28C28" strokeWidth="1.4" />
      <circle cx="240" cy="256" r="11" fill="#FEF3E7" />
      <rect x="235" y="251" width="10" height="10" rx="2" stroke="#F28C28" strokeWidth="1.5" />
      <text x="259" y="252" fontSize="10" fontWeight="700" fill="#253746" fontFamily="Inter, sans-serif">
        GEL &amp; CVC Knowledge Base
      </text>
      <text x="259" y="266" fontSize="8.5" fill="#657786" fontFamily="Inter, sans-serif">
        PNGRB T4S · GFR · Standard Templates
      </text>
    </g>

    {/* STAGE 3: HUMAN REVIEW & BIDDER EVALUATION */}
    <g>
      <rect x="454" y="48" width="152" height="170" rx="12" fill="#FFFFFF" stroke="#269447" strokeWidth="1.5" />
      <rect x="454" y="48" width="152" height="30" rx="12" fill="#E9F6EE" />
      <rect x="454" y="68" width="152" height="10" fill="#E9F6EE" />
      <circle cx="470" cy="63" r="5" fill="#269447" />
      <text x="481" y="67" fontSize="9.5" fontWeight="700" fill="#1B7034" fontFamily="Inter, sans-serif">
        HUMAN SIGN-OFF
      </text>

      {/* Evaluation Checklist Items */}
      <g>
        <rect x="466" y="88" width="128" height="24" rx="6" fill="#F6FBF8" stroke="#CBE7D5" strokeWidth="1" />
        <circle cx="478" cy="100" r="5.5" fill="#269447" />
        <path d="M 475 100 L 477.5 102.5 L 481.5 97.5" stroke="#FFFFFF" strokeWidth="1.4" strokeLinecap="round" />
        <text x="490" y="103" fontSize="9" fontWeight="600" fill="#253746" fontFamily="Inter, sans-serif">
          Clause Consistency
        </text>
      </g>

      <g>
        <rect x="466" y="118" width="128" height="24" rx="6" fill="#FEF7EE" stroke="#F6CFA1" strokeWidth="1" />
        <circle cx="478" cy="130" r="5.5" fill="#F28C28" />
        <text x="478" y="133" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#FFFFFF" fontFamily="Inter, sans-serif">!</text>
        <text x="490" y="133" fontSize="9" fontWeight="600" fill="#253746" fontFamily="Inter, sans-serif">
          Brand Lock Flagged
        </text>
      </g>

      <g>
        <rect x="466" y="148" width="128" height="24" rx="6" fill="#F2F8FD" stroke="#CBE0F2" strokeWidth="1" />
        <circle cx="478" cy="160" r="5.5" fill="#0877B9" />
        <path d="M 475 160 L 477.5 162.5 L 481.5 157.5" stroke="#FFFFFF" strokeWidth="1.4" strokeLinecap="round" />
        <text x="490" y="163" fontSize="9" fontWeight="600" fill="#253746" fontFamily="Inter, sans-serif">
          Bidder Matrix Ready
        </text>
      </g>

      {/* Bottom Audit Seal */}
      <rect x="466" y="182" width="128" height="24" rx="6" fill="#00458E" />
      <text x="530" y="197" textAnchor="middle" fontSize="9" fontWeight="600" fill="#FFFFFF" fontFamily="Inter, sans-serif">
        Audit Trail &amp; Reports
      </text>
    </g>

    {/* Stage labels under boxes */}
    <text x="102" y="232" textAnchor="middle" fontSize="9.5" fontWeight="600" fill="#657786" fontFamily="Inter, sans-serif">
      1. Intake &amp; Versioning
    </text>
    <text x="530" y="236" textAnchor="middle" fontSize="9.5" fontWeight="600" fill="#657786" fontFamily="Inter, sans-serif">
      3. Review &amp; Audit
    </text>
  </svg>
);
