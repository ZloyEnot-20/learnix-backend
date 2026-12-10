import { Payment } from "../models/Payment.js"
import { Group } from "../models/Group.js"
import { User } from "../models/User.js"
import { derivePaymentStatus } from "./paymentStatus.service.js"
import { computeExpectedInvoiceAmount } from "./discount.service.js"
import { getOrgSettings } from "./orgSettings.service.js"
import { isStudentActive } from "./student.service.js"
import {
  orgCurrentPeriodMonth,
  orgLocalToUtcMs,
  orgPeriodMonthFromInstant,
  shiftPeriodMonth,
} from "../lib/org-time.js"

export function periodLabelForMonth(periodMonth, locale = "en") {
  const [year, month] = String(periodMonth).split("-").map(Number)
  if (!year || !month) return periodMonth
  return new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString(
    locale === "ru" ? "ru-RU" : locale === "uz" ? "uz-UZ" : "en-US",
    { month: "long", year: "numeric", timeZone: "UTC" },
  )
}

export function dueDateForPeriodMonth(periodMonth, billingDueDay = 5) {
  const [year, month] = String(periodMonth).split("-").map(Number)
  const day = Math.min(Math.max(1, Number(billingDueDay) || 5), 28)
  // Noon in org timezone (UTC+5), not device/host local.
  return new Date(orgLocalToUtcMs({ year, month, day, hour: 12 }))
}

export function currentPeriodMonth(date = new Date()) {
  return orgCurrentPeriodMonth(date)
}

export function previousPeriodMonth(periodMonth) {
  return shiftPeriodMonth(periodMonth, -1)
}

function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

/** Count scheduled lesson dates for a group in YYYY-MM. */
export function countScheduledLessonsInMonth(group, periodMonth) {
  const weekdays = (group.lessonWeekdays ?? []).map(Number)
  if (!weekdays.length) return 0
  const [year, month] = String(periodMonth).split("-").map(Number)
  const totalDays = daysInMonth(year, month)
  let count = 0
  for (let day = 1; day <= totalDays; day++) {
    const wd = new Date(Date.UTC(year, month - 1, day)).getUTCDay()
    if (weekdays.includes(wd)) count += 1
  }
  return count
}

/**
 * Lessons in month that fall within [joinedAt, leftAt].
 * leftAt null = still in group.
 */
export function countBillableLessonsInMonth(group, periodMonth, joinedAt, leftAt = null) {
  const weekdays = (group.lessonWeekdays ?? []).map(Number)
  if (!weekdays.length) return 0
  const [year, month] = String(periodMonth).split("-").map(Number)
  const totalDays = daysInMonth(year, month)
  const joinMs = joinedAt ? new Date(joinedAt).getTime() : 0
  const leaveMs = leftAt ? new Date(leftAt).getTime() : Number.POSITIVE_INFINITY
  let count = 0
  for (let day = 1; day <= totalDays; day++) {
    const date = new Date(Date.UTC(year, month - 1, day, 12, 0, 0))
    const wd = date.getUTCDay()
    if (!weekdays.includes(wd)) continue
    const ms = date.getTime()
    if (ms >= joinMs && ms <= leaveMs) count += 1
  }
  return count
}

export function paymentPeriodMonth(payment) {
  if (payment?.periodMonth) return payment.periodMonth
  return orgPeriodMonthFromInstant(payment.dueDate)
}

export async function refreshOverdueStatuses(orgId = null) {
  const filter = {
    status: { $in: ["pending", "partial"] },
    dueDate: { $lt: new Date() },
  }
  if (orgId) filter.orgId = orgId
  const payments = await Payment.find(filter)
  let updated = 0
  for (const payment of payments) {
    const next = derivePaymentStatus(payment.amount, payment.paidAmount ?? 0, payment.dueDate)
    if (next !== payment.status) {
      payment.status = next
      await payment.save()
      updated += 1
    }
  }
  return updated
}

async function resolveBaseFee(group, student, periodMonth, settings) {
  const monthlyFee = Math.max(0, Number(group.monthlyFee) || 0)
  if (!settings.prorateInvoices) return monthlyFee

  const totalLessons = countScheduledLessonsInMonth(group, periodMonth)
  if (totalLessons <= 0) return monthlyFee

  const joinedAt = student.groupJoinedAt || student.joinedAt || null
  const billable = countBillableLessonsInMonth(group, periodMonth, joinedAt, null)
  if (billable >= totalLessons) return monthlyFee
  if (billable <= 0) return 0
  return Math.round((monthlyFee * billable) / totalLessons)
}

/**
 * Create missing monthly invoices for active students in an org.
 * Idempotent: skips student+group+periodMonth that already have a payment.
 */
export async function generateMonthlyInvoices(orgId, periodMonth, { locale = "en" } = {}) {
  if (!orgId || !periodMonth) return { created: 0, skipped: 0 }

  const settings = await getOrgSettings(orgId)
  const dueDate = dueDateForPeriodMonth(periodMonth, settings.billingDueDay)
  const periodLabel = periodLabelForMonth(periodMonth, locale)

  const students = await User.find({
    orgId,
    type: "student",
    groupId: { $exists: true, $ne: null },
  })

  const activeStudents = students.filter((s) => isStudentActive(s))
  const groupIds = [...new Set(activeStudents.map((s) => String(s.groupId)).filter(Boolean))]
  const groups = await Group.find({ _id: { $in: groupIds }, orgId })
  const groupById = new Map(groups.map((g) => [String(g._id), g]))

  let created = 0
  let skipped = 0

  for (const student of activeStudents) {
    const group = groupById.get(String(student.groupId))
    if (!group) {
      skipped += 1
      continue
    }

    const already = await Payment.find({
      orgId,
      studentId: student._id,
      groupId: group._id,
    })
    if (already.some((p) => paymentPeriodMonth(p) === periodMonth)) {
      skipped += 1
      continue
    }

    const baseFee = await resolveBaseFee(group, student, periodMonth, settings)
    const priced = await computeExpectedInvoiceAmount({
      orgId,
      studentId: student._id,
      groupId: group._id,
      periodMonth,
      monthlyFee: baseFee,
    })

    // Late joiners: due date is not earlier than the day they joined the group
    // (end of that UTC day), so creating an invoice after billingDueDay does
    // not mark them overdue on the same day they were added.
    const joinedAt = student.groupJoinedAt || student.joinedAt || null
    let effectiveDueDate = dueDate
    if (joinedAt) {
      const joinDate = new Date(joinedAt)
      if (joinDate.getTime() > dueDate.getTime()) {
        effectiveDueDate = new Date(
          Date.UTC(
            joinDate.getUTCFullYear(),
            joinDate.getUTCMonth(),
            joinDate.getUTCDate(),
            23,
            59,
            59,
            999,
          ),
        )
      }
    }

    await Payment.create({
      orgId,
      studentId: student._id,
      groupId: group._id,
      amount: priced.amount,
      paidAmount: 0,
      discountAmount: priced.discountAmount,
      periodMonth,
      periodLabel,
      dueDate: effectiveDueDate,
      status: derivePaymentStatus(priced.amount, 0, effectiveDueDate),
    })
    created += 1
  }

  await refreshOverdueStatuses(orgId)
  return { created, skipped, periodMonth }
}

/** Generate current-month invoices for every org that has students. */
export async function generateInvoicesForAllOrgs(periodMonth = currentPeriodMonth()) {
  const orgIds = await User.distinct("orgId", { type: "student", orgId: { $ne: null } })
  const results = []
  for (const orgId of orgIds) {
    results.push({
      orgId,
      ...(await generateMonthlyInvoices(orgId, periodMonth)),
    })
  }
  return results
}
