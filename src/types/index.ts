export type PermissionAction =
  | 'view'
  | 'create'
  | 'edit'
  | 'delete'
  | 'approve'
  | 'export';

export const ALL_PERMISSION_ACTIONS: PermissionAction[] = [
  'view',
  'create',
  'edit',
  'delete',
  'approve',
  'export',
];

export type MenuPermission = {
  menuId: string;
  actions: PermissionAction[];
};

export type Role = {
  id: string;
  name: string;
  description: string;
  isSystemDefault?: boolean;
  permissions: MenuPermission[];
};

export type User = {
  id: string;
  name: string;
  title: string;
  email: string;
  initials: string;
  employeeCode: string;
  departmentIds: string[];
  roleIds: string[];
  status: 'active' | 'inactive';
  orgWideAccess?: boolean; // True only for Super Administrator
};

export type ModuleId =
  | 'dashboard'
  | 'department-workspace'
  | 'tenders'
  | 'compliance-analysis'
  | 'bidder-evaluation'
  | 'knowledge-base'
  | 'ai-assistant'
  | 'review-workbench'
  | 'reports-audit'
  | 'administration';

export interface SubmenuDefinition {
  id: string;
  parentId: ModuleId;
  label: string;
  route: string;
  supportedActions: PermissionAction[];
}

export interface ModuleDefinition {
  id: ModuleId;
  label: string;
  journeyStage?: string;
  iconName: string;
  route: string;
  submenus: SubmenuDefinition[];
}

export interface DepartmentMember {
  id: string;
  employeeId?: string;
  name: string;
  role: string;
  designation: string;
  reportingManager?: string;
  status?: 'active' | 'inactive';
  activeTenders: number;
  pendingReviews: number;
}

export interface Department {
  id: string;
  code: string;
  name: string;
  headName: string;
  headId: string;
  active: boolean;
  lastActivity: string;
  overdueTasks: number;
  monthlyTrend: number[];
  members: DepartmentMember[];
}

export type DocumentFormat = 'PDF' | 'DOCX' | 'XLSX';

export interface DocumentVersion {
  version: string;
  uploadedAt: string;
  uploadedBy: string;
  notes: string;
  size: string;
  processingStatus?: string;
  storageMode?: string;
  extractionMode?: string;
  pageCount?: number;
  errorMessage?: string | null;
}

export interface TenderDocument {
  id: string;
  name: string;
  format: DocumentFormat;
  size: string;
  uploadedAt: string;
  uploadedBy: string;
  pages: number;
  currentVersion: string;
  versions: DocumentVersion[];
  processingStatus?: string;
  storageMode?: string;
  extractionMode?: string;
  blobUri?: string;
  sha256?: string;
  errorMessage?: string | null;
}

export type TenderDocumentStatus = 'Complete' | 'Pending Supplements' | 'Draft Intake' | 'Verified';
export type TenderAnalysisStatus = 'Not Started' | 'Analyzing' | 'Completed' | 'Review In Progress' | 'Approved';

export interface ReviewComment {
  id: string;
  author: string;
  role: string;
  timestamp: string;
  message: string;
}

export interface TenderActivityItem {
  id: string;
  timestamp: string;
  actor: string;
  action: string;
  detail: string;
}

export type TenderProcurementCategory =
  | 'Civil Works'
  | 'IT Services'
  | 'Special Procurement'
  | 'Electrical & Metering'
  | 'Mechanical'
  | 'General';

export type TenderProcurementType = 'Works' | 'Services' | 'Goods' | 'Consultancy';
export type TenderProcurementMethod =
  | 'Open e-Tender'
  | 'Limited Tender'
  | 'Single Source / Proprietary'
  | 'Rate Contract';

export interface TenderClassification {
  procurementCategory: TenderProcurementCategory | string;
  procurementType: TenderProcurementType | string;
  procurementMethod: TenderProcurementMethod | string;
  estimatedValueCr: number;
  publicationDate: string;
  closingDate: string;
  locationJurisdiction: string;
  specialConditionsText: string;
  classificationConfirmed: boolean;
}

export type PolicyApplicabilityStatus =
  | 'Applicable'
  | 'Not Applicable'
  | 'Requires Confirmation'
  | 'Overridden / Superseded';

export interface TenderPolicyMapping {
  id: string;
  tenderId: string;
  policyId: string;
  policyName: string;
  policyCategory: PolicyCategory | string;
  policyReference: string;
  policyVersion: string;
  applicabilityStatus: PolicyApplicabilityStatus;
  systemSuggestedStatus: PolicyApplicabilityStatus;
  reason: string;
  matchedConditions: string[];
  failedConditions: string[];
  overrideReference?: string;
  lastReviewedBy?: string;
  lastReviewedAt?: string;
  reviewerComments?: string;
}

export type TenderConditionCategory =
  | 'Annual Turnover'
  | 'Project Experience'
  | 'Technical Qualification'
  | 'Certifications'
  | 'EMD / Bid Security'
  | 'Delivery Timeline'
  | 'Technical Specifications'
  | 'Eligibility'
  | 'Declarations';

export type ConditionVerificationStatus =
  | 'Extracted (Pending Verify)'
  | 'Verified'
  | 'Clarification Required'
  | 'Exception Flagged';

export interface TenderSpecificCondition {
  id: string;
  tenderId: string;
  requirementDescription: string;
  clauseReference: string;
  pageNumber: number;
  category: TenderConditionCategory | string;
  extractedValue: string;
  evidence: string;
  sourceDocName: string;
  verificationStatus: ConditionVerificationStatus;
  reviewerComments?: string;
}

export type PolicyConflictStatus =
  | 'Requires Review'
  | 'Assigned'
  | 'Resolved - Policy Enforced'
  | 'Resolved - Authorized Exception'
  | 'Escalated';

export interface PolicyConflict {
  id: string;
  tenderId: string;
  conflictType: string;
  policyId?: string | null;
  policyName: string;
  policyReference: string;
  policySourceRef: string;
  tenderClauseRef: string;
  tenderSourceRef: string;
  description: string;
  severity: 'Critical' | 'Major';
  status: PolicyConflictStatus;
  assignedReviewer?: string;
  resolutionJustification?: string;
  resolvedBy?: string;
  resolvedAt?: string;
}

export interface PolicyDecisionAudit {
  id: string;
  tenderId: string;
  policyId: string;
  policyName: string;
  userName: string;
  userRole: string;
  timestamp: string;
  action: string;
  previousStatus: string;
  newStatus: string;
  reason: string;
}

export interface Tender {
  id: string;
  referenceNo: string;
  title: string;
  departmentId: string;
  category: string;
  procurementCategory?: string;
  procurementType?: string;
  procurementMethod?: string;
  estimatedValueCr: number;
  publicationDate?: string;
  submissionDeadline: string;
  locationJurisdiction?: string;
  specialConditionsText?: string;
  classificationConfirmed?: boolean;
  analysisNeedsRevalidation?: boolean;
  documentStatus: TenderDocumentStatus;
  analysisStatus: TenderAnalysisStatus;
  assignedOfficer: string;
  lastUpdated: string;
  documents: TenderDocument[];
  ruleReferences: string[];
  comments: ReviewComment[];
  activityHistory: TenderActivityItem[];
  overdueReview: boolean;
  policyMappings?: TenderPolicyMapping[];
  tenderConditions?: TenderSpecificCondition[];
  policyConflicts?: PolicyConflict[];
  policyDecisionAudits?: PolicyDecisionAudit[];
}

export type ComplianceCategory =
  | 'Document Completeness'
  | 'Formatting & Structure'
  | 'Missing Sections'
  | 'Clause Consistency'
  | 'Contradictory Dates & Amounts'
  | 'Ambiguous Specifications'
  | 'Eligibility Criteria'
  | 'Technical Specifications'
  | 'Evaluation Methodology'
  | 'Procurement Rule Compliance'
  | 'Restrictive / Brand-Specific Specs';

export type FindingSeverity = 'Critical' | 'Major' | 'Minor' | 'Suggestion';
export type FindingStatus = 'Pass' | 'Review' | 'Issue';
export type ReviewerStatus =
  | 'Pending Review'
  | 'Accepted'
  | 'Rejected'
  | 'Further Review'
  | 'Clarification Requested'
  | 'Closed';

export interface FindingComment {
  id: string;
  author: string;
  role: string;
  timestamp: string;
  text: string;
}

export interface ComplianceFinding {
  id: string;
  tenderId: string;
  runId?: string | null;
  documentId?: string;
  category: ComplianceCategory;
  severity: FindingSeverity;
  status: FindingStatus;
  documentRef: string;
  pageNumber: number;
  clauseNumber: string;
  description: string;
  explanation?: string;
  supportingEvidence: string;
  applicableRuleRef?: string;
  applicablePolicyVersion?: string;
  applicableKbId?: string | null;
  suggestedCorrection: string;
  confidenceScore: number;
  reviewerStatus: ReviewerStatus;
  assignedReviewer: string;
  reviewerRemarks?: string;
  isAiGenerated: true;
  analysisSource?: string;
  comments: FindingComment[];
}

export type BidderCriterionStatus =
  | 'Pass'
  | 'Fail'
  | 'Review Required'
  | 'Clarification Required'
  | 'Missing Evidence'
  | 'Exemption Claimed'
  | 'Not Applicable';

export type ReviewerDecision =
  | 'Pending'
  | 'Verified Pass'
  | 'Clarification Sent'
  | 'Flagged for Committee'
  | 'Accepted Exemption';

export interface BidderCriterionEvaluation {
  id: string;
  criterionName: string;
  requirement: string;
  applicablePolicyRef?: string;
  tenderClause: string;
  submittedInfo: string;
  extractedValue?: string;
  evidenceRef: string;
  sourceDocId?: string;
  pageNumber: number | null;
  status: BidderCriterionStatus;
  explanation: string;
  confidenceScore?: number;
  reviewerDecision: ReviewerDecision;
  reviewerComment?: string;
  comments?: ReviewComment[];
}

export interface BidderDocumentItem {
  id: string;
  name: string;
  envelopeType: 'Envelope-I' | 'Envelope-II';
  format: string;
  size: string;
  uploadedAt: string;
  uploadedBy: string;
  pages: number;
  processingStatus?: string;
  storageMode?: string;
  extractionMode?: string;
  errorMessage?: string | null;
}

export interface TenderRequirementItem {
  criterionName: string;
  tenderClause: string;
  applicablePolicyRef?: string;
  requirement: string;
  expectedEvidence: string;
  mandatory: boolean;
  thresholdCr?: number;
}

export interface BidderSubmission {
  id: string;
  tenderId: string;
  bidderName: string;
  vendorCode: string;
  submittedAt: string;
  fileName: string;
  overallCompliancePct: number;
  evaluationStatus: 'Completed (Simulated AI)' | 'Under Human Review' | 'Clarification Awaited' | 'Approved';
  analysisMode?: string;
  isAzureAiUsed?: boolean;
  missingDocuments: string[];
  technicalDeviations: string[];
  humanCommitteeNotes?: string;
  hasEnvelopeIIUploaded?: boolean;
  documents?: BidderDocumentItem[];
  envelopeIIFileCount?: number;
  criteria: BidderCriterionEvaluation[];
}

export type PolicyCategory =
  | 'Global Procurement Policies'
  | 'Category-Specific Policies'
  | 'Department-Specific Policies'
  | 'Statutory and Regulatory Rules'
  | 'Internal GEL Policies'
  | 'Procurement Templates and Checklists';

export type KnowledgeDocType =
  | PolicyCategory
  | 'Procurement Rule'
  | 'Government Circular'
  | 'Internal Policy'
  | 'Standard Tender Template'
  | 'Approved Checklist'
  | 'Amendment / Notification';

export type KnowledgeApprovalStatus =
  | 'Draft'
  | 'Submitted for Review'
  | 'Approved'
  | 'Active'
  | 'Superseded'
  | 'Expired'
  | 'Archived'
  | 'Uploaded'
  | 'Processing'
  | 'Under Review'
  | 'Rejected'
  | 'Clarification Requested'
  | 'Retired';

export interface PolicyApplicabilityRule {
  id: string;
  field: 'procurementCategory' | 'procurementMethod' | 'department' | 'estimatedValueCr' | 'jurisdiction' | 'entity' | 'specialCondition';
  operator: 'equals' | 'in' | 'gte' | 'lte' | 'contains' | 'not_equals';
  value: string;
  label: string;
}

export type ApplicabilityState =
  | 'Applicable'
  | 'Not Applicable'
  | 'Applicability Requires Review';

export interface KnowledgeVersionEntry {
  version: string;
  date: string;
  uploadedBy: string;
  notes: string;
  approvalStatus: KnowledgeApprovalStatus;
  effectiveDate: string;
  sampleContent?: string;
  processingStatus?: string;
  extractionMode?: string;
  errorMessage?: string | null;
}

export interface KnowledgeApprovalEntry {
  id: string;
  submittedBy: string;
  reviewer: string;
  submissionDate: string;
  reviewDate: string;
  decision: string;
  comments: string;
  status: KnowledgeApprovalStatus;
}

export interface KnowledgeApplicability {
  applicableEntity: string;
  procurementMethod: string;
  minValueCr?: number | null;
  maxValueCr?: number | null;
  locationJurisdiction?: string;
  applicableConditions: string;
  applicabilityRules?: PolicyApplicabilityRule[];
  exemptionsOrExclusions: string;
  relatedRules: string[];
  supersededRules: string[];
  supersedesPolicyRef?: string;
  supersededByRef?: string;
  applicabilityStatus: ApplicabilityState;
}

export interface KnowledgeSamplePage {
  pageNumber: number;
  heading: string;
  content: string;
}

export interface KnowledgeDocument {
  id: string;
  name: string;
  docType: KnowledgeDocType;
  policyCategory?: PolicyCategory | string;
  issuingAuthority: string;
  jurisdiction: string;
  department: string;
  ruleReference: string;
  effectiveDate: string;
  expiryDate: string;
  version: string;
  approvalStatus: KnowledgeApprovalStatus;
  owner: string;
  uploadedBy: string;
  lastUpdated: string;
  fileName: string;
  fileFormat: DocumentFormat;
  procurementCategories: string[];
  keywords: string[];
  summary: string;
  applicability: KnowledgeApplicability;
  minValueCr?: number | null;
  maxValueCr?: number | null;
  supersedesPolicyRef?: string;
  supersededByRef?: string;
  samplePages: KnowledgeSamplePage[];
  versions: KnowledgeVersionEntry[];
  approvalHistory: KnowledgeApprovalEntry[];
  activityHistory: TenderActivityItem[];
  processingStatus?: string;
  storageMode?: string;
  extractionMode?: string;
  blobUri?: string;
  errorMessage?: string | null;
}

export interface IntegrationStatus {
  backend_version: string;
  database_mode: 'postgresql' | 'sqlite_local_dev_fallback';
  database_configured: boolean;
  blob_storage_mode: 'azure_blob' | 'mock_local_fallback';
  azure_blob_configured: boolean;
  extraction_mode: 'azure_document_intelligence' | 'mock_fallback_parser';
  azure_doc_intel_configured: boolean;
  auth_mode: string;
  neon_pgvector_configured?: boolean;
  azure_openai_configured?: boolean;
  rag_integration_ready?: boolean;
  missing_rag_credentials?: string[];
  setup_notes: string[];
}

export interface ExtractedPageItem {
  pageNumber: number;
  heading: string;
  content: string;
  isScannedFallback?: boolean;
}

export interface ExtractedTableItem {
  tableIndex: number;
  pageNumber?: number | null;
  title: string;
  headers: string[];
  rows: string[][];
}

export interface DocumentExtractionResult {
  ownerType: string;
  ownerDocId: string;
  version: string;
  fileName: string;
  fileFormat: string;
  status: string;
  storageMode: string;
  extractionMode: string;
  isMockExtraction: boolean;
  ocrRequiredDetected: boolean;
  pageCount: number;
  tableCount: number;
  summaryText: string;
  pages: ExtractedPageItem[];
  tables: ExtractedTableItem[];
  errorMessage?: string | null;
  blobUri?: string;
}

export interface ChatCitation {
  docName: string;
  section: string;
  page?: number;
}

export interface DocumentPreviewFocus {
  targetType: 'kb_doc' | 'tender_doc';
  docId: string;
  tenderId?: string | null;
  docName?: string;
  pageNumber: number;
  highlightText?: string;
  sectionHeading?: string;
}

export interface RetrievedSourceItem {
  chunkId: string;
  ownerType: string;
  ownerDocId: string;
  documentName: string;
  version: string;
  pageNumber: number;
  sectionHeading: string;
  ruleReference: string;
  departmentName: string;
  approvalStatus: string;
  applicabilityStatus: string;
  similarityScore: number;
  excerpt: string;
  wasSanitized?: boolean;
  tenderId?: string | null;
  tenderRef?: string;
  tenderTitle?: string;
  bidderName?: string;
  sourceCategory?: string;
}

export interface ReferencedTenderItem {
  tenderId: string;
  tenderRef: string;
  tenderTitle: string;
  departmentName?: string;
}

export interface GuardrailReport {
  promptInjectionDetected: boolean;
  maliciousDocInstructionsNeutralized: boolean;
  accessValidated: boolean;
  approvedSourcesOnlyEnforced: boolean;
  versionAndApplicabilityChecked: boolean;
  citationsValidated: boolean;
  insufficientEvidence: boolean;
  sensitiveInfoRedacted: boolean;
  confidenceScore: number;
  flags: string[];
}

export interface LatencyMetrics {
  retrievalMs: number;
  generationMs: number;
  totalMs: number;
}

export interface RagChatResponse {
  status: 'ok' | 'blocked_guardrail' | 'insufficient_evidence' | 'unconfigured';
  answer: string;
  sessionId?: string | null;
  citations: ChatCitation[];
  retrievedSources: RetrievedSourceItem[];
  referencedTenders?: ReferencedTenderItem[];
  guardrails: GuardrailReport;
  latency: LatencyMetrics;
  missingCredentials: string[];
}

export interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  timestamp: string;
  text: string;
  citations?: ChatCitation[];
  retrievedSources?: RetrievedSourceItem[];
  referencedTenders?: ReferencedTenderItem[];
  confidenceScore?: number | null;
  guardrailFlags?: string[];
  latency?: LatencyMetrics | null;
  isBlocked?: boolean;
  isSimulated?: boolean;
}

export interface AuditLogEntry {
  id: string;
  user: string;
  roleLabel: string;
  action: string;
  tenderRef: string;
  departmentId: string;
  departmentName: string;
  timestamp: string;
  previousStatus: string;
  newStatus: string;
  category?: 'workflow' | 'security' | 'admin';
}

export interface NotificationItem {
  id: string;
  title: string;
  detail: string;
  timestamp: string;
  severity: 'info' | 'warning' | 'critical' | 'success';
  read: boolean;
  targetRoute?: string;
  targetTenderId?: string;
}

export interface TaskAssignment {
  id: string;
  taskRef?: string;
  tenderId: string;
  departmentId: string;
  title: string;
  assignee: string;
  assignedDate?: string;
  dueDate: string;
  status: 'Pending' | 'In Progress' | 'Escalated' | 'Completed';
  priority: 'Normal' | 'High' | 'Urgent';
  isOverdue?: boolean;
  remarks?: { id: string; author: string; timestamp: string; text: string }[];
  history?: TenderActivityItem[];
}

export interface BackendDepartmentProgress {
  departmentId: string;
  code: string;
  name: string;
  headName: string;
  active: boolean;
  totalTenders: number;
  completedAnalyses: number;
  analysisInProgress: number;
  analysisProgressPct: number;
  totalBidders: number;
  approvedBidders: number;
  bidderEvaluationPct: number;
  pendingReviews: number;
  criticalFindings: number;
  overdueTasks: number;
  openTasks: number;
  completedTasks: number;
  overallCompletionPct: number;
  lastActivity: string;
}

export interface BackendDashboardSummary {
  calculationBasis: string;
  asOfDate: string;
  kpis: {
    totalDepartments: number;
    activeDepartments: number;
    totalTenders: number;
    activeTenders: number;
    analysisCompleted: number;
    analysisInProgress: number;
    analysisCompletionPct: number;
    bidderEvaluationsCompleted: number;
    totalBidders: number;
    bidderEvaluationCompletionPct: number;
    pendingBidderEvaluations: number;
    pendingReviews: number;
    criticalFindings: number;
    overdueTasks: number;
    openTasks: number;
  };
  departmentProgress: BackendDepartmentProgress[];
  officerWorkload: {
    officer: string;
    departmentName: string;
    tenders: number;
    openTasks: number;
    pendingReviews: number;
  }[];
  tasks: TaskAssignment[];
}

export interface BackendReportResult {
  reportType: string;
  reportTitle: string;
  calculationBasis: string;
  generatedAt: string;
  headers: string[];
  rows: string[][];
  rowCount: number;
}

export interface AnalysisDimensionCheck {
  category: ComplianceCategory | string;
  status: FindingStatus;
  totalFindings: number;
  criticalCount: number;
  majorCount: number;
  minorCount: number;
  suggestionCount: number;
}

export interface AnalysisRunRecord {
  id: string;
  tenderId: string;
  version: string;
  initiatedBy: string;
  startedAt: string;
  completedAt: string;
  status: 'Completed' | 'In Progress' | 'Superseded';
  analysisMode?: string;
  isAzureAiUsed?: boolean;
  scopeType?: 'full_tender' | 'selected_sections';
  selectedSections?: string[];
  findingsCount: number;
  criticalCount: number;
  passCount?: number;
  reviewCount?: number;
  issueCount?: number;
  summary: string;
  dimensionSummary?: AnalysisDimensionCheck[];
  findingsSnapshot?: ComplianceFinding[];
  isLatest: boolean;
}

export interface RunAnalysisResult {
  tenderId: string;
  tenderReferenceNo: string;
  analysisStatus: TenderAnalysisStatus;
  analysisMode: string;
  isAzureAiUsed: boolean;
  advisoryDisclaimer: string;
  run: AnalysisRunRecord;
  findings: ComplianceFinding[];
  dimensionSummary: AnalysisDimensionCheck[];
  policyPendingCount?: number;
  pendingPolicyNames?: string[];
  excludedPolicyNames?: string[];
}

export interface PolicyDashboardStats {
  totalPolicies: number;
  activePolicies: number;
  draftPolicies: number;
  pendingApprovalPolicies: number;
  expiredOrSupersededPolicies: number;
  requiringApplicabilityReview: number;
}
