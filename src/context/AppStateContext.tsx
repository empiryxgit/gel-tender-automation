import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import {
  INITIAL_ANALYSIS_RUNS,
  INITIAL_AUDIT_LOGS,
  INITIAL_BIDDERS,
  INITIAL_DEPARTMENTS,
  INITIAL_FINDINGS,
  INITIAL_KNOWLEDGE_BASE,
  INITIAL_NOTIFICATIONS,
  INITIAL_ROLES,
  INITIAL_TASKS,
  INITIAL_TENDERS,
  INITIAL_USERS,
} from '../data/mockData';
import {
  DynamicSidebarItem,
  EffectivePermissionMap,
  calculateEffectivePermissions,
  canAccessDepartment,
  canAccessMenu,
  canPerformAction,
  generateDynamicSidebar,
  getAccessibleDepartmentIds,
  getDefaultRouteForUser,
  getUserRoles,
  isRouteAuthorized,
} from '../services/permissionEngine';
import {
  DepartmentMetrics,
  computeDepartmentMetrics,
  generateSimulatedBidderSubmission,
  generateSimulatedFindingsForTender,
} from '../services/simulationEngine';
import {
  addFindingCommentApi,
  addTenderConditionApi,
  addWorkflowTaskRemarkApi,
  assignTenderToDepartmentApi,
  commitBidderHumanDecisionApi,
  createWorkflowTaskApi,
  decideTenderPolicyApi,
  deleteBidderApi,
  deleteTenderApi,
  deleteTenderDocApi,
  deleteWorkflowTaskApi,
  escalateDepartmentApi,
  evaluateTenderPoliciesApi,
  extractTenderConditionsApi,
  fetchAnalysisHistoryApi,
  fetchDashboardSummaryApi,
  fetchIntegrationStatus,
  fetchKnowledgeDocsFromApi,
  fetchPolicyDashboardApi,
  fetchScopedBiddersApi,
  fetchScopedFindingsApi,
  fetchTenderPoliciesApi,
  fetchTendersFromApi,
  fetchWorkflowAuditLogsApi,
  fetchWorkflowTasksApi,
  reassignWorkflowTaskApi,
  reevaluateBidderApi,
  registerTenderApi,
  resolvePolicyConflictApi,
  reviewKnowledgeApi,
  runTenderAnalysisApi,
  submitKnowledgeApi,
  syncBackendRbac,
  fetchBackendRbacApi,
  registerRbacResyncHandler,
  loginWithCredentialsApi,
  updateBidderCriterionApi,
  updateFindingReviewApi,
  updateKnowledgeApplicabilityApi,
  updateKnowledgeMetadataApi,
  updateTenderClassificationApi,
  updateTenderConditionApi,
  updateTenderMetadataApi,
  updateWorkflowTaskStatusApi,
  uploadBidderSubmissionApi,
  uploadKnowledgeDocApi,
  uploadKnowledgeVersionApi,
  uploadTenderDocumentApi,
} from '../services/apiClient';
import { evaluatePoliciesForTenderLocal } from '../services/policyEngine';
import {
  AnalysisRunRecord,
  AuditLogEntry,
  BackendDashboardSummary,
  BidderCriterionStatus,
  BidderSubmission,
  ChatMessage,
  ComplianceFinding,
  Department,
  DocumentFormat,
  DocumentPreviewFocus,
  IntegrationStatus,
  KnowledgeApplicability,
  KnowledgeApprovalStatus,
  KnowledgeDocType,
  KnowledgeDocument,
  MenuPermission,
  NotificationItem,
  PermissionAction,
  PolicyApplicabilityStatus,
  PolicyConflictStatus,
  PolicyDashboardStats,
  ReviewerDecision,
  ReviewerStatus,
  Role,
  TaskAssignment,
  Tender,
  TenderSpecificCondition,
  User,
} from '../types';

const STORAGE_KEY = 'gel_tca_clean_v8';
const SA_MIGRATION_KEY = 'gel_tca_migrated_sa_dept_dash_v1';
const TM_MIGRATION_KEY = 'gel_tca_migrated_tender_single_nav_v1';
const KB_MIGRATION_KEY = 'gel_tca_migrated_kb_library_v1';

export interface TenderListFilters {
  search: string;
  departmentId: string;
  docStatus: string;
  analysisStatus: string;
  officer: string;
  deadline: string;
}

export const DEFAULT_TENDER_LIST_FILTERS: TenderListFilters = {
  search: '',
  departmentId: 'ALL',
  docStatus: 'ALL',
  analysisStatus: 'ALL',
  officer: 'ALL',
  deadline: 'ALL',
};

export interface KbListFilters {
  search: string;
  category: string;
  department: string;
  issuingAuthority: string;
  approvalStatus: string;
  versionStatus: string;
  effectiveDate: string;
  expiryWindow: string;
}

export const DEFAULT_KB_LIST_FILTERS: KbListFilters = {
  search: '',
  category: 'ALL',
  department: 'ALL',
  issuingAuthority: 'ALL',
  approvalStatus: 'ALL',
  versionStatus: 'ALL',
  effectiveDate: 'ALL',
  expiryWindow: 'ALL',
};

export interface FindingsFilterPreset {
  severity: string;
  reviewerStatus: string;
  search: string;
}

export const DEFAULT_FINDINGS_FILTER_PRESET: FindingsFilterPreset = {
  severity: 'ALL',
  reviewerStatus: 'ALL',
  search: '',
};

export interface ChatSessionRecord {
  id: string;
  tenderRef: string;
  documentName?: string;
  userName?: string;
  title: string;
  timestamp: string;
  createdAt?: string;
  lastActivity?: string;
  status?: 'Active' | 'Saved';
  messages: ChatMessage[];
}

interface PersistedState {
  isAuthenticated: boolean;
  loggedInUserId: string;
  previewUserId: string | null;
  activeRoute: string;
  selectedDepartmentId: string;
  selectedTenderId: string;
  users: User[];
  roles: Role[];
  departments: Department[];
  tenders: Tender[];
  findings: ComplianceFinding[];
  bidders: BidderSubmission[];
  knowledgeBase: KnowledgeDocument[];
  tasks: TaskAssignment[];
  analysisRuns: AnalysisRunRecord[];
  notifications: NotificationItem[];
  auditLogs: AuditLogEntry[];
  chatSessions: ChatSessionRecord[];
}

function getInitialPersistedState(): PersistedState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedState>;
      if (parsed.users && parsed.roles && parsed.departments && parsed.tenders) {
        let migratedRoles = parsed.roles;
        if (!localStorage.getItem(SA_MIGRATION_KEY)) {
          migratedRoles = migratedRoles.map((r) =>
            r.id === 'role-super-admin'
              ? { ...r, permissions: r.permissions.filter((p) => p.menuId !== 'department-dashboard') }
              : r,
          );
          localStorage.setItem(SA_MIGRATION_KEY, '1');
        }
        if (!localStorage.getItem(TM_MIGRATION_KEY)) {
          const obsolete = new Set(['tender-details', 'tender-upload', 'tender-versions']);
          migratedRoles = migratedRoles.map((r) => ({
            ...r,
            permissions: r.permissions.filter((p) => !obsolete.has(p.menuId)),
          }));
          localStorage.setItem(TM_MIGRATION_KEY, '1');
        }
        if (!localStorage.getItem(KB_MIGRATION_KEY)) {
          const legacyKb = new Set(['kb-rules', 'kb-policies', 'kb-templates', 'kb-checklists', 'kb-versions']);
          migratedRoles = migratedRoles.map((r) => {
            const combined = new Set<PermissionAction>();
            const kept = r.permissions.filter((p) => {
              if (legacyKb.has(p.menuId) || p.menuId === 'kb-library') {
                p.actions.forEach((a) => combined.add(a));
                return false;
              }
              return true;
            });
            if (combined.size > 0) {
              kept.push({ menuId: 'kb-library', actions: Array.from(combined) });
            }
            return { ...r, permissions: kept };
          });
          localStorage.setItem(KB_MIGRATION_KEY, '1');
        }
        let safeRoute = parsed.activeRoute ?? '/dashboard/management';
        if (['/tenders/details', '/tenders/upload', '/tenders/versions'].includes(safeRoute)) {
          safeRoute = '/tenders/list';
        }
        if (
          [
            '/knowledge-base/rules',
            '/knowledge-base/policies',
            '/knowledge-base/templates',
            '/knowledge-base/checklists',
            '/knowledge-base/versions',
          ].includes(safeRoute)
        ) {
          safeRoute = '/knowledge-base/library';
        }
        const initialKbMap = new Map(INITIAL_KNOWLEDGE_BASE.map((d) => [d.id, d]));
        const migratedKb: KnowledgeDocument[] = (parsed.knowledgeBase ?? INITIAL_KNOWLEDGE_BASE).map((doc) => {
          const base = initialKbMap.get(doc.id);
          if (base && (!doc.applicability || !doc.samplePages || !doc.approvalHistory || !doc.expiryDate)) {
            return {
              ...base,
              ...doc,
              expiryDate: doc.expiryDate ?? base.expiryDate,
              owner: doc.owner ?? base.owner,
              uploadedBy: doc.uploadedBy ?? base.uploadedBy,
              lastUpdated: doc.lastUpdated ?? base.lastUpdated,
              fileName: doc.fileName ?? base.fileName,
              fileFormat: doc.fileFormat ?? base.fileFormat,
              procurementCategories: doc.procurementCategories ?? base.procurementCategories,
              keywords: doc.keywords ?? base.keywords,
              applicability: doc.applicability ?? base.applicability,
              samplePages: doc.samplePages ?? base.samplePages,
              approvalHistory: doc.approvalHistory ?? base.approvalHistory,
              activityHistory: doc.activityHistory ?? base.activityHistory,
              versions:
                doc.versions?.length > 0 && (doc.versions[0] as { uploadedBy?: string }).uploadedBy
                  ? doc.versions
                  : base.versions,
            };
          }
          return doc;
        });
        const migratedUsers: User[] = parsed.users.map((u) => {
          if (u.id === 'usr-super') {
            const nextEmail = u.email === 'r.mehta@gujarat-energy.com' ? 'superadmin@gujarat-energy.com' : u.email;
            const nextName = u.name === 'Rajeshwar Mehta' ? 'Kunal Badhwar' : u.name;
            const nextInitials = u.name === 'Rajeshwar Mehta' ? 'KB' : u.initials;
            if (nextEmail !== u.email || nextName !== u.name || nextInitials !== u.initials) {
              return { ...u, email: nextEmail, name: nextName, initials: nextInitials };
            }
          }
          return u;
        });
        return {
          isAuthenticated: Boolean(parsed.isAuthenticated),
          loggedInUserId: parsed.loggedInUserId ?? INITIAL_USERS[0].id,
          previewUserId: parsed.previewUserId ?? null,
          activeRoute: safeRoute,
          selectedDepartmentId: parsed.selectedDepartmentId ?? 'ALL',
          selectedTenderId: parsed.selectedTenderId ?? INITIAL_TENDERS[0]?.id ?? '',
          users: migratedUsers,
          roles: migratedRoles,
          departments: parsed.departments,
          tenders: parsed.tenders,
          findings: parsed.findings ?? INITIAL_FINDINGS,
          bidders: parsed.bidders ?? INITIAL_BIDDERS,
          knowledgeBase: migratedKb,
          tasks: parsed.tasks ?? INITIAL_TASKS,
          analysisRuns: parsed.analysisRuns ?? INITIAL_ANALYSIS_RUNS,
          notifications: parsed.notifications ?? INITIAL_NOTIFICATIONS,
          auditLogs: parsed.auditLogs ?? INITIAL_AUDIT_LOGS,
          chatSessions: parsed.chatSessions ?? [],
        };
      }
    }
  } catch {
    // Fallback to clean mock state
  }

  return {
    isAuthenticated: false,
    loggedInUserId: INITIAL_USERS[0].id,
    previewUserId: null,
    activeRoute: '/dashboard/management',
    selectedDepartmentId: 'ALL',
    selectedTenderId: INITIAL_TENDERS[0]?.id ?? '',
    users: INITIAL_USERS,
    roles: INITIAL_ROLES,
    departments: INITIAL_DEPARTMENTS,
    tenders: INITIAL_TENDERS,
    findings: INITIAL_FINDINGS,
    bidders: INITIAL_BIDDERS,
    knowledgeBase: INITIAL_KNOWLEDGE_BASE,
    tasks: INITIAL_TASKS,
    analysisRuns: INITIAL_ANALYSIS_RUNS,
    notifications: INITIAL_NOTIFICATIONS,
    auditLogs: INITIAL_AUDIT_LOGS,
    chatSessions: [],
  };
}

interface ToastMessage {
  id: string;
  text: string;
  tone: 'info' | 'success' | 'warning' | 'error';
}

interface AppStateContextValue {
  isAuthenticated: boolean;
  loggedInUser: User;
  effectiveUser: User;
  effectiveUserRoles: Role[];
  isPreviewMode: boolean;
  effectivePermissions: EffectivePermissionMap;
  sidebarItems: DynamicSidebarItem[];
  activeRoute: string;
  isCurrentRouteAllowed: boolean;

  users: User[];
  roles: Role[];
  departments: Department[];
  accessibleDepartments: Department[];
  accessibleDepartmentIds: string[];
  selectedDepartmentId: string;
  selectedTenderId: string;
  tenderListFilters: TenderListFilters;
  setTenderListFilters: React.Dispatch<React.SetStateAction<TenderListFilters>>;
  kbListFilters: KbListFilters;
  setKbListFilters: React.Dispatch<React.SetStateAction<KbListFilters>>;
  findingsFilterPreset: FindingsFilterPreset;
  setFindingsFilterPreset: React.Dispatch<React.SetStateAction<FindingsFilterPreset>>;
  documentPreviewFocus: DocumentPreviewFocus | null;
  setDocumentPreviewFocus: React.Dispatch<React.SetStateAction<DocumentPreviewFocus | null>>;

  // Backend integration status & live Phase 2 Tender/KB synchronization
  backendOnline: boolean;
  integrationStatus: IntegrationStatus | null;
  refreshBackendData: () => Promise<void>;

  // Organization-wide raw collections (for Super Admin / metrics computation) + Dept-scoped views
  allTenders: Tender[];
  scopedTenders: Tender[];
  scopedFindings: ComplianceFinding[];
  scopedBidders: BidderSubmission[];
  scopedTasks: TaskAssignment[];
  scopedAnalysisRuns: AnalysisRunRecord[];
  scopedAuditLogs: AuditLogEntry[];
  allAuditLogs: AuditLogEntry[];
  departmentMetrics: DepartmentMetrics[];
  knowledgeBase: KnowledgeDocument[];
  scopedKnowledgeBase: KnowledgeDocument[];
  activeAuthoritativeKnowledgeDocs: KnowledgeDocument[];
  policyDashboardStats: PolicyDashboardStats;
  notifications: NotificationItem[];
  chatSessions: PersistedState['chatSessions'];
  toasts: ToastMessage[];
  analyzingTenderId: string | null;
  backendDashboard: BackendDashboardSummary | null;

  // Permission Helpers
  canViewMenu: (menuId: string) => boolean;
  canDo: (menuId: string, action: PermissionAction) => boolean;
  canAccessDept: (departmentId: string) => boolean;

  // Session & Navigation
  authenticateUser: (identifier: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  loginAsUser: (userId: string) => { ok: boolean; error?: string };
  logout: () => void;
  switchDemoUser: (userId: string) => void;
  startPreviewAsUser: (userId: string) => void;
  exitPreviewMode: () => void;
  navigateToRoute: (
    route: string,
    opts?: { departmentId?: string; tenderId?: string; docFocus?: DocumentPreviewFocus | null },
  ) => void;
  setSelectedDepartmentId: (deptId: string) => void;
  setSelectedTenderId: (tenderId: string) => void;
  resetDemoData: () => void;

  // Super Admin CRUD
  createUser: (payload: Omit<User, 'id' | 'initials'> & { password?: string }) => boolean;
  updateUser: (userId: string, updates: Partial<User> & { password?: string }) => boolean;
  deleteUser: (userId: string) => boolean;
  createRole: (payload: { name: string; description: string; permissions: MenuPermission[] }) => boolean;
  updateRole: (roleId: string, updates: Partial<Role>) => boolean;
  deleteRole: (roleId: string) => boolean;
  createDepartment: (payload: { code: string; name: string; headName: string }) => boolean;
  updateDepartment: (deptId: string, updates: Partial<Department>) => boolean;

  // Workflow Actions (All Permission-Guarded)
  registerExistingTender: (payload: {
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
    assignedOfficer: string;
  }) => Promise<string | null>;
  updateTenderMetadata: (tenderId: string, updates: Partial<Tender>) => boolean;
  deleteTenderRecord: (tenderId: string) => boolean;
  updateTenderClassification: (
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
  ) => boolean;
  extractTenderConditions: (tenderId: string) => boolean;
  evaluateTenderPolicies: (tenderId: string) => boolean;
  decideTenderPolicy: (
    tenderId: string,
    mappingId: string,
    payload: {
      applicabilityStatus: PolicyApplicabilityStatus;
      reason: string;
      overrideReference?: string;
      reviewerComments?: string;
    },
  ) => boolean;
  addTenderCondition: (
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
  ) => boolean;
  updateTenderCondition: (
    tenderId: string,
    condId: string,
    payload: { verificationStatus?: TenderSpecificCondition['verificationStatus']; reviewerComments?: string },
  ) => boolean;
  resolvePolicyConflict: (
    tenderId: string,
    conflictId: string,
    payload: {
      status: PolicyConflictStatus;
      assignedReviewer?: string;
      resolutionJustification: string;
    },
  ) => boolean;
  uploadTenderDocument: (
    tenderId: string,
    fileName: string,
    format: DocumentFormat,
    sizeLabel: string,
    notes: string,
    fileObj?: File | null,
    docId?: string,
  ) => Promise<boolean>;
  uploadTenderDocumentsBatch: (
    tenderId: string,
    files: File[],
    notes: string,
    onProgress?: (done: number, total: number) => void,
  ) => Promise<{ uploaded: number; failed: number }>;
  deleteTenderDocument: (tenderId: string, docId: string) => boolean;
  runSimulatedAnalysis: (
    tenderId: string,
    options?: { selectedDocIds?: string[]; selectedCategories?: string[]; reanalyzeNote?: string },
  ) => boolean;
  updateFindingReview: (
    findingId: string,
    updates: {
      reviewerStatus?: ReviewerStatus;
      reviewerRemarks?: string;
      assignedReviewer?: string;
      description?: string;
      suggestedCorrection?: string;
    },
    menuContext?: string,
  ) => boolean;
  addFindingComment: (findingId: string, text: string) => boolean;
  addTenderComment: (tenderId: string, message: string) => boolean;
  uploadSimulatedBidder: (
    tenderId: string,
    bidderName: string,
    fileName: string,
    fileObj?: File | null,
    envelopeType?: 'Envelope-I' | 'Envelope-II',
    existingBidderId?: string,
  ) => boolean;
  deleteBidderSubmission: (bidderId: string) => boolean;
  reevaluateBidder: (bidderId: string) => boolean;
  updateBidderCriterionDecision: (
    bidderId: string,
    criterionId: string,
    decision: ReviewerDecision,
    statusOverride?: BidderCriterionStatus,
    reviewerComment?: string,
  ) => boolean;
  commitBidderHumanDecision: (
    bidderId: string,
    evaluationStatus: 'Under Human Review' | 'Clarification Awaited' | 'Approved',
    committeeNotes: string,
  ) => boolean;
  assignTask: (
    departmentId: string,
    tenderId: string,
    title: string,
    assignee: string,
    dueDate: string,
    priority: TaskAssignment['priority'],
  ) => boolean;
  escalateDepartmentIssue: (departmentId: string, reason: string) => boolean;
  updateTaskStatus: (taskId: string, status: TaskAssignment['status']) => boolean;
  reassignTask: (taskId: string, newAssignee: string, reason?: string) => boolean;
  addTaskRemark: (taskId: string, text: string) => boolean;
  deleteTask: (taskId: string) => boolean;
  assignTenderToDepartment: (tenderId: string, departmentId: string, assignedOfficer?: string, note?: string) => boolean;
  addKnowledgeDoc: (doc: {
    name: string;
    docType: KnowledgeDocType;
    policyCategory?: string;
    ruleReference: string;
    issuingAuthority: string;
    jurisdiction: string;
    department: string;
    procurementCategories: string[];
    procurementMethod?: string;
    minValueCr?: number | null;
    maxValueCr?: number | null;
    supersedesPolicyRef?: string;
    applicableConditions?: string;
    exemptionsOrExclusions?: string;
    effectiveDate: string;
    expiryDate: string;
    version: string;
    owner: string;
    summary: string;
    fileName: string;
    fileFormat: DocumentFormat;
    keywords?: string[];
    fileObj?: File | null;
    submitForApproval?: boolean;
    initialStatus?: KnowledgeApprovalStatus;
  }) => string | null;
  submitKnowledgeForApproval: (docId: string, remarks?: string) => boolean;
  reviewKnowledgeDoc: (
    docId: string,
    decision: 'Approved' | 'Active' | 'Rejected' | 'Clarification Requested' | 'Superseded' | 'Expired' | 'Archived',
    comments: string,
  ) => boolean;
  updateKnowledgeApplicability: (
    docId: string,
    updates: Partial<KnowledgeApplicability> & {
      department?: string;
      jurisdiction?: string;
      issuingAuthority?: string;
      effectiveDate?: string;
      expiryDate?: string;
      procurementCategories?: string[];
    },
  ) => boolean;
  updateKnowledgeDoc: (docId: string, updates: Partial<KnowledgeDocument>) => boolean;
  deleteKnowledgeDoc: (docId: string) => boolean;
  updateKnowledgeStatus: (docId: string, status: KnowledgeApprovalStatus) => boolean;
  addKnowledgeVersion: (
    docId: string,
    payload: {
      version: string;
      effectiveDate: string;
      notes: string;
      fileName?: string;
      sampleContent?: string;
      fileObj?: File | null;
    },
  ) => boolean;
  saveChatSession: (tenderRef: string, title: string, messages: ChatMessage[], documentName?: string) => void;
  deleteChatSession: (sessionId: string) => void;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  recordExportAudit: (reportName: string, tenderRef?: string) => void;
  notify: (text: string, tone?: ToastMessage['tone']) => void;
}

const AppStateContext = createContext<AppStateContextValue | null>(null);

function nowLabel() {
  return '2026-12-18 15:15 IST';
}

function makeInitials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

export const AppStateProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initial = useMemo(() => getInitialPersistedState(), []);

  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(initial.isAuthenticated);
  const [loggedInUserId, setLoggedInUserId] = useState<string>(initial.loggedInUserId);
  const [previewUserId, setPreviewUserId] = useState<string | null>(initial.previewUserId);
  const [activeRoute, setActiveRoute] = useState<string>(() => {
    const hash = window.location.hash.replace(/^#/, '');
    return hash || initial.activeRoute;
  });
  const [selectedDepartmentId, setSelectedDepartmentId] = useState<string>(initial.selectedDepartmentId);
  const [selectedTenderId, setSelectedTenderId] = useState<string>(initial.selectedTenderId);
  const [tenderListFilters, setTenderListFilters] = useState<TenderListFilters>(DEFAULT_TENDER_LIST_FILTERS);
  const [kbListFilters, setKbListFilters] = useState<KbListFilters>(DEFAULT_KB_LIST_FILTERS);
  const [findingsFilterPreset, setFindingsFilterPreset] = useState<FindingsFilterPreset>(DEFAULT_FINDINGS_FILTER_PRESET);
  const [documentPreviewFocus, setDocumentPreviewFocus] = useState<DocumentPreviewFocus | null>(null);

  const [users, setUsers] = useState<User[]>(initial.users);
  const [roles, setRoles] = useState<Role[]>(initial.roles);
  const [departments, setDepartments] = useState<Department[]>(initial.departments);
  const [tenders, setTenders] = useState<Tender[]>(initial.tenders);
  const [findings, setFindings] = useState<ComplianceFinding[]>(initial.findings);
  const [bidders, setBidders] = useState<BidderSubmission[]>(initial.bidders);
  const [knowledgeBase, setKnowledgeBase] = useState<KnowledgeDocument[]>(initial.knowledgeBase);
  const [tasks, setTasks] = useState<TaskAssignment[]>(initial.tasks);
  const [analysisRuns, setAnalysisRuns] = useState<AnalysisRunRecord[]>(initial.analysisRuns);
  const [notifications, setNotifications] = useState<NotificationItem[]>(initial.notifications);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>(initial.auditLogs);
  const [chatSessions, setChatSessions] = useState<PersistedState['chatSessions']>(initial.chatSessions);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [analyzingTenderId, setAnalyzingTenderId] = useState<string | null>(null);
  const [backendOnline, setBackendOnline] = useState<boolean>(false);
  const [integrationStatus, setIntegrationStatus] = useState<IntegrationStatus | null>(null);
  const [backendDashboard, setBackendDashboard] = useState<BackendDashboardSummary | null>(null);

  // Persist changes to localStorage
  useEffect(() => {
    const payload: PersistedState = {
      isAuthenticated,
      loggedInUserId,
      previewUserId,
      activeRoute,
      selectedDepartmentId,
      selectedTenderId,
      users,
      roles,
      departments,
      tenders,
      findings,
      bidders,
      knowledgeBase,
      tasks,
      analysisRuns,
      notifications,
      auditLogs,
      chatSessions,
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore quota issues
    }
  }, [
    isAuthenticated,
    loggedInUserId,
    previewUserId,
    activeRoute,
    selectedDepartmentId,
    selectedTenderId,
    users,
    roles,
    departments,
    tenders,
    findings,
    bidders,
    knowledgeBase,
    tasks,
    analysisRuns,
    notifications,
    auditLogs,
    chatSessions,
  ]);

  // Listen to manual hash changes (prevents unauthorized manual route navigation)
  useEffect(() => {
    const onHashChange = () => {
      const hashRoute = window.location.hash.replace(/^#/, '');
      if (hashRoute) {
        setActiveRoute(hashRoute);
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const loggedInUser = useMemo(
    () => users.find((u) => u.id === loggedInUserId) ?? users[0] ?? INITIAL_USERS[0],
    [users, loggedInUserId],
  );

  // If logged-in user is deactivated while signed in, sign out immediately
  useEffect(() => {
    if (isAuthenticated && loggedInUser.status !== 'active') {
      setIsAuthenticated(false);
      setPreviewUserId(null);
    }
  }, [isAuthenticated, loggedInUser.status]);

  const previewUser = useMemo(
    () => (previewUserId ? users.find((u) => u.id === previewUserId) ?? null : null),
    [users, previewUserId],
  );

  const isPreviewMode = Boolean(previewUser && loggedInUser.orgWideAccess);
  const effectiveUser = previewUser && isPreviewMode ? previewUser : loggedInUser;

  const latestRbacRef = React.useRef({ departments, roles, users });
  latestRbacRef.current = { departments, roles, users };

  React.useEffect(() => {
    registerRbacResyncHandler(async () => {
      try {
        await syncBackendRbac(latestRbacRef.current);
        return true;
      } catch {
        return false;
      }
    });
  }, []);

  const refreshBackendData = React.useCallback(async () => {
    try {
      const statusRes = await fetchIntegrationStatus();
      setIntegrationStatus(statusRes);
      setBackendOnline(true);

      if (!isAuthenticated) {
        return;
      }

      const [rbacRes, tRes, kbRes, fRes, hRes, bRes, wTaskRes, wAudRes, dashRes] = await Promise.allSettled([
        fetchBackendRbacApi(effectiveUser.id),
        fetchTendersFromApi(effectiveUser.id),
        fetchKnowledgeDocsFromApi(effectiveUser.id),
        fetchScopedFindingsApi(effectiveUser.id),
        fetchAnalysisHistoryApi(effectiveUser.id),
        fetchScopedBiddersApi(effectiveUser.id),
        fetchWorkflowTasksApi(effectiveUser.id),
        fetchWorkflowAuditLogsApi(effectiveUser.id),
        fetchDashboardSummaryApi(effectiveUser.id),
      ]);
      if (rbacRes.status === 'fulfilled') {
        const dbDepts = rbacRes.value.departments;
        const dbRoles = rbacRes.value.roles;
        const dbUsers = rbacRes.value.users;
        setDepartments((prev) =>
          dbDepts.map((d) => {
            const existing = prev.find((cur) => cur.id === d.id);
            return existing ? { ...existing, ...d, members: existing.members } : d;
          }),
        );
        if (dbRoles.length > 0) setRoles(dbRoles);
        if (dbUsers.length > 0) setUsers(dbUsers);
      }
      if (tRes.status === 'fulfilled') {
        setTenders(tRes.value.items);
      }
      if (kbRes.status === 'fulfilled') {
        setKnowledgeBase(kbRes.value.items);
      }
      if (fRes.status === 'fulfilled') {
        setFindings(fRes.value.items);
      }
      if (hRes.status === 'fulfilled') {
        setAnalysisRuns(hRes.value.items);
      }
      if (bRes.status === 'fulfilled') {
        setBidders(bRes.value.items);
      }
      if (wTaskRes.status === 'fulfilled') {
        setTasks(wTaskRes.value.items);
      }
      if (wAudRes.status === 'fulfilled') {
        setAuditLogs(wAudRes.value.items);
      }
      if (dashRes.status === 'fulfilled') {
        setBackendDashboard(dashRes.value);
      }
    } catch {
      setBackendOnline(false);
    }
  }, [isAuthenticated, effectiveUser.id]);

  useEffect(() => {
    refreshBackendData();
  }, [refreshBackendData]);

  // Poll background extraction worker while any tender or KB doc is Uploaded/Processing
  useEffect(() => {
    if (!backendOnline) return;
    const hasPendingTender = tenders.some((t) =>
      t.documents.some((d) => d.processingStatus === 'Uploaded' || d.processingStatus === 'Processing'),
    );
    const hasPendingKb = knowledgeBase.some(
      (k) => k.processingStatus === 'Uploaded' || k.processingStatus === 'Processing',
    );
    if (!hasPendingTender && !hasPendingKb) return;

    const timer = window.setInterval(() => {
      refreshBackendData();
    }, 1000);
    return () => window.clearInterval(timer);
  }, [backendOnline, tenders, knowledgeBase, refreshBackendData]);

  const effectiveUserRoles = useMemo(() => getUserRoles(effectiveUser, roles), [effectiveUser, roles]);

  const effectivePermissions = useMemo(
    () => calculateEffectivePermissions(effectiveUser, roles),
    [effectiveUser, roles],
  );

  const sidebarItems = useMemo(
    () => generateDynamicSidebar(effectivePermissions),
    [effectivePermissions],
  );

  const accessibleDepartmentIds = useMemo(
    () => getAccessibleDepartmentIds(effectiveUser, departments),
    [effectiveUser, departments],
  );

  const accessibleDepartments = useMemo(
    () => departments.filter((d) => accessibleDepartmentIds.includes(d.id)),
    [departments, accessibleDepartmentIds],
  );

  // Keep selectedDepartmentId valid within accessible departments
  useEffect(() => {
    if (accessibleDepartmentIds.length === 0) return;
    if (selectedDepartmentId === 'ALL') {
      if (!effectiveUser.orgWideAccess && accessibleDepartmentIds.length === 1) {
        setSelectedDepartmentId(accessibleDepartmentIds[0]);
      }
    } else if (!accessibleDepartmentIds.includes(selectedDepartmentId)) {
      setSelectedDepartmentId(effectiveUser.orgWideAccess ? 'ALL' : accessibleDepartmentIds[0]);
    }
  }, [accessibleDepartmentIds, selectedDepartmentId, effectiveUser.orgWideAccess]);

  // Scoped records based on department access
  const scopedTenders = useMemo(() => {
    const allowedSet = new Set(accessibleDepartmentIds);
    return tenders.filter((t) => allowedSet.has(t.departmentId));
  }, [tenders, accessibleDepartmentIds]);

  const scopedTenderIds = useMemo(() => new Set(scopedTenders.map((t) => t.id)), [scopedTenders]);

  const scopedFindings = useMemo(
    () => findings.filter((f) => scopedTenderIds.has(f.tenderId)),
    [findings, scopedTenderIds],
  );

  const scopedBidders = useMemo(
    () => bidders.filter((b) => scopedTenderIds.has(b.tenderId)),
    [bidders, scopedTenderIds],
  );

  const scopedTasks = useMemo(() => {
    const allowedSet = new Set(accessibleDepartmentIds);
    return tasks.filter((t) => allowedSet.has(t.departmentId));
  }, [tasks, accessibleDepartmentIds]);

  const scopedAnalysisRuns = useMemo(
    () => analysisRuns.filter((r) => scopedTenderIds.has(r.tenderId)),
    [analysisRuns, scopedTenderIds],
  );

  const scopedAuditLogs = useMemo(() => {
    if (effectiveUser.orgWideAccess) return auditLogs;
    const allowedSet = new Set(accessibleDepartmentIds);
    return auditLogs.filter((a) => allowedSet.has(a.departmentId));
  }, [auditLogs, effectiveUser.orgWideAccess, accessibleDepartmentIds]);

  const scopedKnowledgeBase = useMemo(() => {
    if (effectiveUser.orgWideAccess) return knowledgeBase;
    const allowedDeptNames = new Set(accessibleDepartments.map((d) => d.name));
    return knowledgeBase.filter(
      (doc) =>
        doc.department === 'All Departments' ||
        doc.department.split(',').some((tok) => allowedDeptNames.has(tok.trim())),
    );
  }, [knowledgeBase, effectiveUser.orgWideAccess, accessibleDepartments]);

  const activeAuthoritativeKnowledgeDocs = useMemo(
    () =>
      scopedKnowledgeBase.filter(
        (doc) =>
          (doc.approvalStatus === 'Approved' || doc.approvalStatus === 'Active') &&
          doc.applicability.applicabilityStatus !== 'Not Applicable',
      ),
    [scopedKnowledgeBase],
  );

  const policyDashboardStats = useMemo<PolicyDashboardStats>(() => {
    const requiringReviewPolicyIds = new Set<string>();
    scopedTenders.forEach((t) => {
      (t.policyMappings ?? []).forEach((m) => {
        if (m.applicabilityStatus === 'Requires Confirmation') {
          requiringReviewPolicyIds.add(m.policyId);
        }
      });
    });
    return {
      totalPolicies: knowledgeBase.length,
      activePolicies: knowledgeBase.filter(
        (d) => d.approvalStatus === 'Active' || d.approvalStatus === 'Approved',
      ).length,
      draftPolicies: knowledgeBase.filter((d) => d.approvalStatus === 'Draft').length,
      pendingApprovalPolicies: knowledgeBase.filter((d) =>
        ['Submitted for Review', 'Under Review', 'Clarification Requested', 'Uploaded', 'Processing'].includes(
          d.approvalStatus,
        ),
      ).length,
      expiredOrSupersededPolicies: knowledgeBase.filter((d) =>
        ['Superseded', 'Expired', 'Archived', 'Retired'].includes(d.approvalStatus),
      ).length,
      requiringApplicabilityReview: requiringReviewPolicyIds.size,
    };
  }, [knowledgeBase, scopedTenders]);

  const departmentMetrics = useMemo(
    () => computeDepartmentMetrics(accessibleDepartments, scopedTenders, scopedFindings, scopedBidders, scopedTasks),
    [accessibleDepartments, scopedTenders, scopedFindings, scopedBidders, scopedTasks],
  );

  const isCurrentRouteAllowed = useMemo(() => {
    if (effectiveUser.status !== 'active') return false;
    return isRouteAuthorized(effectivePermissions, activeRoute);
  }, [effectivePermissions, activeRoute, effectiveUser.status]);

  // Keep selectedTenderId within scopedTenders
  useEffect(() => {
    if (scopedTenders.length > 0 && !scopedTenders.some((t) => t.id === selectedTenderId)) {
      setSelectedTenderId(scopedTenders[0].id);
    }
  }, [scopedTenders, selectedTenderId]);

  const notify = (text: string, tone: ToastMessage['tone'] = 'info') => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, text, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  };

  const appendAudit = (
    action: string,
    tenderRef: string,
    departmentId: string,
    departmentName: string,
    previousStatus: string,
    newStatus: string,
    category: AuditLogEntry['category'] = 'workflow',
  ) => {
    const entry: AuditLogEntry = {
      id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      user: isPreviewMode ? `${loggedInUser.name} (Previewing ${effectiveUser.name})` : effectiveUser.name,
      roleLabel: effectiveUserRoles.map((r) => r.name).join(', ') || 'No Role',
      action,
      tenderRef,
      departmentId,
      departmentName,
      timestamp: nowLabel(),
      previousStatus,
      newStatus,
      category,
    };
    setAuditLogs((prev) => [entry, ...prev]);
  };

  const canViewMenu = (menuId: string) => canAccessMenu(effectivePermissions, menuId);
  const canDo = (menuId: string, action: PermissionAction) =>
    canPerformAction(effectivePermissions, menuId, action);
  const canAccessDept = (departmentId: string) =>
    canAccessDepartment(effectiveUser, departmentId, departments);

  const assertAction = (menuId: string, action: PermissionAction, departmentId?: string): boolean => {
    if (effectiveUser.status !== 'active') {
      notify('Access Denied: This user account is inactive.', 'error');
      return false;
    }
    if (!canDo(menuId, action)) {
      notify(`Access Denied: Missing "${action}" permission on "${menuId}".`, 'error');
      appendAudit(
        `Blocked Unauthorized Action (${action} on ${menuId})`,
        'SECURITY-GUARD',
        departmentId ?? accessibleDepartmentIds[0] ?? 'dept-elec',
        departments.find((d) => d.id === departmentId)?.name ?? 'Security',
        'Attempted',
        'Access Denied',
        'security',
      );
      return false;
    }
    if (departmentId && !canAccessDept(departmentId)) {
      notify('Access Denied: Record belongs to an unauthorized department.', 'error');
      appendAudit(
        `Blocked Cross-Department Access (${departmentId})`,
        'DEPT-GUARD',
        departmentId,
        departments.find((d) => d.id === departmentId)?.name ?? departmentId,
        'Attempted',
        'Access Denied',
        'security',
      );
      return false;
    }
    return true;
  };

  const navigateToRoute = (
    route: string,
    opts?: { departmentId?: string; tenderId?: string; docFocus?: DocumentPreviewFocus | null },
  ) => {
    if (opts?.departmentId && canAccessDept(opts.departmentId)) {
      setSelectedDepartmentId(opts.departmentId);
    }
    if (opts?.tenderId) {
      setSelectedTenderId(opts.tenderId);
    }
    if (opts?.docFocus !== undefined) {
      setDocumentPreviewFocus(opts.docFocus);
    }
    setActiveRoute(route);
    window.location.hash = route;
  };

  const authenticateUser = async (identifier: string, password: string): Promise<{ ok: boolean; error?: string }> => {
    try {
      const res = await loginWithCredentialsApi(identifier, password);
      setBackendOnline(true);

      const nextDepts: Department[] =
        res.departments && res.departments.length > 0
          ? res.departments.map((d) => {
              const existing = departments.find((cur) => cur.id === d.id);
              return existing ? { ...existing, ...d, members: existing.members } : d;
            })
          : departments;
      const nextRoles: Role[] = res.roles && res.roles.length > 0 ? res.roles : roles;
      const nextUsers: User[] = res.users && res.users.length > 0 ? res.users : users;

      setDepartments(nextDepts);
      setRoles(nextRoles);
      setUsers(nextUsers);
      latestRbacRef.current = { departments: nextDepts, roles: nextRoles, users: nextUsers };

      const targetPerms = calculateEffectivePermissions(res.user, nextRoles);
      const defaultRoute = getDefaultRouteForUser(targetPerms);
      setLoggedInUserId(res.user.id);
      setPreviewUserId(null);
      setIsAuthenticated(true);
      setSelectedDepartmentId(
        res.user.orgWideAccess || res.user.departmentIds.length > 1
          ? 'ALL'
          : res.user.departmentIds[0] ?? 'ALL',
      );
      setActiveRoute(defaultRoute);
      window.location.hash = defaultRoute;
      notify(`Signed in as ${res.user.name}`, 'success');
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Authentication failed.';
      return { ok: false, error: msg };
    }
  };

  const loginAsUser = (userId: string): { ok: boolean; error?: string } => {
    const target = users.find((u) => u.id === userId);
    if (!target) return { ok: false, error: 'User not found.' };
    if (target.status !== 'active') {
      notify(`Access Denied: ${target.name} is marked Inactive and cannot enter the prototype.`, 'error');
      return {
        ok: false,
        error: `Account "${target.name}" is INACTIVE. Reactivate the user in Super Admin User Management to allow sign-in.`,
      };
    }
    const targetPerms = calculateEffectivePermissions(target, roles);
    const defaultRoute = getDefaultRouteForUser(targetPerms);
    setLoggedInUserId(target.id);
    setPreviewUserId(null);
    setIsAuthenticated(true);
    setSelectedDepartmentId(target.orgWideAccess || target.departmentIds.length > 1 ? 'ALL' : target.departmentIds[0] ?? 'ALL');
    setActiveRoute(defaultRoute);
    window.location.hash = defaultRoute;
    notify(`Signed in (Demo Mode) as ${target.name}`, 'success');
    return { ok: true };
  };

  const logout = () => {
    setIsAuthenticated(false);
    setPreviewUserId(null);
    notify('Signed out', 'info');
  };

  const switchDemoUser = (userId: string) => {
    const res = loginAsUser(userId);
    if (!res.ok && res.error) {
      notify(res.error, 'error');
    }
  };

  const startPreviewAsUser = (userId: string) => {
    if (!loggedInUser.orgWideAccess) {
      notify('Access Denied: Only Super Administrator can preview other users.', 'error');
      return;
    }
    const target = users.find((u) => u.id === userId);
    if (!target) return;
    if (target.status !== 'active') {
      notify(`Cannot preview ${target.name}: User status is Inactive.`, 'error');
      return;
    }
    const targetPerms = calculateEffectivePermissions(target, roles);
    const defaultRoute = getDefaultRouteForUser(targetPerms);
    setPreviewUserId(target.id);
    setSelectedDepartmentId(target.orgWideAccess || target.departmentIds.length > 1 ? 'ALL' : target.departmentIds[0] ?? 'ALL');
    setActiveRoute(defaultRoute);
    window.location.hash = defaultRoute;
    notify(`Preview Mode active — viewing application as ${target.name}`, 'info');
  };

  const exitPreviewMode = () => {
    setPreviewUserId(null);
    setSelectedDepartmentId('ALL');
    const returnRoute = '/admin/access-mapping';
    setActiveRoute(returnRoute);
    window.location.hash = returnRoute;
    notify('Exited User Preview Mode — returned to Super Administrator workspace', 'success');
  };

  const resetDemoData = () => {
    localStorage.removeItem(STORAGE_KEY);
    setUsers(INITIAL_USERS);
    setRoles(INITIAL_ROLES);
    setDepartments(INITIAL_DEPARTMENTS);
    setTenders(INITIAL_TENDERS);
    setFindings(INITIAL_FINDINGS);
    setBidders(INITIAL_BIDDERS);
    setKnowledgeBase(INITIAL_KNOWLEDGE_BASE);
    setTasks(INITIAL_TASKS);
    setAnalysisRuns(INITIAL_ANALYSIS_RUNS);
    setFindingsFilterPreset(DEFAULT_FINDINGS_FILTER_PRESET);
    setTenderListFilters(DEFAULT_TENDER_LIST_FILTERS);
    setKbListFilters(DEFAULT_KB_LIST_FILTERS);
    setNotifications(INITIAL_NOTIFICATIONS);
    setAuditLogs(INITIAL_AUDIT_LOGS);
    setChatSessions([]);
    setLoggedInUserId(INITIAL_USERS[0].id);
    setPreviewUserId(null);
    setSelectedDepartmentId('ALL');
    setActiveRoute('/dashboard/management');
    window.location.hash = '/dashboard/management';
    notify('Prototype data reset to default baseline', 'info');
  };

  // --- Super Admin CRUD ---
  const createUser = (payload: Omit<User, 'id' | 'initials'> & { password?: string }): boolean => {
    if (!assertAction('admin-users', 'create')) return false;
    const { password: rawPassword, ...userFields } = payload;
    const newUser: User = {
      ...userFields,
      id: `usr-${Date.now()}`,
      initials: makeInitials(userFields.name),
    };
    const nextUsers = [newUser, ...users];
    setUsers(nextUsers);
    latestRbacRef.current = { departments, roles, users: nextUsers };
    if (backendOnline) {
      syncBackendRbac({
        departments,
        roles,
        users: [{ ...newUser, password: rawPassword }, ...users],
      }).catch((err) => {
        notify(`Database user sync failed: ${err instanceof Error ? err.message : 'Unknown error'}`, 'error');
      });
    }
    appendAudit(
      `Created User "${newUser.name}" (${newUser.status})`,
      newUser.employeeCode,
      newUser.departmentIds[0] ?? 'dept-elec',
      newUser.departmentIds.map((id) => departments.find((d) => d.id === id)?.name ?? id).join(', ') || 'None',
      'New',
      newUser.status,
      'admin',
    );
    notify(`Created user ${newUser.name}`, 'success');
    return true;
  };

  const updateUser = (userId: string, updates: Partial<User> & { password?: string }): boolean => {
    if (!assertAction('admin-users', 'edit')) return false;
    const target = users.find((u) => u.id === userId);
    if (!target) return false;
    const { password: rawPassword, ...userUpdates } = updates;
    const nextUsers = users.map((u) =>
      u.id === userId
        ? {
            ...u,
            ...userUpdates,
            initials: userUpdates.name ? makeInitials(userUpdates.name) : u.initials,
          }
        : u,
    );
    setUsers(nextUsers);
    latestRbacRef.current = { departments, roles, users: nextUsers };
    if (backendOnline) {
      syncBackendRbac({
        departments,
        roles,
        users: nextUsers.map((u) => (u.id === userId && rawPassword ? { ...u, password: rawPassword } : u)),
      }).catch((err) => {
        notify(`Database user sync failed: ${err instanceof Error ? err.message : 'Unknown error'}`, 'error');
      });
    }
    if (previewUserId === userId && userUpdates.status === 'inactive') {
      setPreviewUserId(null);
      notify(`Preview exited because ${target.name} was deactivated.`, 'warning');
    }
    appendAudit(
      `Updated User "${target.name}"`,
      target.employeeCode,
      (userUpdates.departmentIds ?? target.departmentIds)[0] ?? 'dept-elec',
      (userUpdates.departmentIds ?? target.departmentIds).map((id) => departments.find((d) => d.id === id)?.name ?? id).join(', ') || 'All',
      `${target.status} / ${target.roleIds.length} roles`,
      `${userUpdates.status ?? target.status} / ${(userUpdates.roleIds ?? target.roleIds).length} roles`,
      'admin',
    );
    notify(`Updated user ${userUpdates.name ?? target.name}`, 'success');
    return true;
  };

  const deleteUser = (userId: string): boolean => {
    if (!assertAction('admin-users', 'delete')) return false;
    const target = users.find((u) => u.id === userId);
    if (!target || target.id === loggedInUserId) {
      notify('Cannot delete currently logged-in Super Admin account.', 'warning');
      return false;
    }
    const nextUsers = users.filter((u) => u.id !== userId);
    setUsers(nextUsers);
    latestRbacRef.current = { departments, roles, users: nextUsers };
    if (backendOnline) {
      syncBackendRbac({ departments, roles, users: nextUsers, deletedUserIds: [userId] }).catch((err) => {
        notify(`Database delete sync failed: ${err instanceof Error ? err.message : 'Unknown error'}`, 'error');
      });
    }
    appendAudit(`Deleted User "${target.name}"`, target.employeeCode, 'dept-elec', 'Administration', 'Active', 'Deleted', 'admin');
    notify(`Removed user ${target.name}`, 'info');
    return true;
  };

  const createRole = (payload: { name: string; description: string; permissions: MenuPermission[] }): boolean => {
    if (!assertAction('admin-roles', 'create')) return false;
    const newRole: Role = {
      id: `role-${Date.now()}`,
      name: payload.name,
      description: payload.description,
      permissions: payload.permissions,
    };
    const nextRoles = [...roles, newRole];
    setRoles(nextRoles);
    latestRbacRef.current = { departments, roles: nextRoles, users };
    if (backendOnline) {
      syncBackendRbac({ departments, roles: nextRoles, users }).catch((err) => {
        notify(`Database role sync failed: ${err instanceof Error ? err.message : 'Unknown error'}`, 'error');
      });
    }
    appendAudit(`Created Role "${newRole.name}"`, newRole.id, 'dept-elec', 'Administration', 'New', `${newRole.permissions.length} menu rules`, 'admin');
    notify(`Created role "${newRole.name}"`, 'success');
    return true;
  };

  const updateRole = (roleId: string, updates: Partial<Role>): boolean => {
    const canEditRoles = canDo('admin-roles', 'edit') || canDo('admin-permissions', 'edit');
    if (!canEditRoles) {
      assertAction('admin-roles', 'edit');
      return false;
    }
    const target = roles.find((r) => r.id === roleId);
    if (!target) return false;
    const nextRoles = roles.map((r) => (r.id === roleId ? { ...r, ...updates } : r));
    setRoles(nextRoles);
    latestRbacRef.current = { departments, roles: nextRoles, users };
    if (backendOnline) {
      syncBackendRbac({ departments, roles: nextRoles, users }).catch((err) => {
        notify(`Database role sync failed: ${err instanceof Error ? err.message : 'Unknown error'}`, 'error');
      });
    }
    appendAudit(
      `Updated Role Permissions "${updates.name ?? target.name}"`,
      target.id,
      'dept-elec',
      'Administration',
      `${target.permissions.length} menus`,
      `${(updates.permissions ?? target.permissions).length} menus`,
      'admin',
    );
    notify(`Saved permissions for role "${updates.name ?? target.name}"`, 'success');
    return true;
  };

  const deleteRole = (roleId: string): boolean => {
    if (!assertAction('admin-roles', 'delete')) return false;
    const target = roles.find((r) => r.id === roleId);
    if (!target || target.id === 'role-super-admin') {
      notify('Super Administrator role cannot be deleted.', 'warning');
      return false;
    }
    const nextRoles = roles.filter((r) => r.id !== roleId);
    const nextUsers = users.map((u) => ({ ...u, roleIds: u.roleIds.filter((id) => id !== roleId) }));
    setRoles(nextRoles);
    setUsers(nextUsers);
    latestRbacRef.current = { departments, roles: nextRoles, users: nextUsers };
    if (backendOnline) {
      syncBackendRbac({ departments, roles: nextRoles, users: nextUsers, deletedRoleIds: [roleId] }).catch((err) => {
        notify(`Database role delete failed: ${err instanceof Error ? err.message : 'Unknown error'}`, 'error');
      });
    }
    appendAudit(`Deleted Role "${target.name}"`, target.id, 'dept-elec', 'Administration', 'Active', 'Deleted', 'admin');
    notify(`Deleted role "${target.name}"`, 'info');
    return true;
  };

  const createDepartment = (payload: { code: string; name: string; headName: string }): boolean => {
    if (!assertAction('admin-departments', 'create')) return false;
    const newDept: Department = {
      id: `dept-${Date.now()}`,
      code: payload.code.toUpperCase(),
      name: payload.name,
      headName: payload.headName,
      headId: '',
      active: true,
      lastActivity: nowLabel(),
      overdueTasks: 0,
      monthlyTrend: [40, 45, 50, 55, 60, 65],
      members: [{ id: `m-${Date.now()}`, name: payload.headName, role: 'Department Head', designation: 'Head', activeTenders: 0, pendingReviews: 0 }],
    };
    const nextDepts = [...departments, newDept];
    setDepartments(nextDepts);
    latestRbacRef.current = { departments: nextDepts, roles, users };
    if (backendOnline) {
      syncBackendRbac({ departments: nextDepts, roles, users }).catch((err) => {
        notify(`Database department sync failed: ${err instanceof Error ? err.message : 'Unknown error'}`, 'error');
      });
    }
    appendAudit(`Created Department "${newDept.name}"`, newDept.code, newDept.id, newDept.name, 'New', 'Active', 'admin');
    notify(`Created department ${newDept.name}`, 'success');
    return true;
  };

  const updateDepartment = (deptId: string, updates: Partial<Department>): boolean => {
    if (!assertAction('admin-departments', 'edit')) return false;
    const target = departments.find((d) => d.id === deptId);
    if (!target) return false;
    const nextDepts = departments.map((d) => (d.id === deptId ? { ...d, ...updates } : d));
    setDepartments(nextDepts);
    latestRbacRef.current = { departments: nextDepts, roles, users };
    if (backendOnline) {
      syncBackendRbac({ departments: nextDepts, roles, users }).catch((err) => {
        notify(`Database department sync failed: ${err instanceof Error ? err.message : 'Unknown error'}`, 'error');
      });
    }
    appendAudit(`Updated Department "${target.name}"`, target.code, deptId, target.name, target.active ? 'Active' : 'Inactive', (updates.active ?? target.active) ? 'Active' : 'Inactive', 'admin');
    notify(`Updated department ${updates.name ?? target.name}`, 'success');
    return true;
  };

  // --- Workflow Actions ---
  const registerExistingTender = async (payload: {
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
    assignedOfficer: string;
  }): Promise<string | null> => {
    if (!assertAction('tender-list', 'create', payload.departmentId)) return null;
    const dept = departments.find((d) => d.id === payload.departmentId);
    const procCat = payload.procurementCategory || payload.category;
    const draftTender: Tender = {
      id: `tnd-${Date.now()}`,
      referenceNo: payload.referenceNo,
      title: payload.title,
      departmentId: payload.departmentId,
      category: payload.category,
      procurementCategory: procCat,
      procurementType: payload.procurementType || (procCat.includes('Civil') ? 'Works' : procCat.includes('IT') ? 'Services' : 'Goods'),
      procurementMethod: payload.procurementMethod || 'Open e-Tender',
      estimatedValueCr: payload.estimatedValueCr,
      publicationDate: payload.publicationDate || '2026-12-10',
      submissionDeadline: payload.submissionDeadline,
      locationJurisdiction: payload.locationJurisdiction || 'Gujarat State',
      specialConditionsText: payload.specialConditionsText || '',
      classificationConfirmed: false,
      analysisNeedsRevalidation: false,
      documentStatus: 'Draft Intake',
      analysisStatus: 'Not Started',
      assignedOfficer: payload.assignedOfficer,
      lastUpdated: nowLabel(),
      overdueReview: false,
      ruleReferences: [],
      documents: [],
      comments: [],
      tenderConditions: [],
      policyDecisionAudits: [],
      activityHistory: [
        { id: `act-${Date.now()}`, timestamp: nowLabel(), actor: effectiveUser.name, action: 'Existing Tender Registered', detail: 'Added existing tender package for classification confirmation & policy applicability mapping' },
      ],
    };
    const { mappings, conflicts } = evaluatePoliciesForTenderLocal(draftTender, departments, knowledgeBase, false);
    const newTender: Tender = {
      ...draftTender,
      policyMappings: mappings,
      policyConflicts: conflicts,
      ruleReferences: mappings.filter((m) => m.applicabilityStatus === 'Applicable').map((m) => m.policyReference),
    };
    if (backendOnline) {
      try {
        const saved = await registerTenderApi(effectiveUser.id, payload);
        setTenders((prev) => [saved, ...prev.filter((item) => item.id !== saved.id)]);
        setSelectedTenderId(saved.id);
        appendAudit(`Registered Existing Tender (${saved.referenceNo})`, saved.referenceNo, payload.departmentId, dept?.name ?? '', 'New Intake', 'Draft Intake');
        notify(`Saved tender ${saved.referenceNo}. You can now upload multiple tender documents.`, 'success');
        return saved.id;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to save tender';
        notify(`Backend Error: ${msg}`, 'error');
        return null;
      }
    }

    setTenders((prev) => [newTender, ...prev]);
    setSelectedTenderId(newTender.id);
    appendAudit(`Registered Existing Tender (${newTender.referenceNo})`, newTender.referenceNo, payload.departmentId, dept?.name ?? '', 'New Intake', 'Draft Intake');
    notify(`Registered existing tender ${newTender.referenceNo} (${mappings.filter((m) => m.applicabilityStatus === 'Applicable').length} applicable policies matched)`, 'success');
    return newTender.id;
  };

  const updateTenderMetadata = (tenderId: string, updates: Partial<Tender>): boolean => {
    const tender = tenders.find((t) => t.id === tenderId);
    if (!tender) return false;
    if (!assertAction('tender-list', 'edit', tender.departmentId)) return false;
    const dept = departments.find((d) => d.id === tender.departmentId);
    setTenders((prev) =>
      prev.map((t) => (t.id === tenderId ? { ...t, ...updates, lastUpdated: nowLabel() } : t)),
    );
    appendAudit(`Updated Tender Metadata`, tender.referenceNo, tender.departmentId, dept?.name ?? '', tender.documentStatus, updates.documentStatus ?? tender.documentStatus);
    notify(`Updated metadata for ${tender.referenceNo}`, 'success');
    if (backendOnline) {
      updateTenderMetadataApi(effectiveUser.id, tenderId, updates)
        .then((saved) => setTenders((prev) => prev.map((t) => (t.id === tenderId ? saved : t))))
        .catch((err) => notify(`Backend Error: ${err.message}`, 'error'));
    }
    return true;
  };

  const deleteTenderRecord = (tenderId: string): boolean => {
    const tender = tenders.find((t) => t.id === tenderId);
    if (!tender) return false;
    if (!assertAction('tender-list', 'delete', tender.departmentId)) return false;
    const dept = departments.find((d) => d.id === tender.departmentId);
    setTenders((prev) => prev.filter((t) => t.id !== tenderId));
    appendAudit(`Deleted Tender Record (${tender.referenceNo})`, tender.referenceNo, tender.departmentId, dept?.name ?? '', tender.analysisStatus, 'Deleted');
    notify(`Deleted tender ${tender.referenceNo}`, 'info');
    if (backendOnline) {
      deleteTenderApi(effectiveUser.id, tenderId).catch((err) => notify(`Backend Error: ${err.message}`, 'error'));
    }
    return true;
  };

  const syncTenderPolicyBundle = (tenderId: string) => {
    if (!backendOnline) return;
    Promise.all([
      fetchTenderPoliciesApi(effectiveUser.id, tenderId),
      fetchPolicyDashboardApi(effectiveUser.id).catch(() => null),
    ])
      .then(([bundle]) => {
        setTenders((prev) =>
          prev.map((t) =>
            t.id === tenderId
              ? {
                  ...t,
                  policyMappings: bundle.mappings,
                  tenderConditions: bundle.tenderConditions,
                  policyConflicts: bundle.conflicts,
                  policyDecisionAudits: bundle.decisionAudits,
                }
              : t,
          ),
        );
      })
      .catch(() => {
        /* ignore background refresh failure */
      });
  };

  const updateTenderClassification = (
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
  ): boolean => {
    const tender = tenders.find((t) => t.id === tenderId);
    if (!tender) return false;
    if (!assertAction('tender-list', 'edit', tender.departmentId)) return false;
    const dept = departments.find((d) => d.id === tender.departmentId);

    setTenders((prev) =>
      prev.map((t) => {
        if (t.id !== tenderId) return t;
        const merged: Tender = {
          ...t,
          ...payload,
          category: payload.procurementCategory ?? t.category,
          lastUpdated: nowLabel(),
          analysisNeedsRevalidation: t.analysisStatus === 'Completed' || t.analysisStatus === 'Approved' ? true : t.analysisNeedsRevalidation,
        };
        const { mappings, conflicts } = evaluatePoliciesForTenderLocal(merged, departments, knowledgeBase, true);
        return {
          ...merged,
          policyMappings: mappings,
          policyConflicts: conflicts,
          ruleReferences: mappings.filter((m) => m.applicabilityStatus === 'Applicable').map((m) => m.policyReference),
          activityHistory: [
            {
              id: `act-${Date.now()}`,
              timestamp: nowLabel(),
              actor: effectiveUser.name,
              action: 'Tender Classification Updated & Policy Engine Re-Evaluated',
              detail: `Category: ${merged.procurementCategory}, Method: ${merged.procurementMethod}, Value: INR ${merged.estimatedValueCr} Cr.`,
            },
            ...t.activityHistory,
          ],
        };
      }),
    );

    appendAudit('Updated Tender Classification & Policy Mapping', tender.referenceNo, tender.departmentId, dept?.name ?? '', tender.procurementCategory ?? tender.category, payload.procurementCategory ?? tender.procurementCategory ?? tender.category);
    notify(`Updated tender classification & re-evaluated Policy Library for ${tender.referenceNo}`, 'success');

    if (backendOnline) {
      updateTenderClassificationApi(effectiveUser.id, tenderId, payload)
        .then((res) => {
          setTenders((prev) =>
            prev.map((t) => (t.id === tenderId ? { ...t, analysisNeedsRevalidation: res.analysisNeedsRevalidation } : t)),
          );
          syncTenderPolicyBundle(tenderId);
        })
        .catch((err) => notify(`Backend Error: ${err.message}`, 'error'));
    }
    return true;
  };

  const extractTenderConditions = (tenderId: string): boolean => {
    const tender = tenders.find((t) => t.id === tenderId);
    if (!tender) return false;
    if (!assertAction('tender-list', 'edit', tender.departmentId)) return false;

    if (backendOnline) {
      extractTenderConditionsApi(effectiveUser.id, tenderId)
        .then((res) => {
          notify(`Extracted ${res.conditionsAdded} tender-specific condition(s) & suggested category "${res.suggestedProcurementCategory}"`, 'success');
          syncTenderPolicyBundle(tenderId);
        })
        .catch((err) => notify(`Extraction Error: ${err.message}`, 'error'));
      return true;
    }

    const docName = tender.documents[0]?.name ?? `${tender.referenceNo}.pdf`;
    setTenders((prev) =>
      prev.map((t) => {
        if (t.id !== tenderId) return t;
        const existing = t.tenderConditions ?? [];
        const newCond: TenderSpecificCondition = {
          id: `cond-${Date.now()}`,
          tenderId,
          requirementDescription: `Contract Delivery & Defect Liability Schedule extracted from ${docName}`,
          clauseReference: 'NIT Section IV Clause 12.1',
          pageNumber: 21,
          category: 'Delivery Timeline',
          extractedValue: '12 Months Execution + 24 Months DLP',
          evidence: `Extracted from ${docName}: contractor shall complete scope within scheduled milestone window.`,
          sourceDocName: docName,
          verificationStatus: 'Extracted (Pending Verify)',
        };
        return {
          ...t,
          tenderConditions: [...existing, newCond],
          lastUpdated: nowLabel(),
          activityHistory: [
            {
              id: `act-${Date.now()}`,
              timestamp: nowLabel(),
              actor: effectiveUser.name,
              action: 'Extracted Tender-Specific Conditions',
              detail: `Identified tender-specific clause ${newCond.clauseReference} without saving as global policy.`,
            },
            ...t.activityHistory,
          ],
        };
      }),
    );
    notify(`Extracted tender-specific condition from ${docName}`, 'success');
    return true;
  };

  const evaluateTenderPolicies = (tenderId: string): boolean => {
    const tender = tenders.find((t) => t.id === tenderId);
    if (!tender) return false;
    if (!assertAction('tender-list', 'edit', tender.departmentId)) return false;

    setTenders((prev) =>
      prev.map((t) => {
        if (t.id !== tenderId) return t;
        const { mappings, conflicts } = evaluatePoliciesForTenderLocal(t, departments, knowledgeBase, true);
        return {
          ...t,
          policyMappings: mappings,
          policyConflicts: conflicts,
          ruleReferences: mappings.filter((m) => m.applicabilityStatus === 'Applicable').map((m) => m.policyReference),
          lastUpdated: nowLabel(),
        };
      }),
    );
    notify(`Policy Applicability Matrix refreshed for ${tender.referenceNo}`, 'success');
    if (backendOnline) {
      evaluateTenderPoliciesApi(effectiveUser.id, tenderId)
        .then(() => syncTenderPolicyBundle(tenderId))
        .catch((err) => notify(`Backend Error: ${err.message}`, 'error'));
    }
    return true;
  };

  const decideTenderPolicy = (
    tenderId: string,
    mappingId: string,
    payload: {
      applicabilityStatus: PolicyApplicabilityStatus;
      reason: string;
      overrideReference?: string;
      reviewerComments?: string;
    },
  ): boolean => {
    const tender = tenders.find((t) => t.id === tenderId);
    if (!tender) return false;
    const reqAction: PermissionAction =
      payload.applicabilityStatus === 'Overridden / Superseded' ? 'approve' : 'edit';
    if (!assertAction('tender-list', reqAction, tender.departmentId)) return false;
    const dept = departments.find((d) => d.id === tender.departmentId);

    setTenders((prev) =>
      prev.map((t) => {
        if (t.id !== tenderId) return t;
        const targetMap = (t.policyMappings ?? []).find((m) => m.id === mappingId);
        const prevStatus = targetMap?.applicabilityStatus ?? 'Unknown';
        const nextMappings = (t.policyMappings ?? []).map((m) =>
          m.id === mappingId
            ? {
                ...m,
                applicabilityStatus: payload.applicabilityStatus,
                reason: payload.reason,
                overrideReference: payload.overrideReference ?? m.overrideReference,
                reviewerComments: payload.reviewerComments ?? m.reviewerComments,
                lastReviewedBy: effectiveUser.name,
                lastReviewedAt: nowLabel(),
              }
            : m,
        );
        const auditItem = targetMap
          ? [
              {
                id: `pda-${Date.now()}`,
                tenderId,
                policyId: targetMap.policyId,
                policyName: targetMap.policyName,
                userName: effectiveUser.name,
                userRole: effectiveUserRoles.map((r) => r.name).join(', ') || 'Reviewer',
                timestamp: nowLabel(),
                action: 'Manual Policy Applicability Decision',
                previousStatus: prevStatus,
                newStatus: payload.applicabilityStatus,
                reason: payload.reason,
              },
              ...(t.policyDecisionAudits ?? []),
            ]
          : t.policyDecisionAudits ?? [];
        const needsReval =
          prevStatus !== payload.applicabilityStatus &&
          (t.analysisStatus === 'Completed' || t.analysisStatus === 'Approved');
        return {
          ...t,
          policyMappings: nextMappings,
          policyDecisionAudits: auditItem,
          analysisNeedsRevalidation: needsReval ? true : t.analysisNeedsRevalidation,
          ruleReferences: nextMappings
            .filter((m) => m.applicabilityStatus === 'Applicable')
            .map((m) => m.policyReference),
          lastUpdated: nowLabel(),
        };
      }),
    );

    appendAudit(
      `Manual Policy Decision (${payload.applicabilityStatus})`,
      tender.referenceNo,
      tender.departmentId,
      dept?.name ?? '',
      'Policy Applicability Decision',
      payload.applicabilityStatus,
    );
    notify(`Policy decision updated to "${payload.applicabilityStatus}" with audit log`, 'success');

    if (backendOnline) {
      decideTenderPolicyApi(effectiveUser.id, tenderId, mappingId, payload)
        .then(() => syncTenderPolicyBundle(tenderId))
        .catch((err) => notify(`Backend Error: ${err.message}`, 'error'));
    }
    return true;
  };

  const addTenderCondition = (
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
  ): boolean => {
    const tender = tenders.find((t) => t.id === tenderId);
    if (!tender) return false;
    if (!assertAction('tender-list', 'edit', tender.departmentId)) return false;

    const newCond: TenderSpecificCondition = {
      id: `cond-${Date.now()}`,
      tenderId,
      requirementDescription: payload.requirementDescription,
      clauseReference: payload.clauseReference,
      pageNumber: payload.pageNumber,
      category: payload.category,
      extractedValue: payload.extractedValue,
      evidence: payload.evidence,
      sourceDocName: payload.sourceDocName || tender.documents[0]?.name || `${tender.referenceNo}.pdf`,
      verificationStatus: 'Extracted (Pending Verify)',
    };
    setTenders((prev) =>
      prev.map((t) =>
        t.id === tenderId ? { ...t, tenderConditions: [...(t.tenderConditions ?? []), newCond], lastUpdated: nowLabel() } : t,
      ),
    );
    notify(`Added tender-specific condition (${payload.clauseReference})`, 'success');
    if (backendOnline) {
      addTenderConditionApi(effectiveUser.id, tenderId, payload)
        .then(() => syncTenderPolicyBundle(tenderId))
        .catch((err) => notify(`Backend Error: ${err.message}`, 'error'));
    }
    return true;
  };

  const updateTenderCondition = (
    tenderId: string,
    condId: string,
    payload: { verificationStatus?: TenderSpecificCondition['verificationStatus']; reviewerComments?: string },
  ): boolean => {
    const tender = tenders.find((t) => t.id === tenderId);
    if (!tender) return false;
    if (!assertAction('tender-list', 'edit', tender.departmentId)) return false;

    setTenders((prev) =>
      prev.map((t) =>
        t.id === tenderId
          ? {
              ...t,
              tenderConditions: (t.tenderConditions ?? []).map((c) =>
                c.id === condId ? { ...c, ...payload } : c,
              ),
              lastUpdated: nowLabel(),
            }
          : t,
      ),
    );
    notify(`Condition verification updated (${payload.verificationStatus ?? 'Saved'})`, 'success');
    if (backendOnline) {
      updateTenderConditionApi(effectiveUser.id, tenderId, condId, payload)
        .then(() => syncTenderPolicyBundle(tenderId))
        .catch((err) => notify(`Backend Error: ${err.message}`, 'error'));
    }
    return true;
  };

  const resolvePolicyConflict = (
    tenderId: string,
    conflictId: string,
    payload: {
      status: PolicyConflictStatus;
      assignedReviewer?: string;
      resolutionJustification: string;
    },
  ): boolean => {
    const tender = tenders.find((t) => t.id === tenderId);
    if (!tender) return false;
    const needsApprove =
      payload.status === 'Resolved - Policy Enforced' || payload.status === 'Resolved - Authorized Exception';
    if (!assertAction('analysis-findings', needsApprove ? 'approve' : 'edit', tender.departmentId)) return false;
    const dept = departments.find((d) => d.id === tender.departmentId);

    setTenders((prev) =>
      prev.map((t) =>
        t.id === tenderId
          ? {
              ...t,
              policyConflicts: (t.policyConflicts ?? []).map((cf) =>
                cf.id === conflictId
                  ? {
                      ...cf,
                      status: payload.status,
                      assignedReviewer: payload.assignedReviewer ?? cf.assignedReviewer,
                      resolutionJustification: payload.resolutionJustification,
                      resolvedBy: effectiveUser.name,
                      resolvedAt: nowLabel(),
                    }
                  : cf,
              ),
              lastUpdated: nowLabel(),
            }
          : t,
      ),
    );
    appendAudit(`Policy Conflict Decision (${payload.status})`, tender.referenceNo, tender.departmentId, dept?.name ?? '', 'Requires Review', payload.status);
    notify(`Policy conflict marked "${payload.status}"`, 'success');

    if (backendOnline) {
      resolvePolicyConflictApi(effectiveUser.id, tenderId, conflictId, payload)
        .then(() => syncTenderPolicyBundle(tenderId))
        .catch((err) => notify(`Backend Error: ${err.message}`, 'error'));
    }
    return true;
  };

  const uploadTenderDocument = async (
    tenderId: string,
    fileName: string,
    format: DocumentFormat,
    sizeLabel: string,
    notes: string,
    fileObj?: File | null,
    docId?: string,
  ): Promise<boolean> => {
    const tender = tenders.find((t) => t.id === tenderId);
    if (!tender) return false;
    if (!assertAction('tender-list', 'create', tender.departmentId)) return false;
    const dept = departments.find((d) => d.id === tender.departmentId);

    if (backendOnline && fileObj) {
      try {
        const res = await uploadTenderDocumentApi(effectiveUser.id, tenderId, fileObj, notes, docId);
        setTenders((prev) => prev.map((t) => (t.id === tenderId ? res.tender : t)));
        appendAudit(
          `Uploaded Tender Document (${fileName} ${res.version})`,
          tender.referenceNo,
          tender.departmentId,
          dept?.name ?? '',
          'Uploaded',
          res.processingStatus,
        );
        notify(`Uploaded ${fileName} (${res.version}). Processing document in background...`, 'info');
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Upload failed';
        notify(`Upload Failed (${fileName}): ${msg}`, 'error');
        return false;
      }
    }

    const uidSuffix = Math.random().toString(36).slice(2, 6);
    setTenders((prev) =>
      prev.map((t) => {
        if (t.id !== tenderId) return t;
        const existingIdx = t.documents.findIndex((d) => d.name.toLowerCase() === fileName.toLowerCase());
        const updatedDocs = [...t.documents];
        if (existingIdx >= 0) {
          const doc = updatedDocs[existingIdx];
          const nextVerNum = doc.versions.length + 1;
          const nextVer = `v${nextVerNum}.0`;
          updatedDocs[existingIdx] = {
            ...doc,
            size: sizeLabel,
            uploadedAt: nowLabel(),
            uploadedBy: effectiveUser.name,
            currentVersion: nextVer,
            versions: [
              { version: nextVer, uploadedAt: nowLabel(), uploadedBy: effectiveUser.name, notes: notes || 'Revised upload', size: sizeLabel },
              ...doc.versions,
            ],
          };
        } else {
          updatedDocs.unshift({
            id: `doc-${Date.now()}-${uidSuffix}`,
            name: fileName,
            format,
            size: sizeLabel,
            uploadedAt: nowLabel(),
            uploadedBy: effectiveUser.name,
            pages: Math.floor(18 + Math.random() * 48),
            currentVersion: 'v1.0',
            versions: [{ version: 'v1.0', uploadedAt: nowLabel(), uploadedBy: effectiveUser.name, notes: notes || 'Uploaded in prototype', size: sizeLabel }],
          });
        }
        return {
          ...t,
          documentStatus: 'Complete',
          lastUpdated: nowLabel(),
          documents: updatedDocs,
          activityHistory: [
            { id: `act-${Date.now()}-${uidSuffix}`, timestamp: nowLabel(), actor: effectiveUser.name, action: 'Document Uploaded', detail: `Uploaded ${fileName} (${format}, ${sizeLabel})` },
            ...t.activityHistory,
          ],
        };
      }),
    );
    appendAudit(`Uploaded Tender Document (${fileName})`, tender.referenceNo, tender.departmentId, dept?.name ?? '', tender.documentStatus, 'Complete');
    notify(`Uploaded ${fileName} to ${tender.referenceNo}`, 'success');
    return true;
  };

  const uploadTenderDocumentsBatch = async (
    tenderId: string,
    files: File[],
    notes: string,
    onProgress?: (done: number, total: number) => void,
  ): Promise<{ uploaded: number; failed: number }> => {
    const tender = tenders.find((t) => t.id === tenderId);
    if (!tender || files.length === 0) return { uploaded: 0, failed: 0 };
    if (!assertAction('tender-list', 'create', tender.departmentId)) return { uploaded: 0, failed: files.length };

    let uploaded = 0;
    let failed = 0;
    for (let i = 0; i < files.length; i += 1) {
      const f = files[i];
      const ext = f.name.split('.').pop()?.toUpperCase();
      const format: DocumentFormat = ext === 'DOCX' || ext === 'DOC' ? 'DOCX' : ext === 'XLSX' || ext === 'XLS' ? 'XLSX' : 'PDF';
      const kb = f.size / 1024;
      const sizeLabel = kb >= 1024 ? `${(kb / 1024).toFixed(2)} MB` : `${Math.max(1, Math.round(kb))} KB`;
      const ok = await uploadTenderDocument(tenderId, f.name, format, sizeLabel, notes, f);
      if (ok) uploaded += 1;
      else failed += 1;
      onProgress?.(i + 1, files.length);
    }

    if (files.length > 1) {
      if (failed === 0) {
        notify(`Batch upload complete: ${uploaded} documents queued for ${tender.referenceNo}.`, 'success');
      } else {
        notify(`Batch upload finished: ${uploaded} succeeded, ${failed} failed for ${tender.referenceNo}.`, 'warning');
      }
    }
    return { uploaded, failed };
  };

  const deleteTenderDocument = (tenderId: string, docId: string): boolean => {
    const tender = tenders.find((t) => t.id === tenderId);
    if (!tender) return false;
    if (!assertAction('tender-list', 'delete', tender.departmentId)) return false;
    const doc = tender.documents.find((d) => d.id === docId);
    const dept = departments.find((d) => d.id === tender.departmentId);
    setTenders((prev) =>
      prev.map((t) => (t.id === tenderId ? { ...t, documents: t.documents.filter((d) => d.id !== docId) } : t)),
    );
    appendAudit(`Removed Document (${doc?.name ?? docId})`, tender.referenceNo, tender.departmentId, dept?.name ?? '', 'Present', 'Removed');
    notify(`Removed document ${doc?.name ?? ''}`, 'info');
    if (backendOnline) {
      deleteTenderDocApi(effectiveUser.id, tenderId, docId).catch((err) => notify(`Backend Error: ${err.message}`, 'error'));
    }
    return true;
  };

  const runSimulatedAnalysis = (
    tenderId: string,
    options?: { selectedDocIds?: string[]; selectedCategories?: string[]; reanalyzeNote?: string },
  ): boolean => {
    const tender = tenders.find((t) => t.id === tenderId);
    if (!tender) return false;
    if (!assertAction('analysis-overview', 'create', tender.departmentId)) return false;
    const dept = departments.find((d) => d.id === tender.departmentId);

    setAnalyzingTenderId(tenderId);
    setTenders((prev) =>
      prev.map((t) => (t.id === tenderId ? { ...t, analysisStatus: 'Analyzing', lastUpdated: nowLabel() } : t)),
    );

    if (backendOnline) {
      runTenderAnalysisApi(effectiveUser.id, tenderId, options)
        .then((res) => {
          setFindings((prev) => [
            ...res.findings,
            ...prev.filter((f) => f.tenderId !== tenderId),
          ]);
          setAnalysisRuns((prev) => [
            res.run,
            ...prev.map((r) =>
              r.tenderId === tenderId
                ? {
                    ...r,
                    isLatest: false,
                    status: 'Superseded' as const,
                    version: r.version.replace(' (Latest)', ' (Historical)').replace(' · Latest)', ' · Historical)'),
                  }
                : r,
            ),
          ]);
          setTenders((prev) =>
            prev.map((t) =>
              t.id === tenderId
                ? {
                    ...t,
                    analysisStatus: res.analysisStatus,
                    analysisNeedsRevalidation: false,
                    lastUpdated: res.run.completedAt,
                    activityHistory: [
                      {
                        id: `act-${Date.now()}`,
                        timestamp: res.run.completedAt,
                        actor: effectiveUser.name,
                        action: res.run.scopeType === 'selected_sections' ? 'Selected-Section Re-Analysis' : 'Compliance Analysis Executed',
                        detail: `${res.run.version} (${res.analysisMode}): ${res.run.findingsCount} finding(s), ${res.run.criticalCount} critical.`,
                      },
                      ...t.activityHistory,
                    ],
                  }
                : t,
            ),
          );
          setAnalyzingTenderId(null);
          appendAudit(
            res.run.scopeType === 'selected_sections' ? 'Re-Analyzed Selected Tender Sections' : 'Executed Full Compliance Analysis',
            tender.referenceNo,
            tender.departmentId,
            dept?.name ?? '',
            tender.analysisStatus,
            res.analysisStatus,
          );
          notify(
            `${res.run.scopeType === 'selected_sections' ? 'Section re-analysis' : 'Compliance scan'} complete for ${tender.referenceNo}: ${res.run.findingsCount} finding(s)`,
            'success',
          );
        })
        .catch((err) => {
          setAnalyzingTenderId(null);
          setTenders((prev) =>
            prev.map((t) => (t.id === tenderId ? { ...t, analysisStatus: tender.analysisStatus } : t)),
          );
          notify(`Analysis Error: ${err instanceof Error ? err.message : 'Execution failed'}`, 'error');
        });
      return true;
    }

    setTimeout(() => {
      const existing = findings.filter((f) => f.tenderId === tenderId);
      let generatedCount = existing.length;
      let criticalCount = existing.filter((f) => f.severity === 'Critical').length;
      if (existing.length === 0) {
        const newFindings = generateSimulatedFindingsForTender(tender);
        generatedCount = newFindings.length;
        criticalCount = newFindings.filter((f) => f.severity === 'Critical').length;
        setFindings((prev) => [...newFindings, ...prev]);
      }

      const priorCount = analysisRuns.filter((r) => r.tenderId === tenderId).length;
      const runVer = `Run v${priorCount + 1}.0 (Latest)`;
      const newRun: AnalysisRunRecord = {
        id: `run-${Date.now()}`,
        tenderId,
        version: runVer,
        initiatedBy: effectiveUser.name,
        startedAt: nowLabel(),
        completedAt: nowLabel(),
        status: 'Completed',
        findingsCount: generatedCount,
        criticalCount,
        summary: `Evaluated ${tender.documents.length} document(s) against active Knowledge Library rules; ${generatedCount} findings generated (${criticalCount} critical).`,
        isLatest: true,
      };
      setAnalysisRuns((prev) => [
        newRun,
        ...prev.map((r) =>
          r.tenderId === tenderId
            ? { ...r, isLatest: false, status: 'Superseded' as const, version: r.version.replace(' (Latest)', ' (Historical)') }
            : r,
        ),
      ]);

      setTenders((prev) =>
        prev.map((t) =>
          t.id === tenderId
            ? {
                ...t,
                analysisStatus: 'Review In Progress',
                analysisNeedsRevalidation: false,
                lastUpdated: nowLabel(),
                activityHistory: [
                  {
                    id: `act-${Date.now()}`,
                    timestamp: nowLabel(),
                    actor: effectiveUser.name,
                    action: 'Compliance Analysis Completed',
                    detail: `${runVer}: Evaluated ${t.documents.length} document(s); ${generatedCount} findings ready for human review.`,
                  },
                  ...t.activityHistory,
                ],
              }
            : t,
        ),
      );
      setAnalyzingTenderId(null);
      appendAudit('Ran Simulated Compliance Analysis', tender.referenceNo, tender.departmentId, dept?.name ?? '', tender.analysisStatus, 'Review In Progress');
      notify(`Simulated AI scan complete for ${tender.referenceNo}: ${generatedCount} findings ready`, 'success');
    }, 900);
    return true;
  };

  const updateFindingReview = (
    findingId: string,
    updates: {
      reviewerStatus?: ReviewerStatus;
      reviewerRemarks?: string;
      assignedReviewer?: string;
      description?: string;
      suggestedCorrection?: string;
    },
    menuContext = 'analysis-findings',
  ): boolean => {
    const target = findings.find((f) => f.id === findingId);
    if (!target) return false;
    const tender = tenders.find((t) => t.id === target.tenderId);
    if (!tender) return false;

    const needsApprove =
      updates.reviewerStatus === 'Accepted' ||
      updates.reviewerStatus === 'Rejected' ||
      updates.reviewerStatus === 'Closed';
    const requiredAction: PermissionAction = needsApprove ? 'approve' : 'edit';
    if (!assertAction(menuContext, requiredAction, tender.departmentId)) return false;

    const dept = departments.find((d) => d.id === tender.departmentId);
    const nextFindings = findings.map((f) => {
      if (f.id !== findingId) return f;
      const nextStatus = updates.reviewerStatus ?? f.reviewerStatus;
      return {
        ...f,
        ...updates,
        status: nextStatus === 'Rejected' || nextStatus === 'Closed' ? ('Pass' as const) : nextStatus === 'Accepted' ? ('Issue' as const) : f.status,
      };
    });
    setFindings(nextFindings);

    const tenderFindings = nextFindings.filter((f) => f.tenderId === tender.id);
    if (tenderFindings.length > 0 && tenderFindings.every((f) => ['Accepted', 'Rejected', 'Closed'].includes(f.reviewerStatus))) {
      setTenders((prev) =>
        prev.map((t) =>
          t.id === tender.id
            ? {
                ...t,
                analysisStatus: 'Approved',
                overdueReview: false,
                lastUpdated: nowLabel(),
                activityHistory: [
                  { id: `act-${Date.now()}`, timestamp: nowLabel(), actor: effectiveUser.name, action: 'Human Review Completed', detail: 'All findings reviewed and closed' },
                  ...t.activityHistory,
                ],
              }
            : t,
        ),
      );
    }

    appendAudit(
      `Updated Finding ${findingId}`,
      tender.referenceNo,
      tender.departmentId,
      dept?.name ?? '',
      target.reviewerStatus,
      updates.reviewerStatus ?? target.reviewerStatus,
    );
    if (backendOnline) {
      updateFindingReviewApi(effectiveUser.id, findingId, updates)
        .then((res) => {
          setFindings((prev) => prev.map((f) => (f.id === findingId ? res.finding : f)));
          notify(`Saved review decision for ${findingId} (${res.finding.reviewerStatus})`, 'success');
        })
        .catch((err) => {
          notify(`Backend Review Error: ${err instanceof Error ? err.message : 'Failed'}`, 'error');
        });
    } else {
      notify(`Updated ${findingId} (${updates.reviewerStatus ?? 'Saved'})`, 'success');
    }
    return true;
  };

  const addFindingComment = (findingId: string, text: string): boolean => {
    const target = findings.find((f) => f.id === findingId);
    const tender = tenders.find((t) => t.id === target?.tenderId);
    if (!target || !tender) return false;
    if (!assertAction('analysis-findings', 'edit', tender.departmentId)) return false;
    if (!text.trim()) return false;
    setFindings((prev) =>
      prev.map((f) =>
        f.id === findingId
          ? {
              ...f,
              comments: [
                ...f.comments,
                { id: `fc-${Date.now()}`, author: effectiveUser.name, role: effectiveUserRoles[0]?.name ?? 'User', timestamp: nowLabel(), text: text.trim() },
              ],
            }
          : f,
      ),
    );
    if (backendOnline) {
      addFindingCommentApi(effectiveUser.id, findingId, text.trim())
        .then((res) => {
          setFindings((prev) => prev.map((f) => (f.id === findingId ? res.finding : f)));
          notify('Comment saved to compliance finding', 'info');
        })
        .catch((err) => notify(`Comment Error: ${err instanceof Error ? err.message : 'Failed'}`, 'error'));
    } else {
      notify('Comment added to finding', 'info');
    }
    return true;
  };

  const addTenderComment = (tenderId: string, message: string): boolean => {
    const tender = tenders.find((t) => t.id === tenderId);
    if (!tender) return false;
    if (!assertAction('tender-list', 'edit', tender.departmentId)) return false;
    if (!message.trim()) return false;
    setTenders((prev) =>
      prev.map((t) =>
        t.id === tenderId
          ? {
              ...t,
              lastUpdated: nowLabel(),
              comments: [
                ...t.comments,
                { id: `tc-${Date.now()}`, author: effectiveUser.name, role: effectiveUserRoles[0]?.name ?? 'User', timestamp: nowLabel(), message: message.trim() },
              ],
            }
          : t,
      ),
    );
    notify('Review comment posted to tender record', 'info');
    return true;
  };

  const uploadSimulatedBidder = (
    tenderId: string,
    bidderName: string,
    fileName: string,
    fileObj?: File | null,
    envelopeType: 'Envelope-I' | 'Envelope-II' = 'Envelope-I',
    existingBidderId?: string,
  ): boolean => {
    const tender = tenders.find((t) => t.id === tenderId);
    if (!tender) return false;
    const allowedCreate = canDo('bidder-submissions', 'create') || canDo('bidder-list', 'create');
    if (!allowedCreate) {
      assertAction('bidder-submissions', 'create', tender.departmentId);
      return false;
    }
    if (!canAccessDept(tender.departmentId)) {
      assertAction('bidder-submissions', 'create', tender.departmentId);
      return false;
    }

    const dept = departments.find((d) => d.id === tender.departmentId);
    if (backendOnline && fileObj) {
      const form = new FormData();
      form.append('tender_id', tenderId);
      form.append('bidder_name', bidderName);
      form.append('envelope_type', envelopeType);
      if (existingBidderId) {
        form.append('bidder_id', existingBidderId);
      }
      form.append('file', fileObj);

      uploadBidderSubmissionApi(effectiveUser.id, form)
        .then((res) => {
          setBidders((prev) => {
            const exists = prev.some((x) => x.id === res.bidder.id);
            return exists ? prev.map((x) => (x.id === res.bidder.id ? res.bidder : x)) : [res.bidder, ...prev];
          });
          setTenders((prev) =>
            prev.map((t) =>
              t.id === tenderId
                ? {
                    ...t,
                    lastUpdated: nowLabel(),
                    activityHistory: [
                      {
                        id: `act-${Date.now()}`,
                        timestamp: nowLabel(),
                        actor: effectiveUser.name,
                        action: `Uploaded ${envelopeType} Bidder Document`,
                        detail: `${res.bidder.bidderName}: ${fileObj.name} extracted and mapped`,
                      },
                      ...t.activityHistory,
                    ],
                  }
                : t,
            ),
          );
          appendAudit(
            `Uploaded & Evaluated Bidder (${res.bidder.bidderName} · ${envelopeType})`,
            tender.referenceNo,
            tender.departmentId,
            dept?.name ?? '',
            'Pending',
            res.bidder.evaluationStatus,
          );
          notify(`Extracted & mapped 13 compliance checks for ${res.bidder.bidderName} (${envelopeType})`, 'success');
        })
        .catch((err) => notify(`Bidder Upload Error: ${err instanceof Error ? err.message : 'Failed'}`, 'error'));
      return true;
    }

    const countForTender = bidders.filter((b) => b.tenderId === tenderId).length;
    const newBidder = generateSimulatedBidderSubmission(tender, bidderName, fileName, countForTender);

    setBidders((prev) => [newBidder, ...prev]);
    setTenders((prev) =>
      prev.map((t) =>
        t.id === tenderId
          ? {
              ...t,
              lastUpdated: nowLabel(),
              activityHistory: [
                { id: `act-${Date.now()}`, timestamp: nowLabel(), actor: effectiveUser.name, action: 'Bidder Submission Uploaded', detail: `Uploaded ${bidderName} (${fileName})` },
                ...t.activityHistory,
              ],
            }
          : t,
      ),
    );
    appendAudit(`Uploaded & Evaluated Bidder (${bidderName})`, tender.referenceNo, tender.departmentId, dept?.name ?? '', 'Pending Submission', 'Completed (Simulated AI)');
    notify(`Simulated evaluation generated for ${bidderName}`, 'success');
    return true;
  };

  const deleteBidderSubmission = (bidderId: string): boolean => {
    const targetBidder = bidders.find((b) => b.id === bidderId);
    const tender = tenders.find((t) => t.id === targetBidder?.tenderId);
    if (!targetBidder || !tender) return false;
    if (!assertAction('bidder-list', 'delete', tender.departmentId)) return false;
    const dept = departments.find((d) => d.id === tender.departmentId);
    setBidders((prev) => prev.filter((b) => b.id !== bidderId));
    appendAudit(`Deleted Bidder Submission (${targetBidder.bidderName})`, tender.referenceNo, tender.departmentId, dept?.name ?? '', targetBidder.evaluationStatus, 'Removed');
    if (backendOnline) {
      deleteBidderApi(effectiveUser.id, bidderId).catch((err) => notify(`Delete Error: ${err instanceof Error ? err.message : 'Failed'}`, 'error'));
    }
    notify(`Removed bidder ${targetBidder.bidderName}`, 'info');
    return true;
  };

  const reevaluateBidder = (bidderId: string): boolean => {
    const targetBidder = bidders.find((b) => b.id === bidderId);
    const tender = tenders.find((t) => t.id === targetBidder?.tenderId);
    if (!targetBidder || !tender) return false;
    if (!assertAction('bidder-evaluation-matrix', 'edit', tender.departmentId)) return false;
    if (!backendOnline) {
      notify('Re-mapped bidder criteria (offline fallback mode)', 'info');
      return true;
    }
    reevaluateBidderApi(effectiveUser.id, bidderId)
      .then((res) => {
        setBidders((prev) => prev.map((b) => (b.id === bidderId ? res.bidder : b)));
        notify(`Re-mapped extracted Envelope-I evidence for ${targetBidder.bidderName}`, 'success');
      })
      .catch((err) => notify(`Re-evaluation Error: ${err instanceof Error ? err.message : 'Failed'}`, 'error'));
    return true;
  };

  const updateBidderCriterionDecision = (
    bidderId: string,
    criterionId: string,
    decision: ReviewerDecision,
    statusOverride?: BidderCriterionStatus,
    reviewerComment?: string,
  ): boolean => {
    const targetBidder = bidders.find((b) => b.id === bidderId);
    const tender = tenders.find((t) => t.id === targetBidder?.tenderId);
    if (!targetBidder || !tender) return false;
    const needsApprove = decision === 'Verified Pass' || decision === 'Accepted Exemption';
    if (!assertAction('bidder-evaluation-matrix', needsApprove ? 'approve' : 'edit', tender.departmentId)) return false;

    const dept = departments.find((d) => d.id === tender.departmentId);
    setBidders((prev) =>
      prev.map((b) => {
        if (b.id !== bidderId) return b;
        const updatedCriteria = b.criteria.map((c) => {
          if (c.id !== criterionId) return c;
          return {
            ...c,
            reviewerDecision: decision,
            reviewerComment: reviewerComment !== undefined ? reviewerComment : c.reviewerComment,
            status: statusOverride ?? (decision === 'Verified Pass' ? 'Pass' : decision === 'Clarification Sent' ? 'Clarification Required' : c.status),
          };
        });
        const passCount = updatedCriteria.filter((c) => c.status === 'Pass' || c.status === 'Not Applicable').length;
        const pct = Math.round((passCount / updatedCriteria.length) * 100);
        return {
          ...b,
          criteria: updatedCriteria,
          overallCompliancePct: pct,
          evaluationStatus: 'Under Human Review',
        };
      }),
    );
    appendAudit(`Updated Bidder Decision (${targetBidder.bidderName})`, tender.referenceNo, tender.departmentId, dept?.name ?? '', 'Pending', decision);
    if (backendOnline) {
      updateBidderCriterionApi(effectiveUser.id, bidderId, criterionId, {
        reviewerDecision: decision,
        status: statusOverride,
        reviewerComment,
      })
        .then((res) => {
          setBidders((prev) => prev.map((b) => (b.id === bidderId ? res.bidder : b)));
          notify(`Saved human criterion review: ${decision}`, 'success');
        })
        .catch((err) => notify(`Review Error: ${err instanceof Error ? err.message : 'Failed'}`, 'error'));
    } else {
      notify(`Reviewer decision recorded: ${decision}`, 'success');
    }
    return true;
  };

  const commitBidderHumanDecision = (
    bidderId: string,
    evaluationStatus: 'Under Human Review' | 'Clarification Awaited' | 'Approved',
    committeeNotes: string,
  ): boolean => {
    const targetBidder = bidders.find((b) => b.id === bidderId);
    const tender = tenders.find((t) => t.id === targetBidder?.tenderId);
    if (!targetBidder || !tender) return false;
    if (!assertAction('bidder-evaluation-matrix', evaluationStatus === 'Approved' ? 'approve' : 'edit', tender.departmentId)) {
      return false;
    }
    const dept = departments.find((d) => d.id === tender.departmentId);
    setBidders((prev) =>
      prev.map((b) =>
        b.id === bidderId ? { ...b, evaluationStatus, humanCommitteeNotes: committeeNotes } : b,
      ),
    );
    appendAudit(
      `Committee Decision (${targetBidder.bidderName} -> ${evaluationStatus})`,
      tender.referenceNo,
      tender.departmentId,
      dept?.name ?? '',
      targetBidder.evaluationStatus,
      evaluationStatus,
    );
    if (backendOnline) {
      commitBidderHumanDecisionApi(effectiveUser.id, bidderId, evaluationStatus, committeeNotes)
        .then((res) => {
          setBidders((prev) => prev.map((b) => (b.id === bidderId ? res.bidder : b)));
          notify(`Human Committee status updated: ${evaluationStatus}`, 'success');
        })
        .catch((err) => notify(`Committee Error: ${err instanceof Error ? err.message : 'Failed'}`, 'error'));
    } else {
      notify(`Human Committee decision saved: ${evaluationStatus}`, 'success');
    }
    return true;
  };

  const assignTask = (
    departmentId: string,
    tenderId: string,
    title: string,
    assignee: string,
    dueDate: string,
    priority: TaskAssignment['priority'],
  ): boolean => {
    if (!assertAction('dept-tasks', 'create', departmentId)) return false;
    const tender = tenders.find((t) => t.id === tenderId);
    const dept = departments.find((d) => d.id === departmentId);
    const taskRef = `TSK-2026-${String(tasks.length + 31).padStart(3, '0')}`;
    const newTask: TaskAssignment = {
      id: `tsk-${Date.now()}`,
      taskRef,
      tenderId,
      departmentId,
      title,
      assignee,
      assignedDate: '2026-12-20',
      dueDate,
      status: 'Pending',
      priority,
      remarks: [],
      history: [
        {
          id: `th-${Date.now()}`,
          timestamp: nowLabel(),
          actor: effectiveUser.name,
          action: 'Task Assigned',
          detail: `Assigned ${taskRef} to ${assignee} (${priority} priority, due ${dueDate}).`,
        },
      ],
    };
    setTasks((prev) => [newTask, ...prev]);
    appendAudit(`Assigned Task ${taskRef} to ${assignee}`, tender?.referenceNo ?? 'DEPT-TASK', departmentId, dept?.name ?? '', 'Unassigned', 'Assigned');
    if (backendOnline) {
      createWorkflowTaskApi(effectiveUser.id, { departmentId, tenderId, title, assignee, dueDate, priority })
        .then((res) => {
          setTasks((prev) => [res.task, ...prev.filter((x) => x.id !== newTask.id)]);
          refreshBackendData();
          notify(`Task ${res.task.taskRef} assigned to ${assignee}`, 'success');
        })
        .catch((err) => notify(`Task Error: ${err instanceof Error ? err.message : 'Failed'}`, 'error'));
    } else {
      notify(`Task ${taskRef} assigned to ${assignee}`, 'success');
    }
    return true;
  };

  const escalateDepartmentIssue = (departmentId: string, reason: string): boolean => {
    if (!assertAction('dept-tasks', 'edit', departmentId)) return false;
    const dept = departments.find((d) => d.id === departmentId);
    if (!dept) return false;
    setNotifications((prev) => [
      {
        id: `not-${Date.now()}`,
        title: `Escalation Logged: ${dept.name}`,
        detail: `${effectiveUser.name} escalated: ${reason}`,
        timestamp: 'Just now',
        severity: 'critical',
        read: false,
        targetRoute: '/department-workspace/tasks',
      },
      ...prev,
    ]);
    appendAudit(`Escalated Department Task (${reason})`, 'DEPT-ESC', departmentId, dept.name, 'Open', 'Escalated');
    if (backendOnline) {
      escalateDepartmentApi(effectiveUser.id, departmentId, reason)
        .then((res) => {
          setTasks((prev) => [res.task, ...prev]);
          refreshBackendData();
          notify(`Escalation logged & pushed to ${dept.headName} (${dept.name})`, 'warning');
        })
        .catch((err) => notify(`Escalation Error: ${err instanceof Error ? err.message : 'Failed'}`, 'error'));
    } else {
      notify(`Escalation notice sent to ${dept.headName} (${dept.name})`, 'warning');
    }
    return true;
  };

  const updateTaskStatus = (taskId: string, status: TaskAssignment['status']): boolean => {
    const task = tasks.find((t) => t.id === taskId);
    if (!task) return false;
    if (!assertAction('dept-tasks', 'edit', task.departmentId)) return false;
    const dept = departments.find((d) => d.id === task.departmentId);
    const tender = tenders.find((t) => t.id === task.tenderId);
    setTasks((prev) =>
      prev.map((t) =>
        t.id === taskId
          ? {
              ...t,
              status,
              history: [
                {
                  id: `th-${Date.now()}`,
                  timestamp: nowLabel(),
                  actor: effectiveUser.name,
                  action: 'Status Updated',
                  detail: `Changed status from ${t.status} to ${status}.`,
                },
                ...(t.history ?? []),
              ],
            }
          : t,
      ),
    );
    appendAudit(`Updated Task Status (${task.taskRef ?? task.id})`, tender?.referenceNo ?? 'DEPT-TASK', task.departmentId, dept?.name ?? '', task.status, status);
    if (backendOnline) {
      updateWorkflowTaskStatusApi(effectiveUser.id, taskId, status)
        .then((res) => {
          setTasks((prev) => prev.map((x) => (x.id === taskId ? res.task : x)));
          refreshBackendData();
          notify(`Task status saved: ${status}`, 'info');
        })
        .catch((err) => notify(`Task Status Error: ${err instanceof Error ? err.message : 'Failed'}`, 'error'));
    } else {
      notify(`Task status updated to ${status}`, 'info');
    }
    return true;
  };

  const reassignTask = (taskId: string, newAssignee: string, reason = ''): boolean => {
    const task = tasks.find((t) => t.id === taskId);
    if (!task) return false;
    if (!assertAction('dept-tasks', 'edit', task.departmentId)) return false;
    const dept = departments.find((d) => d.id === task.departmentId);
    const tender = tenders.find((t) => t.id === task.tenderId);
    const prevAssignee = task.assignee;
    setTasks((prev) =>
      prev.map((t) =>
        t.id === taskId
          ? {
              ...t,
              assignee: newAssignee,
              history: [
                {
                  id: `th-${Date.now()}`,
                  timestamp: nowLabel(),
                  actor: effectiveUser.name,
                  action: 'Task Reassigned',
                  detail: `Reassigned from ${prevAssignee} to ${newAssignee}${reason ? ` — ${reason}` : ''}.`,
                },
                ...(t.history ?? []),
              ],
            }
          : t,
      ),
    );
    appendAudit(`Reassigned Task (${task.taskRef ?? task.id})`, tender?.referenceNo ?? 'DEPT-TASK', task.departmentId, dept?.name ?? '', prevAssignee, newAssignee);
    if (backendOnline) {
      reassignWorkflowTaskApi(effectiveUser.id, taskId, newAssignee, reason)
        .then((res) => {
          setTasks((prev) => prev.map((x) => (x.id === taskId ? res.task : x)));
          refreshBackendData();
          notify(`Task reassigned to ${newAssignee}`, 'success');
        })
        .catch((err) => notify(`Reassign Error: ${err instanceof Error ? err.message : 'Failed'}`, 'error'));
    } else {
      notify(`Task reassigned to ${newAssignee}`, 'success');
    }
    return true;
  };

  const addTaskRemark = (taskId: string, text: string): boolean => {
    const task = tasks.find((t) => t.id === taskId);
    if (!task || !text.trim()) return false;
    if (!assertAction('dept-tasks', 'edit', task.departmentId)) return false;
    setTasks((prev) =>
      prev.map((t) =>
        t.id === taskId
          ? {
              ...t,
              remarks: [
                { id: `rm-${Date.now()}`, author: effectiveUser.name, timestamp: nowLabel(), text: text.trim() },
                ...(t.remarks ?? []),
              ],
              history: [
                {
                  id: `th-${Date.now()}`,
                  timestamp: nowLabel(),
                  actor: effectiveUser.name,
                  action: 'Remark Added',
                  detail: text.trim(),
                },
                ...(t.history ?? []),
              ],
            }
          : t,
      ),
    );
    if (backendOnline) {
      addWorkflowTaskRemarkApi(effectiveUser.id, taskId, text.trim())
        .then((res) => {
          setTasks((prev) => prev.map((x) => (x.id === taskId ? res.task : x)));
          notify('Task remark saved', 'success');
        })
        .catch((err) => notify(`Remark Error: ${err instanceof Error ? err.message : 'Failed'}`, 'error'));
    } else {
      notify('Added task remark', 'success');
    }
    return true;
  };

  const deleteTask = (taskId: string): boolean => {
    const task = tasks.find((t) => t.id === taskId);
    if (!task) return false;
    if (!assertAction('dept-tasks', 'delete', task.departmentId)) return false;
    setTasks((prev) => prev.filter((t) => t.id !== taskId));
    if (backendOnline) {
      deleteWorkflowTaskApi(effectiveUser.id, taskId)
        .then(() => {
          refreshBackendData();
          notify('Task deleted', 'info');
        })
        .catch((err) => notify(`Delete Error: ${err instanceof Error ? err.message : 'Failed'}`, 'error'));
    } else {
      notify('Task deleted', 'info');
    }
    return true;
  };

  const assignTenderToDepartment = (
    tenderId: string,
    departmentId: string,
    assignedOfficer?: string,
    note = '',
  ): boolean => {
    const tender = tenders.find((t) => t.id === tenderId);
    if (!tender) return false;
    const allowed = canDo('tender-list', 'edit') || canDo('dept-tasks', 'edit') || canDo('management-dashboard', 'create');
    if (!allowed) {
      assertAction('tender-list', 'edit', tender.departmentId);
      return false;
    }
    const targetDept = departments.find((d) => d.id === departmentId);
    if (!targetDept) return false;
    if (backendOnline) {
      assignTenderToDepartmentApi(effectiveUser.id, tenderId, departmentId, assignedOfficer, note)
        .then((res) => {
          refreshBackendData();
          notify(`Assigned ${res.referenceNo} to ${res.departmentName} (${res.assignedOfficer})`, 'success');
        })
        .catch((err) => notify(`Assign Error: ${err instanceof Error ? err.message : 'Failed'}`, 'error'));
    } else {
      setTenders((prev) =>
        prev.map((t) =>
          t.id === tenderId
            ? { ...t, departmentId, assignedOfficer: assignedOfficer || t.assignedOfficer, lastUpdated: nowLabel() }
            : t,
        ),
      );
      notify(`Assigned ${tender.referenceNo} to ${targetDept.name}`, 'success');
    }
    return true;
  };

  const resolveDeptIdForKb = (deptName: string): string => {
    if (deptName === 'All Departments') return accessibleDepartmentIds[0] ?? 'dept-proc';
    return departments.find((d) => d.name === deptName)?.id ?? accessibleDepartmentIds[0] ?? 'dept-proc';
  };

  const assertKbDocAction = (docDeptName: string, action: PermissionAction): boolean => {
    const specificDept = docDeptName === 'All Departments' ? undefined : departments.find((d) => d.name === docDeptName)?.id;
    return assertAction('kb-library', action, specificDept);
  };

  const addKnowledgeDoc = (doc: {
    name: string;
    docType: KnowledgeDocType;
    policyCategory?: string;
    ruleReference: string;
    issuingAuthority: string;
    jurisdiction: string;
    department: string;
    procurementCategories: string[];
    procurementMethod?: string;
    minValueCr?: number | null;
    maxValueCr?: number | null;
    supersedesPolicyRef?: string;
    applicableConditions?: string;
    exemptionsOrExclusions?: string;
    effectiveDate: string;
    expiryDate: string;
    version: string;
    owner: string;
    summary: string;
    fileName: string;
    fileFormat: DocumentFormat;
    keywords?: string[];
    fileObj?: File | null;
    submitForApproval?: boolean;
    initialStatus?: KnowledgeApprovalStatus;
  }): string | null => {
    if (!assertKbDocAction(doc.department, 'create')) return null;
    const newId = `kb-${Date.now()}`;
    const versionLabel = doc.version.trim() || 'v1.0';
    const deptId = resolveDeptIdForKb(doc.department);
    const actId = `act-${Date.now()}`;

    if (backendOnline && doc.fileObj) {
      const form = new FormData();
      form.append('file', doc.fileObj);
      form.append('name', doc.name);
      form.append('docType', doc.docType);
      form.append('policyCategory', doc.policyCategory ?? doc.docType);
      form.append('ruleReference', doc.ruleReference);
      form.append('issuingAuthority', doc.issuingAuthority);
      form.append('jurisdiction', doc.jurisdiction);
      form.append('department', doc.department);
      form.append('effectiveDate', doc.effectiveDate);
      form.append('expiryDate', doc.expiryDate);
      form.append('version', versionLabel);
      form.append('owner', doc.owner || effectiveUser.name);
      form.append('summary', doc.summary);
      form.append('procurementCategories', doc.procurementCategories.join(','));
      form.append('keywords', (doc.keywords ?? []).join(','));
      if (doc.minValueCr != null) form.append('minValueCr', String(doc.minValueCr));
      if (doc.maxValueCr != null) form.append('maxValueCr', String(doc.maxValueCr));
      if (doc.supersedesPolicyRef) form.append('supersedesPolicyRef', doc.supersedesPolicyRef);
      form.append('submitForApproval', doc.submitForApproval ? 'true' : 'false');

      uploadKnowledgeDocApi(effectiveUser.id, form)
        .then((created) => {
          setKnowledgeBase((prev) => [created, ...prev]);
          appendAudit(`Uploaded KB Document: ${created.name}`, created.ruleReference, deptId, created.department, 'New', created.processingStatus ?? 'Uploaded');
          notify(`Uploaded "${created.name}" — processing document in background...`, 'info');
        })
        .catch((err) => notify(`KB Upload Failed: ${err.message}`, 'error'));
      return 'pending-backend-id';
    }
    const targetInitialStatus: KnowledgeApprovalStatus =
      doc.initialStatus ?? (doc.submitForApproval ? 'Submitted for Review' : 'Draft');
    const newDoc: KnowledgeDocument = {
      id: newId,
      name: doc.name,
      docType: doc.docType,
      policyCategory: doc.policyCategory ?? doc.docType,
      issuingAuthority: doc.issuingAuthority,
      jurisdiction: doc.jurisdiction,
      department: doc.department,
      ruleReference: doc.ruleReference,
      effectiveDate: doc.effectiveDate,
      expiryDate: doc.expiryDate,
      version: versionLabel,
      approvalStatus: targetInitialStatus,
      minValueCr: doc.minValueCr ?? null,
      maxValueCr: doc.maxValueCr ?? null,
      supersedesPolicyRef: doc.supersedesPolicyRef ?? '',
      owner: doc.owner || effectiveUser.name,
      uploadedBy: effectiveUser.name,
      lastUpdated: '2026-12-18',
      fileName: doc.fileName,
      fileFormat: doc.fileFormat,
      procurementCategories: doc.procurementCategories.length > 0 ? doc.procurementCategories : ['All'],
      keywords: doc.keywords && doc.keywords.length > 0 ? doc.keywords : [doc.ruleReference, doc.docType, doc.department],
      summary: doc.summary,
      applicability: {
        applicableEntity: 'Gujarat Energy Limited (GEL)',
        procurementMethod: doc.procurementMethod || 'All Methods',
        minValueCr: doc.minValueCr ?? null,
        maxValueCr: doc.maxValueCr ?? null,
        locationJurisdiction: doc.jurisdiction,
        applicableConditions: doc.applicableConditions || `Applies to ${doc.department} under ${doc.jurisdiction} (${doc.ruleReference}).`,
        applicabilityRules: [],
        exemptionsOrExclusions: doc.exemptionsOrExclusions || 'Confirm thresholds and statutory carve-outs before marking active.',
        relatedRules: [],
        supersededRules: doc.supersedesPolicyRef ? [doc.supersedesPolicyRef] : [],
        supersedesPolicyRef: doc.supersedesPolicyRef ?? '',
        applicabilityStatus: 'Applicability Requires Review',
      },
      samplePages: [
        {
          pageNumber: 1,
          heading: `${doc.ruleReference} — Document Overview & Scope`,
          content: `${doc.name}\nIssuing Authority: ${doc.issuingAuthority}\nJurisdiction: ${doc.jurisdiction}\nEffective Date: ${doc.effectiveDate} | Review/Expiry: ${doc.expiryDate}\n\n1. Scope & Intent:\n${doc.summary}`,
        },
      ],
      versions: [
        {
          version: versionLabel,
          date: '2026-12-18',
          uploadedBy: effectiveUser.name,
          notes: `Initial ${doc.fileFormat} upload (${doc.fileName})`,
          approvalStatus: targetInitialStatus,
          effectiveDate: doc.effectiveDate,
          sampleContent: doc.summary,
        },
      ],
      approvalHistory: [],
      activityHistory: [
        {
          id: actId,
          timestamp: nowLabel(),
          actor: effectiveUser.name,
          action: `Policy Created (${targetInitialStatus})`,
          detail: `${doc.fileName} (${doc.fileFormat}) uploaded as ${versionLabel}.`,
        },
      ],
    };

    setKnowledgeBase((prev) => [newDoc, ...prev]);
    appendAudit(`Created Policy: ${doc.name}`, doc.ruleReference, deptId, doc.department, 'New', targetInitialStatus);
    notify(`"${doc.name}" saved as ${targetInitialStatus}`, 'success');
    return newId;
  };

  const submitKnowledgeForApproval = (docId: string, remarks = 'Metadata & applicability verified; submitted for compliance approval.'): boolean => {
    const target = knowledgeBase.find((d) => d.id === docId);
    if (!target) return false;
    if (!assertKbDocAction(target.department, 'edit')) return false;
    const deptId = resolveDeptIdForKb(target.department);
    const entryId = `ka-${Date.now()}`;

    setKnowledgeBase((prev) =>
      prev.map((d) =>
        d.id === docId
          ? {
              ...d,
              approvalStatus: 'Under Review',
              lastUpdated: '2026-12-18',
              versions: d.versions.map((v, idx) =>
                idx === 0 || v.version === d.version ? { ...v, approvalStatus: 'Under Review' } : v,
              ),
              approvalHistory: [
                {
                  id: entryId,
                  submittedBy: effectiveUser.name,
                  reviewer: 'Pending Reviewer Assignment',
                  submissionDate: '2026-12-18',
                  reviewDate: '-',
                  decision: 'Pending Review',
                  comments: remarks,
                  status: 'Under Review',
                },
                ...d.approvalHistory,
              ],
              activityHistory: [
                {
                  id: `act-${Date.now()}`,
                  timestamp: nowLabel(),
                  actor: effectiveUser.name,
                  action: 'Submitted for Approval',
                  detail: remarks,
                },
                ...d.activityHistory,
              ],
            }
          : d,
      ),
    );
    setNotifications((prev) => [
      {
        id: `not-${Date.now()}`,
        title: `KB Approval Requested: ${target.ruleReference}`,
        detail: `${effectiveUser.name} submitted "${target.name}" (${target.version}) for review.`,
        timestamp: 'Just now',
        severity: 'warning',
        read: false,
        targetRoute: `/knowledge-base/view/${docId}/approval`,
      },
      ...prev,
    ]);
    appendAudit(`Submitted KB Document for Approval: ${target.name}`, target.ruleReference, deptId, target.department, target.approvalStatus, 'Under Review');
    notify(`${target.ruleReference} submitted for approval`, 'success');
    if (backendOnline) {
      submitKnowledgeApi(effectiveUser.id, docId)
        .then((updated) => setKnowledgeBase((prev) => prev.map((d) => (d.id === docId ? updated : d))))
        .catch((err) => notify(`Backend Error: ${err.message}`, 'error'));
    }
    return true;
  };

  const reviewKnowledgeDoc = (
    docId: string,
    decision: 'Approved' | 'Active' | 'Rejected' | 'Clarification Requested' | 'Superseded' | 'Expired' | 'Archived',
    comments: string,
  ): boolean => {
    const target = knowledgeBase.find((d) => d.id === docId);
    if (!target) return false;
    if (!assertKbDocAction(target.department, 'approve')) return false;
    const deptId = resolveDeptIdForKb(target.department);
    const prevStatus = target.approvalStatus;
    const cleanComments = comments.trim() || (decision === 'Approved' ? 'Verified against GEL governance standards.' : 'Requires revision.');

    setKnowledgeBase((prev) =>
      prev.map((d) => {
        if (d.id !== docId) return d;
        const hasPendingEntry = d.approvalHistory.some((h) => h.status === 'Under Review');
        const nextHistory = hasPendingEntry
          ? d.approvalHistory.map((h, idx) =>
              idx === 0 && h.status === 'Under Review'
                ? {
                    ...h,
                    reviewer: effectiveUser.name,
                    reviewDate: '2026-12-18',
                    decision:
                      decision === 'Approved'
                        ? 'Approved as Active Authoritative Rule'
                        : decision === 'Rejected'
                          ? 'Rejected'
                          : 'Clarification Requested',
                    comments: cleanComments,
                    status: decision,
                  }
                : h,
            )
          : [
              {
                id: `ka-${Date.now()}`,
                submittedBy: d.uploadedBy,
                reviewer: effectiveUser.name,
                submissionDate: d.lastUpdated,
                reviewDate: '2026-12-18',
                decision:
                  decision === 'Approved'
                    ? 'Approved as Active Authoritative Rule'
                    : decision === 'Rejected'
                      ? 'Rejected'
                      : 'Clarification Requested',
                comments: cleanComments,
                status: decision,
              },
              ...d.approvalHistory,
            ];

        return {
          ...d,
          approvalStatus: decision,
          lastUpdated: '2026-12-18',
          applicability:
            decision === 'Approved' && d.applicability.applicabilityStatus === 'Applicability Requires Review'
              ? { ...d.applicability, applicabilityStatus: 'Applicable' }
              : d.applicability,
          versions: d.versions.map((v, idx) =>
            idx === 0 || v.version === d.version ? { ...v, approvalStatus: decision } : v,
          ),
          approvalHistory: nextHistory,
          activityHistory: [
            {
              id: `act-${Date.now()}`,
              timestamp: nowLabel(),
              actor: effectiveUser.name,
              action: `Reviewer Decision: ${decision}`,
              detail: cleanComments,
            },
            ...d.activityHistory,
          ],
        };
      }),
    );

    appendAudit(`KB Review (${decision}): ${target.name}`, target.ruleReference, deptId, target.department, prevStatus, decision);
    notify(
      decision === 'Approved'
        ? `${target.ruleReference} approved and activated as authoritative knowledge source`
        : `${target.ruleReference} marked as ${decision}`,
      decision === 'Approved' ? 'success' : 'warning',
    );
    if (backendOnline) {
      reviewKnowledgeApi(effectiveUser.id, docId, decision, cleanComments)
        .then((updated) => setKnowledgeBase((prev) => prev.map((d) => (d.id === docId ? updated : d))))
        .catch((err) => notify(`Backend Error: ${err.message}`, 'error'));
    }
    return true;
  };

  const updateKnowledgeApplicability = (
    docId: string,
    updates: Partial<KnowledgeApplicability> & {
      department?: string;
      jurisdiction?: string;
      issuingAuthority?: string;
      effectiveDate?: string;
      expiryDate?: string;
      procurementCategories?: string[];
    },
  ): boolean => {
    const target = knowledgeBase.find((d) => d.id === docId);
    if (!target) return false;
    if (!assertKbDocAction(target.department, 'edit')) return false;
    const deptId = resolveDeptIdForKb(updates.department ?? target.department);
    const {
      department,
      jurisdiction,
      issuingAuthority,
      effectiveDate,
      expiryDate,
      procurementCategories,
      ...appFields
    } = updates;

    setKnowledgeBase((prev) =>
      prev.map((d) =>
        d.id === docId
          ? {
              ...d,
              department: department ?? d.department,
              jurisdiction: jurisdiction ?? d.jurisdiction,
              issuingAuthority: issuingAuthority ?? d.issuingAuthority,
              effectiveDate: effectiveDate ?? d.effectiveDate,
              expiryDate: expiryDate ?? d.expiryDate,
              procurementCategories: procurementCategories ?? d.procurementCategories,
              lastUpdated: '2026-12-18',
              applicability: { ...d.applicability, ...appFields },
              activityHistory: [
                {
                  id: `act-${Date.now()}`,
                  timestamp: nowLabel(),
                  actor: effectiveUser.name,
                  action: 'Updated Applicability & Rule Mapping',
                  detail: `Applicability set to "${appFields.applicabilityStatus ?? d.applicability.applicabilityStatus}" for ${department ?? d.department}.`,
                },
                ...d.activityHistory,
              ],
            }
          : d,
      ),
    );
    appendAudit(`Updated KB Applicability: ${target.name}`, target.ruleReference, deptId, department ?? target.department, target.applicability.applicabilityStatus, appFields.applicabilityStatus ?? target.applicability.applicabilityStatus);
    notify(`Updated applicability mapping for ${target.ruleReference}`, 'success');
    if (backendOnline) {
      updateKnowledgeApplicabilityApi(effectiveUser.id, docId, {
        applicableEntity: updates.applicableEntity ?? target.applicability.applicableEntity,
        procurementMethod: updates.procurementMethod ?? target.applicability.procurementMethod,
        applicableConditions: updates.applicableConditions ?? target.applicability.applicableConditions,
        exemptionsOrExclusions: updates.exemptionsOrExclusions ?? target.applicability.exemptionsOrExclusions,
        relatedRules: updates.relatedRules ?? target.applicability.relatedRules,
        supersededRules: updates.supersededRules ?? target.applicability.supersededRules,
        applicabilityStatus: updates.applicabilityStatus ?? target.applicability.applicabilityStatus,
        department,
        jurisdiction,
        issuingAuthority,
        effectiveDate,
        procurementCategories,
      })
        .then((updated) => setKnowledgeBase((prev) => prev.map((d) => (d.id === docId ? updated : d))))
        .catch((err) => notify(`Backend Error: ${err.message}`, 'error'));
    }
    return true;
  };

  const updateKnowledgeDoc = (docId: string, updates: Partial<KnowledgeDocument>): boolean => {
    const target = knowledgeBase.find((d) => d.id === docId);
    if (!target) return false;
    if (!assertKbDocAction(target.department, 'edit')) return false;
    const deptId = resolveDeptIdForKb(updates.department ?? target.department);
    setKnowledgeBase((prev) =>
      prev.map((d) =>
        d.id === docId
          ? {
              ...d,
              ...updates,
              lastUpdated: '2026-12-18',
              activityHistory: [
                {
                  id: `act-${Date.now()}`,
                  timestamp: nowLabel(),
                  actor: effectiveUser.name,
                  action: 'Updated Document Metadata',
                  detail: 'Edited document metadata fields.',
                },
                ...d.activityHistory,
              ],
            }
          : d,
      ),
    );
    appendAudit(`Updated KB Metadata: ${target.name}`, target.ruleReference, deptId, updates.department ?? target.department, target.approvalStatus, updates.approvalStatus ?? target.approvalStatus);
    notify(`Updated metadata for ${target.ruleReference}`, 'success');
    if (backendOnline) {
      updateKnowledgeMetadataApi(effectiveUser.id, docId, updates)
        .then((updated) => setKnowledgeBase((prev) => prev.map((d) => (d.id === docId ? updated : d))))
        .catch((err) => notify(`Backend Error: ${err.message}`, 'error'));
    }
    return true;
  };

  const deleteKnowledgeDoc = (docId: string): boolean => {
    const target = knowledgeBase.find((d) => d.id === docId);
    if (!target) return false;
    if (!assertKbDocAction(target.department, 'delete')) return false;
    const deptId = resolveDeptIdForKb(target.department);
    setKnowledgeBase((prev) => prev.filter((d) => d.id !== docId));
    appendAudit(`Deleted KB Document: ${target.name}`, target.ruleReference, deptId, target.department, target.approvalStatus, 'Deleted');
    notify(`Removed ${target.ruleReference}`, 'info');
    return true;
  };

  const updateKnowledgeStatus = (docId: string, status: KnowledgeApprovalStatus): boolean => {
    const target = knowledgeBase.find((d) => d.id === docId);
    if (!target) return false;
    const reqAction: PermissionAction = status === 'Retired' ? 'delete' : 'approve';
    if (!assertKbDocAction(target.department, reqAction)) return false;
    const deptId = resolveDeptIdForKb(target.department);
    setKnowledgeBase((prev) =>
      prev.map((d) =>
        d.id === docId
          ? {
              ...d,
              approvalStatus: status,
              lastUpdated: '2026-12-18',
              activityHistory: [
                {
                  id: `act-${Date.now()}`,
                  timestamp: nowLabel(),
                  actor: effectiveUser.name,
                  action: `Document Status Changed to ${status}`,
                  detail: status === 'Retired' ? 'Retired from active compliance retrieval while preserving historical references.' : `Status updated to ${status}.`,
                },
                ...d.activityHistory,
              ],
            }
          : d,
      ),
    );
    appendAudit(`KB Status Changed (${target.name})`, target.ruleReference, deptId, target.department, target.approvalStatus, status);
    notify(`${target.ruleReference} marked as ${status}`, status === 'Retired' ? 'warning' : 'success');
    if (backendOnline && status === 'Retired') {
      reviewKnowledgeApi(effectiveUser.id, docId, 'Retired', 'Retired from active knowledge retrieval.')
        .then((updated) => setKnowledgeBase((prev) => prev.map((d) => (d.id === docId ? updated : d))))
        .catch((err) => notify(`Backend Error: ${err.message}`, 'error'));
    }
    return true;
  };

  const addKnowledgeVersion = (
    docId: string,
    payload: {
      version: string;
      effectiveDate: string;
      notes: string;
      fileName?: string;
      sampleContent?: string;
      fileObj?: File | null;
    },
  ): boolean => {
    const target = knowledgeBase.find((d) => d.id === docId);
    if (!target) return false;
    if (!assertKbDocAction(target.department, 'create')) return false;
    const deptId = resolveDeptIdForKb(target.department);
    const ver = payload.version.trim();
    if (!ver) return false;

    if (backendOnline && payload.fileObj) {
      const form = new FormData();
      form.append('file', payload.fileObj);
      form.append('version', ver);
      form.append('effectiveDate', payload.effectiveDate || target.effectiveDate);
      form.append('notes', payload.notes);
      uploadKnowledgeVersionApi(effectiveUser.id, docId, form)
        .then((updated) => {
          setKnowledgeBase((prev) => prev.map((d) => (d.id === docId ? updated : d)));
          appendAudit(`Added KB Version ${ver}`, target.ruleReference, deptId, target.department, target.version, `${ver} (Uploaded)`);
          notify(`Uploaded version ${ver} — processing document in background...`, 'info');
        })
        .catch((err) => notify(`Version Upload Failed: ${err.message}`, 'error'));
      return true;
    }

    setKnowledgeBase((prev) =>
      prev.map((d) => {
        if (d.id !== docId) return d;
        const newPage = payload.sampleContent?.trim()
          ? [
              ...d.samplePages,
              {
                pageNumber: d.samplePages.length + 1,
                heading: `${ver} Amendment Extract`,
                content: payload.sampleContent.trim(),
              },
            ]
          : d.samplePages;
        return {
          ...d,
          version: ver,
          effectiveDate: payload.effectiveDate || d.effectiveDate,
          approvalStatus: 'Uploaded',
          lastUpdated: '2026-12-18',
          fileName: payload.fileName?.trim() || d.fileName,
          samplePages: newPage,
          versions: [
            {
              version: ver,
              date: '2026-12-18',
              uploadedBy: effectiveUser.name,
              notes: payload.notes,
              approvalStatus: 'Uploaded',
              effectiveDate: payload.effectiveDate || d.effectiveDate,
              sampleContent: payload.sampleContent?.trim() || payload.notes,
            },
            ...d.versions,
          ],
          activityHistory: [
            {
              id: `act-${Date.now()}`,
              timestamp: nowLabel(),
              actor: effectiveUser.name,
              action: `Uploaded New Version ${ver}`,
              detail: `${payload.notes} (Previous versions preserved; submit ${ver} for approval to activate).`,
            },
            ...d.activityHistory,
          ],
        };
      }),
    );
    appendAudit(`Added KB Version ${ver}`, target.ruleReference, deptId, target.department, target.version, `${ver} (Uploaded)`);
    notify(`Uploaded version ${ver} of ${target.ruleReference} — submit for approval to activate`, 'success');
    return true;
  };

  const saveChatSession = (tenderRef: string, title: string, messages: ChatMessage[], documentName?: string) => {
    const now = nowLabel();
    setChatSessions((prev) => [
      {
        id: `chat-${Date.now()}`,
        tenderRef,
        documentName,
        userName: effectiveUser.name,
        title,
        timestamp: now,
        createdAt: now,
        lastActivity: now,
        status: 'Saved',
        messages,
      },
      ...prev.slice(0, 14),
    ]);
  };

  const deleteChatSession = (sessionId: string) => {
    if (!assertAction('ai-history', 'delete')) return;
    setChatSessions((prev) => prev.filter((c) => c.id !== sessionId));
    notify('Conversation removed from history', 'info');
  };

  const recordExportAudit = (reportName: string, tenderRef = 'REPORT-EXPORT') => {
    appendAudit(`Exported ${reportName}`, tenderRef, accessibleDepartmentIds[0] ?? 'dept-elec', accessibleDepartments[0]?.name ?? 'GEL', 'Generated', 'Exported');
  };

  const markNotificationRead = (id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
  };

  const markAllNotificationsRead = () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  };

  return (
    <AppStateContext.Provider
      value={{
        isAuthenticated,
        loggedInUser,
        effectiveUser,
        effectiveUserRoles,
        isPreviewMode,
        effectivePermissions,
        sidebarItems,
        activeRoute,
        isCurrentRouteAllowed,
        users,
        roles,
        departments,
        accessibleDepartments,
        accessibleDepartmentIds,
        selectedDepartmentId,
        selectedTenderId,
        tenderListFilters,
        setTenderListFilters,
        kbListFilters,
        setKbListFilters,
        findingsFilterPreset,
        setFindingsFilterPreset,
        documentPreviewFocus,
        setDocumentPreviewFocus,
        backendOnline,
        integrationStatus,
        refreshBackendData,
        allTenders: tenders,
        scopedTenders,
        scopedFindings,
        scopedBidders,
        scopedTasks,
        scopedAnalysisRuns,
        scopedAuditLogs,
        allAuditLogs: auditLogs,
        departmentMetrics,
        knowledgeBase,
        scopedKnowledgeBase,
        activeAuthoritativeKnowledgeDocs,
        policyDashboardStats,
        notifications,
        chatSessions,
        toasts,
        analyzingTenderId,
        backendDashboard,
        canViewMenu,
        canDo,
        canAccessDept,
        authenticateUser,
        loginAsUser,
        logout,
        switchDemoUser,
        startPreviewAsUser,
        exitPreviewMode,
        navigateToRoute,
        setSelectedDepartmentId,
        setSelectedTenderId,
        resetDemoData,
        createUser,
        updateUser,
        deleteUser,
        createRole,
        updateRole,
        deleteRole,
        createDepartment,
        updateDepartment,
        registerExistingTender,
        updateTenderMetadata,
        deleteTenderRecord,
        updateTenderClassification,
        extractTenderConditions,
        evaluateTenderPolicies,
        decideTenderPolicy,
        addTenderCondition,
        updateTenderCondition,
        resolvePolicyConflict,
        uploadTenderDocument,
        uploadTenderDocumentsBatch,
        deleteTenderDocument,
        runSimulatedAnalysis,
        updateFindingReview,
        addFindingComment,
        addTenderComment,
        uploadSimulatedBidder,
        deleteBidderSubmission,
        reevaluateBidder,
        updateBidderCriterionDecision,
        commitBidderHumanDecision,
        assignTask,
        escalateDepartmentIssue,
        updateTaskStatus,
        reassignTask,
        addTaskRemark,
        deleteTask,
        assignTenderToDepartment,
        addKnowledgeDoc,
        submitKnowledgeForApproval,
        reviewKnowledgeDoc,
        updateKnowledgeApplicability,
        updateKnowledgeDoc,
        deleteKnowledgeDoc,
        updateKnowledgeStatus,
        addKnowledgeVersion,
        saveChatSession,
        deleteChatSession,
        markNotificationRead,
        markAllNotificationsRead,
        recordExportAudit,
        notify,
      }}
    >
      {children}
    </AppStateContext.Provider>
  );
};

export function useAppState() {
  const ctx = useContext(AppStateContext);
  if (!ctx) throw new Error('useAppState must be used within AppStateProvider');
  return ctx;
}
