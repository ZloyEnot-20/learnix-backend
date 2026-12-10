import { User } from "../models/User.js"
import { Group } from "../models/Group.js"
import { Submission } from "../models/Submission.js"
import { Homework } from "../models/Homework.js"
import { IssueReport } from "../models/IssueReport.js"
import { Payment } from "../models/Payment.js"
import { StudentActivity } from "../models/StudentActivity.js"
import { AdminBroadcast } from "../models/AdminBroadcast.js"
import { AdminAlertRead } from "../models/AdminAlertRead.js"
import { Lead } from "../models/Lead.js"
import { LeadStage } from "../models/LeadStage.js"
import { LessonSession } from "../models/LessonSession.js"
import { ACTIVE_STUDENT_FILTER } from "./student.service.js"
import { notifyMany } from "./notification.service.js"
import { isAdminType, USER_TYPES } from "../constants/userTypes.js"
import { hasRbacPermission } from "./rbac.service.js"
import { effectivePaidAmount } from "./paymentStatus.service.js"
import { getOrgSettings } from "./orgSettings.service.js"
import {
  getOrgClock,
  orgDaysAgoDate,
  orgEndOfToday,
  orgStartOfMonth,
  orgStartOfToday,
  orgTodayDateString,
} from "../lib/org-time.js"

/** Pipeline stages that mean the lead still needs first contact. */
const LEAD_NEEDS_CONTACT_KEYS = ["new", "to_contact"]
/** Severe debt for KPI cards (long overdue). */
const OVERDUE_ATTENTION_DAYS = 30
/** Leads in contact stages older than this are urgent. */
const LEAD_STALE_MS = 24 * 60 * 60 * 1000

const LEAD_ALERT_TYPES = new Set(["lead_new", "lead_followup"])
const SEVERITY_ORDER = { critical: 0, warning: 1, info: 2 }

/** Staff with full admin type see all alerts; leads-only viewers get lead alerts. */
export function shouldListLeadOnlyAlerts(user) {
  if (!user) return true
  if (isAdminType(user.type)) return false
  return hasRbacPermission(user.rbacPermissions, "leads", "view", { needScope: "own" })
}

export function canAccessAdminAlerts(user) {
  if (!user) return false
  if (isAdminType(user.type)) return true
  return hasRbacPermission(user.rbacPermissions, "leads", "view", { needScope: "own" })
}

const ONLINE_THRESHOLD_MS = 15 * 60 * 1000
const REVIEW_DELAY_MS = 48 * 60 * 60 * 1000
const MANUAL_REVIEW_SUBJECTS = new Set(["speaking", "writing", "grammar"])

function startOfToday() {
  return orgStartOfToday()
}

/** Recent login that has not been ended by an explicit logout. */
function onlineByLoginFilter(onlineSince) {
  return {
    lastLoginAt: { $gte: onlineSince },
    $or: [
      { lastLogoutAt: { $exists: false } },
      { lastLogoutAt: null },
      { $expr: { $lt: ["$lastLogoutAt", "$lastLoginAt"] } },
    ],
  }
}

function isOnlineFromLogin(lastLoginAt, lastLogoutAt, onlineSince) {
  if (!lastLoginAt || lastLoginAt < onlineSince) return false
  if (lastLogoutAt && lastLogoutAt >= lastLoginAt) return false
  return true
}

function laterDate(a, b) {
  if (!a) return b ?? null
  if (!b) return a
  return a > b ? a : b
}

function submissionNeedsManualReview(sub, homeworkById) {
  if (sub.status !== "submitted") return false
  const hw = homeworkById.get(sub.homeworkId)
  if (!hw) return false
  return MANUAL_REVIEW_SUBJECTS.has(hw.subject)
}

async function loadHomeworkMap(orgFilter) {
  const rows = await Homework.find(orgFilter).select("_id subject title groupId").lean()
  return new Map(rows.map((h) => [h._id, h]))
}

async function pendingReviewSubmissionIds(orgFilter, homeworkById) {
  const subs = await Submission.find({ ...orgFilter, status: "submitted" })
    .select("homeworkId")
    .lean()
  return subs.filter((s) => submissionNeedsManualReview(s, homeworkById)).length
}

function startOfMonth() {
  return orgStartOfMonth()
}

function endOfToday() {
  return orgEndOfToday()
}

function daysAgoDate(days) {
  return orgDaysAgoDate(days)
}

function todayDateString() {
  return orgTodayDateString()
}

function lessonDateKey(value) {
  if (!value) return ""
  if (typeof value === "string") return value.slice(0, 10)
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return ""
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`
}

function isTeacherFaultCancel(lesson) {
  return lesson?.canceled === true && lesson?.cancelFault === "teacher"
}

/** Rolling window for teacher conducted-lesson efficiency on the attention widget. */
const TEACHER_EFFICIENCY_WINDOW_DAYS = 30

/**
 * Same fixed bands as teacher detail KPI (product spec, not org-configurable):
 * red (low) &lt; 80, yellow (attention) 80–89, green ≥ 90.
 * Window: last 30 calendar days through today.
 * @returns {{
 *   teachers: Array<{id: string, name: string, rate: number, band: 'attention'|'low'}>,
 *   critical: number,
 *   target: number,
 * }}
 */
async function findLowEfficiencyTeachers(orgFilter) {
  // Keep in sync with TEACHER_CONDUCTED_THRESHOLDS in teacher-detail-modal.tsx
  const target = 90
  const critical = 80
  const asOf = todayDateString()
  const from = daysAgoDate(TEACHER_EFFICIENCY_WINDOW_DAYS)
  const fromKey = orgTodayDateString(from)
  const fromUtc = new Date(`${fromKey}T00:00:00.000Z`)
  const toUtc = new Date(`${asOf}T23:59:59.999Z`)

  const teachers = await User.find({
    ...orgFilter,
    type: USER_TYPES.TEACHER,
    deletedAt: null,
  })
    .select("_id name")
    .lean()
  if (teachers.length === 0) return { teachers: [], critical, target }

  const teacherIds = teachers.map((t) => t._id)
  const groups = await Group.find({ ...orgFilter, teacherId: { $in: teacherIds } })
    .select("_id teacherId")
    .lean()
  if (groups.length === 0) return { teachers: [], critical, target }

  const groupIds = groups.map((g) => g._id)
  const teacherByGroup = new Map(
    groups.map((g) => [String(g._id), String(g.teacherId)]),
  )
  const lessons = await LessonSession.find({
    ...orgFilter,
    groupId: { $in: groupIds },
    date: { $gte: fromUtc, $lte: toUtc },
  })
    .select("groupId date canceled cancelFault")
    .lean()

  const monthKey = asOf.slice(0, 7)
  const stats30d = new Map()
  const statsMonth = new Map()
  for (const lesson of lessons) {
    const key = lessonDateKey(lesson.date)
    if (!key || key < fromKey || key > asOf) continue
    const teacherId = teacherByGroup.get(String(lesson.groupId))
    if (!teacherId) continue
    const bump = (map) => {
      const entry = map.get(teacherId) ?? { planned: 0, teacherFaultCancels: 0 }
      entry.planned += 1
      if (isTeacherFaultCancel(lesson)) entry.teacherFaultCancels += 1
      map.set(teacherId, entry)
    }
    bump(stats30d)
    if (key.startsWith(monthKey)) bump(statsMonth)
  }

  const rateOf = (entry) => {
    if (!entry || entry.planned === 0) return null
    const conducted = entry.planned - entry.teacherFaultCancels
    return Math.round((conducted / entry.planned) * 100)
  }

  const low = []
  for (const teacher of teachers) {
    const id = String(teacher._id)
    const rates = [rateOf(stats30d.get(id)), rateOf(statsMonth.get(id))].filter(
      (r) => typeof r === "number",
    )
    if (rates.length === 0) continue
    // Worst window wins so yellow/red on the teachers page (current month) still surfaces.
    const rate = Math.min(...rates)
    // Yellow + red: anything below the green "Норма" band (≥90).
    if (rate >= target) continue
    low.push({
      id: teacher._id,
      name: teacher.name,
      rate,
      band: rate < critical ? "low" : "attention",
    })
  }
  return {
    teachers: low.sort((a, b) => a.rate - b.rate),
    critical,
    target,
  }
}

const ATTENDED_STATUSES = new Set(["present", "late", "excused"])
/** Same bands as frontend attendanceKpiStatus: yellow 80–89, red &lt;80. */
const ATTENDANCE_TARGET = 90
const ATTENDANCE_CRITICAL = 80

function studentJoinDateKey(student) {
  const raw = student?.groupJoinedAt || student?.joinedAt
  if (!raw) return "0000-01-01"
  return lessonDateKey(raw)
}

/**
 * Groups with yellow/red attendance over the last 30 days (and current month).
 * Only lessons with saved attendance are counted.
 * @returns {{
 *   groups: Array<{id: string, name: string, rate: number, band: 'attention'|'low'}>,
 *   critical: number,
 *   target: number,
 * }}
 */
async function findLowAttendanceGroups(orgFilter) {
  const target = ATTENDANCE_TARGET
  const critical = ATTENDANCE_CRITICAL
  const asOf = todayDateString()
  const from = daysAgoDate(TEACHER_EFFICIENCY_WINDOW_DAYS)
  const fromKey = orgTodayDateString(from)
  const fromUtc = new Date(`${fromKey}T00:00:00.000Z`)
  const toUtc = new Date(`${asOf}T23:59:59.999Z`)
  const monthKey = asOf.slice(0, 7)

  const groups = await Group.find(orgFilter).select("_id name").lean()
  if (groups.length === 0) return { groups: [], critical, target }

  const groupIds = groups.map((g) => g._id)
  const [students, lessons] = await Promise.all([
    User.find({
      ...orgFilter,
      type: USER_TYPES.STUDENT,
      deletedAt: null,
      groupId: { $in: groupIds },
    })
      .select("_id groupId groupJoinedAt joinedAt")
      .lean(),
    LessonSession.find({
      ...orgFilter,
      groupId: { $in: groupIds },
      canceled: { $ne: true },
      attendanceMarked: true,
      date: { $gte: fromUtc, $lte: toUtc },
    })
      .select("groupId date attendance")
      .lean(),
  ])

  const studentsByGroup = new Map()
  for (const s of students) {
    const gid = String(s.groupId)
    const list = studentsByGroup.get(gid) ?? []
    list.push(s)
    studentsByGroup.set(gid, list)
  }

  const stats30d = new Map()
  const statsMonth = new Map()
  const bump = (map, groupId, attendedDelta, totalDelta) => {
    const entry = map.get(groupId) ?? { attended: 0, total: 0 }
    entry.attended += attendedDelta
    entry.total += totalDelta
    map.set(groupId, entry)
  }

  for (const lesson of lessons) {
    const key = lessonDateKey(lesson.date)
    if (!key || key < fromKey || key > asOf) continue
    const gid = String(lesson.groupId)
    const members = studentsByGroup.get(gid) ?? []
    if (members.length === 0) continue

    const byStudent = new Map(
      (lesson.attendance || []).map((row) => [String(row.studentId), row.status]),
    )
    let expected = 0
    let attended = 0
    for (const s of members) {
      const joinKey = studentJoinDateKey(s)
      if (key < joinKey) continue
      expected += 1
      const status = byStudent.get(String(s._id))
      if (status && ATTENDED_STATUSES.has(status)) attended += 1
    }
    if (expected === 0) continue
    bump(stats30d, gid, attended, expected)
    if (key.startsWith(monthKey)) bump(statsMonth, gid, attended, expected)
  }

  const rateOf = (entry) => {
    if (!entry || entry.total === 0) return null
    return Math.round((entry.attended / entry.total) * 100)
  }

  const low = []
  for (const group of groups) {
    const id = String(group._id)
    const rates = [rateOf(stats30d.get(id)), rateOf(statsMonth.get(id))].filter(
      (r) => typeof r === "number",
    )
    if (rates.length === 0) continue
    const rate = Math.min(...rates)
    if (rate >= target) continue
    low.push({
      id: group._id,
      name: group.name,
      rate,
      band: rate < critical ? "low" : "attention",
    })
  }

  return {
    groups: low.sort((a, b) => a.rate - b.rate),
    critical,
    target,
  }
}

function leadStageEnteredAt(lead) {
  const hist = Array.isArray(lead.stageHistory) ? lead.stageHistory : []
  if (hist.length > 0) {
    const last = hist[hist.length - 1]
    if (last?.at) return new Date(last.at)
  }
  return lead.createdAt ? new Date(lead.createdAt) : new Date(0)
}

/**
 * Leads stuck in New / Need to contact longer than LEAD_STALE_MS.
 * @returns {{ count: number, maxHours: number }}
 */
async function summarizeStaleLeads(orgFilter) {
  const stages = await LeadStage.find({
    ...orgFilter,
    key: { $in: LEAD_NEEDS_CONTACT_KEYS },
    deletedAt: null,
  })
    .select("_id")
    .lean()
  if (stages.length === 0) return { count: 0, maxHours: 0 }

  const leads = await Lead.find({
    ...orgFilter,
    stageId: { $in: stages.map((s) => s._id) },
    convertedAt: null,
  })
    .select("createdAt stageHistory")
    .lean()

  const cutoff = Date.now() - LEAD_STALE_MS
  let maxAgeMs = 0
  let count = 0
  for (const lead of leads) {
    const entered = leadStageEnteredAt(lead).getTime()
    if (entered > cutoff) continue
    count += 1
    maxAgeMs = Math.max(maxAgeMs, Date.now() - entered)
  }
  return {
    count,
    maxHours: count ? Math.max(24, Math.floor(maxAgeMs / (60 * 60 * 1000))) : 0,
  }
}

/**
 * Manual-review submissions waiting longer than REVIEW_DELAY_MS.
 * @returns {{ count: number, subjects: string[] }}
 */
async function summarizeDelayedReviews(orgFilter, homeworkById) {
  const reviewCutoff = new Date(Date.now() - REVIEW_DELAY_MS)
  const subs = await Submission.find({
    ...orgFilter,
    status: "submitted",
    submittedAt: { $lte: reviewCutoff },
  })
    .select("homeworkId")
    .lean()

  const subjects = new Set()
  let count = 0
  for (const sub of subs) {
    if (!submissionNeedsManualReview(sub, homeworkById)) continue
    count += 1
    const hw = homeworkById.get(sub.homeworkId)
    if (hw?.subject) subjects.add(String(hw.subject))
  }
  return { count, subjects: [...subjects] }
}

function daysBetween(from, to = new Date()) {
  const a = orgStartOfToday(from)
  const b = orgStartOfToday(to)
  return Math.max(0, Math.round((b.getTime() - a.getTime()) / (24 * 60 * 60 * 1000)))
}

function canPerm(user, module, action) {
  if (!user) return false
  if (user.type === USER_TYPES.SUPER_ADMIN || isAdminType(user.type)) return true
  return hasRbacPermission(user.rbacPermissions, module, action, { needScope: "own" })
}

export async function getDashboardStats(orgFilter, user = null) {
  const today = startOfToday()
  const todayEnd = endOfToday()
  const monthStart = startOfMonth()
  const onlineSince = new Date(Date.now() - ONLINE_THRESHOLD_MS)
  const overdueCutoff = daysAgoDate(OVERDUE_ATTENTION_DAYS)
  const homeworkById = await loadHomeworkMap(orgFilter)

  const canViewPayments = canPerm(user, "payments", "view")
  const canViewLeads = canPerm(user, "leads", "view")
  const canViewTeachers =
    canPerm(user, "staff", "view") || canPerm(user, "groups", "view")
  const canViewHomework = canPerm(user, "homework", "view")
  const canViewAttendance =
    canPerm(user, "attendance", "view") || canPerm(user, "groups", "view")

  const [
    totalStudents,
    totalTeachers,
    activeToday,
    loginOnlineIds,
    activeStudentIds,
    pendingHomeworkReview,
    homeworkCompletedToday,
    newRegistrationsToday,
    studentsGrowthMonth,
    newLeadsMonth,
    overduePayments,
    attentionOverduePayments,
    lessonsToday,
    staleLeads,
    lowEfficiencyTeachers,
    delayedReviews,
    lowAttendanceGroups,
  ] = await Promise.all([
    User.countDocuments({ ...orgFilter, type: USER_TYPES.STUDENT, ...ACTIVE_STUDENT_FILTER }),
    User.countDocuments({ ...orgFilter, type: USER_TYPES.TEACHER }),
    User.countDocuments({
      ...orgFilter,
      deletedAt: null,
      lastLoginAt: { $gte: today },
    }),
    User.distinct("_id", {
      ...orgFilter,
      deletedAt: null,
      ...onlineByLoginFilter(onlineSince),
    }),
    StudentActivity.distinct("studentId", {
      ...orgFilter,
      at: { $gte: onlineSince },
    }),
    pendingReviewSubmissionIds(orgFilter, homeworkById),
    Submission.countDocuments({
      ...orgFilter,
      status: { $in: ["submitted", "graded"] },
      submittedAt: { $gte: today },
    }),
    User.countDocuments({
      ...orgFilter,
      type: USER_TYPES.STUDENT,
      joinedAt: { $gte: today },
    }),
    User.countDocuments({
      ...orgFilter,
      type: USER_TYPES.STUDENT,
      ...ACTIVE_STUDENT_FILTER,
      joinedAt: { $gte: monthStart },
    }),
    Lead.countDocuments({ ...orgFilter, createdAt: { $gte: monthStart } }),
    Payment.find({
      ...orgFilter,
      status: "overdue",
      dueDate: { $lte: overdueCutoff },
    })
      .select("studentId amount paidAmount")
      .lean(),
    canViewPayments
      ? Payment.find({
          ...orgFilter,
          status: "overdue",
          dueDate: { $lt: new Date() },
        })
          .select("studentId amount paidAmount dueDate")
          .lean()
      : Promise.resolve([]),
    LessonSession.countDocuments({
      ...orgFilter,
      date: { $gte: today, $lte: todayEnd },
      canceled: { $ne: true },
    }),
    canViewLeads ? summarizeStaleLeads(orgFilter) : Promise.resolve({ count: 0, maxHours: 0 }),
    canViewTeachers
      ? findLowEfficiencyTeachers(orgFilter)
      : Promise.resolve({ teachers: [], critical: 80, target: 90 }),
    canViewHomework
      ? summarizeDelayedReviews(orgFilter, homeworkById)
      : Promise.resolve({ count: 0, subjects: [] }),
    canViewAttendance
      ? findLowAttendanceGroups(orgFilter)
      : Promise.resolve({ groups: [], critical: 80, target: 90 }),
  ])

  const onlineIds = [...new Set([...loginOnlineIds, ...activeStudentIds])]
  const usersOnlineNow =
    onlineIds.length === 0
      ? 0
      : await User.countDocuments({
          ...orgFilter,
          _id: { $in: onlineIds },
          deletedAt: null,
        })

  let debtAmount = 0
  const debtorIds = new Set()
  for (const p of overduePayments) {
    const remaining = Math.max(0, (p.amount ?? 0) - effectivePaidAmount(p))
    if (remaining <= 0) continue
    debtAmount += remaining
    if (p.studentId) debtorIds.add(String(p.studentId))
  }

  const monthPayments = await Payment.find({
    ...orgFilter,
    paidDate: { $gte: monthStart },
    paidAmount: { $gt: 0 },
  })
    .select("paidAmount status amount paidDate")
    .lean()

  let revenueMonth = 0
  for (const p of monthPayments) {
    revenueMonth += effectivePaidAmount(p)
  }

  const cards = {}
  if (canPerm(user, "students", "view")) {
    cards.students = totalStudents
    cards.studentsGrowthMonth = studentsGrowthMonth
  }
  if (canPerm(user, "payments", "view")) {
    cards.revenueMonth = revenueMonth
    cards.debtAmount = debtAmount
    cards.debtorCount = debtorIds.size
  }
  if (canPerm(user, "leads", "view")) {
    cards.newLeadsMonth = newLeadsMonth
  }

  let attentionDebtAmount = 0
  const attentionDebtorIds = new Set()
  let maxOverdueDays = 0
  for (const p of attentionOverduePayments) {
    const remaining = Math.max(0, (p.amount ?? 0) - effectivePaidAmount(p))
    if (remaining <= 0) continue
    attentionDebtAmount += remaining
    if (p.studentId) attentionDebtorIds.add(String(p.studentId))
    if (p.dueDate) maxOverdueDays = Math.max(maxOverdueDays, daysBetween(p.dueDate))
  }

  const attention = []
  if (canViewLeads && staleLeads.count > 0) {
    attention.push({
      id: "leads_unanswered",
      type: "leads_unanswered",
      severity: "critical",
      count: staleLeads.count,
      href: "leads",
      meta: { maxHours: staleLeads.maxHours },
    })
  }
  if (canViewPayments && attentionDebtorIds.size > 0) {
    attention.push({
      id: "debtors",
      type: "debtors",
      severity: "critical",
      count: attentionDebtorIds.size,
      href: "finance",
      amount: Math.round(attentionDebtAmount),
      meta: { maxOverdueDays },
    })
  }
  const lowTeachers = lowEfficiencyTeachers.teachers ?? []
  if (canViewTeachers && lowTeachers.length > 0) {
    const top = lowTeachers.slice(0, 3)
    const hasRed = lowTeachers.some((t) => t.band === "low")
    const primaryId = top[0]?.id ? String(top[0].id) : null
    attention.push({
      id: "teacher_low_efficiency",
      type: "teacher_low_efficiency",
      severity: hasRed ? "critical" : "warning",
      count: lowTeachers.length,
      // Deep-link opens the worst teacher's side panel on /admin/teachers/:id
      href: primaryId ? `teachers/${primaryId}` : "teachers",
      detail: top
        .map((t) => t.name)
        .filter(Boolean)
        .join(", "),
      meta: {
        threshold: lowEfficiencyTeachers.target ?? 90,
        teacherId: primaryId,
        teachers: top.map((t) => ({
          id: t.id ? String(t.id) : "",
          name: t.name || "",
          rate: t.rate,
        })),
      },
    })
  }
  if (canViewHomework && delayedReviews.count > 0) {
    attention.push({
      id: "homework_review",
      type: "homework_review",
      severity: "warning",
      count: delayedReviews.count,
      href: "homework-review",
      meta: { subjects: delayedReviews.subjects, hours: 48 },
    })
  }
  const lowAttendance = lowAttendanceGroups.groups ?? []
  if (canViewAttendance && lowAttendance.length > 0) {
    const worst = lowAttendance[0]
    attention.push({
      id: "low_attendance",
      type: "low_attendance",
      severity: "info",
      count: lowAttendance.length,
      href: "groups",
      detail: worst?.name,
      meta: {
        rate: worst?.rate,
        groupName: worst?.name,
        threshold: lowAttendanceGroups.target ?? 90,
        critical: lowAttendanceGroups.critical ?? 80,
      },
    })
  }

  attention.sort(
    (a, b) =>
      (SEVERITY_ORDER[a.severity] ?? 9) - (SEVERITY_ORDER[b.severity] ?? 9) ||
      (b.count ?? 0) - (a.count ?? 0),
  )

  const todayItems = []
  if (canPerm(user, "attendance", "view") && lessonsToday > 0) {
    todayItems.push({
      id: "lessons",
      type: "lessons",
      count: lessonsToday,
      href: "groups",
    })
  }
  if (newRegistrationsToday > 0 && canPerm(user, "students", "view")) {
    todayItems.push({
      id: "new_students",
      type: "new_students",
      count: newRegistrationsToday,
      href: "students",
    })
  }

  return {
    totalStudents,
    totalTeachers,
    activeUsersToday: activeToday,
    usersOnlineNow,
    pendingHomeworkReview,
    homeworkCompletedToday,
    newRegistrationsToday,
    cards,
    attention,
    today: todayItems,
    clock: getOrgClock(),
  }
}

/**
 * Users considered online: recent login OR recent student activity (15 min).
 * Matches the dashboard "Online now" metric as a proper union of both signals.
 */
export async function listOnlineUsers(orgFilter) {
  const onlineSince = new Date(Date.now() - ONLINE_THRESHOLD_MS)

  const [byLogin, activeStudentIds] = await Promise.all([
    User.find({
      ...orgFilter,
      deletedAt: null,
      ...onlineByLoginFilter(onlineSince),
    })
      .select("_id name login type lastLoginAt lastLogoutAt groupId avatarUrl")
      .lean(),
    StudentActivity.distinct("studentId", {
      ...orgFilter,
      at: { $gte: onlineSince },
    }),
  ])

  const byLoginIds = new Set(byLogin.map((u) => u._id))
  const missingIds = activeStudentIds.filter((id) => !byLoginIds.has(id))

  const byActivity =
    missingIds.length > 0
      ? await User.find({
          ...orgFilter,
          _id: { $in: missingIds },
          deletedAt: null,
        })
          .select("_id name login type lastLoginAt lastLogoutAt groupId avatarUrl")
          .lean()
      : []

  const users = [...byLogin, ...byActivity]
  if (users.length === 0) return []

  const allIds = users.map((u) => u._id)
  const groupIds = [...new Set(users.map((u) => u.groupId).filter(Boolean))]

  const [groups, lastActivities] = await Promise.all([
    groupIds.length
      ? Group.find({ _id: { $in: groupIds } })
          .select("_id name")
          .lean()
      : Promise.resolve([]),
    StudentActivity.aggregate([
      { $match: { ...orgFilter, studentId: { $in: allIds }, at: { $gte: onlineSince } } },
      { $group: { _id: "$studentId", lastAt: { $max: "$at" } } },
    ]),
  ])

  const groupNameById = new Map(groups.map((g) => [g._id, g.name]))
  const activityAtById = new Map(lastActivities.map((r) => [r._id, r.lastAt]))

  return users
    .map((u) => {
      const lastLoginAt = u.lastLoginAt ? new Date(u.lastLoginAt) : null
      const lastLogoutAt = u.lastLogoutAt ? new Date(u.lastLogoutAt) : null
      const lastActivityAt = activityAtById.get(u._id)
        ? new Date(activityAtById.get(u._id))
        : null
      const lastSeenAt = laterDate(laterDate(lastLoginAt, lastLogoutAt), lastActivityAt)

      return {
        id: u._id,
        name: u.name,
        login: u.login ?? null,
        type: u.type,
        avatarUrl: u.avatarUrl ?? null,
        groupId: u.groupId ?? null,
        groupName: u.groupId ? (groupNameById.get(u.groupId) ?? null) : null,
        lastLoginAt: lastLoginAt ? lastLoginAt.toISOString() : null,
        lastSeenAt: lastSeenAt ? lastSeenAt.toISOString() : null,
      }
    })
    .sort((a, b) => {
      const aTs = a.lastSeenAt ? Date.parse(a.lastSeenAt) : 0
      const bTs = b.lastSeenAt ? Date.parse(b.lastSeenAt) : 0
      return bTs - aTs
    })
}

export async function listTeachersOverview(orgFilter) {
  const teachers = await User.find({ ...orgFilter, type: USER_TYPES.TEACHER })
    .select("name avatarUrl lastLoginAt lastLogoutAt")
    .sort({ name: 1 })
    .lean()

  if (teachers.length === 0) return []

  const teacherIds = teachers.map((t) => t._id)
  const groups = await Group.find({ ...orgFilter, teacherId: { $in: teacherIds } })
    .select("_id teacherId name")
    .lean()
  const groupIds = groups.map((g) => g._id)
  const groupsByTeacher = new Map()
  for (const g of groups) {
    const list = groupsByTeacher.get(g.teacherId) ?? []
    list.push(g)
    groupsByTeacher.set(g.teacherId, list)
  }

  const students = groupIds.length
    ? await User.find({
        ...orgFilter,
        type: USER_TYPES.STUDENT,
        groupId: { $in: groupIds },
        ...ACTIVE_STUDENT_FILTER,
      })
        .select("_id groupId")
        .lean()
    : []

  const studentsByGroup = new Map()
  for (const s of students) {
    const list = studentsByGroup.get(s.groupId) ?? []
    list.push(s._id)
    studentsByGroup.set(s.groupId, list)
  }

  const homeworkById = await loadHomeworkMap(orgFilter)
  const studentIds = students.map((s) => s._id)
  const pendingSubs =
    studentIds.length > 0
      ? await Submission.find({
          ...orgFilter,
          studentId: { $in: studentIds },
          status: "submitted",
        })
          .select("studentId homeworkId")
          .lean()
      : []

  const pendingByStudent = new Map()
  for (const sub of pendingSubs) {
    if (!submissionNeedsManualReview(sub, homeworkById)) continue
    pendingByStudent.set(sub.studentId, (pendingByStudent.get(sub.studentId) ?? 0) + 1)
  }

  const onlineSince = new Date(Date.now() - ONLINE_THRESHOLD_MS)

  return teachers.map((t) => {
    const teacherGroups = groupsByTeacher.get(t._id) ?? []
    const attachedStudentIds = new Set()
    for (const g of teacherGroups) {
      for (const sid of studentsByGroup.get(g._id) ?? []) {
        attachedStudentIds.add(sid)
      }
    }
    let pendingReview = 0
    for (const sid of attachedStudentIds) {
      pendingReview += pendingByStudent.get(sid) ?? 0
    }
    const lastLoginAt = t.lastLoginAt ? new Date(t.lastLoginAt) : null
    const lastLogoutAt = t.lastLogoutAt ? new Date(t.lastLogoutAt) : null
    const lastActivityAt = laterDate(lastLoginAt, lastLogoutAt)
    const isOnline = isOnlineFromLogin(lastLoginAt, lastLogoutAt, onlineSince)

    return {
      id: t._id,
      name: t.name,
      avatarUrl: t.avatarUrl ?? null,
      studentCount: attachedStudentIds.size,
      pendingReview,
      lastLoginAt: lastLoginAt ? lastLoginAt.toISOString() : null,
      lastActivityAt: lastActivityAt ? lastActivityAt.toISOString() : null,
      isOnline,
      groupIds: teacherGroups.map((g) => g._id),
      groupNames: teacherGroups.map((g) => g.name),
    }
  })
}

export async function listHomeworkReviewQueue(orgFilter) {
  const homeworkById = await loadHomeworkMap(orgFilter)
  const manualHomeworkIds = [...homeworkById.entries()]
    .filter(([, hw]) => MANUAL_REVIEW_SUBJECTS.has(hw.subject))
    .map(([id]) => id)

  if (manualHomeworkIds.length === 0) return []

  const subs = await Submission.find({
    ...orgFilter,
    homeworkId: { $in: manualHomeworkIds },
    status: { $in: ["submitted", "graded"] },
  })
    .sort({ submittedAt: -1, updatedAt: -1 })
    .lean()

  const studentIds = [...new Set(subs.map((s) => s.studentId))]
  const students = studentIds.length
    ? await User.find({ _id: { $in: studentIds } })
        .select("name groupId")
        .lean()
    : []
  const studentById = new Map(students.map((s) => [s._id, s]))

  return subs
    .filter((s) => s.status === "submitted")
    .map((s) => {
      const hw = homeworkById.get(s.homeworkId)
      const student = studentById.get(s.studentId)
      return {
        id: s._id,
        studentId: s.studentId,
        studentName: student?.name ?? "Unknown",
        groupId: student?.groupId ?? null,
        homeworkId: s.homeworkId,
        homeworkTitle: hw?.title ?? "Homework",
        subject: hw?.subject ?? "grammar",
        submittedAt: s.submittedAt ?? s.updatedAt,
        status: s.status,
      }
    })
}

export async function sendBroadcast({
  orgId,
  sentBy,
  audience,
  audienceId,
  title,
  message,
}) {
  let studentIds = []
  let audienceLabel = "All students"

  if (audience === "all") {
    const rows = await User.find({
      orgId,
      type: USER_TYPES.STUDENT,
      ...ACTIVE_STUDENT_FILTER,
    })
      .select("_id")
      .lean()
    studentIds = rows.map((r) => r._id)
  } else if (audience === "group") {
    const group = await Group.findOne({ _id: audienceId, orgId }).select("name").lean()
    if (!group) throw new Error("Group not found")
    audienceLabel = group.name
    const rows = await User.find({
      orgId,
      type: USER_TYPES.STUDENT,
      groupId: audienceId,
      ...ACTIVE_STUDENT_FILTER,
    })
      .select("_id")
      .lean()
    studentIds = rows.map((r) => r._id)
  } else if (audience === "student") {
    const student = await User.findOne({
      _id: audienceId,
      orgId,
      type: USER_TYPES.STUDENT,
      ...ACTIVE_STUDENT_FILTER,
    })
      .select("name")
      .lean()
    if (!student) throw new Error("Student not found")
    audienceLabel = student.name
    studentIds = [audienceId]
  }

  if (studentIds.length === 0) {
    throw new Error("No recipients found for this audience")
  }

  await notifyMany(studentIds, {
    type: "system",
    title,
    message,
    data: { broadcast: true, audience },
  })

  const record = await AdminBroadcast.create({
    orgId,
    sentById: sentBy.id,
    sentByName: sentBy.name,
    audience,
    audienceId: audienceId ?? null,
    audienceLabel,
    title,
    message,
    recipientCount: studentIds.length,
  })

  return record.toJSON()
}

export async function listBroadcastHistory(orgFilter, limit = 50) {
  const rows = await AdminBroadcast.find(orgFilter).sort({ createdAt: -1 }).limit(limit).lean()
  return rows.map((r) => ({
    id: r._id,
    sentById: r.sentById,
    sentByName: r.sentByName,
    audience: r.audience,
    audienceId: r.audienceId ?? null,
    audienceLabel: r.audienceLabel ?? null,
    title: r.title,
    message: r.message,
    recipientCount: r.recipientCount,
    createdAt: r.createdAt,
  }))
}

function buildAlertKey(type, refId) {
  return `${type}:${refId}`
}

/**
 * @param {object} orgFilter
 * @param {string} userId
 * @param {{ leadOnly?: boolean }} [opts] When true, only lead-related alerts (sales / leads viewers).
 */
export async function listAdminAlerts(orgFilter, userId, opts = {}) {
  const leadOnly = opts.leadOnly === true
  const now = Date.now()
  const today = startOfToday()
  const reviewCutoff = new Date(now - REVIEW_DELAY_MS)
  const leadSince = new Date(now - 7 * 24 * 60 * 60 * 1000)

  const empty = Promise.resolve([])
  const [
    registrations,
    recentHomework,
    complaints,
    overduePayments,
    delayedReviews,
    recentLeads,
    dueFollowUps,
    readRows,
  ] = await Promise.all([
    leadOnly
      ? empty
      : User.find({
          ...orgFilter,
          type: USER_TYPES.STUDENT,
          joinedAt: { $gte: new Date(now - 7 * 24 * 60 * 60 * 1000) },
        })
          .select("name joinedAt")
          .sort({ joinedAt: -1 })
          .limit(20)
          .lean(),
    leadOnly
      ? empty
      : Submission.find({
          ...orgFilter,
          status: "submitted",
          submittedAt: { $gte: new Date(now - 7 * 24 * 60 * 60 * 1000) },
        })
          .select("studentId homeworkId submittedAt")
          .sort({ submittedAt: -1 })
          .limit(20)
          .lean(),
    leadOnly
      ? empty
      : IssueReport.find({ ...orgFilter, status: "open" })
          .sort({ createdAt: -1 })
          .limit(20)
          .lean(),
    leadOnly
      ? empty
      : Payment.find({
          ...orgFilter,
          status: "overdue",
          dueDate: { $lt: new Date() },
        })
          .sort({ dueDate: -1 })
          .limit(20)
          .lean(),
    leadOnly
      ? empty
      : Submission.find({
          ...orgFilter,
          status: "submitted",
          submittedAt: { $lte: reviewCutoff },
        })
          .select("studentId homeworkId submittedAt")
          .sort({ submittedAt: 1 })
          .limit(20)
          .lean(),
    Lead.find({
      ...orgFilter,
      createdAt: { $gte: leadSince },
    })
      .select("name phone source assigneeId createdAt")
      .sort({ createdAt: -1 })
      .limit(30)
      .lean(),
    Lead.find({
      ...orgFilter,
      followUps: {
        $elemMatch: {
          dueAt: { $lte: new Date(now) },
          cancelledAt: null,
        },
      },
    })
      .select("name phone assigneeId followUps")
      .limit(40)
      .lean(),
    AdminAlertRead.find({ ...orgFilter, userId }).select("alertKey readAt").lean(),
  ])

  const readKeys = new Set(readRows.map((r) => r.alertKey))
  const homeworkById = await loadHomeworkMap(orgFilter)
  const studentIds = [
    ...new Set([
      ...recentHomework.map((s) => s.studentId),
      ...delayedReviews.map((s) => s.studentId),
      ...overduePayments.map((p) => p.studentId),
    ]),
  ]
  const students = studentIds.length
    ? await User.find({ _id: { $in: studentIds } })
        .select("name")
        .lean()
    : []
  const studentNameById = new Map(students.map((s) => [s._id, s.name]))

  const alerts = []

  for (const s of registrations) {
    const key = buildAlertKey("registration", s._id)
    alerts.push({
      id: key,
      type: "registration",
      title: "New registration",
      message: `${s.name} joined the platform`,
      createdAt: s.joinedAt,
      read: readKeys.has(key),
      data: { studentId: s._id, studentName: s.name },
    })
  }

  for (const sub of recentHomework) {
    const hw = homeworkById.get(sub.homeworkId)
    if (!hw || !MANUAL_REVIEW_SUBJECTS.has(hw.subject)) continue
    const key = buildAlertKey("homework", sub._id)
    const studentName = studentNameById.get(sub.studentId) ?? "Student"
    alerts.push({
      id: key,
      type: "homework",
      title: "Homework submitted",
      message: `${studentName} submitted ${hw.title}`,
      createdAt: sub.submittedAt,
      read: readKeys.has(key),
      data: {
        submissionId: sub._id,
        homeworkId: sub.homeworkId,
        studentId: sub.studentId,
        subject: hw.subject,
      },
    })
  }

  for (const report of complaints) {
    const key = buildAlertKey("complaint", report._id)
    alerts.push({
      id: key,
      type: "complaint",
      title: "User report",
      message: `${report.studentName}: ${report.exerciseTitle}`,
      createdAt: report.createdAt,
      read: readKeys.has(key),
      data: { reportId: report._id, studentId: report.studentId },
    })
  }

  for (const pay of overduePayments) {
    const key = buildAlertKey("payment", pay._id)
    const studentName = studentNameById.get(pay.studentId) ?? "Student"
    alerts.push({
      id: key,
      type: "payment",
      title: "Payment overdue",
      message: `${studentName} — ${pay.periodLabel}`,
      createdAt: pay.dueDate,
      read: readKeys.has(key),
      data: { paymentId: pay._id, studentId: pay.studentId },
    })
  }

  for (const sub of delayedReviews) {
    const hw = homeworkById.get(sub.homeworkId)
    if (!hw || !MANUAL_REVIEW_SUBJECTS.has(hw.subject)) continue
    const key = buildAlertKey("review_delay", sub._id)
    const studentName = studentNameById.get(sub.studentId) ?? "Student"
    alerts.push({
      id: key,
      type: "review_delay",
      title: "Review delayed",
      message: `${hw.title} from ${studentName} awaits grading`,
      createdAt: sub.submittedAt,
      read: readKeys.has(key),
      data: {
        submissionId: sub._id,
        homeworkId: sub.homeworkId,
        studentId: sub.studentId,
      },
    })
  }

  for (const lead of recentLeads) {
    const key = buildAlertKey("lead_new", lead._id)
    const sourceLabel = lead.source ? String(lead.source) : "other"
    alerts.push({
      id: key,
      type: "lead_new",
      title: "New lead",
      message: `${lead.name} · ${lead.phone || "—"}${sourceLabel === "telegram" ? " (Telegram)" : ""}`,
      createdAt: lead.createdAt,
      read: readKeys.has(key),
      data: {
        leadId: lead._id,
        leadName: lead.name,
        leadPhone: lead.phone || "",
        source: sourceLabel,
        href: `/admin/leads?leadId=${encodeURIComponent(lead._id)}`,
      },
    })
  }

  for (const lead of dueFollowUps) {
    for (const fu of lead.followUps || []) {
      if (!fu || fu.cancelledAt) continue
      const dueMs = new Date(fu.dueAt).getTime()
      if (Number.isNaN(dueMs) || dueMs > now) continue
      const forUser =
        fu.createdById === userId || (lead.assigneeId && lead.assigneeId === userId)
      if (!forUser) continue
      const key = buildAlertKey("lead_followup", fu.id)
      alerts.push({
        id: key,
        type: "lead_followup",
        title: "Lead follow-up",
        message: `${lead.name}: ${fu.text}`,
        createdAt: fu.dueAt,
        read: readKeys.has(key),
        data: {
          leadId: lead._id,
          followUpId: fu.id,
          leadName: lead.name,
          leadPhone: lead.phone || "",
          comment: fu.text,
          href: `/admin/leads?leadId=${encodeURIComponent(lead._id)}`,
        },
      })
    }
  }

  if (!leadOnly && registrations.some((s) => s.joinedAt >= today)) {
    const count = registrations.filter((s) => s.joinedAt >= today).length
    const key = buildAlertKey("system", `registrations-${today.toISOString().slice(0, 10)}`)
    if (!alerts.some((a) => a.id === key)) {
      alerts.push({
        id: key,
        type: "system",
        title: "Daily summary",
        message: `${count} new student${count === 1 ? "" : "s"} registered today`,
        createdAt: new Date(),
        read: readKeys.has(key),
        data: { count },
      })
    }
  }

  const filtered = leadOnly ? alerts.filter((a) => LEAD_ALERT_TYPES.has(a.type)) : alerts
  filtered.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
  return filtered
}

export async function markAlertRead(orgFilter, userId, alertKey) {
  await AdminAlertRead.findOneAndUpdate(
    { ...orgFilter, userId, alertKey },
    { $set: { readAt: new Date() } },
    { upsert: true, new: true },
  )
  return { ok: true }
}

export async function markAllAlertsRead(orgFilter, userId, alertKeys) {
  if (!alertKeys.length) return { ok: true }
  const ops = alertKeys.map((alertKey) => ({
    updateOne: {
      filter: { ...orgFilter, userId, alertKey },
      update: { $set: { readAt: new Date() } },
      upsert: true,
    },
  }))
  await AdminAlertRead.bulkWrite(ops)
  return { ok: true }
}
