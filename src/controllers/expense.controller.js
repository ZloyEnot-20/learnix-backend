import { Expense } from "../models/Expense.js"
import { ExpenseCategory } from "../models/ExpenseCategory.js"
import { User } from "../models/User.js"
import { asyncHandler } from "../utils/asyncHandler.js"
import { ApiError } from "../utils/ApiError.js"
import { tenantFilter, opsFilter, withOrgId, withOpsIds } from "../services/tenantScope.service.js"
import {
  ensureOrgExpenseCategories,
  listExpenses,
} from "../services/expense.service.js"
import { getCashSummary } from "../services/cash.service.js"
import { requirePermission } from "../middleware/authorize.js"
import { isAdminType } from "../constants/userTypes.js"
import { recordAudit } from "../services/audit.service.js"
import { currentPeriodMonth } from "../services/invoice.service.js"
import {
  orgDateKeyFromInstant,
  orgTodayDateString,
} from "../lib/org-time.js"

/**
 * Store ledger dates as UTC noon of the org civil day so month filters and
 * chart day-keys stay aligned with Asia/Tashkent (not host/`new Date()` clock).
 */
function parseExpenseDate(value) {
  if (value == null || value === "") {
    return civilDateToUtcNoon(orgTodayDateString())
  }
  if (typeof value === "string") {
    const trimmed = value.trim()
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      return civilDateToUtcNoon(trimmed)
    }
  }
  const key = orgDateKeyFromInstant(value)
  if (!key) throw ApiError.badRequest("Invalid date")
  return civilDateToUtcNoon(key)
}

function civilDateToUtcNoon(dateKey) {
  const [year, month, day] = String(dateKey).split("-").map(Number)
  if (!year || !month || !day) throw ApiError.badRequest("Invalid date")
  return new Date(Date.UTC(year, month - 1, day, 12, 0, 0))
}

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

  await recordAudit({
    req,
    action: "create",
    category: "expenses",
    targetType: "expense_category",
    targetId: category._id,
    targetLabel: category.name,
  })

  res.status(201).json(category.toSafeJSON())
})

export const updateExpenseCategory = asyncHandler(async (req, res) => {
  if (!isAdminType(req.user.type)) throw ApiError.forbidden()
  const orgId = req.user.orgId
  if (!orgId) throw ApiError.badRequest("Organization required")

  const category = await ExpenseCategory.findOne({
    _id: req.params.id,
    orgId,
    archived: { $ne: true },
  })
  if (!category) throw ApiError.notFound("Category not found")

  if (req.body.name !== undefined) {
    const name = String(req.body.name ?? "").trim()
    if (!name) throw ApiError.badRequest("Name is required")
    category.name = name
  }

  await category.save()

  await recordAudit({
    req,
    action: "update",
    category: "expenses",
    targetType: "expense_category",
    targetId: category._id,
    targetLabel: category.name,
  })

  res.json(category.toSafeJSON())
})

export const deleteExpenseCategory = asyncHandler(async (req, res) => {
  if (!isAdminType(req.user.type)) throw ApiError.forbidden()
  const orgId = req.user.orgId
  if (!orgId) throw ApiError.badRequest("Organization required")

  const category = await ExpenseCategory.findOne({
    _id: req.params.id,
    orgId,
    archived: { $ne: true },
  })
  if (!category) throw ApiError.notFound("Category not found")

  const activeCount = await ExpenseCategory.countDocuments({
    orgId,
    archived: { $ne: true },
  })
  if (activeCount <= 1) {
    throw ApiError.badRequest("At least one category is required")
  }

  category.archived = true
  await category.save()

  await recordAudit({
    req,
    action: "delete",
    category: "expenses",
    targetType: "expense_category",
    targetId: category._id,
    targetLabel: category.name,
  })

  res.json({ ok: true })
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
      branchId: req.branchId || undefined,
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

  const date = parseExpenseDate(req.body.date)

  const kind = req.body.kind === "income" ? "income" : "expense"
  const comment = String(req.body.comment ?? "").trim()
  if (kind === "income" && !comment) {
    throw ApiError.badRequest("Comment is required for other income")
  }

  const expense = await Expense.create(
    withOpsIds(req, {
      amount,
      kind,
      categoryId: category._id,
      date,
      method,
      comment: comment || undefined,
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

export const updateExpense = asyncHandler(async (req, res) => {
  const orgId = req.user.orgId
  if (!orgId) throw ApiError.badRequest("Organization required")

  const expense = await Expense.findOne({ ...opsFilter(req), _id: req.params.id })
  if (!expense) throw ApiError.notFound("Expense not found")

  if (req.body.amount !== undefined) {
    const amount = Number(req.body.amount)
    if (!(amount >= 0)) throw ApiError.badRequest("Amount is required")
    expense.amount = amount
  }

  if (req.body.method !== undefined) {
    if (!["cash", "card", "transfer"].includes(req.body.method)) {
      throw ApiError.badRequest("method must be cash, card, or transfer")
    }
    expense.method = req.body.method
  }

  let categoryName = null
  if (req.body.categoryId !== undefined) {
    const category = await ExpenseCategory.findOne({
      _id: req.body.categoryId,
      orgId,
      archived: { $ne: true },
    })
    if (!category) throw ApiError.badRequest("Category not found")
    expense.categoryId = category._id
    categoryName = category.name
  } else {
    const category = await ExpenseCategory.findOne({ _id: expense.categoryId, orgId })
    categoryName = category?.name ?? null
  }

  if (req.body.date !== undefined) {
    expense.date = parseExpenseDate(req.body.date)
  }

  if (req.body.comment !== undefined) {
    const comment = String(req.body.comment ?? "").trim()
    expense.comment = comment || undefined
  }

  if (req.body.kind !== undefined) {
    expense.kind = req.body.kind === "income" ? "income" : "expense"
  }

  const nextKind = expense.kind === "income" ? "income" : "expense"
  if (nextKind === "income" && !String(expense.comment ?? "").trim()) {
    throw ApiError.badRequest("Comment is required for other income")
  }

  await expense.save()

  await recordAudit({
    req,
    action: "update",
    category: "expenses",
    targetType: "expense",
    targetId: expense._id,
    targetLabel: `${expense.amount}`,
    details: { categoryId: expense.categoryId, method: expense.method, kind: expense.kind },
  })

  const creator = await User.findById(expense.createdBy).select("name")

  res.json(
    expense.toSafeJSON({
      categoryName,
      createdByName: creator?.name ?? null,
    }),
  )
})

export const deleteExpense = asyncHandler(async (req, res) => {
  const orgId = req.user.orgId
  if (!orgId) throw ApiError.badRequest("Organization required")

  const expense = await Expense.findOne({ ...opsFilter(req), _id: req.params.id })
  if (!expense) throw ApiError.notFound("Expense not found")

  await expense.deleteOne()

  await recordAudit({
    req,
    action: "delete",
    category: "expenses",
    targetType: "expense",
    targetId: expense._id,
    targetLabel: `${expense.amount}`,
    details: { categoryId: expense.categoryId, method: expense.method },
  })

  res.json({ ok: true })
})

export const cashSummary = asyncHandler(async (req, res) => {
  const orgId = req.user.orgId
  if (!orgId) throw ApiError.badRequest("Organization required")
  const periodMonth = req.query.month || currentPeriodMonth()
  if (!/^\d{4}-\d{2}$/.test(periodMonth)) {
    throw ApiError.badRequest("month query must be YYYY-MM")
  }
  res.json(await getCashSummary(orgId, periodMonth, req.branchId || null))
})

// Re-export middleware helper for routes that want expenses permission
export { requirePermission }
