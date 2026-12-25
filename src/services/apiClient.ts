import {
  AnalysisDimensionCheck,
  AnalysisRunRecord,
  AuditLogEntry,
  BackendDashboardSummary,
  BackendReportResult,
  BidderSubmission,
  ChatMessage,
  ComplianceFinding,
  Department,
  DocumentExtractionResult,
  IntegrationStatus,
  KnowledgeApplicability,
  KnowledgeDocument,
  PolicyApplicabilityStatus,
  PolicyConflict,
  PolicyConflictStatus,
  PolicyDashboardStats,
  PolicyDecisionAudit,
  RagChatResponse,
  Role,
  RunAnalysisResult,
  TaskAssignment,
  Tender,
  TenderPolicyMapping,
  TenderRequirementItem,
  TenderSpecificCondition,
  User,
} from '../types';

const API_BASE = '/api/v1';

let rbacResyncHandler: (() => Promise<boolean>) | null = null;

export function registerRbacResyncHandler(handler: () => Promise<boolean>): void {
  rbacResyncHandler = handler;
}

async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  userId?: string,
  hasRetriedUnknownUser = false,
): Promise<T> {
  const headers = new Headers(options.headers);
  if (userId) {
    headers.set('X-User-Id', userId);
  }
  if (!(options.body instanceof FormData) && options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const errJson = await res.json();
      if (errJson?.detail && typeof errJson.detail === 'object') {
        const msg = errJson.detail.message || detail;
        const missing = Array.isArray(errJson.detail.missingCredentials)
          ? ` Missing: ${errJson.detail.missingCredentials.join(', ')}`
          : '';
        detail = `${msg}${missing}`;
      } else {
        detail = errJson?.detail || errJson?.message || detail;
      }
    } catch {
      // ignore non-json error bodies
    }
    if (
      res.status === 401 &&
      !hasRetriedUnknownUser &&
      path !== '/system/sync-rbac' &&
      rbacResyncHandler &&
      /Unknown user/i.test(detail)
    ) {
      const synced = await rbacResyncHandler().catch(() => false);
      if (synced) {
        return apiRequest<T>(path, options, userId, true);
      }
    }
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}

export async function fetchIntegrationStatus(): Promise<IntegrationStatus> {
  return apiRequest<IntegrationStatus>('/system/integrations');
}

export interface LoginAuthResponse {
  ok: boolean;
  user: User;
  users: User[];
  roles: Role[];
  departments: Department[];
}

export async function loginWithCredentialsApi(
  identifier: string,
  password: string,
): Promise<LoginAuthResponse> {
  return apiRequest<LoginAuthResponse>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ identifier, password }),
  });
}

export async function fetchBackendRbacApi(userId: string): Promise<{
  departments: Department[];
  roles: Role[];
  users: User[];
}> {
  return apiRequest('/system/rbac', {}, userId);
}

export async function syncBackendRbac(payload: {
  departments: Department[];
  roles: Role[];
  users: Array<User & { password?: string }>;
  deletedUserIds?: string[];
  deletedRoleIds?: string[];
}): Promise<void> {
  await apiRequest('/system/sync-rbac', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

// --- Tender Management APIs ---

export async function fetchTendersFromApi(
  userId: string,
  filters?: {
    search?: string;
    departmentId?: string;
    docStatus?: string;
    analysisStatus?: string;
    officer?: string;
  },
): Promise<{ items: Tender[]; total: number }> {
  const params = new URLSearchParams();
  if (filters?.search) params.set('search', filters.search);
  if (filters?.departmentId && filters.departmentId !== 'ALL') params.set('department_id', filters.departmentId);
  if (filters?.docStatus && filters.docStatus !== 'ALL') params.set('doc_status', filters.docStatus);
  if (filters?.analysisStatus && filters.analysisStatus !== 'ALL') params.set('analysis_status', filters.analysisStatus);
  if (filters?.officer && filters.officer !== 'ALL') params.set('officer', filters.officer);
  const qs = params.toString();
  return apiRequest<{ items: Tender[]; total: number }>(`/tenders${qs ? `?${qs}` : ''}`, {}, userId);
}

export async function registerTenderApi(
  userId: string,
  payload: {
    referenceNo: string;
    title: string;
    departmentId: string;
    category: string;
    estimatedValueCr: number;
    submissionDeadline: string;
    assignedOfficer: string;
  },
): Promise<Tender> {
  return apiRequest<Tender>(
    '/tenders',
    { method: 'POST', body: JSON.stringify(payload) },
    userId,
  );
}

export async function updateTenderMetadataApi(
  userId: string,
  tenderId: string,
  updates: Partial<Tender>,
): Promise<Tender> {
  return apiRequest<Tender>(
    `/tenders/${encodeURIComponent(tenderId)}`,
    { method: 'PATCH', body: JSON.stringify(updates) },
    userId,
  );
}

export async function deleteTenderApi(userId: string, tenderId: string): Promise<void> {
  await apiRequest(`/tenders/${encodeURIComponent(tenderId)}`, { method: 'DELETE' }, userId);
}

export async function uploadTenderDocumentApi(
  userId: string,
  tenderId: string,
  file: File,
  notes: string,
  docId?: string,
): Promise<{ documentId: string; version: string; processingStatus: string; storageMode: string; tender: Tender }> {
  const form = new FormData();
  form.append('file', file);
  form.append('notes', notes);
  if (docId) {
    form.append('doc_id', docId);
  }
  const path = docId
    ? `/tenders/${encodeURIComponent(tenderId)}/documents/${encodeURIComponent(docId)}/versions`
    : `/tenders/${encodeURIComponent(tenderId)}/documents`;

  return apiRequest(path, { method: 'POST', body: form }, userId);
}

export async function deleteTenderDocApi(userId: string, tenderId: string, docId: string): Promise<void> {
  await apiRequest(
    `/tenders/${encodeURIComponent(tenderId)}/documents/${encodeURIComponent(docId)}`,
    { method: 'DELETE' },
    userId,
  );
}

export async function fetchTenderDocExtractionApi(
  userId: string,
  tenderId: string,
  docId: string,
  version?: string,
): Promise<DocumentExtractionResult> {
  const qs = version ? `?version=${encodeURIComponent(version)}` : '';
  return apiRequest<DocumentExtractionResult>(
    `/tenders/${encodeURIComponent(tenderId)}/documents/${encodeURIComponent(docId)}/extraction${qs}`,
    {},
    userId,
  );
}

// --- Knowledge Base APIs ---

export async function fetchKnowledgeDocsFromApi(userId: string): Promise<{ items: KnowledgeDocument[]; total: number }> {
  return apiRequest<{ items: KnowledgeDocument[]; total: number }>('/knowledge', {}, userId);
}

export async function uploadKnowledgeDocApi(userId: string, formData: FormData): Promise<KnowledgeDocument> {
  return apiRequest<KnowledgeDocument>('/knowledge/upload', { method: 'POST', body: formData }, userId);
}

export async function uploadKnowledgeVersionApi(
  userId: string,
  kbId: string,
  formData: FormData,
): Promise<KnowledgeDocument> {
  return apiRequest<KnowledgeDocument>(
    `/knowledge/${encodeURIComponent(kbId)}/versions`,
    { method: 'POST', body: formData },
    userId,
  );
}

export async function updateKnowledgeMetadataApi(
  userId: string,
  kbId: string,
  updates: Partial<KnowledgeDocument>,
): Promise<KnowledgeDocument> {
  return apiRequest<KnowledgeDocument>(
    `/knowledge/${encodeURIComponent(kbId)}/metadata`,
    { method: 'PATCH', body: JSON.stringify(updates) },
    userId,
  );
}

export async function updateKnowledgeApplicabilityApi(
  userId: string,
  kbId: string,
  payload: Partial<KnowledgeApplicability> & {
    department?: string;
    jurisdiction?: string;
    issuingAuthority?: string;
    effectiveDate?: string;
    procurementCategories?: string[];
  },
): Promise<KnowledgeDocument> {
  return apiRequest<KnowledgeDocument>(
    `/knowledge/${encodeURIComponent(kbId)}/applicability`,
    { method: 'PATCH', body: JSON.stringify(payload) },
    userId,
  );
}

export async function submitKnowledgeApi(userId: string, kbId: string): Promise<KnowledgeDocument> {
  return apiRequest<KnowledgeDocument>(`/knowledge/${encodeURIComponent(kbId)}/submit`, { method: 'POST' }, userId);
}

export async function reviewKnowledgeApi(
  userId: string,
  kbId: string,
  decision: 'Approved' | 'Active' | 'Rejected' | 'Clarification Requested' | 'Superseded' | 'Expired' | 'Archived' | 'Retired',
  comments: string,
): Promise<KnowledgeDocument> {
  return apiRequest<KnowledgeDocument>(
    `/knowledge/${encodeURIComponent(kbId)}/review`,
    { method: 'POST', body: JSON.stringify({ decision, comments }) },
    userId,
  );
}

export async function fetchKnowledgeExtractionApi(
  userId: string,
  kbId: string,
  version?: string,
): Promise<DocumentExtractionResult> {
  const qs = version ? `?version=${encodeURIComponent(version)}` : '';
  return apiRequest<DocumentExtractionResult>(
    `/knowledge/${encodeURIComponent(kbId)}/extraction${qs}`,
    {},
    userId,
  );
}

export async function fetchBackendDocumentBinary(
  userId: string,
  path: string,
): Promise<{ buffer: ArrayBuffer; contentType: string; isManifestFallback: boolean; fileName: string }> {
  const headers = new Headers();
  headers.set('X-User-Id', userId);
  const res = await fetch(`${API_BASE}${path}`, { headers });
  if (!res.ok) {
    throw new Error(`Unable to load original document (${res.status})`);
  }
  const contentType = res.headers.get('content-type') ?? '';
  const disp = res.headers.get('content-disposition') ?? '';
  const fnMatch = disp.match(/filename="?([^"]+)"?/i);
  const fileName = fnMatch?.[1] ?? '';
  const buffer = await res.arrayBuffer();
  const isManifestFallback =
    contentType.toLowerCase().startsWith('text/plain') || fileName.toLowerCase().endsWith('.manifest.txt');
  return { buffer, contentType, isManifestFallback, fileName };
}

export async function downloadBackendDocument(userId: string, path: string, fallbackName: string): Promise<void> {
  const headers = new Headers();
  headers.set('X-User-Id', userId);
  const res = await fetch(`${API_BASE}${path}`, { headers });
  if (!res.ok) {
    throw new Error(`Download failed (${res.status})`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fallbackName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

// --- Phase 3 RAG, pgvector & Urja Samvaad APIs ---

export interface BackendChatSession {
  id: string;
  tenderRef: string;
  documentName?: string;
  userName?: string;
  title: string;
  timestamp: string;
  createdAt?: string;
  lastActivity?: string;
  status?: string;
  messages: ChatMessage[];
}

export async function ragChatApi(
  userId: string,
  payload: {
    query: string;
    tenderId?: string;
    documentContext?: string;
    versionFilter?: string;
    topK?: number;
    sessionId?: string;
  },
): Promise<RagChatResponse> {
  return apiRequest<RagChatResponse>(
    '/rag/chat',
    { method: 'POST', body: JSON.stringify(payload) },
    userId,
  );
}

export async function fetchRagSessionsApi(userId: string): Promise<{ items: BackendChatSession[] }> {
  return apiRequest<{ items: BackendChatSession[] }>('/rag/sessions', {}, userId);
}

export async function deleteRagSessionApi(userId: string, sessionId: string): Promise<void> {
  await apiRequest(`/rag/sessions/${encodeURIComponent(sessionId)}`, { method: 'DELETE' }, userId);
}

export async function fetchChunkSummaryApi(
  userId: string,
): Promise<{ totalChunks: number; currentVersionChunks: number }> {
  return apiRequest('/rag/chunks/summary', {}, userId);
}

// --- Phase 4 Tender Compliance Analysis APIs ---

export async function fetchScopedFindingsApi(
  userId: string,
  tenderId?: string,
): Promise<{ items: ComplianceFinding[]; total: number }> {
  const qs = tenderId ? `?tender_id=${encodeURIComponent(tenderId)}` : '';
  return apiRequest<{ items: ComplianceFinding[]; total: number }>(`/analysis/findings${qs}`, {}, userId);
}

export async function fetchTenderAnalysisWorkspaceApi(
  userId: string,
  tenderId: string,
): Promise<{
  tenderId: string;
  tenderReferenceNo: string;
  analysisStatus: string;
  azureAiConfigured: boolean;
  analysisMode: string;
  advisoryDisclaimer: string;
  dimensionSummary: AnalysisDimensionCheck[];
  findings: ComplianceFinding[];
  runs: AnalysisRunRecord[];
}> {
  return apiRequest(`/analysis/tenders/${encodeURIComponent(tenderId)}`, {}, userId);
}

export async function runTenderAnalysisApi(
  userId: string,
  tenderId: string,
  payload?: {
    selectedDocIds?: string[];
    selectedCategories?: string[];
    reanalyzeNote?: string;
  },
): Promise<RunAnalysisResult> {
  return apiRequest<RunAnalysisResult>(
    `/analysis/tenders/${encodeURIComponent(tenderId)}/run`,
    { method: 'POST', body: JSON.stringify(payload ?? {}) },
    userId,
  );
}

export async function updateFindingReviewApi(
  userId: string,
  findingId: string,
  updates: {
    reviewerStatus?: string;
    reviewerRemarks?: string;
    assignedReviewer?: string;
    description?: string;
    suggestedCorrection?: string;
  },
): Promise<{ finding: ComplianceFinding; tenderAnalysisStatus: string }> {
  return apiRequest(
    `/analysis/findings/${encodeURIComponent(findingId)}/review`,
    { method: 'PATCH', body: JSON.stringify(updates) },
    userId,
  );
}

export async function addFindingCommentApi(
  userId: string,
  findingId: string,
  text: string,
): Promise<{ finding: ComplianceFinding }> {
  return apiRequest(
    `/analysis/findings/${encodeURIComponent(findingId)}/comments`,
    { method: 'POST', body: JSON.stringify({ text }) },
    userId,
  );
}

export async function fetchAnalysisHistoryApi(
  userId: string,
  tenderId?: string,
): Promise<{ items: AnalysisRunRecord[] }> {
  const qs = tenderId ? `?tender_id=${encodeURIComponent(tenderId)}` : '';
  return apiRequest<{ items: AnalysisRunRecord[] }>(`/analysis/history${qs}`, {}, userId);
}

export async function fetchAnalysisRunSnapshotApi(
  userId: string,
  runId: string,
): Promise<AnalysisRunRecord & { findingsSnapshot: ComplianceFinding[] }> {
  return apiRequest(`/analysis/history/${encodeURIComponent(runId)}`, {}, userId);
}

// --- Phase 5 Bidder Compliance Evaluation APIs ---

export async function fetchTenderRequirementMatrixApi(
  userId: string,
  tenderId: string,
): Promise<{ tenderId: string; tenderReferenceNo: string; criteriaCount: number; items: TenderRequirementItem[] }> {
  return apiRequest(`/bidders/requirement-matrix/${encodeURIComponent(tenderId)}`, {}, userId);
}

export async function fetchScopedBiddersApi(
  userId: string,
  tenderId?: string,
): Promise<{ items: BidderSubmission[]; total: number }> {
  const qs = tenderId ? `?tender_id=${encodeURIComponent(tenderId)}` : '';
  return apiRequest<{ items: BidderSubmission[]; total: number }>(`/bidders${qs}`, {}, userId);
}

export async function uploadBidderSubmissionApi(
  userId: string,
  formData: FormData,
): Promise<{ bidder: BidderSubmission; advisoryNotice: string }> {
  return apiRequest('/bidders/upload', { method: 'POST', body: formData }, userId);
}

export async function reevaluateBidderApi(
  userId: string,
  bidderId: string,
): Promise<{ bidder: BidderSubmission }> {
  return apiRequest(`/bidders/${encodeURIComponent(bidderId)}/evaluate`, { method: 'POST' }, userId);
}

export async function updateBidderCriterionApi(
  userId: string,
  bidderId: string,
  criterionId: string,
  payload: {
    reviewerDecision?: string;
    status?: string;
    reviewerComment?: string;
  },
): Promise<{ bidder: BidderSubmission }> {
  return apiRequest(
    `/bidders/${encodeURIComponent(bidderId)}/criteria/${encodeURIComponent(criterionId)}`,
    { method: 'PATCH', body: JSON.stringify(payload) },
    userId,
  );
}

export async function commitBidderHumanDecisionApi(
  userId: string,
  bidderId: string,
  evaluationStatus: 'Under Human Review' | 'Clarification Awaited' | 'Approved',
  committeeNotes: string,
): Promise<{ bidder: BidderSubmission }> {
  return apiRequest(
    `/bidders/${encodeURIComponent(bidderId)}/human-decision`,
    { method: 'POST', body: JSON.stringify({ evaluationStatus, committeeNotes }) },
    userId,
  );
}

export async function fetchBidderDocExtractionApi(
  userId: string,
  bidderId: string,
  docId: string,
): Promise<DocumentExtractionResult> {
  return apiRequest(
    `/bidders/${encodeURIComponent(bidderId)}/documents/${encodeURIComponent(docId)}/extraction`,
    {},
    userId,
  );
}

export async function fetchFinancialEnvelopeApi(
  userId: string,
  tenderId: string,
): Promise<{
  tenderId: string;
  tenderReferenceNo: string;
  envelopeIIUnlocked: boolean;
  unlockReason: string;
  items: {
    bidderId: string;
    bidderName: string;
    vendorCode: string;
    envelopeIStatus: string;
    financialEnvelopeDocs: string[];
    financialBidSummary: {
      envelopeStatus?: string;
      quotedTotalLabel?: string;
      gstRateMentioned?: string;
      pageCount?: number;
      sourceDocuments?: string[];
    };
    financialEligibilityChecks: {
      criterionName: string;
      status: string;
      extractedValue: string;
      submittedInfo: string;
      reviewerDecision: string;
    }[];
  }[];
}> {
  return apiRequest(`/bidders/financial/${encodeURIComponent(tenderId)}`, {}, userId);
}

export async function deleteBidderApi(userId: string, bidderId: string): Promise<void> {
  await apiRequest(`/bidders/${encodeURIComponent(bidderId)}`, { method: 'DELETE' }, userId);
}

// --- Phase 6 Dashboards, Department Workflow & Reports APIs ---

export async function fetchDashboardSummaryApi(
  userId: string,
  departmentId = 'ALL',
): Promise<BackendDashboardSummary> {
  const qs = departmentId && departmentId !== 'ALL' ? `?department_id=${encodeURIComponent(departmentId)}` : '';
  return apiRequest<BackendDashboardSummary>(`/workflow/dashboard${qs}`, {}, userId);
}

export async function fetchWorkflowTasksApi(userId: string): Promise<{ items: TaskAssignment[]; total: number }> {
  return apiRequest('/workflow/tasks', {}, userId);
}

export async function createWorkflowTaskApi(
  userId: string,
  payload: {
    departmentId: string;
    tenderId: string;
    title: string;
    assignee: string;
    dueDate: string;
    priority: TaskAssignment['priority'];
  },
): Promise<{ task: TaskAssignment }> {
  return apiRequest('/workflow/tasks', { method: 'POST', body: JSON.stringify(payload) }, userId);
}

export async function updateWorkflowTaskStatusApi(
  userId: string,
  taskId: string,
  status: TaskAssignment['status'],
): Promise<{ task: TaskAssignment }> {
  return apiRequest(
    `/workflow/tasks/${encodeURIComponent(taskId)}/status`,
    { method: 'PATCH', body: JSON.stringify({ status }) },
    userId,
  );
}

export async function reassignWorkflowTaskApi(
  userId: string,
  taskId: string,
  newAssignee: string,
  reason = '',
): Promise<{ task: TaskAssignment }> {
  return apiRequest(
    `/workflow/tasks/${encodeURIComponent(taskId)}/reassign`,
    { method: 'PATCH', body: JSON.stringify({ newAssignee, reason }) },
    userId,
  );
}

export async function addWorkflowTaskRemarkApi(
  userId: string,
  taskId: string,
  text: string,
): Promise<{ task: TaskAssignment }> {
  return apiRequest(
    `/workflow/tasks/${encodeURIComponent(taskId)}/remarks`,
    { method: 'POST', body: JSON.stringify({ text }) },
    userId,
  );
}

export async function deleteWorkflowTaskApi(userId: string, taskId: string): Promise<void> {
  await apiRequest(`/workflow/tasks/${encodeURIComponent(taskId)}`, { method: 'DELETE' }, userId);
}

export async function escalateDepartmentApi(
  userId: string,
  departmentId: string,
  reason: string,
  tenderId?: string,
): Promise<{ task: TaskAssignment }> {
  return apiRequest(
    `/workflow/departments/${encodeURIComponent(departmentId)}/escalate`,
    { method: 'POST', body: JSON.stringify({ reason, tenderId }) },
    userId,
  );
}

export async function assignTenderToDepartmentApi(
  userId: string,
  tenderId: string,
  departmentId: string,
  assignedOfficer?: string,
  note = '',
): Promise<{ tenderId: string; referenceNo: string; departmentId: string; departmentName: string; assignedOfficer: string }> {
  return apiRequest(
    `/workflow/tenders/${encodeURIComponent(tenderId)}/assign`,
    { method: 'PATCH', body: JSON.stringify({ departmentId, assignedOfficer, note }) },
    userId,
  );
}

export async function fetchWorkflowAuditLogsApi(userId: string): Promise<{ items: AuditLogEntry[]; total: number }> {
  return apiRequest('/workflow/audit-logs', {}, userId);
}

export async function fetchBackendReportApi(
  userId: string,
  reportType: 'compliance' | 'bidder' | 'department' | 'review-history' | 'audit',
  params?: { departmentId?: string; tenderId?: string; statusFilter?: string },
): Promise<BackendReportResult> {
  const qs = new URLSearchParams();
  if (params?.departmentId && params.departmentId !== 'ALL') qs.set('department_id', params.departmentId);
  if (params?.tenderId && params.tenderId !== 'ALL') qs.set('tender_id', params.tenderId);
  if (params?.statusFilter && params.statusFilter !== 'ALL') qs.set('status_filter', params.statusFilter);
  const s = qs.toString();
  return apiRequest<BackendReportResult>(`/reports/${reportType}${s ? `?${s}` : ''}`, {}, userId);
}

export async function downloadBackendReportCsv(
  userId: string,
  reportType: 'compliance' | 'bidder' | 'department' | 'review-history' | 'audit',
  params?: { departmentId?: string; tenderId?: string; statusFilter?: string },
): Promise<void> {
  const qs = new URLSearchParams({ format: 'csv' });
  if (params?.departmentId && params.departmentId !== 'ALL') qs.set('department_id', params.departmentId);
  if (params?.tenderId && params.tenderId !== 'ALL') qs.set('tender_id', params.tenderId);
  if (params?.statusFilter && params.statusFilter !== 'ALL') qs.set('status_filter', params.statusFilter);
  await downloadBackendDocument(userId, `/reports/${reportType}?${qs.toString()}`, `GEL_${reportType}_report.csv`);
}

// --- Policy Applicability Engine & Classification APIs ---

export async function fetchPolicyDashboardApi(userId: string): Promise<PolicyDashboardStats> {
  return apiRequest<PolicyDashboardStats>('/policies/dashboard', {}, userId);
}

export async function fetchTenderPoliciesApi(
  userId: string,
  tenderId: string,
): Promise<{
  tenderId: string;
  mappings: TenderPolicyMapping[];
  tenderConditions: TenderSpecificCondition[];
  conflicts: PolicyConflict[];
  decisionAudits: PolicyDecisionAudit[];
  summary: {
    totalPoliciesEvaluated: number;
    applicable: number;
    notApplicable: number;
    requiresConfirmation: number;
    overriddenSuperseded: number;
    openConflicts: number;
    conditionsCount: number;
    mappingComplete: boolean;
  };
}> {
  return apiRequest(`/tenders/${encodeURIComponent(tenderId)}/policies`, {}, userId);
}

export async function updateTenderClassificationApi(
  userId: string,
  tenderId: string,
  payload: {
    procurementCategory?: string;
    procurementType?: string;
    procurementMethod?: string;
    estimatedValueCr?: number;
    publicationDate?: string;
    submissionDeadline?: string;
    locationJurisdiction?: string;
    specialConditionsText?: string;
    classificationConfirmed?: boolean;
  },
): Promise<{
  ok: boolean;
  analysisNeedsRevalidation: boolean;
  evaluated: number;
  conflictsDetected: number;
}> {
  return apiRequest(
    `/tenders/${encodeURIComponent(tenderId)}/classification`,
    { method: 'PATCH', body: JSON.stringify(payload) },
    userId,
  );
}

export async function extractTenderConditionsApi(
  userId: string,
  tenderId: string,
): Promise<{
  ok: boolean;
  suggestedProcurementCategory: string;
  suggestedProcurementType: string;
  conditionsAdded: number;
}> {
  return apiRequest(
    `/tenders/${encodeURIComponent(tenderId)}/classification/extract`,
    { method: 'POST' },
    userId,
  );
}

export async function evaluateTenderPoliciesApi(
  userId: string,
  tenderId: string,
): Promise<{ ok: boolean; evaluated: number; conflictsDetected: number }> {
  return apiRequest(
    `/tenders/${encodeURIComponent(tenderId)}/policies/evaluate`,
    { method: 'POST' },
    userId,
  );
}

export async function decideTenderPolicyApi(
  userId: string,
  tenderId: string,
  mappingId: string,
  payload: {
    applicabilityStatus: PolicyApplicabilityStatus;
    reason: string;
    overrideReference?: string;
    reviewerComments?: string;
  },
): Promise<{ mapping: TenderPolicyMapping }> {
  return apiRequest(
    `/tenders/${encodeURIComponent(tenderId)}/policies/${encodeURIComponent(mappingId)}`,
    { method: 'PATCH', body: JSON.stringify(payload) },
    userId,
  );
}

export async function addTenderConditionApi(
  userId: string,
  tenderId: string,
  payload: {
    requirementDescription: string;
    clauseReference: string;
    pageNumber: number;
    category: string;
    extractedValue: string;
    evidence: string;
    sourceDocName?: string;
  },
): Promise<{ condition: TenderSpecificCondition }> {
  return apiRequest(
    `/tenders/${encodeURIComponent(tenderId)}/conditions`,
    { method: 'POST', body: JSON.stringify(payload) },
    userId,
  );
}

export async function updateTenderConditionApi(
  userId: string,
  tenderId: string,
  condId: string,
  payload: { verificationStatus?: string; reviewerComments?: string },
): Promise<{ condition: TenderSpecificCondition }> {
  return apiRequest(
    `/tenders/${encodeURIComponent(tenderId)}/conditions/${encodeURIComponent(condId)}`,
    { method: 'PATCH', body: JSON.stringify(payload) },
    userId,
  );
}

export async function resolvePolicyConflictApi(
  userId: string,
  tenderId: string,
  conflictId: string,
  payload: {
    status: PolicyConflictStatus;
    assignedReviewer?: string;
    resolutionJustification: string;
  },
): Promise<{ conflict: PolicyConflict }> {
  return apiRequest(
    `/tenders/${encodeURIComponent(tenderId)}/conflicts/${encodeURIComponent(conflictId)}`,
    { method: 'PATCH', body: JSON.stringify(payload) },
    userId,
  );
}
