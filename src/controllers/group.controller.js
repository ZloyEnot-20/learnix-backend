import { Group } from "../models/Group.js"
import { User } from "../models/User.js"
import { Payment } from "../models/Payment.js"
import { LessonSession } from "../models/LessonSession.js"
import { asyncHandler } from "../utils/asyncHandler.js"
import { ApiError } from "../utils/ApiError.js"
import { addStudentToGroup, removeStudentFromGroup, isStudentActive } from "../services/student.service.js"
import {
  serializeGroupDoc,
  serializeGroups,
  assertSelectableGroup,
  ENTRY_TEST_GROUP_NAME,
  groupListFilter,
  assertTeacherGroupAccess,
  resolveGroupTeacherId,
  assertValidTeacherId,
  resourceGroupIds,
} from "../services/group.service.js"
import { STAFF_PERMISSIONS } from "../constants/staffPermissions.js"
import { recordAudit } from "../services/audit.service.js"
import {
  assertOrgGroup,
  assertTenantDoc,
  tenantFilter,
  withOrgId,
} from "../services/tenantScope.service.js"
import { USER_TYPES } from "../constants/userTypes.js"
import {
  formatDateOnly,
  monthRange,
  pruneOrphanedScheduledLessons,
  shiftMonthValue,
  syncScheduledLessonsRange,
} from "../services/lesson-schedule.service.js"
import { orgCurrentPeriodMonth, orgTodayDateString } from "../lib/org-time.js"

const ATTENDED_STATUSES = new Set(["present", "late", "excused"])

function emptyAttendanceSummary() {
  return { rate: null, attended: 0, total: 0 }
}

function lessonDateKey(value) {
  if (!value) return ""
  if (typeof value === "string") return value.slice(0, 10)
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return ""
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`
}

function studentJoinDateKey(student) {
  const raw = student?.groupJoinedAt || student?.joinedAt
  if (!raw) return "0000-01-01"
  return lessonDateKey(raw)
}
import { ensureOrgDefaultSubjects } from "../services/subject.service.js"
import {
  assertNoConflicts,
  assertRoomAssignable,
  findGroupScheduleConflicts,
  resolveRoomRef,
} from "../services/schedule-conflict.service.js"

export const listGroups = asyncHandler(async (req, res) => {
  const groups = await Group.find(groupListFilter(req)).sort({ createdAt: -1 })
  res.json(await serializeGroups(groups))
})

/**
 * Batch avg attendance for group list cards.
 * Same window + mean-of-student-rates formula as the group detail MetricRing
 * (workspace default: current month − 2 … today; past non-canceled lessons).
 * Query: ?ids=id1,id2,... — returns { [groupId]: { rate, attended, total } }.
 */
export const groupAttendanceSummaries = asyncHandler(async (req, res) => {
  const requestedIds = req.query.ids
  const allowedIds = await resourceGroupIds(req, STAFF_PERMISSIONS.GROUPS_VIEW_ALL)
  const groupIds =
    allowedIds === null
      ? requestedIds
      : requestedIds.filter((id) => allowedIds.includes(String(id)))

  const result = Object.fromEntries(requestedIds.map((id) => [id, emptyAttendanceSummary()]))
  if (groupIds.length === 0) {
    res.json(result)
    return
  }

  const current = currentMonthValue()
  const fromMonth = shiftMonthValue(current, -2)
  const { from: fromUtc } = monthRange(fromMonth)
  const asOf = orgTodayDateString()
  const toUtc = new Date(`${asOf}T23:59:59.999Z`)
  const orgFilter = tenantFilter(req)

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

  const lessonsByGroup = new Map()
  for (const lesson of lessons) {
    const key = lessonDateKey(lesson.date)
    if (!key || key > asOf) continue
    const gid = String(lesson.groupId)
    const list = lessonsByGroup.get(gid) ?? []
    list.push({ key, attendance: lesson.attendance || [] })
    lessonsByGroup.set(gid, list)
  }

  for (const gid of groupIds) {
    const id = String(gid)
    const members = studentsByGroup.get(id) ?? []
    const groupLessons = lessonsByGroup.get(id) ?? []
    if (members.length === 0 || groupLessons.length === 0) {
      result[id] = emptyAttendanceSummary()
      continue
    }

    const totals = new Map(members.map((s) => [String(s._id), { attended: 0, total: 0 }]))
    const joinByStudent = new Map(members.map((s) => [String(s._id), studentJoinDateKey(s)]))

    for (const lesson of groupLessons) {
      const byStudent = new Map(
        lesson.attendance.map((row) => [String(row.studentId), row.status]),
      )
      for (const s of members) {
        const sid = String(s._id)
        const joinKey = joinByStudent.get(sid)
        if (lesson.key < joinKey) continue
        const entry = totals.get(sid)
        entry.total += 1
        const status = byStudent.get(sid)
        if (status && ATTENDED_STATUSES.has(status)) entry.attended += 1
      }
    }

    let rateSum = 0
    let rateCount = 0
    let attendedSum = 0
    let totalSum = 0
    for (const { attended, total } of totals.values()) {
      attendedSum += attended
      totalSum += total
      if (total === 0) continue
      rateSum += Math.round((attended / total) * 100)
      rateCount += 1
    }

    result[id] = {
      rate: rateCount > 0 ? Math.round(rateSum / rateCount) : null,
      attended: attendedSum,
      total: totalSum,
    }
  }

  res.json(result)
})

export const getGroup = asyncHandler(async (req, res) => {
  const group = await assertTenantDoc(Group, req.params.id, req)
  assertTeacherGroupAccess(req, group)
  res.json(await serializeGroupDoc(group))
})

function currentMonthValue() {
  return orgCurrentPeriodMonth()
}

async function serializeLessonForWorkspace(doc, group) {
  const json = doc.toJSON()
  json.date = formatDateOnly(doc.date)
  const effectiveRoomId = doc.roomId || group?.roomId || null
  json.roomId = doc.roomId ?? null
  json.room = effectiveRoomId
    ? await resolveRoomRef(effectiveRoomId, group?.orgId || doc.orgId)
    : null
  return json
}

/**
 * One payload for the group detail board: payments + lessons for a month window.
 * Syncs scheduled lesson docs once for the window (bulk), not on every calendar month click.
 */
export const getGroupWorkspace = asyncHandler(async (req, res) => {
  const group = await assertOrgGroup(req.params.id, req)
  const current = currentMonthValue()
  let from = req.query.from || shiftMonthValue(current, -2)
  let to = req.query.to || shiftMonthValue(current, 1)
  if (from > to) {
    const tmp = from
    from = to
    to = tmp
  }

  await syncScheduledLessonsRange(group, from, to, req)

  const { from: rangeFrom } = monthRange(from)
  const { to: rangeTo } = monthRange(to)
  const scope = tenantFilter(req)

  const [payments, lessonDocs] = await Promise.all([
    Payment.find({ groupId: group._id, ...scope }).sort({ dueDate: -1 }),
    LessonSession.find({
      groupId: group._id,
      ...scope,
      date: { $gte: rangeFrom, $lte: rangeTo },
    }).sort({ date: -1 }),
  ])

  const lessons = await Promise.all(
    lessonDocs.map((lesson) => serializeLessonForWorkspace(lesson, group)),
  )

  res.json({
    payments,
    lessons,
    from,
    to,
  })
})

function normalizeGroupLessonFields(body) {
  const next = { ...body }
  if (Array.isArray(next.lessonWeekdays)) {
    next.lessonWeekdays = [...new Set(next.lessonWeekdays.map(Number).filter((d) => d >= 0 && d <= 6))]
  }
  if (typeof next.lessonStartTime === "string") {
    next.lessonStartTime = next.lessonStartTime.trim().slice(0, 5)
  }
  if (typeof next.lessonEndTime === "string") {
    next.lessonEndTime = next.lessonEndTime.trim().slice(0, 5)
  }
  return next
}

export const createGroup = asyncHandler(async (req, res) => {
  if (req.body.name?.trim() === ENTRY_TEST_GROUP_NAME) {
    throw ApiError.badRequest("This group name is reserved for the entry test")
  }
  const teacherId = await resolveGroupTeacherId(req, req.body.teacherId)
  const {
    studentIds,
    teacherId: _teacherId,
    confirmConflicts,
    ...body
  } = normalizeGroupLessonFields(req.body)
  if (req.user.orgId) await ensureOrgDefaultSubjects(req.user.orgId)
  const subjectId = body.subjectId || undefined

  let roomId = body.roomId === undefined ? undefined : body.roomId || null
  if (roomId) {
    await assertRoomAssignable(roomId, req.user.orgId)
  } else if (roomId === null) {
    roomId = null
  }

  const conflicts = await findGroupScheduleConflicts({
    orgId: req.user.orgId,
    roomId: roomId ?? null,
    teacherId,
    lessonWeekdays: body.lessonWeekdays,
    lessonStartTime: body.lessonStartTime,
    lessonEndTime: body.lessonEndTime,
  })
  assertNoConflicts(conflicts, confirmConflicts === true)

  const group = await Group.create(
    withOrgId(req, {
      ...body,
      teacherId,
      subjectId,
      ...(roomId !== undefined ? { roomId } : {}),
    }),
  )

  if (studentIds?.length) {
    for (const studentId of studentIds) {
      await addStudentToGroup(group._id, studentId)
    }
  }

  await recordAudit({
    req,
    action: "create",
    category: "groups",
    targetType: "group",
    targetId: group._id,
    targetLabel: group.name,
  })

  res.status(201).json(await serializeGroupDoc(group))
})

export const updateGroup = asyncHandler(async (req, res) => {
  const existing = await assertTenantDoc(Group, req.params.id, req)
  assertTeacherGroupAccess(req, existing)
  const { studentIds: _studentIds, confirmConflicts, ...patch } = normalizeGroupLessonFields(req.body)
  if (req.user.type === USER_TYPES.TEACHER) {
    delete patch.teacherId
  } else if (patch.teacherId !== undefined) {
    await assertValidTeacherId(req, patch.teacherId)
  }

  if (patch.roomId !== undefined) {
    if (patch.roomId) {
      await assertRoomAssignable(patch.roomId, req.user.orgId)
    } else {
      patch.roomId = null
    }
  }

  const nextRoomId = patch.roomId !== undefined ? patch.roomId : existing.roomId
  const nextTeacherId = patch.teacherId !== undefined ? patch.teacherId : existing.teacherId
  const nextWeekdays = patch.lessonWeekdays !== undefined ? patch.lessonWeekdays : existing.lessonWeekdays
  const nextStart = patch.lessonStartTime !== undefined ? patch.lessonStartTime : existing.lessonStartTime
  const nextEnd = patch.lessonEndTime !== undefined ? patch.lessonEndTime : existing.lessonEndTime

  const conflicts = await findGroupScheduleConflicts({
    orgId: req.user.orgId,
    groupId: existing._id,
    roomId: nextRoomId ?? null,
    teacherId: nextTeacherId ?? null,
    lessonWeekdays: nextWeekdays ?? [],
    lessonStartTime: nextStart,
    lessonEndTime: nextEnd,
  })
  assertNoConflicts(conflicts, confirmConflicts === true)

  const group = await Group.findByIdAndUpdate(req.params.id, { $set: patch }, { new: true, runValidators: true })

  if (patch.monthlyFee !== undefined) {
    await User.updateMany(
      { type: "student", groupId: group._id },
      { $set: { monthlyFee: patch.monthlyFee } },
    )
  }

  if (patch.lessonWeekdays !== undefined) {
    await pruneOrphanedScheduledLessons(group)
  }

  await recordAudit({
    req,
    action: "update",
    category: "groups",
    targetType: "group",
    targetId: group._id,
    targetLabel: group.name,
    details: { patch },
  })

  res.json(await serializeGroupDoc(group))
})

export const deleteGroup = asyncHandler(async (req, res) => {
  const group = await assertTenantDoc(Group, req.params.id, req)
  assertSelectableGroup(group)
  await Group.findByIdAndDelete(group._id)
  await User.updateMany(
    { type: "student", groupId: group._id },
    { $unset: { groupId: "", groupJoinedAt: "", monthlyFee: "" } },
  )

  await recordAudit({
    req,
    action: "delete",
    category: "groups",
    targetType: "group",
    targetId: group._id,
    targetLabel: group.name,
  })

  res.json({ ok: true })
})

export const addMember = asyncHandler(async (req, res) => {
  const group = assertSelectableGroup(await assertOrgGroup(req.params.id, req))
  assertTeacherGroupAccess(req, group)
  const student = await User.findOne({
    _id: req.body.studentId,
    type: "student",
    orgId: group.orgId,
  }).select("name deletedAt")
  if (!student) throw ApiError.notFound("Student not found")
  if (!isStudentActive(student)) {
    throw ApiError.badRequest("Inactive students cannot be added to a group")
  }
  await addStudentToGroup(group._id, req.body.studentId)

  await recordAudit({
    req,
    action: "add_member",
    category: "groups",
    targetType: "group",
    targetId: group._id,
    targetLabel: group.name,
    details: {
      studentId: req.body.studentId,
      studentName: student?.name ?? null,
      groupId: group._id,
      groupName: group.name,
    },
  })

  res.json(await serializeGroupDoc(group))
})

export const removeMember = asyncHandler(async (req, res) => {
  const group = await assertOrgGroup(req.params.id, req)
  assertTeacherGroupAccess(req, group)
  const student = await User.findOne({
    _id: req.body.studentId,
    type: "student",
    orgId: group.orgId,
  }).select("name")
  await removeStudentFromGroup(group._id, req.body.studentId)

  await recordAudit({
    req,
    action: "remove_member",
    category: "groups",
    targetType: "group",
    targetId: group._id,
    targetLabel: group.name,
    details: {
      studentId: req.body.studentId,
      studentName: student?.name ?? null,
      groupId: group._id,
      groupName: group.name,
    },
  })

  res.json(await serializeGroupDoc(group))
})
