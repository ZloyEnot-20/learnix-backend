import { Role } from "../models/Role.js"
import { User } from "../models/User.js"
import { PRESET_ROLES, parsePermission } from "../constants/rbac.js"
import { USER_TYPES } from "../constants/userTypes.js"
import { normalizePermissions } from "./permissions.service.js"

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

function legacyPermissionsForType(user) {
  if (!user) return []
  if (user.type === USER_TYPES.SUPER_ADMIN || user.type === USER_TYPES.ADMIN) {
    return PRESET_ROLES.owner.permissions
  }
  if (user.type === USER_TYPES.TEACHER) {
    const base = [...PRESET_ROLES.teacher.permissions]
    const legacy = normalizePermissions(user.permissions)
    for (const p of legacy) {
      if (p.endsWith(".view_all")) {
        const module = p.replace(".view_all", "")
        const allPerm = `${module}.view`
        if (!base.includes(allPerm)) base.push(allPerm)
      }
    }
    return base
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
      legacyPermissions: normalizePermissions(user.permissions),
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

  if (!role) {
    return {
      role: null,
      teaches,
      permissions: legacyPermissionsForType(user),
      legacyPermissions: normalizePermissions(user.permissions),
    }
  }

  return {
    role: { id: role._id, key: role.key, name: role.name },
    teaches,
    permissions: Array.isArray(role.permissions) ? role.permissions : [],
    legacyPermissions: normalizePermissions(user.permissions),
  }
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
