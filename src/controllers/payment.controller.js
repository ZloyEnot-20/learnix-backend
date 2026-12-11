import { Payment } from "../models/Payment.js"
import { Group } from "../models/Group.js"
import { User } from "../models/User.js"
import { asyncHandler } from "../utils/asyncHandler.js"
import { ApiError } from "../utils/ApiError.js"
import { recordAudit } from "../services/audit.service.js"
import {
  derivePaymentStatus,
  effectivePaidAmount,
} from "../services/paymentStatus.service.js"
import { resourceGroupIds } from "../services/group.service.js"
import { STAFF_PERMISSIONS } from "../constants/staffPermissions.js"
import {
  assertOrgGroup,
  assertTenantDoc,
  opsFilter,
  withOpsIds,
} from "../services/tenantScope.service.js"
import {
  paymentPeriodMonth,
  refreshOverdueStatuses,
} from "../services/invoice.service.js"
import { computeExpectedInvoiceAmount } from "../services/discount.service.js"
import { notify } from "../services/notification.service.js"

function tuitionPaymentComment(studentName) {
  const name = String(studentName ?? "").trim()
  return name ? `оплата учебы: ${name}` : "оплата учебы"
}

/** Payments "view all" may touch any org group without granting groups.view_all elsewhere. */
const PAYMENT_GROUP_ACCESS = { alsoAllow: STAFF_PERMISSIONS.PAYMENTS_VIEW_ALL }

function assertPaymentGroup(groupId, req) {
  return assertOrgGroup(groupId, req, PAYMENT_GROUP_ACCESS)
}

async function paymentsWithCreatedByName(payments) {
  const userIds = [
    ...new Set(payments.map((p) => p.createdBy).filter(Boolean).map(String)),
  ]
  const users = userIds.length
    ? await User.find({ _id: { $in: userIds } }).select("_id name")
    : []
  const nameById = new Map(users.map((u) => [String(u._id), u.name]))
  return payments.map((payment) => {
    const json = typeof payment.toJSON === "function" ? payment.toJSON() : { ...payment }
    return {
      ...json,
      createdByName: payment.createdBy
        ? nameById.get(String(payment.createdBy)) ?? null
        : null,
    }
  })
}

async function notifyParentPayment(payment, increment) {
  if (!payment?.studentId || !(increment > 0)) return
  const method = payment.method || "cash"
  const period = payment.periodLabel || payment.periodMonth || ""
  const amountLabel = Math.round(increment).toLocaleString("ru-RU")
  await notify(payment.studentId, {
    type: "system",
    title: "Payment received",
    message: `${amountLabel} · ${method}${period ? ` · ${period}` : ""}`,
    data: {
      toParents: true,
      amount: increment,
      method,
      periodLabel: period,
      paymentId: payment._id,
    },
  }).catch(() => {})
}

export const listPayments = asyncHandler(async (req, res) => {
  const filter = { ...opsFilter(req) }
  if (req.query.studentId) filter.studentId = req.query.studentId
  if (req.query.groupId) {
    await assertPaymentGroup(req.query.groupId, req)
    filter.groupId = req.query.groupId
  } else {
    const ids = await resourceGroupIds(req, STAFF_PERMISSIONS.PAYMENTS_VIEW_ALL)
    if (ids !== null) filter.groupId = { $in: ids }
  }
  if (req.user.orgId) await refreshOverdueStatuses(req.user.orgId)
  const payments = await Payment.find(filter).sort({ dueDate: -1 })
  res.json(await paymentsWithCreatedByName(payments))
})

export const createPayment = asyncHandler(async (req, res) => {
  if (req.body.groupId) await assertPaymentGroup(req.body.groupId, req)

  const amount = Math.max(0, req.body.amount ?? 0)
  let paidAmount = Math.max(0, req.body.paidAmount ?? 0)
  if (req.body.status === "paid" && paidAmount === 0) paidAmount = amount

  let periodMonth = req.body.periodMonth
  if (!periodMonth && req.body.dueDate) {
    periodMonth = paymentPeriodMonth({ dueDate: req.body.dueDate, periodMonth: null })
  }

  let discountAmount = Math.max(0, req.body.discountAmount ?? 0)
  if (
    req.body.groupId &&
    req.body.studentId &&
    periodMonth &&
    req.body.discountAmount === undefined
  ) {
    const group = await Group.findById(req.body.groupId).select("monthlyFee")
    const priced = await computeExpectedInvoiceAmount({
      orgId: req.user.orgId,
      studentId: req.body.studentId,
      groupId: req.body.groupId,
      periodMonth,
      monthlyFee: group?.monthlyFee ?? amount,
    })
    discountAmount = priced.discountAmount
  }

  const method = ["cash", "card", "transfer"].includes(req.body.method)
    ? req.body.method
    : paidAmount > 0
      ? "cash"
      : null

  const [student, group] = await Promise.all([
    req.body.studentId ? User.findById(req.body.studentId).select("name") : null,
    req.body.groupId ? Group.findById(req.body.groupId).select("name") : null,
  ])

  let notes = typeof req.body.notes === "string" ? req.body.notes.trim() : ""
  if (paidAmount > 0 && !notes) {
    notes = tuitionPaymentComment(student?.name)
  }

  const payload = {
    ...req.body,
    amount,
    paidAmount,
    periodMonth: periodMonth || undefined,
    discountAmount,
    method,
    notes: notes || undefined,
    createdBy: paidAmount > 0 ? req.user.id : undefined,
    status:
      req.body.status ??
      derivePaymentStatus(amount, paidAmount, req.body.dueDate),
  }
  if (paidAmount > 0 && !payload.paidDate) payload.paidDate = new Date()

  const payment = await Payment.create(withOpsIds(req, payload))

  await recordAudit({
    req,
    action: "create",
    category: "payments",
    targetType: "payment",
    targetId: payment._id,
    targetLabel: `${payment.amount}`,
    details: {
      studentId: payment.studentId,
      studentName: student?.name ?? null,
      groupId: payment.groupId,
      groupName: group?.name ?? null,
      status: payment.status,
      amount: payment.amount,
    },
  })

  if (paidAmount > 0) await notifyParentPayment(payment, paidAmount)

  const [enriched] = await paymentsWithCreatedByName([payment])
  res.status(201).json(enriched)
})

export const updatePayment = asyncHandler(async (req, res) => {
  const payment = await assertTenantDoc(Payment, req.params.id, req)
  await assertPaymentGroup(payment.groupId, req)

  if (req.body.amount !== undefined) {
    payment.amount = Math.max(0, Number(req.body.amount) || 0)
  }
  if (req.body.paidAmount !== undefined) {
    payment.paidAmount = Math.max(0, Number(req.body.paidAmount) || 0)
  }
  if (req.body.method !== undefined) {
    if (["cash", "card", "transfer"].includes(req.body.method)) {
      payment.method = req.body.method
    } else if (req.body.method === null) {
      payment.method = undefined
    }
  }
  if (req.body.paidDate !== undefined) {
    payment.paidDate = req.body.paidDate ? new Date(req.body.paidDate) : undefined
  }
  if (req.body.notes !== undefined) {
    const notes = String(req.body.notes ?? "").trim()
    payment.notes = notes || undefined
  }
  if (req.body.status !== undefined) {
    payment.status = req.body.status
  } else if (
    req.body.amount !== undefined ||
    req.body.paidAmount !== undefined ||
    req.body.paidDate !== undefined
  ) {
    payment.status = derivePaymentStatus(payment.amount, payment.paidAmount, payment.dueDate)
  }
  if ((payment.paidAmount ?? 0) > 0 && !payment.paidDate) {
    payment.paidDate = new Date()
  }
  if ((payment.paidAmount ?? 0) <= 0) {
    payment.paidDate = undefined
  }
  if ((payment.paidAmount ?? 0) > 0) {
    if (!payment.createdBy) payment.createdBy = req.user.id
    if (!String(payment.notes ?? "").trim()) {
      const student = payment.studentId
        ? await User.findById(payment.studentId).select("name")
        : null
      payment.notes = tuitionPaymentComment(student?.name)
    }
  }

  await payment.save()

  await recordAudit({
    req,
    action: "update",
    category: "payments",
    targetType: "payment",
    targetId: payment._id,
    targetLabel: `${payment.amount}`,
    details: { patch: req.body },
  })

  const [enriched] = await paymentsWithCreatedByName([payment])
  res.json(enriched)
})

export const deletePayment = asyncHandler(async (req, res) => {
  const payment = await assertTenantDoc(Payment, req.params.id, req)
  await assertPaymentGroup(payment.groupId, req)
  await Payment.findByIdAndDelete(payment._id)

  await recordAudit({
    req,
    action: "delete",
    category: "payments",
    targetType: "payment",
    targetId: payment._id,
    targetLabel: `${payment.amount}`,
  })

  res.json({ ok: true })
})

export const markPaid = asyncHandler(async (req, res) => {
  const payment = await assertTenantDoc(Payment, req.params.id, req)
  await assertPaymentGroup(payment.groupId, req)
  if (!payment) throw ApiError.notFound("Payment not found")

  const currentPaid = effectivePaidAmount(payment)
  const remaining = Math.max(0, payment.amount - currentPaid)
  const increment = req.body?.paidAmount ?? remaining
  const paidAmount = Math.min(payment.amount, currentPaid + increment)

  payment.paidAmount = paidAmount
  payment.status = derivePaymentStatus(payment.amount, paidAmount, payment.dueDate)
  if (paidAmount > 0) {
    payment.paidDate = req.body?.paidDate ? new Date(req.body.paidDate) : new Date()
    payment.createdBy = req.user.id
  }
  if (["cash", "card", "transfer"].includes(req.body?.method)) {
    payment.method = req.body.method
  } else if (paidAmount > 0 && !payment.method) {
    payment.method = "cash"
  }
  if (typeof req.body?.notes === "string" && req.body.notes.trim()) {
    payment.notes = req.body.notes.trim()
  }

  const [student, group] = await Promise.all([
    payment.studentId ? User.findById(payment.studentId).select("name") : null,
    payment.groupId ? Group.findById(payment.groupId).select("name") : null,
  ])

  if (paidAmount > 0 && !String(payment.notes ?? "").trim()) {
    payment.notes = tuitionPaymentComment(student?.name)
  }

  await payment.save()

  await recordAudit({
    req,
    action: "mark_paid",
    category: "payments",
    targetType: "payment",
    targetId: payment._id,
    targetLabel: `${payment.amount}`,
    details: {
      studentId: payment.studentId,
      studentName: student?.name ?? null,
      groupId: payment.groupId,
      groupName: group?.name ?? null,
      amount: payment.amount,
      periodLabel: payment.periodLabel,
      increment: paidAmount - currentPaid,
    },
  })

  await notifyParentPayment(payment, paidAmount - currentPaid)

  const [enriched] = await paymentsWithCreatedByName([payment])
  res.json(enriched)
})

export const markUnpaid = asyncHandler(async (req, res) => {
  const payment = await assertTenantDoc(Payment, req.params.id, req)
  await assertPaymentGroup(payment.groupId, req)
  payment.paidAmount = 0
  payment.status = derivePaymentStatus(payment.amount, 0, payment.dueDate)
  payment.paidDate = undefined
  await payment.save()

  const [student, group] = await Promise.all([
    payment.studentId ? User.findById(payment.studentId).select("name") : null,
    payment.groupId ? Group.findById(payment.groupId).select("name") : null,
  ])

  await recordAudit({
    req,
    action: "mark_unpaid",
    category: "payments",
    targetType: "payment",
    targetId: payment._id,
    targetLabel: `${payment.amount}`,
    details: {
      studentId: payment.studentId,
      studentName: student?.name ?? null,
      groupId: payment.groupId,
      groupName: group?.name ?? null,
      amount: payment.amount,
      periodLabel: payment.periodLabel,
      newStatus: payment.status,
    },
  })

  res.json(payment)
})

function emptyGroupFinanceSummary() {
  return { expectedTotal: 0, paidTotal: 0, overdueTotal: 0, pendingTotal: 0 }
}

function accumulateGroupFinanceSummary(summary, payment) {
  summary.expectedTotal += payment.amount
  const paid = effectivePaidAmount(payment)
  if (payment.status === "paid" || paid >= payment.amount) summary.paidTotal += paid
  else if (paid > 0) summary.paidTotal += paid
  else if (payment.status === "overdue") summary.overdueTotal += payment.amount
  else summary.pendingTotal += payment.amount
}

/** Finance summary for a group. */
export const groupFinanceSummary = asyncHandler(async (req, res) => {
  await assertPaymentGroup(req.params.id, req)
  const payments = await Payment.find({ groupId: req.params.id, ...opsFilter(req) })
  const summary = emptyGroupFinanceSummary()
  for (const p of payments) accumulateGroupFinanceSummary(summary, p)
  res.json(summary)
})

/**
 * Batch finance summaries for many groups in one query.
 * Query: ?ids=id1,id2,... — returns { [groupId]: summary }.
 * Scoped to the caller's org / teacher-visible groups.
 */
export const groupFinanceSummaries = asyncHandler(async (req, res) => {
  const requestedIds = req.query.ids
  const allowedIds = await resourceGroupIds(req, STAFF_PERMISSIONS.PAYMENTS_VIEW_ALL)
  const groupIds =
    allowedIds === null
      ? requestedIds
      : requestedIds.filter((id) => allowedIds.includes(String(id)))

  const result = Object.fromEntries(
    requestedIds.map((id) => [id, emptyGroupFinanceSummary()]),
  )
  if (groupIds.length === 0) {
    res.json(result)
    return
  }

  const payments = await Payment.find({
    groupId: { $in: groupIds },
    ...opsFilter(req),
  }).select("groupId amount paidAmount status")

  for (const payment of payments) {
    const key = String(payment.groupId)
    const summary = result[key] ?? emptyGroupFinanceSummary()
    accumulateGroupFinanceSummary(summary, payment)
    result[key] = summary
  }

  res.json(result)
})
