import { fullPermissionsForAllMenus } from '../config/menuCatalog';
import {
  AnalysisRunRecord,
  AuditLogEntry,
  BidderSubmission,
  ComplianceFinding,
  Department,
  KnowledgeDocument,
  NotificationItem,
  Role,
  TaskAssignment,
  Tender,
  User,
} from '../types';

export const INITIAL_DEPARTMENTS: Department[] = [];

export const INITIAL_ROLES: Role[] = [
  {
    id: 'role-super-admin',
    name: 'Super Administrator',
    description:
      'Full organization-wide access including Administration, Role & Permission Management, and User Access Preview.',
    isSystemDefault: true,
    permissions: fullPermissionsForAllMenus().filter((p) => p.menuId !== 'department-dashboard'),
  },
];

export const INITIAL_USERS: User[] = [
  {
    id: 'usr-super',
    name: 'Rajeshwar Mehta',
    title: 'Super Administrator — Procurement Governance',
    email: 'superadmin@gujarat-energy.com',
    initials: 'RM',
    employeeCode: 'GEL-1002',
    departmentIds: [],
    roleIds: ['role-super-admin'],
    status: 'active',
    orgWideAccess: true,
  },
];

export const INITIAL_TENDERS: Tender[] = [];

export const INITIAL_FINDINGS: ComplianceFinding[] = [];

export const INITIAL_BIDDERS: BidderSubmission[] = [];

export const INITIAL_KNOWLEDGE_BASE: KnowledgeDocument[] = [];

export const INITIAL_TASKS: TaskAssignment[] = [];

export const INITIAL_ANALYSIS_RUNS: AnalysisRunRecord[] = [];

export const INITIAL_NOTIFICATIONS: NotificationItem[] = [];

export const INITIAL_AUDIT_LOGS: AuditLogEntry[] = [];

export const AI_SAMPLE_PROMPTS: Array<{ id: string; label: string; tenderRef: string; query: string }> = [];
