import { ModuleDefinition, PermissionAction } from '../types';

/**
 * Centralized Menu & Submenu Catalog ordered sequentially along the user's
 * procurement compliance journey:
 * 1. Overview & Workspace -> 2. Knowledge Base -> 3. Compliance Workflow -> 4. GEL Urja Sahayak -> 5. Governance & Admin
 */
export const MENU_CATALOG: ModuleDefinition[] = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    journeyStage: '1. Overview & Workspace',
    iconName: 'LayoutDashboard',
    route: '/dashboard',
    submenus: [
      {
        id: 'management-dashboard',
        parentId: 'dashboard',
        label: 'Management Dashboard',
        route: '/dashboard/management',
        supportedActions: ['view', 'create', 'export'],
      },
      {
        id: 'department-dashboard',
        parentId: 'dashboard',
        label: 'Department Dashboard',
        route: '/dashboard/department',
        supportedActions: ['view', 'create', 'export'],
      },
    ],
  },
  {
    id: 'department-workspace',
    label: 'Department Workspace',
    journeyStage: '1. Overview & Workspace',
    iconName: 'Building2',
    route: '/department-workspace',
    submenus: [
      {
        id: 'dept-overview',
        parentId: 'department-workspace',
        label: 'Department Overview',
        route: '/department-workspace/overview',
        supportedActions: ['view', 'export'],
      },
      {
        id: 'dept-members',
        parentId: 'department-workspace',
        label: 'Department Members',
        route: '/department-workspace/members',
        supportedActions: ['view', 'edit'],
      },
      {
        id: 'dept-tasks',
        parentId: 'department-workspace',
        label: 'Department Tasks',
        route: '/department-workspace/tasks',
        supportedActions: ['view', 'create', 'edit', 'delete'],
      },
    ],
  },
  {
    id: 'knowledge-base',
    label: 'Knowledge Base',
    journeyStage: '2. Knowledge Base',
    iconName: 'BookOpen',
    route: '/knowledge-base',
    submenus: [
      {
        id: 'kb-library',
        parentId: 'knowledge-base',
        label: 'Knowledge Library',
        route: '/knowledge-base/library',
        supportedActions: ['view', 'create', 'edit', 'delete', 'approve', 'export'],
      },
    ],
  },
  {
    id: 'tenders',
    label: 'Tender Management',
    journeyStage: '3. Compliance Workflow',
    iconName: 'FolderKanban',
    route: '/tenders',
    submenus: [
      {
        id: 'tender-list',
        parentId: 'tenders',
        label: 'Tender List',
        route: '/tenders/list',
        supportedActions: ['view', 'create', 'edit', 'delete', 'export'],
      },
    ],
  },
  {
    id: 'compliance-analysis',
    label: 'Tender Analysis',
    journeyStage: '3. Compliance Workflow',
    iconName: 'FileSearch',
    route: '/analysis',
    submenus: [
      {
        id: 'analysis-overview',
        parentId: 'compliance-analysis',
        label: 'Compliance Analysis',
        route: '/analysis/overview',
        supportedActions: ['view', 'create', 'export'],
      },
      {
        id: 'analysis-findings',
        parentId: 'compliance-analysis',
        label: 'Findings',
        route: '/analysis/findings',
        supportedActions: ['view', 'edit', 'approve', 'export'],
      },
      {
        id: 'analysis-rules',
        parentId: 'compliance-analysis',
        label: 'Rule References',
        route: '/analysis/rules',
        supportedActions: ['view', 'export'],
      },
      {
        id: 'analysis-history',
        parentId: 'compliance-analysis',
        label: 'Analysis History',
        route: '/analysis/history',
        supportedActions: ['view', 'export'],
      },
    ],
  },
  {
    id: 'bidder-evaluation',
    label: 'Bidder Evaluation',
    journeyStage: '3. Compliance Workflow',
    iconName: 'Users',
    route: '/bidders',
    submenus: [
      {
        id: 'bidder-list',
        parentId: 'bidder-evaluation',
        label: 'Bidder List',
        route: '/bidders/list',
        supportedActions: ['view', 'create', 'delete', 'export'],
      },
      {
        id: 'bidder-submissions',
        parentId: 'bidder-evaluation',
        label: 'Bidder Submissions',
        route: '/bidders/submissions',
        supportedActions: ['view', 'create', 'edit', 'delete'],
      },
      {
        id: 'bidder-evaluation-matrix',
        parentId: 'bidder-evaluation',
        label: 'Bidder Evaluation',
        route: '/bidders/evaluation',
        supportedActions: ['view', 'edit', 'approve', 'export'],
      },
      {
        id: 'bidder-comparison',
        parentId: 'bidder-evaluation',
        label: 'Bidder Comparison',
        route: '/bidders/comparison',
        supportedActions: ['view', 'export'],
      },
    ],
  },
  {
    id: 'review-workbench',
    label: 'Review Management',
    journeyStage: '3. Compliance Workflow',
    iconName: 'ClipboardCheck',
    route: '/reviews',
    submenus: [
      {
        id: 'review-pending',
        parentId: 'review-workbench',
        label: 'Pending Reviews',
        route: '/reviews/pending',
        supportedActions: ['view', 'edit', 'approve', 'export'],
      },
      {
        id: 'review-approval',
        parentId: 'review-workbench',
        label: 'Approval Queue',
        route: '/reviews/approval',
        supportedActions: ['view', 'edit', 'approve', 'export'],
      },
      {
        id: 'review-history',
        parentId: 'review-workbench',
        label: 'Review History',
        route: '/reviews/history',
        supportedActions: ['view', 'export'],
      },
    ],
  },
  {
    id: 'reports-audit',
    label: 'Reports',
    journeyStage: '3. Compliance Workflow',
    iconName: 'FileBarChart2',
    route: '/reports',
    submenus: [
      {
        id: 'report-compliance',
        parentId: 'reports-audit',
        label: 'Compliance Reports',
        route: '/reports/compliance',
        supportedActions: ['view', 'export'],
      },
      {
        id: 'report-bidder',
        parentId: 'reports-audit',
        label: 'Bidder Reports',
        route: '/reports/bidder',
        supportedActions: ['view', 'export'],
      },
      {
        id: 'report-department',
        parentId: 'reports-audit',
        label: 'Department Reports',
        route: '/reports/department',
        supportedActions: ['view', 'export'],
      },
      {
        id: 'report-audit',
        parentId: 'reports-audit',
        label: 'Audit Reports',
        route: '/reports/audit',
        supportedActions: ['view', 'export'],
      },
    ],
  },
  {
    id: 'ai-assistant',
    label: 'GEL Urja Sahayak',
    journeyStage: '4. GEL Urja Sahayak',
    iconName: 'MessageSquareText',
    route: '/ai-assistant',
    submenus: [
      {
        id: 'ai-chat',
        parentId: 'ai-assistant',
        label: 'Urja Samvaad',
        route: '/ai-assistant/chat',
        supportedActions: ['view', 'create', 'export'],
      },
      {
        id: 'ai-history',
        parentId: 'ai-assistant',
        label: 'Conversation History',
        route: '/ai-assistant/history',
        supportedActions: ['view', 'delete', 'export'],
      },
    ],
  },
  {
    id: 'administration',
    label: 'Administration',
    journeyStage: '5. Governance & Admin',
    iconName: 'ShieldCheck',
    route: '/admin',
    submenus: [
      {
        id: 'admin-departments',
        parentId: 'administration',
        label: 'Department Management',
        route: '/admin/departments',
        supportedActions: ['view', 'create', 'edit', 'delete'],
      },
      {
        id: 'admin-users',
        parentId: 'administration',
        label: 'User Management',
        route: '/admin/users',
        supportedActions: ['view', 'create', 'edit', 'delete'],
      },
      {
        id: 'admin-roles',
        parentId: 'administration',
        label: 'Role Management',
        route: '/admin/roles',
        supportedActions: ['view', 'create', 'edit', 'delete'],
      },
      {
        id: 'admin-permissions',
        parentId: 'administration',
        label: 'Menu Permissions',
        route: '/admin/permissions',
        supportedActions: ['view', 'edit'],
      },
      {
        id: 'admin-access-mapping',
        parentId: 'administration',
        label: 'User Access Mapping',
        route: '/admin/access-mapping',
        supportedActions: ['view', 'edit'],
      },
      {
        id: 'admin-audit',
        parentId: 'administration',
        label: 'Audit Logs',
        route: '/admin/audit',
        supportedActions: ['view', 'export'],
      },
    ],
  },
];

export const ALL_SUBMENUS = MENU_CATALOG.flatMap((m) => m.submenus);

export function fullPermissionsForAllMenus(): { menuId: string; actions: PermissionAction[] }[] {
  return ALL_SUBMENUS.map((sub) => ({
    menuId: sub.id,
    actions: [...sub.supportedActions],
  }));
}
