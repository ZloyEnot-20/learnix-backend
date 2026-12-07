import { Discount } from "../models/Discount.js"
import { DiscountReason } from "../models/DiscountReason.js"

const DEFAULT_REASONS = [
  { name: "Братья/сёстры", sortOrder: 10 },
  { name: "Акция", sortOrder: 20 },
  { name: "Прочее", sortOrder: 30 },
]

export async function ensureOrgDiscountReasons(orgId) {
  if (!orgId) return []
  const count = await DiscountReason.countDocuments({ orgId })
  if (count > 0) {
    return DiscountReason.find({ orgId, archived: { $ne: true } }).sort({ sortOrder: 1, name: 1 })
  }
  await DiscountReason.insertMany(
    DEFAULT_REASONS.map((row) => ({
      orgId,
      name: row.name,
      isDefault: true,
      archived: false,
      sortOrder: row.sortOrder,
    })),
  )
  return DiscountReason.find({ orgId, archived: { $ne: true } }).sort({ sortOrder: 1, name: 1 })
}

export function monthInRange(periodMonth, fromMonth, toMonth) {
  if (!periodMonth || !fromMonth) return false
  if (periodMonth < fromMonth) return false
  if (toMonth && periodMonth > toMonth) return false
  return true
}

export function applyDiscountToFee(fee, discount) {
  const base = Math.max(0, Number(fee) || 0)
  if (!discount) return { amount: base, discountAmount: 0 }
  let discountAmount = 0
  if (discount.type === "percent") {
    discountAmount = Math.round((base * Math.max(0, Number(discount.value) || 0)) / 100)
  } else {
    discountAmount = Math.max(0, Number(discount.value) || 0)
  }
  discountAmount = Math.min(base, discountAmount)
  return {
    amount: Math.max(0, base - discountAmount),
    discountAmount,
  }
}

export async function findActiveDiscount({ orgId, studentId, groupId, periodMonth }) {
  if (!orgId || !studentId || !groupId || !periodMonth) return null
  const discounts = await Discount.find({
    orgId,
    studentId,
    groupId,
    active: { $ne: false },
  }).sort({ createdAt: -1 })

  return (
    discounts.find((d) => monthInRange(periodMonth, d.fromMonth, d.toMonth)) ?? null
  )
}

export async function computeExpectedInvoiceAmount({
  orgId,
  studentId,
  groupId,
  periodMonth,
  monthlyFee,
}) {
  const discount = await findActiveDiscount({ orgId, studentId, groupId, periodMonth })
  const { amount, discountAmount } = applyDiscountToFee(monthlyFee, discount)
  return {
    amount,
    discountAmount,
    discountId: discount?._id ?? null,
    reasonId: discount?.reasonId ?? null,
  }
}

export async function discountReportForMonth(orgId, periodMonth) {
  const discounts = await Discount.find({
    orgId,
    active: { $ne: false },
    fromMonth: { $lte: periodMonth },
    $or: [{ toMonth: null }, { toMonth: { $gte: periodMonth } }],
  })

  const reasonIds = [...new Set(discounts.map((d) => d.reasonId).filter(Boolean))]
  const reasons = await DiscountReason.find({ _id: { $in: reasonIds } })
  const reasonName = new Map(reasons.map((r) => [String(r._id), r.name]))

  // Report uses invoice discountAmount when available; fallback to fee math via Payments.
  const { Payment } = await import("../models/Payment.js")
  const payments = await Payment.find({
    orgId,
    $or: [{ periodMonth }, { periodMonth: { $exists: false } }],
  })

  const inPeriod = payments.filter((p) => {
    if (p.periodMonth) return p.periodMonth === periodMonth
    const d = new Date(p.dueDate)
    const m = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`
    return m === periodMonth
  })

  const byReason = new Map()
  let total = 0
  for (const payment of inPeriod) {
    const amount = Math.max(0, Number(payment.discountAmount) || 0)
    if (amount <= 0) continue
    total += amount
    const discount = discounts.find(
      (d) => d.studentId === payment.studentId && d.groupId === payment.groupId,
    )
    const key = discount?.reasonId ?? "other"
    const row = byReason.get(key) ?? { reasonId: key, reason: reasonName.get(String(key)) ?? "Прочее", amount: 0 }
    row.amount += amount
    byReason.set(key, row)
  }

  return {
    periodMonth,
    total,
    byReason: [...byReason.values()].sort((a, b) => b.amount - a.amount),
  }
}
