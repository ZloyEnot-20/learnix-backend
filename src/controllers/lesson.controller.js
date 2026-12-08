import { LessonSession } from "../models/LessonSession.js"

import { asyncHandler } from "../utils/asyncHandler.js"

import { ApiError } from "../utils/ApiError.js"

import { recordAudit } from "../services/audit.service.js"

import { findStudentIdsInGroup } from "../services/group.service.js"

import { notify } from "../services/notification.service.js"

import {

  assertOrgGroup,

  assertTenantDoc,

  tenantFilter,

  withOrgId,

} from "../services/tenantScope.service.js"

import {

  buildAttendance,

  formatDateOnly,

  monthRange,

  pruneOrphanedScheduledLessons,

  syncScheduledLessons,

} from "../services/lesson-schedule.service.js"
import {
  assertNoConflicts,
  assertRoomAssignable,
  findLessonRoomConflicts,
  resolveRoomRef,
} from "../services/schedule-conflict.service.js"

const DEFAULT_LESSON_TOPIC = "Lesson"

async function serializeLessonWithRoom(doc, group) {
  const json = serializeLesson(doc)
  const effectiveRoomId = doc.roomId || group?.roomId || null
  json.roomId = doc.roomId ?? null
  json.room = effectiveRoomId
    ? await resolveRoomRef(effectiveRoomId, group?.orgId || doc.orgId)
    : null
  return json
}

function parseDateOnly(value) {

  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {

    throw ApiError.badRequest("date must be YYYY-MM-DD")

  }

  const [year, month, day] = value.trim().split("-").map(Number)

  return new Date(Date.UTC(year, month - 1, day))

}



function serializeLesson(doc) {

  const json = doc.toJSON()

  json.date = formatDateOnly(doc.date)

  return json

}



function attendanceRowsToNotify(previousAttendance, nextAttendance) {
  const oldByStudent = new Map(
    (previousAttendance ?? []).map((row) => [row.studentId, row.status ?? null]),
  )
  return (nextAttendance ?? []).filter((row) => {
    if (!row?.studentId || !row.status) return false
    return oldByStudent.get(row.studentId) !== row.status
  })
}



async function notifyAttendanceChanges({
  group,
  lessonDate,
  topic,
  canceled,
  previousAttendance,
  nextAttendance,
}) {
  const rows = attendanceRowsToNotify(previousAttendance, nextAttendance)
  if (rows.length === 0) return

  const lessonDateLabel = formatDateOnly(lessonDate)
  const topicLabel = topic?.trim() || undefined

  await Promise.all(
    rows.map((row) =>
      notify(row.studentId, {
        type: "attendance",
        title: `Attendance: ${row.status}`,
        message: `Lesson on ${lessonDateLabel}: ${row.status}`,
        data: {
          status: row.status,
          lessonDate: lessonDateLabel,
          topic: topicLabel,
          groupName: group?.name,
          canceled: canceled === true,
        },
      }).catch(() => {}),
    ),
  )
}



export const listLessons = asyncHandler(async (req, res) => {

  const { groupId, month, sync } = req.query

  if (!groupId) throw ApiError.badRequest("groupId is required")

  const group = await assertOrgGroup(groupId, req)

  const shouldSync = sync === "1" || sync === "true"

  // Sync is opt-in — browsing the calendar must not write on every month change.
  if (month && shouldSync) {
    await pruneOrphanedScheduledLessons(group, { month })
    await syncScheduledLessons(group, month, req)
  }

  const filter = { ...tenantFilter(req), groupId }

  if (month) {
    const { from, to } = monthRange(month)
    filter.date = { $gte: from, $lte: to }
  }

  const lessons = await LessonSession.find(filter).sort({ date: -1 })

  res.json(await Promise.all(lessons.map((lesson) => serializeLessonWithRoom(lesson, group))))

})



export const getLesson = asyncHandler(async (req, res) => {

  const lesson = await assertTenantDoc(LessonSession, req.params.id, req)
  const group = await assertOrgGroup(lesson.groupId, req)

  res.json(await serializeLessonWithRoom(lesson, group))

})



export const createLesson = asyncHandler(async (req, res) => {

  const { groupId, date, topic, notes, roomId, confirmConflicts } = req.body

  const group = await assertOrgGroup(groupId, req)

  const lessonDate = parseDateOnly(date)

  const studentIds = await findStudentIdsInGroup(group._id)



  const existing = await LessonSession.findOne({

    groupId: group._id,

    orgId: group.orgId,

    date: lessonDate,

  })

  if (existing) throw ApiError.conflict("A lesson already exists for this date")

  let nextRoomId = roomId === undefined ? undefined : roomId || null
  if (nextRoomId) {
    await assertRoomAssignable(nextRoomId, group.orgId, { allowArchived: true })
    const conflicts = await findLessonRoomConflicts({
      orgId: group.orgId,
      groupId: group._id,
      roomId: nextRoomId,
      date: lessonDate,
      lessonStartTime: group.lessonStartTime,
      lessonEndTime: group.lessonEndTime,
      teacherId: group.teacherId ?? null,
    })
    assertNoConflicts(conflicts, confirmConflicts === true)
  }

  const lesson = await LessonSession.create(

    withOrgId(req, {

      groupId: group._id,

      date: lessonDate,

      topic: topic?.trim() || undefined,

      notes: notes?.trim() || undefined,

      ...(nextRoomId !== undefined ? { roomId: nextRoomId } : {}),

      attendance: buildAttendance(studentIds),

    }),

  )



  await recordAudit({

    req,

    action: "create",

    category: "lessons",

    targetType: "lesson",

    targetId: lesson._id,

    targetLabel: formatDateOnly(lesson.date),

    details: { groupId: group._id, groupName: group.name },

  })



  res.status(201).json(await serializeLessonWithRoom(lesson, group))

})



export const updateLesson = asyncHandler(async (req, res) => {

  const lesson = await assertTenantDoc(LessonSession, req.params.id, req)

  const group = await assertOrgGroup(lesson.groupId, req)

  let attendanceNotifyPayload = null



  const patch = {}

  if (req.body.topic !== undefined) patch.topic = req.body.topic?.trim() || undefined

  if (req.body.notes !== undefined) patch.notes = req.body.notes?.trim() || undefined

  if (req.body.roomId !== undefined) {
    if (req.body.roomId) {
      await assertRoomAssignable(req.body.roomId, group.orgId, { allowArchived: true })
      patch.roomId = req.body.roomId
    } else {
      patch.roomId = null
    }
  }

  if (req.body.canceled !== undefined) {
    if (req.body.canceled === true) {
      const reason = req.body.cancelReason?.trim()
      if (!reason) throw ApiError.badRequest("Comment is required when canceling a lesson")
      const fault = req.body.cancelFault
      if (!["teacher", "student", "admin", "external"].includes(fault)) {
        throw ApiError.badRequest("cancelFault is required when canceling a lesson")
      }
      patch.canceled = true
      patch.cancelReason = reason
      patch.cancelFault = fault
      const studentIds = await findStudentIdsInGroup(lesson.groupId)
      patch.attendance = buildAttendance(
        studentIds,
        studentIds.map((studentId) => ({ studentId, status: "excused" })),
      )
      patch.attendanceMarked = true
      attendanceNotifyPayload = {
        previousAttendance: lesson.attendance,
        nextAttendance: patch.attendance,
        topic: lesson.topic,
        canceled: true,
      }
    } else {
      patch.canceled = false
      patch.cancelReason = undefined
      patch.cancelFault = undefined
      patch.attendanceMarked = false
      const studentIds = await findStudentIdsInGroup(lesson.groupId)
      patch.attendance = buildAttendance(studentIds)
    }
  }

  if (Array.isArray(req.body.attendance)) {
    if (lesson.canceled && req.body.canceled !== false) {
      throw ApiError.badRequest("Restore the lesson before editing attendance")
    }

    const studentIds = await findStudentIdsInGroup(lesson.groupId)

    const allowed = new Set(studentIds)

    const next = []

    for (const row of req.body.attendance) {

      if (!row?.studentId || !allowed.has(row.studentId)) continue

      const status = ["present", "absent", "late", "excused"].includes(row.status)
        ? row.status
        : null

      if (!status) {
        throw ApiError.badRequest("Each student must have an attendance status")
      }

      next.push({

        studentId: row.studentId,

        status,

        notes: row.notes?.trim() || undefined,

      })

    }

    if (next.length !== studentIds.length) {
      throw ApiError.badRequest("Attendance is required for every student in the group")
    }

    patch.attendance = buildAttendance(studentIds, next)
    patch.attendanceMarked = true
    if (!patch.topic && !lesson.topic) {
      patch.topic = DEFAULT_LESSON_TOPIC
    }
    attendanceNotifyPayload = {
      previousAttendance: lesson.attendance,
      nextAttendance: patch.attendance,
      topic: patch.topic ?? lesson.topic,
      canceled: false,
    }

  }

  const effectiveRoomId =
    patch.roomId !== undefined ? patch.roomId : lesson.roomId || group.roomId || null
  if (effectiveRoomId && (req.body.roomId !== undefined || Array.isArray(req.body.attendance))) {
    const conflicts = await findLessonRoomConflicts({
      orgId: group.orgId,
      groupId: group._id,
      lessonId: lesson._id,
      roomId: effectiveRoomId,
      date: lesson.date,
      lessonStartTime: group.lessonStartTime,
      lessonEndTime: group.lessonEndTime,
      teacherId: group.teacherId ?? null,
    })
    // Only enforce when the lesson room override is being set/changed.
    if (req.body.roomId !== undefined) {
      assertNoConflicts(conflicts, req.body.confirmConflicts === true)
    }
  }

  patch.updatedAt = new Date()

  const unset = {}
  if (patch.canceled === false) {
    unset.cancelReason = 1
    unset.cancelFault = 1
    delete patch.cancelReason
    delete patch.cancelFault
  }

  const updateOps = Object.keys(unset).length > 0 ? { $set: patch, $unset: unset } : { $set: patch }

  const updated = await LessonSession.findByIdAndUpdate(

    lesson._id,

    updateOps,

    { new: true, runValidators: true },

  )



  await recordAudit({

    req,

    action: "update",

    category: "lessons",

    targetType: "lesson",

    targetId: updated._id,

    targetLabel: formatDateOnly(updated.date),

    details: { groupId: updated.groupId },

  })



  if (attendanceNotifyPayload) {
    await notifyAttendanceChanges({
      group,
      lessonDate: updated.date,
      ...attendanceNotifyPayload,
    }).catch(() => {})
  }



  res.json(await serializeLessonWithRoom(updated, group))

})



export const deleteLesson = asyncHandler(async (req, res) => {
  const scope = req.query.scope === "weekday-future" ? "weekday-future" : "single"
  const lesson = await assertTenantDoc(LessonSession, req.params.id, req)
  const group = await assertOrgGroup(lesson.groupId, req)

  let deletedCount = 0
  const deletedIds = []

  if (scope === "weekday-future") {
    const weekday = new Date(lesson.date).getUTCDay()
    const fromDate = lesson.date
    const candidates = await LessonSession.find({
      groupId: group._id,
      orgId: group.orgId,
      date: { $gte: fromDate },
    })
    const toDelete = candidates.filter((row) => new Date(row.date).getUTCDay() === weekday)
    deletedIds.push(...toDelete.map((row) => row._id))
    if (deletedIds.length) {
      const result = await LessonSession.deleteMany({ _id: { $in: deletedIds } })
      deletedCount = result.deletedCount ?? deletedIds.length
    }
  } else {
    await LessonSession.findByIdAndDelete(lesson._id)
    deletedIds.push(lesson._id)
    deletedCount = 1
  }

  await recordAudit({
    req,
    action: "delete",
    category: "lessons",
    targetType: "lesson",
    targetId: lesson._id,
    targetLabel: formatDateOnly(lesson.date),
    details: {
      groupId: lesson.groupId,
      scope,
      deletedCount,
      deletedIds,
    },
  })

  res.json({ ok: true, deletedCount })
})


