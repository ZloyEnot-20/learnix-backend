import { Group } from "../models/Group.js"
import { User } from "../models/User.js"
import { ApiError } from "../utils/ApiError.js"
import { assertTeacherGroupAccess, assertTeacherStudentAccess } from "./group.service.js"

/** Roles that may access data across all organizations. */
const CROSS_TENANT_ROLES = new Set(["super_admin"])

export function resolveOrgId(req) {
  return req.user?.orgId ?? null
}

export function canCrossTenant(req) {
  return CROSS_TENANT_ROLES.has(req.user?.type)
}

/** Active branch from middleware / header (staff ops). */
export function resolveBranchId(req) {
  return req.branchId ?? null
}

/** Mongo filter for tenant-scoped collections. Super admins see all when orgId is absent. */
export function tenantFilter(req) {
  const orgId = resolveOrgId(req)
  if (!orgId) {
    if (canCrossTenant(req)) return {}
    throw ApiError.forbidden("Organization context required")
  }
  return { orgId }
}

/**
 * Org + branch filter for operational collections (groups, students, finance, …).
 * When no branch is attached (students / missing header), falls back to org-only.
 */
export function opsFilter(req) {
  const filter = tenantFilter(req)
  const branchId = resolveBranchId(req)
  if (branchId) filter.branchId = branchId
  return filter
}

export function withOrgId(req, data = {}) {
  const orgId = resolveOrgId(req)
  if (!orgId) throw ApiError.forbidden("Organization context required")
  return { ...data, orgId }
}

/** Stamp orgId + branchId on create payloads for branch-scoped entities. */
export function withOpsIds(req, data = {}) {
  const base = withOrgId(req, data)
  const branchId = resolveBranchId(req)
  if (branchId) base.branchId = branchId
  return base
}

export async function findOrgGroup(groupId, req) {
  if (!groupId) return null
  const orgId = resolveOrgId(req)
  const branchId = resolveBranchId(req)
  if (!orgId || canCrossTenant(req)) {
    if (branchId) return Group.findOne({ _id: groupId, branchId })
    return Group.findById(groupId)
  }
  const filter = { _id: groupId, orgId }
  if (branchId) filter.branchId = branchId
  return Group.findOne(filter)
}

export async function assertOrgGroup(groupId, req, opts) {
  const group = await findOrgGroup(groupId, req)
  if (!group) throw ApiError.forbidden("Group not found in your organization")
  assertTeacherGroupAccess(req, group, opts)
  return group
}

export async function getOrgGroupIds(req) {
  const filter = opsFilter(req)
  if (!filter.orgId && canCrossTenant(req)) {
    const groups = await Group.find(filter.branchId ? { branchId: filter.branchId } : {}).select("_id").lean()
    return groups.map((g) => g._id)
  }
  const groups = await Group.find(filter).select("_id").lean()
  return groups.map((g) => g._id)
}

export async function findTenantDoc(Model, id, req) {
  const orgId = resolveOrgId(req)
  if (!orgId || canCrossTenant(req)) return Model.findById(id)
  return Model.findOne({ _id: id, orgId })
}

export async function findOpsDoc(Model, id, req) {
  const filter = { _id: id, ...opsFilter(req) }
  if (!filter.orgId && canCrossTenant(req)) {
    const q = { _id: id }
    if (filter.branchId) q.branchId = filter.branchId
    return Model.findOne(q)
  }
  return Model.findOne(filter)
}

export async function assertTenantDoc(Model, id, req) {
  const doc = await findTenantDoc(Model, id, req)
  if (!doc) throw ApiError.notFound("Not found")
  return doc
}

export async function assertOpsDoc(Model, id, req) {
  const doc = await findOpsDoc(Model, id, req)
  if (!doc) throw ApiError.notFound("Not found")
  return doc
}

export async function assertStudentInOrg(studentId, req) {
  const orgId = resolveOrgId(req)
  const branchId = resolveBranchId(req)
  if (!orgId || canCrossTenant(req)) {
    const q = { _id: studentId, type: "student" }
    if (branchId) q.branchId = branchId
    return User.findOne(q)
  }
  const filter = { _id: studentId, type: "student", orgId }
  if (branchId) filter.branchId = branchId
  const student = await User.findOne(filter)
  if (!student) throw ApiError.forbidden("Student not found in your organization")
  await assertTeacherStudentAccess(req, student)
  return student
}

export function loginScopeFilter(orgId) {
  if (!orgId) return {}
  return { orgId }
}
