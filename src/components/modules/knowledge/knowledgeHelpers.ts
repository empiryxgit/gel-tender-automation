import { KnowledgeDocType, KnowledgeDocument, PolicyCategory } from '../../../types';

export type KbCategoryTab = 'ALL' | PolicyCategory;

export const POLICY_CATEGORIES: PolicyCategory[] = [
  'Global Procurement Policies',
  'Category-Specific Policies',
  'Department-Specific Policies',
  'Statutory and Regulatory Rules',
  'Internal GEL Policies',
  'Procurement Templates and Checklists',
];

export const KB_CATEGORY_TABS: { id: KbCategoryTab; label: string }[] = [
  { id: 'ALL', label: 'All Policies' },
  { id: 'Global Procurement Policies', label: 'Global Procurement' },
  { id: 'Category-Specific Policies', label: 'Category-Specific' },
  { id: 'Department-Specific Policies', label: 'Department-Specific' },
  { id: 'Statutory and Regulatory Rules', label: 'Statutory & Regulatory' },
  { id: 'Internal GEL Policies', label: 'Internal GEL' },
  { id: 'Procurement Templates and Checklists', label: 'Templates & Checklists' },
];

export const KB_DOC_TYPES: KnowledgeDocType[] = [
  'Global Procurement Policies',
  'Category-Specific Policies',
  'Department-Specific Policies',
  'Statutory and Regulatory Rules',
  'Internal GEL Policies',
  'Procurement Templates and Checklists',
  'Procurement Rule',
  'Government Circular',
  'Internal Policy',
  'Standard Tender Template',
  'Approved Checklist',
  'Amendment / Notification',
];

export const PROTOTYPE_BASELINE_DATE = '2026-12-18';

export function resolveDocPolicyCategory(doc: KnowledgeDocument): PolicyCategory {
  if (doc.policyCategory && (POLICY_CATEGORIES as string[]).includes(doc.policyCategory)) {
    return doc.policyCategory as PolicyCategory;
  }
  const dt = doc.docType;
  if ((POLICY_CATEGORIES as string[]).includes(dt)) return dt as PolicyCategory;
  if (dt === 'Standard Tender Template' || dt === 'Approved Checklist') {
    return 'Procurement Templates and Checklists';
  }
  if (dt === 'Government Circular') return 'Statutory and Regulatory Rules';
  if (dt === 'Internal Policy') return 'Internal GEL Policies';
  return 'Global Procurement Policies';
}

export function matchesKbCategory(doc: KnowledgeDocument, category: string): boolean {
  if (category === 'ALL') return true;
  return resolveDocPolicyCategory(doc) === category || doc.docType === category;
}

export function getExpiryBucket(expiryDate: string): 'Expiring Soon' | 'Active (>90d)' | 'Expired' {
  if (!expiryDate || expiryDate.toLowerCase().includes('ongoing')) {
    return 'Active (>90d)';
  }
  const baseMs = Date.parse(PROTOTYPE_BASELINE_DATE);
  const expMs = Date.parse(expiryDate);
  if (Number.isNaN(expMs)) return 'Active (>90d)';
  const diffDays = Math.ceil((expMs - baseMs) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) return 'Expired';
  if (diffDays <= 90) return 'Expiring Soon';
  return 'Active (>90d)';
}

export function getVersionStatusBucket(
  doc: KnowledgeDocument,
): 'Current Approved' | 'Under Review / Pending' | 'Superseded / Retired' {
  if (doc.approvalStatus === 'Approved' || doc.approvalStatus === 'Active') return 'Current Approved';
  if (['Retired', 'Rejected', 'Superseded', 'Expired', 'Archived'].includes(doc.approvalStatus)) {
    return 'Superseded / Retired';
  }
  return 'Under Review / Pending';
}

export function isPendingApprovalDoc(doc: KnowledgeDocument): boolean {
  return ['Uploaded', 'Processing', 'Submitted for Review', 'Under Review', 'Clarification Requested'].includes(
    doc.approvalStatus,
  );
}

export function isReviewOrExpiringDoc(doc: KnowledgeDocument): boolean {
  const bucket = getExpiryBucket(doc.expiryDate);
  return (
    ['Submitted for Review', 'Under Review', 'Clarification Requested'].includes(doc.approvalStatus) ||
    (!['Retired', 'Superseded', 'Expired', 'Archived'].includes(doc.approvalStatus) &&
      (bucket === 'Expiring Soon' || bucket === 'Expired'))
  );
}

export function suggestNextVersion(currentVersion: string): string {
  const match = currentVersion.match(/^v?(\d+)\.(\d+)/i);
  if (!match) return 'v1.1';
  const major = Number(match[1]);
  const minor = Number(match[2]) + 1;
  return `v${major}.${minor}`;
}
