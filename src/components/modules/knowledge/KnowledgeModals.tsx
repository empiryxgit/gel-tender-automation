import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  FileCheck2,
  GitBranch,
  Layers,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Upload,
} from 'lucide-react';
import { useAppState } from '../../../context/AppStateContext';
import { DocumentFormat, KnowledgeDocType, KnowledgeDocument, PolicyCategory } from '../../../types';
import { Modal, ToneBadge, getStatusTone } from '../../ui/Badges';
import { KB_DOC_TYPES, POLICY_CATEGORIES, suggestNextVersion } from './knowledgeHelpers';

export const PolicyRulesGuideModal: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => (
  <Modal
    open={open}
    onClose={onClose}
    title="Policy & Rules Guide — How Knowledge Governance Works"
    subtitle="Operational reference for procurement teams, rule authors, reviewers, and auditors at Gujarat Energy Limited"
    size="lg"
    footer={
      <button className="btn btn-primary" onClick={onClose}>
        Got It — Back to Knowledge Library
      </button>
    }
  >
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* 1. Categories & Value */}
      <div style={{ padding: 14, borderRadius: 10, background: 'var(--gel-blue-light)', border: '1px solid #C5E2F5' }}>
        <div
          style={{
            fontSize: 13.5,
            fontWeight: 700,
            color: 'var(--gel-blue-dark)',
            marginBottom: 8,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <BookOpen size={16} /> 1. Document Categories &amp; Compliance Value
        </div>
        <div className="grid-2" style={{ gap: 10 }}>
          <div style={{ background: '#FFFFFF', padding: 11, borderRadius: 8, border: '1px solid var(--border-color)' }}>
            <div style={{ fontWeight: 600, fontSize: 13, color: 'var(--gel-blue-dark)' }}>Procurement Rules &amp; Amendments</div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 3 }}>
              Statutory &amp; regulatory rules (e.g., <strong>GFR 2017</strong>, <strong>PNGRB T4S</strong>, <strong>DPIIT MII</strong>) governing mandatory tender clauses.
            </div>
          </div>
          <div style={{ background: '#FFFFFF', padding: 11, borderRadius: 8, border: '1px solid var(--border-color)' }}>
            <div style={{ fontWeight: 600, fontSize: 13, color: 'var(--gel-blue-dark)' }}>Policies &amp; Government Circulars</div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 3 }}>
              GEL internal governance manuals &amp; CVC directives setting Integrity Pact thresholds, EMD exemptions, and brand neutrality.
            </div>
          </div>
          <div style={{ background: '#FFFFFF', padding: 11, borderRadius: 8, border: '1px solid var(--border-color)' }}>
            <div style={{ fontWeight: 600, fontSize: 13, color: 'var(--gel-blue-dark)' }}>Standard Tender Templates</div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 3 }}>
              Approved NIT / ITB / GCC / SCC reference baselines used to detect missing sections or contradictory conditions.
            </div>
          </div>
          <div style={{ background: '#FFFFFF', padding: 11, borderRadius: 8, border: '1px solid var(--border-color)' }}>
            <div style={{ fontWeight: 600, fontSize: 13, color: 'var(--gel-blue-dark)' }}>Approved Checklists</div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 3 }}>
              Structured verification checklists (UDIN CA certs, GST, Bid Security, declarations) used in Bidder Evaluation.
            </div>
          </div>
        </div>
      </div>

      {/* 2. Step-by-step lifecycle */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
        <div style={{ padding: 12, borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-hover)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 12.5, color: 'var(--gel-blue-dark)', marginBottom: 5 }}>
            <Upload size={15} /> 2. How to Upload a Procurement Rule
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
            Click <strong>Upload Document</strong>, complete the rule reference, issuing authority, jurisdiction, department, effective/expiry dates, and attach a PDF, DOCX, or XLSX file. Newly uploaded items start in <strong>Processing → Uploaded</strong> (never auto-approved).
          </div>
        </div>

        <div style={{ padding: 12, borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-hover)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 12.5, color: 'var(--gel-green-dark)', marginBottom: 5 }}>
            <CheckCircle2 size={15} /> 3. How Approval Works
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
            After verifying extracted metadata, click <strong>Submit for Approval</strong>. Authorized Reviewers examine the document and choose <strong>Approve</strong>, <strong>Reject</strong>, or <strong>Request Clarification</strong>. Only Approved items enter authoritative retrieval.
          </div>
        </div>

        <div style={{ padding: 12, borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-hover)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 12.5, color: 'var(--gel-orange-dark)', marginBottom: 5 }}>
            <GitBranch size={15} /> 4. How Versions Are Managed
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
            Open any document&apos;s <strong>Versions</strong> tab to upload an amendment. Previous versions remain preserved for audit traceability and side-by-side comparison. The new version activates only upon approval.
          </div>
        </div>

        <div style={{ padding: 12, borderRadius: 8, border: '1px solid var(--border-color)', background: 'var(--bg-hover)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 12.5, color: 'var(--text-primary)', marginBottom: 5 }}>
            <SlidersHorizontal size={15} color="var(--gel-blue)" /> 5. How Applicability Is Configured
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
            Rules are never blindly applied to every tender. In <strong>Applicability &amp; Rule Mapping</strong>, configure entity, department, procurement method, thresholds, exclusions, and status (<strong>Applicable</strong>, <strong>Not Applicable</strong>, or <strong>Requires Review</strong>).
          </div>
        </div>
      </div>

      {/* 3. Tender analysis & AI Assistant */}
      <div style={{ padding: 14, borderRadius: 10, background: 'var(--gel-green-light)', border: '1px solid #C2E6CE' }}>
        <div
          style={{
            fontSize: 13.5,
            fontWeight: 700,
            color: 'var(--gel-green-dark)',
            marginBottom: 8,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <ShieldCheck size={16} /> 6. How Knowledge Documents Power Tender Analysis &amp; GEL Urja Sahayak
        </div>
        <div style={{ display: 'grid', gap: 6, fontSize: 12.5, color: 'var(--text-primary)' }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
            <FileCheck2 size={15} color="var(--gel-green-dark)" style={{ marginTop: 2, flexShrink: 0 }} />
            <span>
              <strong>Compliance Analysis &amp; Rule References:</strong> Only <em>Approved</em> and <em>Applicable</em> rules are surfaced as active compliance benchmarks with version &amp; effective date traceability.
            </span>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
            <Sparkles size={15} color="var(--gel-blue-dark)" style={{ marginTop: 2, flexShrink: 0 }} />
            <span>
              <strong>Urja Samvaad Grounding:</strong> GEL Urja Sahayak answers team questions using approved Knowledge Base rules with traceable clause citations.
            </span>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
            <Layers size={15} color="var(--gel-orange-dark)" style={{ marginTop: 2, flexShrink: 0 }} />
            <span>
              <strong>Retired &amp; Unapproved Protection:</strong> Draft, Rejected, or Retired documents are excluded from active recommendations while keeping historical audit citations intact.
            </span>
          </div>
        </div>
      </div>
    </div>
  </Modal>
);

export const UploadKnowledgeModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onUploaded?: (docId: string) => void;
}> = ({ open, onClose, onUploaded }) => {
  const { accessibleDepartments, effectiveUser, addKnowledgeDoc, notify } = useAppState();

  const [name, setName] = useState('');
  const [docType, setDocType] = useState<KnowledgeDocType>('Global Procurement Policies');
  const [policyCategory, setPolicyCategory] = useState<PolicyCategory>('Global Procurement Policies');
  const [ruleReference, setRuleReference] = useState('GEL-POL-2026-24');
  const [issuingAuthority, setIssuingAuthority] = useState('Gujarat Energy Limited — Corporate Contracts');
  const [jurisdiction, setJurisdiction] = useState('Gujarat State');
  const [department, setDepartment] = useState(
    effectiveUser.orgWideAccess ? 'All Departments' : accessibleDepartments[0]?.name ?? 'All Departments',
  );
  const [categoriesText, setCategoriesText] = useState('All');
  const [procurementMethod, setProcurementMethod] = useState('All Methods');
  const [minValueCr, setMinValueCr] = useState('');
  const [maxValueCr, setMaxValueCr] = useState('');
  const [supersedesPolicyRef, setSupersedesPolicyRef] = useState('');
  const [applicableConditions, setApplicableConditions] = useState('');
  const [exemptionsOrExclusions, setExemptionsOrExclusions] = useState('');
  const [effectiveDate, setEffectiveDate] = useState('2026-12-18');
  const [expiryDate, setExpiryDate] = useState('2028-12-17');
  const [version, setVersion] = useState('v1.0');
  const [owner, setOwner] = useState(effectiveUser.name);
  const [summary, setSummary] = useState('');
  const [fileName, setFileName] = useState('GEL_Rule_Document_2026.pdf');
  const [fileFormat, setFileFormat] = useState<DocumentFormat>('PDF');
  const [fileObj, setFileObj] = useState<File | null>(null);
  const [submitImmediately, setSubmitImmediately] = useState(false);

  useEffect(() => {
    if (open) {
      setOwner(effectiveUser.name);
      setDepartment(effectiveUser.orgWideAccess ? 'All Departments' : accessibleDepartments[0]?.name ?? 'All Departments');
      setFileObj(null);
    }
  }, [open, effectiveUser.name, effectiveUser.orgWideAccess, accessibleDepartments]);

  const handleFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileObj(file);
    setFileName(file.name);
    const ext = file.name.split('.').pop()?.toUpperCase();
    if (ext === 'DOCX' || ext === 'XLSX' || ext === 'PDF') {
      setFileFormat(ext);
    }
  };

  const applySampleFile = (sampleName: string, fmt: DocumentFormat) => {
    setFileName(sampleName);
    setFileFormat(fmt);
    setFileObj(null);
  };

  const handleSubmit = () => {
    if (!name.trim() || !ruleReference.trim() || !summary.trim()) {
      notify('Please enter Document Name, Document Reference, and Description.', 'warning');
      return;
    }
    const effectiveFile =
      fileObj ??
      (fileFormat === 'PDF'
        ? new File(
            [`%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R /Contents 4 0 R >> endobj\n4 0 obj << /Length 64 >> stream\nBT /F1 12 Tf 72 720 Td (${ruleReference.trim()} - ${name.trim().slice(0, 40)}) Tj ET\nendstream endobj\nxref\n0 5\n0000000000 65535 f \ntrailer << /Size 5 /Root 1 0 R >>\nstartxref\n0\n%%EOF`],
            fileName.trim() || 'Sample_KB.pdf',
            { type: 'application/pdf' },
          )
        : null);
    const createdId = addKnowledgeDoc({
      name: name.trim(),
      docType,
      policyCategory,
      ruleReference: ruleReference.trim(),
      issuingAuthority: issuingAuthority.trim() || 'Gujarat Energy Limited',
      jurisdiction: jurisdiction.trim() || 'Gujarat State',
      department,
      procurementCategories: categoriesText
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean),
      procurementMethod: procurementMethod.trim() || 'All Methods',
      minValueCr: minValueCr.trim() ? Number(minValueCr) : null,
      maxValueCr: maxValueCr.trim() ? Number(maxValueCr) : null,
      supersedesPolicyRef: supersedesPolicyRef.trim(),
      applicableConditions: applicableConditions.trim(),
      exemptionsOrExclusions: exemptionsOrExclusions.trim(),
      effectiveDate,
      expiryDate,
      version: version.trim() || 'v1.0',
      owner: owner.trim() || effectiveUser.name,
      summary: summary.trim(),
      fileName: fileName.trim() || 'Uploaded_KB_Document.pdf',
      fileFormat,
      fileObj: effectiveFile,
      submitForApproval: submitImmediately,
    });
    if (createdId) {
      setName('');
      setSummary('');
      setFileObj(null);
      onClose();
      if (createdId !== 'pending-backend-id') {
        onUploaded?.(createdId);
      }
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Upload Knowledge Document"
      subtitle="Register a procurement rule, policy, circular, template, or checklist (Stage 1 Simulated Upload)"
      size="lg"
      footer={
        <>
          <button className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={handleSubmit}>
            <Upload size={15} /> Upload &amp; Start Processing
          </button>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div
          style={{
            padding: '10px 12px',
            borderRadius: 8,
            background: 'var(--gel-blue-light)',
            border: '1px solid #C5E2F5',
            fontSize: 12.5,
            color: 'var(--gel-blue-dark)',
          }}
        >
          Newly uploaded documents enter <strong>Processing → Uploaded</strong> for metadata &amp; applicability review, and require explicit Reviewer approval before becoming an active compliance rule.
        </div>

        <div className="grid-2">
          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Document Name *</label>
            <input
              className="input"
              placeholder="e.g., Gujarat Energy Grid Transformer Pre-Qualification Circular 2026"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Policy Category *</label>
            <select
              className="select"
              value={policyCategory}
              onChange={(e) => {
                const pc = e.target.value as PolicyCategory;
                setPolicyCategory(pc);
                setDocType(pc);
              }}
            >
              {POLICY_CATEGORIES.map((pc) => (
                <option key={pc} value={pc}>
                  {pc}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Document Reference *</label>
            <input className="input" value={ruleReference} onChange={(e) => setRuleReference(e.target.value)} />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Issuing Authority *</label>
            <input className="input" value={issuingAuthority} onChange={(e) => setIssuingAuthority(e.target.value)} />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Jurisdiction</label>
            <input className="input" value={jurisdiction} onChange={(e) => setJurisdiction(e.target.value)} />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Applicable Department</label>
            <select className="select" value={department} onChange={(e) => setDepartment(e.target.value)}>
              <option value="All Departments">All Departments</option>
              {accessibleDepartments.map((d) => (
                <option key={d.id} value={d.name}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>
              Procurement Category (comma-separated)
            </label>
            <input
              className="input"
              value={categoriesText}
              onChange={(e) => setCategoriesText(e.target.value)}
              placeholder="e.g., EPC Works, Goods & Equipment"
            />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Document Owner</label>
            <input className="input" value={owner} onChange={(e) => setOwner(e.target.value)} />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Procurement Method</label>
            <select className="select" value={procurementMethod} onChange={(e) => setProcurementMethod(e.target.value)}>
              <option value="All Methods">All Methods</option>
              <option value="Open e-Tender">Open e-Tender</option>
              <option value="Limited Tender">Limited Tender</option>
              <option value="Single Source / Proprietary">Single Source / Proprietary</option>
            </select>
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Supersedes Previous Policy Ref</label>
            <input className="input" placeholder="e.g., GEL-OLD-IT-2022" value={supersedesPolicyRef} onChange={(e) => setSupersedesPolicyRef(e.target.value)} />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Minimum Value Threshold (INR Cr)</label>
            <input className="input" type="number" step="0.1" placeholder="Optional (e.g. 5.0)" value={minValueCr} onChange={(e) => setMinValueCr(e.target.value)} />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Maximum Value Cap (INR Cr)</label>
            <input className="input" type="number" step="0.1" placeholder="Optional (e.g. 50.0)" value={maxValueCr} onChange={(e) => setMaxValueCr(e.target.value)} />
          </div>

          <div style={{ gridColumn: '1 / -1' }}>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Applicable Conditions</label>
            <input className="input" placeholder="e.g., Applies strictly to Civil Works tenders >= INR 5.00 Cr" value={applicableConditions} onChange={(e) => setApplicableConditions(e.target.value)} />
          </div>
          <div style={{ gridColumn: '1 / -1' }}>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Exemptions / Exclusions</label>
            <input className="input" placeholder="e.g., Excludes IT software or approved OEM PAC" value={exemptionsOrExclusions} onChange={(e) => setExemptionsOrExclusions(e.target.value)} />
          </div>

          <div className="grid-3" style={{ gridColumn: '1 / -1', gap: 10 }}>
            <div>
              <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Effective Date</label>
              <input className="input" type="date" value={effectiveDate} onChange={(e) => setEffectiveDate(e.target.value)} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Review / Expiry Date</label>
              <input className="input" type="date" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Version</label>
              <input className="input" value={version} onChange={(e) => setVersion(e.target.value)} />
            </div>
          </div>
        </div>

        <div>
          <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Description *</label>
          <textarea
            className="textarea"
            rows={3}
            placeholder="Summarize scope, mandatory clauses, thresholds, and compliance impact..."
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
          />
        </div>

        {/* Simulated File Upload */}
        <div style={{ padding: 12, borderRadius: 8, border: '1px dashed var(--border-strong)', background: 'var(--bg-subtle)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
            <div style={{ fontSize: 12.5, fontWeight: 600 }}>Source File Upload (Simulated PDF, DOCX, XLSX)</div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => applySampleFile('GEL_Circular_2026.pdf', 'PDF')}>
                Use Sample PDF
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => applySampleFile('GEL_Tender_Template_2026.docx', 'DOCX')}>
                Use Sample DOCX
              </button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => applySampleFile('GEL_Checklist_Matrix.xlsx', 'XLSX')}>
                Use Sample XLSX
              </button>
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 140px auto', gap: 8, alignItems: 'center' }}>
            <input className="input" value={fileName} onChange={(e) => setFileName(e.target.value)} aria-label="Selected file name" />
            <select className="select" value={fileFormat} onChange={(e) => setFileFormat(e.target.value as DocumentFormat)} aria-label="File format">
              <option value="PDF">PDF</option>
              <option value="DOCX">DOCX</option>
              <option value="XLSX">XLSX</option>
            </select>
            <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer' }}>
              {fileObj ? 'Change File' : 'Choose File'}
              <input type="file" accept=".pdf,.docx,.xlsx" style={{ display: 'none' }} onChange={handleFilePick} />
            </label>
          </div>
          {fileObj && (
            <div style={{ fontSize: 12, color: 'var(--gel-green-dark)', marginTop: 6, fontWeight: 600 }}>
              Real File Attached: {fileObj.name} ({(fileObj.size / 1024).toFixed(1)} KB) — ready for Blob upload &amp; background extraction.
            </div>
          )}
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12.5, marginTop: 8, cursor: 'pointer' }}>
            <input type="checkbox" checked={submitImmediately} onChange={(e) => setSubmitImmediately(e.target.checked)} />
            Submit for Reviewer Approval immediately after extraction
          </label>
        </div>
      </div>
    </Modal>
  );
};

export const EditKnowledgeMetadataModal: React.FC<{
  doc: KnowledgeDocument | null;
  onClose: () => void;
}> = ({ doc, onClose }) => {
  const { accessibleDepartments, updateKnowledgeDoc, notify } = useAppState();
  const [name, setName] = useState('');
  const [docType, setDocType] = useState<KnowledgeDocType>('Procurement Rule');
  const [ruleReference, setRuleReference] = useState('');
  const [issuingAuthority, setIssuingAuthority] = useState('');
  const [jurisdiction, setJurisdiction] = useState('');
  const [department, setDepartment] = useState('All Departments');
  const [effectiveDate, setEffectiveDate] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [owner, setOwner] = useState('');
  const [summary, setSummary] = useState('');

  useEffect(() => {
    if (doc) {
      setName(doc.name);
      setDocType(doc.docType);
      setRuleReference(doc.ruleReference);
      setIssuingAuthority(doc.issuingAuthority);
      setJurisdiction(doc.jurisdiction);
      setDepartment(doc.department);
      setEffectiveDate(doc.effectiveDate);
      setExpiryDate(doc.expiryDate);
      setOwner(doc.owner);
      setSummary(doc.summary);
    }
  }, [doc]);

  if (!doc) return null;

  const handleSave = () => {
    if (!name.trim() || !ruleReference.trim()) {
      notify('Document Name and Rule Reference are required.', 'warning');
      return;
    }
    const ok = updateKnowledgeDoc(doc.id, {
      name: name.trim(),
      docType,
      ruleReference: ruleReference.trim(),
      issuingAuthority: issuingAuthority.trim(),
      jurisdiction: jurisdiction.trim(),
      department,
      effectiveDate,
      expiryDate,
      owner: owner.trim(),
      summary: summary.trim(),
    });
    if (ok) onClose();
  };

  return (
    <Modal
      open={Boolean(doc)}
      onClose={onClose}
      title={`Edit Metadata — ${doc.ruleReference}`}
      subtitle="Update governance metadata (changes are recorded in document activity and audit history)"
      size="lg"
      footer={
        <>
          <button className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={handleSave}>
            Save Metadata Changes
          </button>
        </>
      }
    >
      <div className="grid-2" style={{ gap: 12 }}>
        <div>
          <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Document Name</label>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Category</label>
          <select className="select" value={docType} onChange={(e) => setDocType(e.target.value as KnowledgeDocType)}>
            {KB_DOC_TYPES.map((dt) => (
              <option key={dt} value={dt}>
                {dt}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Rule / Reference Number</label>
          <input className="input" value={ruleReference} onChange={(e) => setRuleReference(e.target.value)} />
        </div>
        <div>
          <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Issuing Authority</label>
          <input className="input" value={issuingAuthority} onChange={(e) => setIssuingAuthority(e.target.value)} />
        </div>
        <div>
          <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Jurisdiction</label>
          <input className="input" value={jurisdiction} onChange={(e) => setJurisdiction(e.target.value)} />
        </div>
        <div>
          <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Applicable Department</label>
          <select className="select" value={department} onChange={(e) => setDepartment(e.target.value)}>
            <option value="All Departments">All Departments</option>
            {accessibleDepartments.map((d) => (
              <option key={d.id} value={d.name}>
                {d.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Effective Date</label>
          <input className="input" value={effectiveDate} onChange={(e) => setEffectiveDate(e.target.value)} />
        </div>
        <div>
          <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Expiry / Review Date</label>
          <input className="input" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} />
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Document Owner</label>
          <input className="input" value={owner} onChange={(e) => setOwner(e.target.value)} />
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Description / Summary</label>
          <textarea className="textarea" rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} />
        </div>
      </div>
    </Modal>
  );
};

export const UploadKnowledgeVersionModal: React.FC<{
  doc: KnowledgeDocument | null;
  onClose: () => void;
}> = ({ doc, onClose }) => {
  const { addKnowledgeVersion, notify } = useAppState();
  const [version, setVersion] = useState('v1.1');
  const [effectiveDate, setEffectiveDate] = useState('2026-12-18');
  const [notes, setNotes] = useState('');
  const [fileName, setFileName] = useState('');
  const [sampleContent, setSampleContent] = useState('');
  const [versionFileObj, setVersionFileObj] = useState<File | null>(null);

  useEffect(() => {
    if (doc) {
      setVersion(suggestNextVersion(doc.version));
      setEffectiveDate('2026-12-18');
      setNotes(`Amendment to ${doc.ruleReference} updating procurement clause alignment for FY 2026–27.`);
      setFileName(doc.fileName);
      setSampleContent('');
      setVersionFileObj(null);
    }
  }, [doc]);

  if (!doc) return null;

  const handleUpload = () => {
    if (!version.trim() || !notes.trim()) {
      notify('Please specify Version Number and Change Summary.', 'warning');
      return;
    }
    const ok = addKnowledgeVersion(doc.id, {
      version: version.trim(),
      effectiveDate,
      notes: notes.trim(),
      fileName: fileName.trim(),
      sampleContent: sampleContent.trim() || undefined,
      fileObj: versionFileObj,
    });
    if (ok) onClose();
  };

  return (
    <Modal
      open={Boolean(doc)}
      onClose={onClose}
      title={`Upload New Version — ${doc.ruleReference}`}
      subtitle={`Current Version: ${doc.version} (${doc.approvalStatus}). Previous versions are preserved without overwriting.`}
      footer={
        <>
          <button className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={handleUpload}>
            <Upload size={15} /> Upload Version {version}
          </button>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div
          style={{
            padding: '9px 12px',
            borderRadius: 8,
            background: 'var(--gel-orange-light)',
            border: '1px solid #F3D1AE',
            fontSize: 12.5,
            color: 'var(--gel-orange-dark)',
          }}
        >
          Uploading a new version sets status to <strong>Uploaded</strong> until submitted and approved by a Reviewer.
        </div>
        <div className="grid-2">
          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>New Version Number *</label>
            <input className="input" value={version} onChange={(e) => setVersion(e.target.value)} />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>New Effective Date</label>
            <input className="input" type="date" value={effectiveDate} onChange={(e) => setEffectiveDate(e.target.value)} />
          </div>
        </div>
        <div>
          <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Amendment File (PDF, DOCX, XLSX)</label>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input className="input" value={fileName} onChange={(e) => setFileName(e.target.value)} style={{ flex: 1 }} />
            <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer' }}>
              {versionFileObj ? 'Change File' : 'Choose File'}
              <input
                type="file"
                accept=".pdf,.docx,.xlsx"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) {
                    setVersionFileObj(f);
                    setFileName(f.name);
                  }
                }}
              />
            </label>
          </div>
          {versionFileObj && (
            <div style={{ fontSize: 11.5, color: 'var(--gel-green-dark)', marginTop: 4, fontWeight: 600 }}>
              Attached: {versionFileObj.name} ({(versionFileObj.size / 1024).toFixed(1)} KB)
            </div>
          )}
        </div>
        <div>
          <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Change Summary *</label>
          <textarea className="textarea" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>
        <div>
          <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>
            Amendment Clause Extract (Optional — added to Preview &amp; Diff)
          </label>
          <textarea
            className="textarea"
            rows={2}
            placeholder="Paste amended clause text for preview & version comparison..."
            value={sampleContent}
            onChange={(e) => setSampleContent(e.target.value)}
          />
        </div>
      </div>
    </Modal>
  );
};

export const ReviewDecisionModal: React.FC<{
  doc: KnowledgeDocument | null;
  initialDecision?: 'Approved' | 'Active' | 'Rejected' | 'Clarification Requested' | 'Superseded' | 'Expired' | 'Archived';
  onClose: () => void;
}> = ({ doc, initialDecision = 'Active', onClose }) => {
  const { reviewKnowledgeDoc, notify } = useAppState();
  const [decision, setDecision] = useState<'Approved' | 'Active' | 'Rejected' | 'Clarification Requested' | 'Superseded' | 'Expired' | 'Archived'>(initialDecision);
  const [comments, setComments] = useState('');

  useEffect(() => {
    setDecision(initialDecision);
    setComments(
      initialDecision === 'Approved' || initialDecision === 'Active'
        ? 'Verified applicability, rule reference, and version alignment. Approved for authoritative compliance use.'
        : '',
    );
  }, [doc, initialDecision]);

  if (!doc) return null;

  const handleSubmit = () => {
    if (decision !== 'Approved' && decision !== 'Active' && !comments.trim()) {
      notify('Please provide reviewer comments explaining this lifecycle decision.', 'warning');
      return;
    }
    const ok = reviewKnowledgeDoc(doc.id, decision, comments);
    if (ok) onClose();
  };

  return (
    <Modal
      open={Boolean(doc)}
      onClose={onClose}
      title={`Review Decision — ${doc.ruleReference}`}
      subtitle={`${doc.name} (${doc.version})`}
      footer={
        <>
          <button className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            className={`btn ${decision === 'Approved' ? 'btn-success' : decision === 'Rejected' ? 'btn-danger' : 'btn-primary'}`}
            onClick={handleSubmit}
          >
            Confirm: {decision}
          </button>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 12px', background: 'var(--bg-subtle)', borderRadius: 8 }}>
          <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
            Department: <strong>{doc.department}</strong> · Uploaded by <strong>{doc.uploadedBy}</strong>
          </span>
          <ToneBadge tone={getStatusTone(doc.approvalStatus)}>{doc.approvalStatus}</ToneBadge>
        </div>

        <div>
          <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>Reviewer Action</label>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {(['Active', 'Approved', 'Clarification Requested', 'Rejected', 'Superseded', 'Expired', 'Archived'] as const).map((opt) => (
              <button
                key={opt}
                type="button"
                className={`btn btn-sm ${decision === opt ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => {
                  setDecision(opt);
                  if ((opt === 'Approved' || opt === 'Active') && !comments) {
                    setComments('Verified applicability and clause integrity. Activated as authoritative policy.');
                  }
                }}
              >
                {opt === 'Clarification Requested' ? 'Request Clarification' : opt}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Reviewer Comments *</label>
          <textarea
            className="textarea"
            rows={3}
            placeholder="Record verification remarks or requested clarifications..."
            value={comments}
            onChange={(e) => setComments(e.target.value)}
          />
        </div>
      </div>
    </Modal>
  );
};

export const RetireConfirmModal: React.FC<{
  doc: KnowledgeDocument | null;
  onClose: () => void;
}> = ({ doc, onClose }) => {
  const { updateKnowledgeStatus } = useAppState();
  if (!doc) return null;

  const handleConfirm = () => {
    const ok = updateKnowledgeStatus(doc.id, 'Retired');
    if (ok) onClose();
  };

  return (
    <Modal
      open={Boolean(doc)}
      onClose={onClose}
      title={`Retire Knowledge Document — ${doc.ruleReference}`}
      subtitle={doc.name}
      footer={
        <>
          <button className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-danger" onClick={handleConfirm}>
            Confirm Retire Document
          </button>
        </>
      }
    >
      <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', padding: 12, borderRadius: 8, background: 'var(--gel-orange-light)', border: '1px solid #F3D1AE' }}>
        <AlertTriangle size={20} color="var(--gel-orange-dark)" style={{ flexShrink: 0, marginTop: 2 }} />
        <div style={{ fontSize: 13, color: 'var(--text-primary)', lineHeight: 1.5 }}>
          Retiring <strong>{doc.name} ({doc.version})</strong> removes it from active compliance retrieval and Urja Samvaad recommendations for future tenders. Historical citations in already-completed tender reports remain preserved for audit traceability.
        </div>
      </div>
    </Modal>
  );
};
