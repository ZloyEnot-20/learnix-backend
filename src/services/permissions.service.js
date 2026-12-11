import { USER_TYPES } from "../constants/userTypes.js"
import { STAFF_PERMISSION_VALUES } from "../constants/staffPermissions.js"
import { RBAC_ACTIONS, RBAC_MODULES, parsePermission } from "../constants/rbac.js"

const LEGACY_SET = new Set(STAFF_PERMISSION_VALUES)
const RBAC_MODULE_SET = new Set(RBAC_MODULES)
const RBAC_ACTION_SET = new Set(RBAC_ACTIONS)

/** Map non-RBAC staff modules onto RBAC modules (keep in sync with rbac.service). */
const LEGACY_MODULE_ALIAS = {
  control_works: "homework",
  entry_tests: "leads",
  bot: "settings",
  notifications: "students",
  audit: "staff",
}

function resolveLegacyModule(rawModule) {
  return LEGACY_MODULE_ALIAS[rawModule] ?? rawModule
}

/**
 * UI "all" is stored as RBAC `module.view` / `module.create`, while scoping still
 * asks for legacy `module.view_all` / `module.manage`. Bridge those checks.
 */
function rbacSatisfiesLegacyPermission(permissionPool, legacyPermission) {
  if (!Array.isArray(permissionPool) || typeof legacyPermission !== "string") return false

  if (legacyPermission.endsWith(".view_all")) {
    const module = resolveLegacyModule(legacyPermission.slice(0, -".view_all".length))
    return (
      permissionPool.includes(`${module}.view`) ||
      permissionPool.includes(`${module}.view:all`)
    )
  }

  if (legacyPermission.endsWith(".manage")) {
    const module = resolveLegacyModule(legacyPermission.slice(0, -".manage".length))
    // Legacy manage expands to view/create/update/delete (all-scope).
    return ["view", "create", "update", "delete"].some(
      (action) =>
        permissionPool.includes(`${module}.${action}`) ||
        permissionPool.includes(`${module}.${action}:all`),
    )
  }

  return false
}

export function isRbacPermissionKey(raw) {
  const parsed = parsePermission(raw)
  if (!parsed) return false
  return RBAC_MODULE_SET.has(parsed.module) && RBAC_ACTION_SET.has(parsed.action)
}

/** Keys allowed on User.permissions (legacy extras + RBAC overrides). */
export function isAllowedUserPermission(raw) {
  if (typeof raw !== "string" || !raw) return false
  return LEGACY_SET.has(raw) || isRbacPermissionKey(raw)
}

/** Legacy-only normalize (keeps older call sites that expect catalog keys). */
export function normalizePermissions(list) {
  if (!Array.isArray(list)) return []
  return [...new Set(list.filter((p) => typeof p === "string" && LEGACY_SET.has(p)))]
}

/** Stored staff extras: legacy catalog + RBAC module.action[:scope]. */
export function normalizeUserStoredPermissions(list) {
  if (!Array.isArray(list)) return []
  return [...new Set(list.filter((p) => isAllowedUserPermission(p)))]
}

/** Returns keys that are not allowed as user permission extras. */
export function unknownPermissions(list) {
  if (!Array.isArray(list)) return []
  return [
    ...new Set(
      list.filter((p) => typeof p === "string" && p.length > 0 && !isAllowedUserPermission(p)),
    ),
  ]
}

export function userPermissions(user) {
  return normalizeUserStoredPermissions(user?.permissions)
}

/** Admins and super admins implicitly have every permission. */
export function hasStaffPermission(req, permission) {
  if (!req.user) return false
  if (req.user.type === USER_TYPES.SUPER_ADMIN || req.user.type === USER_TYPES.ADMIN) {
    return true
  }
  if (req.user.type === USER_TYPES.TEACHER) {
    const stored = userPermissions(req.user)
    const rbac = Array.isArray(req.user.rbacPermissions) ? req.user.rbacPermissions : []
    const pool = stored.length || rbac.length ? [...new Set([...stored, ...rbac])] : []

    if (pool.includes(permission)) return true
    // RBAC matrix "all" is stored as `module.view`, not legacy `module.view_all`.
    if (rbacSatisfiesLegacyPermission(pool, permission)) return true
    return false
  }
  return false
}
