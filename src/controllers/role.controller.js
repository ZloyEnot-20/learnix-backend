import { Role } from "../models/Role.js"
import { User } from "../models/User.js"
import { asyncHandler } from "../utils/asyncHandler.js"
import { ApiError } from "../utils/ApiError.js"
import { tenantFilter, withOrgId } from "../services/tenantScope.service.js"
import { ensureOrgPresetRoles, resolveUserAccess } from "../services/rbac.service.js"
import { recordAudit } from "../services/audit.service.js"
import { isAdminType, USER_TYPES } from "../constants/userTypes.js"
import { uid } from "../utils/ids.js"

export const listRoles = asyncHandler(async (req, res) => {
  const orgId = req.user.orgId
  if (!orgId) throw ApiError.badRequest("Organization required")
  await ensureOrgPresetRoles(orgId)
  const roles = await Role.find({ orgId }).sort({ isPreset: -1, name: 1 })
  res.json(roles.map((r) => r.toSafeJSON()))
})

export const createRole = asyncHandler(async (req, res) => {
  if (!isAdminType(req.user.type)) throw ApiError.forbidden()
  const orgId = req.user.orgId
  if (!orgId) throw ApiError.badRequest("Organization required")
  await ensureOrgPresetRoles(orgId)

  const { name, copyFromKey, permissions, teachesDefault } = req.body
  if (!name?.trim()) throw ApiError.badRequest("name is required")

  let basePermissions = []
  let teaches = teachesDefault === true
  if (copyFromKey) {
    const source = await Role.findOne({ orgId, key: copyFromKey })
    if (!source) throw ApiError.badRequest("Source role not found")
    basePermissions = [...(source.permissions ?? [])]
    if (teachesDefault === undefined) teaches = source.teachesDefault === true
  }
  if (Array.isArray(permissions)) basePermissions = permissions

  const key = `custom_${uid("k").replace(/^k_/, "")}`
  const role = await Role.create(
    withOrgId(req, {
      key,
      name: name.trim(),
      isPreset: false,
      teachesDefault: teaches,
      permissions: basePermissions,
    }),
  )

  await recordAudit({
    req,
    action: "create",
    category: "staff",
    targetType: "role",
    targetId: role._id,
    targetLabel: role.name,
  })

  res.status(201).json(role.toSafeJSON())
})

export const updateRole = asyncHandler(async (req, res) => {
  if (!isAdminType(req.user.type)) throw ApiError.forbidden()
  const role = await Role.findOne({ _id: req.params.id, ...tenantFilter(req) })
  if (!role) throw ApiError.notFound("Role not found")
  if (role.isPreset) throw ApiError.badRequest("Preset roles cannot be modified; copy them instead")

  const { name, permissions, teachesDefault } = req.body
  if (name !== undefined) role.name = String(name).trim()
  if (Array.isArray(permissions)) role.permissions = permissions
  if (teachesDefault !== undefined) role.teachesDefault = Boolean(teachesDefault)
  await role.save()

  await recordAudit({
    req,
    action: "update",
    category: "staff",
    targetType: "role",
    targetId: role._id,
    targetLabel: role.name,
    details: { permissions: role.permissions },
  })

  res.json(role.toSafeJSON())
})

export const assignUserRole = asyncHandler(async (req, res) => {
  if (!isAdminType(req.user.type)) throw ApiError.forbidden()
  const orgId = req.user.orgId
  const user = await User.findOne({
    _id: req.params.id,
    ...tenantFilter(req),
    type: { $in: [USER_TYPES.ADMIN, USER_TYPES.TEACHER, USER_TYPES.SUPER_ADMIN] },
  })
  if (!user) throw ApiError.notFound("Staff user not found")

  const { roleId, teaches } = req.body
  const role = await Role.findOne({ _id: roleId, orgId })
  if (!role) throw ApiError.badRequest("Role not found in organization")

  // Only owner can assign owner role
  if (role.key === "owner") {
    const access = await resolveUserAccess(await User.findById(req.user.id))
    if (access.role?.key !== "owner" && req.user.type !== USER_TYPES.SUPER_ADMIN) {
      throw ApiError.forbidden("Only the owner can assign the Owner role")
    }
  }

  const prevRoleId = user.roleId
  user.roleId = role._id
  // Keep account type aligned with the role (teacher vs admin staff).
  if (user.type !== USER_TYPES.SUPER_ADMIN) {
    user.type = role.teachesDefault || role.key === "teacher" ? USER_TYPES.TEACHER : USER_TYPES.ADMIN
  }
  if (typeof teaches === "boolean") user.teaches = teaches
  else user.teaches = role.teachesDefault === true || role.key === "teacher"
  await user.save()

  await recordAudit({
    req,
    action: "update",
    category: "staff",
    targetType: "user_role",
    targetId: user._id,
    targetLabel: user.name,
    details: { from: prevRoleId, to: role._id, roleKey: role.key, teaches: user.teaches },
  })

  const access = await resolveUserAccess(user)
  const safe = user.toSafeJSON()
  res.json({
    ...safe,
    role: access.role,
    teaches: access.teaches,
    permissions: access.permissions,
    legacyPermissions: access.legacyPermissions,
  })
})
