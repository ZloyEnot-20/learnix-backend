import { Role } from "../models/Role.js"
import { User } from "../models/User.js"
import { PRESET_ROLES, parsePermission } from "../constants/rbac.js"
import { USER_TYPES } from "../constants/userTypes.js"
import { STAFF_PERMISSION_VALUES } from "../constants/staffPermissions.js"
import {
  isRbacPermissionKey,
  normalizePermissions,
  normalizeUserStoredPermissions,
} from "./permissions.service.js"

const LEGACY_SET = new Set(STAFF_PERMISSION_VALUES)

export async function ensureOrgPresetRoles(orgId) {
  if (!orgId) return []
  const existing = await Role.find({ orgId, isPreset: true })
  const byKey = new Map(existing.map((r) => [r.key, r]))
  const result = []

  for (const preset of Object.values(PRESET_ROLES)) {
    let role = byKey.get(preset.key)
    if (!role) {
      role = await Role.create({
        orgId,
        key: preset.key,
        name: preset.name,
        isPreset: true,
        teachesDefault: preset.teachesDefault,
        permissions: [...preset.permissions],
      })
    } else {
      // Keep preset permission matrix in sync with code catalog.
      role.permissions = [...preset.permissions]
      role.name = preset.name
      role.teachesDefault = preset.teachesDefault
      await role.save()
    }
    result.push(role)
  }

  return result
}

/** Map non-RBAC staff permission modules onto RBAC modules. */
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

/** Map legacy staff view_all / manage grants onto RBAC permission strings. */
export function applyLegacyPermissionGrants(basePermissions, legacyList) {
  const out = Array.isArray(basePermissions) ? [...basePermissions] : []
  const legacy = normalizePermissions(legacyList)
  for (const p of legacy) {
    if (p.endsWith(".view_all")) {
      const module = resolveLegacyModule(p.replace(".view_all", ""))
      const allPerm = `${module}.view`
      if (!out.includes(allPerm)) out.push(allPerm)
      continue
    }
    if (p.endsWith(".manage")) {
      const module = resolveLegacyModule(p.replace(".manage", ""))
      for (const action of ["view", "create", "update", "delete"]) {
        const key = `${module}.${action}`
        if (!out.includes(key)) out.push(key)
      }
      continue
    }
    // Passthrough special staff grants (e.g. leads.reassign).
    if (p === "leads.reassign" && !out.includes(p)) out.push(p)
  }
  return out
}

function legacyPermissionsForType(user) {
  if (!user) return []
  if (user.type === USER_TYPES.SUPER_ADMIN || user.type === USER_TYPES.ADMIN) {
    return applyLegacyPermissionGrants(PRESET_ROLES.owner.permissions, user.permissions)
  }
  if (user.type === USER_TYPES.TEACHER) {
    return applyLegacyPermissionGrants(PRESET_ROLES.teacher.permissions, user.permissions)
  }
  return []
}

export async function resolveUserAccess(user) {
  if (!user) {
    return { role: null, teaches: false, permissions: [], legacyPermissions: [] }
  }

  if (user.type === USER_TYPES.SUPER_ADMIN) {
    return {
      role: { id: null, key: "super_admin", name: "Super admin" },
      teaches: false,
      permissions: PRESET_ROLES.owner.permissions,
      legacyPermissions: normalizeUserStoredPermissions(user.permissions),
    }
  }

  let role = null
  if (user.roleId) {
    role = await Role.findById(user.roleId)
  }

  const teaches =
    typeof user.teaches === "boolean"
      ? user.teaches
      : user.type === USER_TYPES.TEACHER || role?.teachesDefault === true

  const stored = normalizeUserStoredPermissions(user.permissions)
  const legacyOnly = stored.filter((p) => LEGACY_SET.has(p))
  const rbacExtras = stored.filter((p) => isRbacPermissionKey(p))

  if (!role) {
    const base = legacyPermissionsForType(user)
    return {
      role: null,
      teaches,
      permissions: mergeRbacExtras(applyLegacyPermissionGrants(base, legacyOnly), rbacExtras),
      legacyPermissions: stored,
    }
  }

  return {
    role: { id: role._id, key: role.key, name: role.name },
    teaches,
    permissions: mergeRbacExtras(
      applyLegacyPermissionGrants(role.permissions, legacyOnly),
      rbacExtras,
    ),
    legacyPermissions: stored,
  }
}

function mergeRbacExtras(basePermissions, extras) {
  const out = Array.isArray(basePermissions) ? [...basePermissions] : []
  for (const p of extras ?? []) {
    if (typeof p === "string" && p && !out.includes(p)) out.push(p)
  }
  return out
}

/**
 * Check RBAC permission. `:own` grants only own-scope; `:all` or bare `module.action` grants all.
 * Having `module.action` (all) also satisfies a request for own-scope.
 */
export function hasRbacPermission(permissions, module, action, { needScope = "all" } = {}) {
  if (!Array.isArray(permissions)) return false
  const allKey = `${module}.${action}`
  const ownKey = `${module}.${action}:own`
  if (permissions.includes(allKey)) return true
  if (needScope === "own" && permissions.includes(ownKey)) return true
  // Also accept explicit :all suffix if present
  if (permissions.includes(`${module}.${action}:all`)) return true
  return false
}

export function userHasPermission(access, module, action, opts) {
  if (!access) return false
  if (access.role?.key === "super_admin" || access.role?.key === "owner") return true
  return hasRbacPermission(access.permissions, module, action, opts)
}

/** Assign preset roles to existing staff based on legacy type. */
export async function migrateOrgUserRoles(orgId) {
  await ensureOrgPresetRoles(orgId)
  const roles = await Role.find({ orgId, isPreset: true })
  const byKey = Object.fromEntries(roles.map((r) => [r.key, r]))

  const staff = await User.find({
    orgId,
    type: { $in: [USER_TYPES.ADMIN, USER_TYPES.TEACHER, USER_TYPES.SUPER_ADMIN] },
  })

  let updated = 0
  for (const user of staff) {
    if (user.roleId) continue
    if (user.type === USER_TYPES.ADMIN || user.type === USER_TYPES.SUPER_ADMIN) {
      user.roleId = byKey.owner?._id
      user.teaches = false
    } else if (user.type === USER_TYPES.TEACHER) {
      user.roleId = byKey.teacher?._id
      user.teaches = true
    }
    if (user.roleId) {
      await user.save()
      updated += 1
    }
  }
  return { updated, total: staff.length }
}

export { parsePermission }
