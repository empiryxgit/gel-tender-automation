import { KnowledgeDocType, KnowledgeDocument } from '../../../types';

export type KbCategoryTab = 'ALL' | 'Procurement Rule' | 'Policies & Circulars' | 'Templates' | 'Checklists';

export const KB_CATEGORY_TABS: { id: KbCategoryTab; label: string }[] = [
  { id: 'ALL', label: 'All Documents' },
  { id: 'Procurement Rule', label: 'Procurement Rules' },
  { id: 'Policies & Circulars', label: 'Policies & Circulars' },
  { id: 'Templates', label: 'Templates' },
  { id: 'Checklists', label: 'Checklists' },
];

export const KB_DOC_TYPES: KnowledgeDocType[] = [
  'Procurement Rule',
  'Government Circular',
  'Internal Policy',
  'Standard Tender Template',
  'Approved Checklist',
  'Amendment / Notification',
];

export const PROTOTYPE_BASELINE_DATE = '2026-12-18';

export function matchesKbCategory(docType: KnowledgeDocType, category: KbCategoryTab): boolean {
  if (category === 'ALL') return true;
  if (category === 'Procurement Rule') {
    return docType === 'Procurement Rule' || docType === 'Amendment / Notification';
  }
  if (category === 'Policies & Circulars') {
    return docType === 'Internal Policy' || docType === 'Government Circular';
  }
  if (category === 'Templates') {
    return docType === 'Standard Tender Template';
  }
  return docType === 'Approved Checklist';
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
  if (doc.approvalStatus === 'Approved') return 'Current Approved';
  if (doc.approvalStatus === 'Retired' || doc.approvalStatus === 'Rejected') return 'Superseded / Retired';
  return 'Under Review / Pending';
}

export function isPendingApprovalDoc(doc: KnowledgeDocument): boolean {
  return ['Uploaded', 'Processing', 'Under Review', 'Clarification Requested', 'Draft'].includes(doc.approvalStatus);
}

export function isReviewOrExpiringDoc(doc: KnowledgeDocument): boolean {
  const bucket = getExpiryBucket(doc.expiryDate);
  return (
    doc.approvalStatus === 'Under Review' ||
    doc.approvalStatus === 'Clarification Requested' ||
    (doc.approvalStatus !== 'Retired' && (bucket === 'Expiring Soon' || bucket === 'Expired'))
  );
}

export function suggestNextVersion(currentVersion: string): string {
  const match = currentVersion.match(/^v?(\d+)\.(\d+)/i);
  if (!match) return 'v1.1';
  const major = Number(match[1]);
  const minor = Number(match[2]) + 1;
  return `v${major}.${minor}`;
}
