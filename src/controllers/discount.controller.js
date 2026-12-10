import { Discount } from "../models/Discount.js"
import { DiscountReason } from "../models/DiscountReason.js"
import { asyncHandler } from "../utils/asyncHandler.js"
import { ApiError } from "../utils/ApiError.js"
import {
  tenantFilter,
  opsFilter,
  withOrgId,
  withOpsIds,
  assertOrgGroup,
} from "../services/tenantScope.service.js"
import {
  ensureOrgDiscountReasons,
  discountReportForMonth,
} from "../services/discount.service.js"
import { isAdminType } from "../constants/userTypes.js"
import { recordAudit } from "../services/audit.service.js"
import { User } from "../models/User.js"

export const listDiscountReasons = asyncHandler(async (req, res) => {
  const orgId = req.user.orgId
  if (!orgId) throw ApiError.badRequest("Organization required")
  const reasons = await ensureOrgDiscountReasons(orgId)
  res.json(reasons.map((r) => r.toSafeJSON()))
})

export const createDiscountReason = asyncHandler(async (req, res) => {
  if (!isAdminType(req.user.type)) throw ApiError.forbidden()
  const orgId = req.user.orgId
  if (!orgId) throw ApiError.badRequest("Organization required")
  await ensureOrgDiscountReasons(orgId)
  const name = String(req.body.name ?? "").trim()
  if (!name) throw ApiError.badRequest("Name is required")
  const reason = await DiscountReason.create(
    withOrgId(req, { name, isDefault: false, archived: false, sortOrder: 200 }),
  )
  res.status(201).json(reason.toSafeJSON())
})

export const listDiscounts = asyncHandler(async (req, res) => {
  const filter = { ...opsFilter(req), active: { $ne: false } }
  if (req.query.studentId) filter.studentId = req.query.studentId
  if (req.query.groupId) filter.groupId = req.query.groupId
  const discounts = await Discount.find(filter).sort({ createdAt: -1 })
  res.json(discounts.map((d) => d.toSafeJSON()))
})

export const createDiscount = asyncHandler(async (req, res) => {
  if (!isAdminType(req.user.type)) throw ApiError.forbidden()
  const orgId = req.user.orgId
  if (!orgId) throw ApiError.badRequest("Organization required")

  const { studentId, groupId, type, value, reasonId, fromMonth, toMonth } = req.body
  await assertOrgGroup(groupId, req)
  const student = await User.findOne({ _id: studentId, orgId, type: "student" })
  if (!student) throw ApiError.notFound("Student not found")

  await ensureOrgDiscountReasons(orgId)
  const reason = await DiscountReason.findOne({ _id: reasonId, orgId, archived: { $ne: true } })
  if (!reason) throw ApiError.badRequest("Discount reason not found")

  if (!["percent", "amount"].includes(type)) throw ApiError.badRequest("Invalid discount type")
  if (!(Number(value) >= 0)) throw ApiError.badRequest("Invalid discount value")
  if (type === "percent" && Number(value) > 100) throw ApiError.badRequest("Percent cannot exceed 100")
  if (!/^\d{4}-\d{2}$/.test(fromMonth || "")) throw ApiError.badRequest("fromMonth must be YYYY-MM")
  if (toMonth && !/^\d{4}-\d{2}$/.test(toMonth)) throw ApiError.badRequest("toMonth must be YYYY-MM")

  const discount = await Discount.create(
    withOpsIds(req, {
      studentId,
      groupId,
      type,
      value: Number(value),
      reasonId,
      fromMonth,
      toMonth: toMonth || null,
      active: true,
    }),
  )

  await recordAudit({
    req,
    action: "create",
    category: "payments",
    targetType: "discount",
    targetId: discount._id,
    targetLabel: `${type}:${value}`,
    details: { studentId, groupId, reasonId },
  })

  res.status(201).json(discount.toSafeJSON())
})

export const updateDiscount = asyncHandler(async (req, res) => {
  if (!isAdminType(req.user.type)) throw ApiError.forbidden()
  const discount = await Discount.findOne({ _id: req.params.id, ...opsFilter(req) })
  if (!discount) throw ApiError.notFound("Discount not found")

  const { type, value, reasonId, fromMonth, toMonth, active } = req.body
  if (type !== undefined) {
    if (!["percent", "amount"].includes(type)) throw ApiError.badRequest("Invalid discount type")
    discount.type = type
  }
  if (value !== undefined) {
    if (!(Number(value) >= 0)) throw ApiError.badRequest("Invalid discount value")
    discount.value = Number(value)
  }
  if (reasonId !== undefined) {
    const reason = await DiscountReason.findOne({
      _id: reasonId,
      orgId: req.user.orgId,
      archived: { $ne: true },
    })
    if (!reason) throw ApiError.badRequest("Discount reason not found")
    discount.reasonId = reasonId
  }
  if (fromMonth !== undefined) discount.fromMonth = fromMonth
  if (toMonth !== undefined) discount.toMonth = toMonth || null
  if (active !== undefined) discount.active = Boolean(active)
  await discount.save()
  res.json(discount.toSafeJSON())
})

export const discountReport = asyncHandler(async (req, res) => {
  const orgId = req.user.orgId
  if (!orgId) throw ApiError.badRequest("Organization required")
  const periodMonth = String(req.query.month || "")
  if (!/^\d{4}-\d{2}$/.test(periodMonth)) {
    throw ApiError.badRequest("month query must be YYYY-MM")
  }
  res.json(await discountReportForMonth(orgId, periodMonth))
})
