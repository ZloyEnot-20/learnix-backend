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

async function monthSummary(orgId, periodMonth, branchId = null) {
  const paymentFilter = { orgId }
  if (branchId) paymentFilter.branchId = branchId
  const payments = await Payment.find(paymentFilter)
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
  const expenseFilter = {
    orgId,
    date: { $gte: from, $lt: to },
  }
  if (branchId) expenseFilter.branchId = branchId
  const ledgerEntries = await Expense.find(expenseFilter)
  let spent = 0
  let miscIncome = 0
  for (const entry of ledgerEntries) {
    if (entry.kind === "income") {
      miscIncome += entry.amount || 0
      const method =
        entry.method && byMethod[entry.method] !== undefined ? entry.method : "cash"
      byMethod[method] += entry.amount || 0
    } else {
      spent += entry.amount || 0
    }
  }
  const receivedTotal = received + miscIncome

  return {
    periodMonth,
    expected,
    received: receivedTotal,
    spent,
    remaining: receivedTotal - spent,
    byMethod,
  }
}

export async function getCashSummary(orgId, periodMonth, branchId = null) {
  const current = await monthSummary(orgId, periodMonth, branchId)
  const previous = await monthSummary(orgId, previousPeriodMonth(periodMonth), branchId)
  return { current, previous }
}
