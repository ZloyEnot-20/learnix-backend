import { asyncHandler } from "../utils/asyncHandler.js"
import { ApiError } from "../utils/ApiError.js"
import { ensureDefaultBranch, findOrgBranch } from "../services/branch.service.js"
import { isStaffType, isStudentType } from "../constants/userTypes.js"

/**
 * Resolve active branch for staff requests.
 * Header: X-Branch-Id. Missing/invalid → default «Админ» branch.
 * Students skip branch context (self-scoped by user id).
 */
export const attachBranch = asyncHandler(async (req, _res, next) => {
  req.branchId = null
  req.branch = null

  const orgId = req.user?.orgId ?? null
  if (!orgId) return next()
  if (isStudentType(req.user?.type)) return next()
  if (!isStaffType(req.user?.type) && req.user?.type !== "guest") return next()

  const defaultBranch = await ensureDefaultBranch(orgId)
  const headerRaw = req.headers["x-branch-id"]
  const headerId = typeof headerRaw === "string" ? headerRaw.trim() : ""

  if (headerId) {
    const branch = await findOrgBranch(orgId, headerId)
    if (!branch) throw ApiError.badRequest("Invalid branch")
    req.branchId = branch._id
    req.branch = branch
    return next()
  }

  req.branchId = defaultBranch._id
  req.branch = defaultBranch
  next()
})
