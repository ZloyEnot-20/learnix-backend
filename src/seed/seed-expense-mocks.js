/**
 * Seed realistic mock expenses for every org that has staff.
 * Idempotent per calendar month via comment marker `__mock_expense_v1__`.
 *
 * Run: node src/seed/seed-expense-mocks.js
 * Optional: ORG_ID=org_xxx node src/seed/seed-expense-mocks.js
 */
import mongoose from "../config/mongoose.js"
import { connectDB, disconnectDB } from "../config/db.js"
import { User } from "../models/User.js"
import { Expense } from "../models/Expense.js"
import { ensureOrgExpenseCategories } from "../services/expense.service.js"

const MARKER = "__mock_expense_v1__"

const MOCK_ROWS = [
  { key: "rent", amount: 12_500_000, method: "transfer", day: 1, comment: "Аренда помещения за месяц" },
  { key: "utilities", amount: 1_850_000, method: "card", day: 3, comment: "Электричество и вода" },
  { key: "salary", amount: 8_400_000, method: "transfer", day: 5, comment: "Зарплата преподавателей" },
  { key: "ads", amount: 2_200_000, method: "card", day: 7, comment: "Таргет Instagram / Telegram" },
  { key: "materials", amount: 960_000, method: "cash", day: 8, comment: "Учебники и раздатки" },
  { key: "other", amount: 420_000, method: "cash", day: 10, comment: "Канцелярия и хозтовары" },
  { key: "salary", amount: 3_150_000, method: "transfer", day: 12, comment: "Аванс администраторам" },
  { key: "ads", amount: 1_100_000, method: "card", day: 14, comment: "Печать баннеров у входа" },
  { key: "utilities", amount: 780_000, method: "transfer", day: 16, comment: "Интернет и телефония" },
  { key: "materials", amount: 1_450_000, method: "card", day: 18, comment: "Маркеры, бумага, тонер" },
  { key: "rent", amount: 450_000, method: "cash", day: 20, comment: "Доплата за парковку" },
  { key: "other", amount: 2_700_000, method: "transfer", day: 22, comment: "Ремонт кондиционера в классе 2" },
  { key: "salary", amount: 5_600_000, method: "transfer", day: 25, comment: "Премии за IELTS результаты" },
  { key: "ads", amount: 890_000, method: "cash", day: 27, comment: "Листовки в ТЦ" },
  { key: "materials", amount: 1_280_000, method: "card", day: 28, comment: "Cambridge practice packs" },
]

function periodMonth(d = new Date()) {
  const y = d.getUTCFullYear()
  const m = String(d.getUTCMonth() + 1).padStart(2, "0")
  return `${y}-${m}`
}

function dateInMonth(period, day) {
  const [y, m] = period.split("-").map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const safeDay = Math.min(Math.max(1, day), last)
  return new Date(Date.UTC(y, m - 1, safeDay, 10, 0, 0))
}

function monthBounds(period) {
  const [y, m] = period.split("-").map(Number)
  return {
    from: new Date(Date.UTC(y, m - 1, 1)),
    to: new Date(Date.UTC(y, m, 1)),
  }
}

async function seedOrg(orgId, actorId, period) {
  const categories = await ensureOrgExpenseCategories(orgId)
  const byKey = new Map(categories.map((c) => [c.key, c]))
  const { from, to } = monthBounds(period)

  const already = await Expense.countDocuments({
    orgId,
    comment: { $regex: MARKER },
    date: { $gte: from, $lt: to },
  })
  if (already >= MOCK_ROWS.length) {
    console.log(`[seed:expenses] ${orgId} already has ${already} mock rows for ${period}`)
  } else {
    if (already > 0) {
      await Expense.deleteMany({
        orgId,
        comment: { $regex: MARKER },
        date: { $gte: from, $lt: to },
      })
      console.log(`[seed:expenses] ${orgId} cleared ${already} partial mocks`)
    }
  }

  const docs = []
  if (already < MOCK_ROWS.length) {
    for (const row of MOCK_ROWS) {
      const cat = byKey.get(row.key) || categories[0]
      if (!cat) continue
      docs.push({
        orgId,
        amount: row.amount,
        categoryId: cat._id,
        date: dateInMonth(period, row.day),
        method: row.method,
        comment: `${row.comment} ${MARKER}`,
        createdBy: actorId,
      })
    }
  }

  const [y, m] = period.split("-").map(Number)
  const prevDate = new Date(Date.UTC(y, m - 2, 1))
  const prevPeriod = periodMonth(prevDate)
  const prevBounds = monthBounds(prevPeriod)
  const prevCount = await Expense.countDocuments({
    orgId,
    comment: { $regex: MARKER },
    date: { $gte: prevBounds.from, $lt: prevBounds.to },
  })
  if (prevCount === 0) {
    for (const row of MOCK_ROWS.slice(0, 8)) {
      const cat = byKey.get(row.key) || categories[0]
      if (!cat) continue
      docs.push({
        orgId,
        amount: Math.round(row.amount * 0.85),
        categoryId: cat._id,
        date: dateInMonth(prevPeriod, row.day),
        method: row.method,
        comment: `${row.comment} (prev) ${MARKER}`,
        createdBy: actorId,
      })
    }
  }

  if (docs.length === 0) {
    console.log(`[seed:expenses] ${orgId}: nothing to insert`)
    return { orgId, inserted: 0 }
  }
  await Expense.insertMany(docs)
  console.log(`[seed:expenses] ${orgId}: inserted ${docs.length}`)
  return { orgId, inserted: docs.length }
}

async function main() {
  await connectDB()
  const period = periodMonth()
  const filterOrg = process.env.ORG_ID || null

  const staff = await User.find({
    orgId: filterOrg ? filterOrg : { $ne: null },
    type: { $in: ["owner", "director", "administrator", "accountant", "admin"] },
  })
    .select("_id orgId name")
    .lean()

  const actorByOrg = new Map()
  for (const u of staff) {
    const id = String(u.orgId)
    if (!actorByOrg.has(id)) actorByOrg.set(id, u)
  }

  if (actorByOrg.size === 0) {
    console.error("[seed:expenses] no staff with orgId found")
    process.exitCode = 1
    return
  }

  let total = 0
  for (const [orgId, actor] of actorByOrg) {
    const res = await seedOrg(orgId, actor._id, period)
    total += res.inserted || 0
  }
  console.log(`[seed:expenses] done — ${total} docs across ${actorByOrg.size} org(s), period ${period}`)
}

main()
  .then(async () => {
    await disconnectDB()
    process.exit(0)
  })
  .catch(async (err) => {
    console.error("[seed:expenses] failed:", err)
    await mongoose.disconnect().catch(() => {})
    process.exit(1)
  })
