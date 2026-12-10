import { ExpenseCategory } from "../models/ExpenseCategory.js"
import { Expense } from "../models/Expense.js"
import { User } from "../models/User.js"
import { orgLocalToUtcMs } from "../lib/org-time.js"

const DEFAULT_CATEGORIES = [
  { key: "rent", name: "Аренда", sortOrder: 10 },
  { key: "salary", name: "Зарплата", sortOrder: 20 },
  { key: "ads", name: "Реклама", sortOrder: 30 },
  { key: "utilities", name: "Коммунальные", sortOrder: 40 },
  { key: "materials", name: "Учебные материалы", sortOrder: 50 },
  { key: "other", name: "Прочее", sortOrder: 60 },
]

export async function ensureOrgExpenseCategories(orgId) {
  if (!orgId) return []
  const count = await ExpenseCategory.countDocuments({ orgId })
  if (count === 0) {
    await ExpenseCategory.insertMany(
      DEFAULT_CATEGORIES.map((row) => ({
        orgId,
        key: row.key,
        name: row.name,
        isDefault: true,
        archived: false,
        sortOrder: row.sortOrder,
      })),
    )
  }
  return ExpenseCategory.find({ orgId, archived: { $ne: true } }).sort({ sortOrder: 1, name: 1 })
}

/** Inclusive org-calendar month bounds (UTC+5), not bare UTC month. */
function monthRange(periodMonth) {
  const [year, month] = String(periodMonth).split("-").map(Number)
  const from = new Date(orgLocalToUtcMs({ year, month, day: 1 }))
  const nextMonth = month === 12 ? 1 : month + 1
  const nextYear = month === 12 ? year + 1 : year
  const to = new Date(orgLocalToUtcMs({ year: nextYear, month: nextMonth, day: 1 }))
  return { from, to }
}

export async function listExpenses(orgId, { periodMonth, categoryId, branchId } = {}) {
  const filter = { orgId }
  if (branchId) filter.branchId = branchId
  if (periodMonth) {
    const { from, to } = monthRange(periodMonth)
    filter.date = { $gte: from, $lt: to }
  }
  if (categoryId) filter.categoryId = categoryId

  const expenses = await Expense.find(filter).sort({ date: -1, createdAt: -1 })
  const userIds = [...new Set(expenses.map((e) => e.createdBy).filter(Boolean))]
  const categoryIds = [...new Set(expenses.map((e) => e.categoryId).filter(Boolean))]
  const [users, categories] = await Promise.all([
    User.find({ _id: { $in: userIds } }).select("_id name"),
    ExpenseCategory.find({ _id: { $in: categoryIds } }),
  ])
  const userName = new Map(users.map((u) => [String(u._id), u.name]))
  const categoryById = new Map(categories.map((c) => [String(c._id), c]))

  const totalsByCategory = new Map()
  let total = 0
  const rows = expenses.map((expense) => {
    const isExpense = expense.kind !== "income"
    if (isExpense) {
      total += expense.amount
      const cat = categoryById.get(String(expense.categoryId))
      const key = String(expense.categoryId)
      const agg = totalsByCategory.get(key) ?? {
        categoryId: key,
        categoryName: cat?.name ?? "—",
        total: 0,
      }
      agg.total += expense.amount
      totalsByCategory.set(key, agg)
    }

    const cat = categoryById.get(String(expense.categoryId))
    return expense.toSafeJSON({
      categoryName: cat?.name ?? null,
      createdByName: userName.get(String(expense.createdBy)) ?? null,
    })
  })

  return {
    expenses: rows,
    total,
    byCategory: [...totalsByCategory.values()].sort((a, b) => b.total - a.total),
  }
}
