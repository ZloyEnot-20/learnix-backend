import { Payment } from "../models/Payment.js"
import { Expense } from "../models/Expense.js"
import { effectivePaidAmount } from "./paymentStatus.service.js"
import { paymentPeriodMonth, previousPeriodMonth } from "./invoice.service.js"

function monthRange(periodMonth) {
  const [year, month] = String(periodMonth).split("-").map(Number)
  const from = new Date(Date.UTC(year, month - 1, 1, 0, 0, 0))
  const to = new Date(Date.UTC(year, month, 1, 0, 0, 0))
  return { from, to }
}

async function monthSummary(orgId, periodMonth) {
  const payments = await Payment.find({ orgId })
  const inPeriod = payments.filter((p) => paymentPeriodMonth(p) === periodMonth)

  let expected = 0
  let received = 0
  const byMethod = { cash: 0, card: 0, transfer: 0 }

  for (const payment of inPeriod) {
    expected += Math.max(0, Number(payment.amount) || 0)
    const paid = effectivePaidAmount(payment)
    received += paid
    if (paid > 0) {
      const method = payment.method && byMethod[payment.method] !== undefined ? payment.method : "cash"
      byMethod[method] += paid
    }
  }

  const { from, to } = monthRange(periodMonth)
  const expenses = await Expense.find({
    orgId,
    date: { $gte: from, $lt: to },
    kind: { $ne: "income" },
  })
  const spent = expenses.reduce((sum, e) => sum + (e.amount || 0), 0)

  return {
    periodMonth,
    expected,
    received,
    spent,
    remaining: received - spent,
    byMethod,
  }
}

export async function getCashSummary(orgId, periodMonth) {
  const current = await monthSummary(orgId, periodMonth)
  const previous = await monthSummary(orgId, previousPeriodMonth(periodMonth))
  return { current, previous }
}
