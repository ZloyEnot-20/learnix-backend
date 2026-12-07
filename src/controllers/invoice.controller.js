import { asyncHandler } from "../utils/asyncHandler.js"
import { ApiError } from "../utils/ApiError.js"
import {
  currentPeriodMonth,
  generateMonthlyInvoices,
  refreshOverdueStatuses,
} from "../services/invoice.service.js"
import { isAdminType } from "../constants/userTypes.js"

export const generateInvoices = asyncHandler(async (req, res) => {
  if (!isAdminType(req.user.type)) throw ApiError.forbidden()
  const orgId = req.user.orgId
  if (!orgId) throw ApiError.badRequest("Organization required")
  const periodMonth = req.body?.month || req.query?.month || currentPeriodMonth()
  if (!/^\d{4}-\d{2}$/.test(periodMonth)) {
    throw ApiError.badRequest("month must be YYYY-MM")
  }
  const result = await generateMonthlyInvoices(orgId, periodMonth, {
    locale: req.user.locale || "en",
  })
  res.json(result)
})

export const refreshOverdue = asyncHandler(async (req, res) => {
  if (!isAdminType(req.user.type)) throw ApiError.forbidden()
  const updated = await refreshOverdueStatuses(req.user.orgId)
  res.json({ updated })
})
