import { ALL_SUBMENUS, MENU_CATALOG } from '../config/menuCatalog';
import {
  Department,
  MenuPermission,
  ModuleDefinition,
  ModuleId,
  PermissionAction,
  Role,
  SubmenuDefinition,
  User,
} from '../types';

export interface DynamicSidebarItem {
  module: ModuleDefinition;
  visibleSubmenus: SubmenuDefinition[];
}

export type EffectivePermissionMap = Record<string, Set<PermissionAction>>;

/**
 * Resolve all active Role objects assigned to a user.
 */
export function getUserRoles(user: User | null | undefined, roles: Role[]): Role[] {
  if (!user) return [];
  const roleSet = new Set(user.roleIds);
  return roles.filter((r) => roleSet.has(r.id));
}

/**
 * Combine MenuPermissions across multiple roles using OR-based inheritance.
 */
export function combineRolePermissions(assignedRoles: Role[]): EffectivePermissionMap {
  const map: EffectivePermissionMap = {};
  for (const role of assignedRoles) {
    for (const perm of role.permissions) {
      if (!map[perm.menuId]) {
        map[perm.menuId] = new Set<PermissionAction>();
      }
      for (const action of perm.actions) {
        map[perm.menuId].add(action);
      }
    }
  }
  return map;
}

/**
 * Calculate effective permissions for a user. Inactive users receive empty permissions.
 */
export function calculateEffectivePermissions(user: User | null | undefined, roles: Role[]): EffectivePermissionMap {
  if (!user || user.status !== 'active') {
    return {};
  }
  const assignedRoles = getUserRoles(user, roles);
  return combineRolePermissions(assignedRoles);
}

/**
 * Check if effective permissions allow viewing a specific menu/submenu ID.
 */
export function canAccessMenu(effective: EffectivePermissionMap, menuId: string): boolean {
  const actions = effective[menuId];
  return Boolean(actions && actions.has('view'));
}

/**
 * Check if effective permissions allow a specific action on a submenu ID.
 * Note: Non-view actions require both the specific action and 'view' access on that menu.
 */
export function canPerformAction(
  effective: EffectivePermissionMap,
  menuId: string,
  action: PermissionAction,
): boolean {
  const actions = effective[menuId];
  if (!actions) return false;
  if (action === 'view') return actions.has('view');
  return actions.has('view') && actions.has(action);
}

/**
 * Check if at least one submenu in a parent module has 'view' permission.
 */
export function canAccessParentModule(effective: EffectivePermissionMap, moduleId: ModuleId): boolean {
  const mod = MENU_CATALOG.find((m) => m.id === moduleId);
  if (!mod) return false;
  return mod.submenus.some((s) => canAccessMenu(effective, s.id));
}

/**
 * Generate the dynamic sidebar navigation tree driven solely by effective permissions.
 */
export function generateDynamicSidebar(effective: EffectivePermissionMap): DynamicSidebarItem[] {
  const items: DynamicSidebarItem[] = [];
  for (const mod of MENU_CATALOG) {
    const visibleSubmenus = mod.submenus.filter((s) => canAccessMenu(effective, s.id));
    if (visibleSubmenus.length > 0) {
      items.push({ module: mod, visibleSubmenus });
    }
  }
  return items;
}

/**
 * Resolve department access separately from menu permissions.
 * Super Admin (or user with orgWideAccess) sees all active departments; others see assigned departments only.
 */
export function getAccessibleDepartmentIds(user: User | null | undefined, departments: Department[]): string[] {
  if (!user || user.status !== 'active') return [];
  const activeDeptIds = new Set(departments.filter((d) => d.active).map((d) => d.id));
  if (user.orgWideAccess) {
    return Array.from(activeDeptIds);
  }
  return user.departmentIds.filter((id) => activeDeptIds.has(id));
}

export function canAccessDepartment(
  user: User | null | undefined,
  departmentId: string,
  departments: Department[],
): boolean {
  if (!user || user.status !== 'active') return false;
  if (user.orgWideAccess) return true;
  const accessible = getAccessibleDepartmentIds(user, departments);
  return accessible.includes(departmentId);
}

/**
 * Find the first accessible submenu route for a user (used on login or fallback redirect).
 */
export function getDefaultRouteForUser(effective: EffectivePermissionMap): string {
  const sidebar = generateDynamicSidebar(effective);
  if (sidebar.length === 0) return '/access-denied';
  return sidebar[0].visibleSubmenus[0].route;
}

/**
 * Resolve a URL path / hash route to its module + submenu definition (if known).
 */
export function resolveRouteTarget(route: string): {
  module?: ModuleDefinition;
  submenu?: SubmenuDefinition;
  tenderId?: string;
  tenderTab?: string;
  kbDocId?: string;
  kbTab?: string;
  analysisTenderId?: string;
  analysisTab?: string;
  bidderTenderId?: string;
  bidderId?: string;
} {
  const clean = route.startsWith('#') ? route.slice(1) : route;
  if (clean.startsWith('/tenders/view/')) {
    const tendersMod = MENU_CATALOG.find((m) => m.id === 'tenders');
    const tenderListSub = tendersMod?.submenus.find((s) => s.id === 'tender-list');
    const parts = clean.split('/').filter(Boolean);
    return {
      module: tendersMod,
      submenu: tenderListSub,
      tenderId: parts[2],
      tenderTab: parts[3] ?? 'overview',
    };
  }
  if (clean.startsWith('/knowledge-base/view/')) {
    const kbMod = MENU_CATALOG.find((m) => m.id === 'knowledge-base');
    const kbLibSub = kbMod?.submenus.find((s) => s.id === 'kb-library');
    const parts = clean.split('/').filter(Boolean);
    return {
      module: kbMod,
      submenu: kbLibSub,
      kbDocId: parts[2],
      kbTab: parts[3] ?? 'overview',
    };
  }
  if (clean.startsWith('/analysis/workspace/')) {
    const anMod = MENU_CATALOG.find((m) => m.id === 'compliance-analysis');
    const anSub = anMod?.submenus.find((s) => s.id === 'analysis-overview');
    const parts = clean.split('/').filter(Boolean);
    return {
      module: anMod,
      submenu: anSub,
      analysisTenderId: parts[2],
      analysisTab: parts[3] ?? 'overview',
    };
  }
  if (clean.startsWith('/bidders/workspace/')) {
    const bidMod = MENU_CATALOG.find((m) => m.id === 'bidder-evaluation');
    const bidSub = bidMod?.submenus.find((s) => s.id === 'bidder-evaluation-matrix') ?? bidMod?.submenus.find((s) => s.id === 'bidder-list');
    const parts = clean.split('/').filter(Boolean);
    return {
      module: bidMod,
      submenu: bidSub,
      bidderTenderId: parts[2],
      bidderId: parts[3],
    };
  }
  if (clean === '/reports/review-history') {
    const repMod = MENU_CATALOG.find((m) => m.id === 'reports-audit');
    const compSub = repMod?.submenus.find((s) => s.id === 'report-compliance') ?? repMod?.submenus[0];
    return { module: repMod, submenu: compSub };
  }
  for (const mod of MENU_CATALOG) {
    const sub = mod.submenus.find((s) => s.route === clean);
    if (sub) return { module: mod, submenu: sub };
    if (mod.route === clean) return { module: mod, submenu: mod.submenus[0] };
  }
  return {};
}

/**
 * Resolve effective route access: returns whether the user is permitted to open the target route.
 */
export function isRouteAuthorized(effective: EffectivePermissionMap, route: string): boolean {
  const clean = route.startsWith('#') ? route.slice(1) : route;
  if (clean === '/access-denied') return true;
  const target = resolveRouteTarget(clean);
  if (!target.module) return false;
  if (clean === '/reports/review-history') {
    return (
      target.module.submenus.some((s) => canAccessMenu(effective, s.id)) ||
      canAccessMenu(effective, 'review-history')
    );
  }
  if (
    target.submenu &&
    (clean === target.submenu.route ||
      clean.startsWith('/tenders/view/') ||
      clean.startsWith('/knowledge-base/view/') ||
      clean.startsWith('/analysis/workspace/') ||
      clean.startsWith('/bidders/workspace/'))
  ) {
    return canAccessMenu(effective, target.submenu.id);
  }
  // Parent module route: authorized if any child submenu has view
  return target.module.submenus.some((s) => canAccessMenu(effective, s.id));
}

/**
 * Produce human-readable breakdown of a user's access for the Super Admin User Access Mapping inspector.
 */
export function analyzeUserAccess(user: User, roles: Role[], departments: Department[]) {
  const assignedRoles = getUserRoles(user, roles);
  const effective = calculateEffectivePermissions(user, roles);
  const sidebar = generateDynamicSidebar(effective);
  const accessibleDepts = departments.filter((d) => getAccessibleDepartmentIds(user, departments).includes(d.id));

  const accessibleSubmenus = ALL_SUBMENUS.filter((s) => canAccessMenu(effective, s.id));
  const restrictedSubmenus = ALL_SUBMENUS.filter((s) => !canAccessMenu(effective, s.id));

  const actionsByModule = MENU_CATALOG.map((mod) => ({
    module: mod,
    submenus: mod.submenus.map((sub) => ({
      submenu: sub,
      actions: Array.from(effective[sub.id] ?? []),
    })),
  }));

  const inheritedBreakdown: { role: Role; permissions: MenuPermission[] }[] = assignedRoles.map((r) => ({
    role: r,
    permissions: r.permissions,
  }));

  return {
    assignedRoles,
    effective,
    sidebar,
    accessibleDepts,
    accessibleModules: sidebar.map((s) => s.module),
    accessibleSubmenus,
    restrictedSubmenus,
    actionsByModule,
    inheritedBreakdown,
  };
}
