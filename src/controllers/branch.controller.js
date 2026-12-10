import { asyncHandler } from "../utils/asyncHandler.js"
import { ApiError } from "../utils/ApiError.js"
import { isAdminType } from "../constants/userTypes.js"
import {
  listBranches,
  listBranchStats,
  createBranch,
  updateBranch,
  ensureDefaultBranch,
} from "../services/branch.service.js"
import { currentPeriodMonth } from "../services/invoice.service.js"

export const list = asyncHandler(async (req, res) => {
  const orgId = req.user.orgId
  if (!orgId) throw ApiError.badRequest("Organization required")
  const branches = await listBranches(orgId)
  res.json(branches.map((b) => b.toSafeJSON()))
})

export const stats = asyncHandler(async (req, res) => {
  const orgId = req.user.orgId
  if (!orgId) throw ApiError.badRequest("Organization required")
  const periodMonth = req.query.month || currentPeriodMonth()
  res.json(await listBranchStats(orgId, periodMonth))
})

export const create = asyncHandler(async (req, res) => {
  if (!isAdminType(req.user.type)) throw ApiError.forbidden()
  const orgId = req.user.orgId
  if (!orgId) throw ApiError.badRequest("Organization required")

  const branch = await createBranch(orgId, {
    name: req.body.name,
    address: req.body.address,
    phone: req.body.phone,
  })
  res.status(201).json(branch.toSafeJSON())
})

export const update = asyncHandler(async (req, res) => {
  if (!isAdminType(req.user.type)) throw ApiError.forbidden()
  const orgId = req.user.orgId
  if (!orgId) throw ApiError.badRequest("Organization required")

  const branch = await updateBranch(orgId, req.params.id, {
    name: req.body.name,
    address: req.body.address,
    phone: req.body.phone,
  })
  res.json(branch.toSafeJSON())
})

export const ensureDefault = asyncHandler(async (req, res) => {
  const orgId = req.user.orgId
  if (!orgId) throw ApiError.badRequest("Organization required")
  const branch = await ensureDefaultBranch(orgId)
  res.json(branch.toSafeJSON())
})
