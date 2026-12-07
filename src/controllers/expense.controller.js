import { Expense } from "../models/Expense.js"
import { ExpenseCategory } from "../models/ExpenseCategory.js"
import { asyncHandler } from "../utils/asyncHandler.js"
import { ApiError } from "../utils/ApiError.js"
import { tenantFilter, withOrgId } from "../services/tenantScope.service.js"
import {
  ensureOrgExpenseCategories,
  listExpenses,
} from "../services/expense.service.js"
import { getCashSummary } from "../services/cash.service.js"
import { requirePermission } from "../middleware/authorize.js"
import { isAdminType } from "../constants/userTypes.js"
import { recordAudit } from "../services/audit.service.js"
import { currentPeriodMonth } from "../services/invoice.service.js"

export const listExpenseCategories = asyncHandler(async (req, res) => {
  const orgId = req.user.orgId
  if (!orgId) throw ApiError.badRequest("Organization required")
  const categories = await ensureOrgExpenseCategories(orgId)
  res.json(categories.map((c) => c.toSafeJSON()))
})

export const createExpenseCategory = asyncHandler(async (req, res) => {
  if (!isAdminType(req.user.type)) throw ApiError.forbidden()
  const orgId = req.user.orgId
  if (!orgId) throw ApiError.badRequest("Organization required")
  await ensureOrgExpenseCategories(orgId)
  const name = String(req.body.name ?? "").trim()
  if (!name) throw ApiError.badRequest("Name is required")
  const category = await ExpenseCategory.create(
    withOrgId(req, {
      name,
      isDefault: false,
      archived: false,
      sortOrder: 200,
    }),
  )
  res.status(201).json(category.toSafeJSON())
})

export const listOrgExpenses = asyncHandler(async (req, res) => {
  const orgId = req.user.orgId
  if (!orgId) throw ApiError.badRequest("Organization required")
  const periodMonth = req.query.month || currentPeriodMonth()
  if (!/^\d{4}-\d{2}$/.test(periodMonth)) {
    throw ApiError.badRequest("month query must be YYYY-MM")
  }
  res.json(
    await listExpenses(orgId, {
      periodMonth,
      categoryId: req.query.categoryId || undefined,
    }),
  )
})

export const createExpense = asyncHandler(async (req, res) => {
  const orgId = req.user.orgId
  if (!orgId) throw ApiError.badRequest("Organization required")
  await ensureOrgExpenseCategories(orgId)

  const amount = Number(req.body.amount)
  if (!(amount >= 0)) throw ApiError.badRequest("Amount is required")
  const method = req.body.method
  if (!["cash", "card", "transfer"].includes(method)) {
    throw ApiError.badRequest("method must be cash, card, or transfer")
  }
  const category = await ExpenseCategory.findOne({
    _id: req.body.categoryId,
    orgId,
    archived: { $ne: true },
  })
  if (!category) throw ApiError.badRequest("Category not found")

  const date = req.body.date ? new Date(req.body.date) : new Date()
  if (Number.isNaN(date.getTime())) throw ApiError.badRequest("Invalid date")

  const expense = await Expense.create(
    withOrgId(req, {
      amount,
      categoryId: category._id,
      date,
      method,
      comment: req.body.comment?.trim() || undefined,
      createdBy: req.user.id,
    }),
  )

  await recordAudit({
    req,
    action: "create",
    category: "expenses",
    targetType: "expense",
    targetId: expense._id,
    targetLabel: `${amount}`,
    details: { categoryId: category._id, method },
  })

  res.status(201).json(
    expense.toSafeJSON({
      categoryName: category.name,
      createdByName: req.user.name ?? null,
    }),
  )
})

export const cashSummary = asyncHandler(async (req, res) => {
  const orgId = req.user.orgId
  if (!orgId) throw ApiError.badRequest("Organization required")
  const periodMonth = req.query.month || currentPeriodMonth()
  if (!/^\d{4}-\d{2}$/.test(periodMonth)) {
    throw ApiError.badRequest("month query must be YYYY-MM")
  }
  res.json(await getCashSummary(orgId, periodMonth))
})

// Re-export middleware helper for routes that want expenses permission
export { requirePermission }
