import { Group } from "../models/Group.js"
import { LessonSession } from "../models/LessonSession.js"
import { Room } from "../models/Room.js"
import { ApiError } from "../utils/ApiError.js"
/** Convert HH:mm to minutes from midnight. */
export function timeToMinutes(value) {
  if (typeof value !== "string" || !/^\d{2}:\d{2}$/.test(value)) return null
  const [h, m] = value.split(":").map(Number)
  if (!Number.isFinite(h) || !Number.isFinite(m)) return null
  return h * 60 + m
}

/** True when ranges overlap. Adjacent (A ends when B starts) is NOT a conflict. */
export function timesOverlap(startA, endA, startB, endB) {
  const a0 = timeToMinutes(startA)
  const a1 = timeToMinutes(endA)
  const b0 = timeToMinutes(startB)
  const b1 = timeToMinutes(endB)
  if (a0 == null || a1 == null || b0 == null || b1 == null) return false
  return a0 < b1 && a1 > b0
}

function sharedWeekdays(a = [], b = []) {
  const setB = new Set((b ?? []).map(Number))
  return (a ?? []).map(Number).filter((d) => setB.has(d))
}

function weekdayFromDateOnly(dateValue) {
  if (dateValue instanceof Date) return dateValue.getUTCDay()
  if (typeof dateValue === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dateValue)) {
    const [y, m, d] = dateValue.split("-").map(Number)
    return new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  }
  return null
}

/**
 * Find weekly schedule conflicts for a candidate group payload.
 * @returns {Promise<Array<{ type: 'room'|'teacher', groupId: string, groupName: string }>>}
 */
export async function findGroupScheduleConflicts({
  orgId,
  groupId = null,
  roomId = null,
  teacherId = null,
  lessonWeekdays = [],
  lessonStartTime,
  lessonEndTime,
}) {
  if (!orgId) return []
  if (!lessonStartTime || !lessonEndTime || !lessonWeekdays?.length) return []
  if (!roomId && !teacherId) return []

  const others = await Group.find({
    orgId,
    ...(groupId ? { _id: { $ne: groupId } } : {}),
  }).select("_id name teacherId roomId lessonWeekdays lessonStartTime lessonEndTime")

  const conflicts = []
  const seen = new Set()

  for (const other of others) {
    if (!sharedWeekdays(lessonWeekdays, other.lessonWeekdays).length) continue
    if (
      !timesOverlap(
        lessonStartTime,
        lessonEndTime,
        other.lessonStartTime,
        other.lessonEndTime,
      )
    ) {
      continue
    }

    if (roomId && other.roomId && String(other.roomId) === String(roomId)) {
      const key = `room:${other._id}`
      if (!seen.has(key)) {
        seen.add(key)
        conflicts.push({
          type: "room",
          groupId: other._id,
          groupName: other.name,
        })
      }
    }

    if (teacherId && other.teacherId && String(other.teacherId) === String(teacherId)) {
      const key = `teacher:${other._id}`
      if (!seen.has(key)) {
        seen.add(key)
        conflicts.push({
          type: "teacher",
          groupId: other._id,
          groupName: other.name,
        })
      }
    }
  }

  return conflicts
}

/**
 * Conflicts for a one-off lesson room override on a specific date.
 */
export async function findLessonRoomConflicts({
  orgId,
  groupId,
  lessonId = null,
  roomId,
  date,
  lessonStartTime,
  lessonEndTime,
  teacherId = null,
}) {
  if (!orgId || !roomId || !date || !lessonStartTime || !lessonEndTime) return []

  const weekday = weekdayFromDateOnly(date)
  if (weekday == null) return []

  const conflicts = []
  const seen = new Set()

  const otherGroups = await Group.find({
    orgId,
    _id: { $ne: groupId },
    roomId: String(roomId),
  }).select("_id name roomId lessonWeekdays lessonStartTime lessonEndTime")

  for (const other of otherGroups) {
    if (!(other.lessonWeekdays ?? []).map(Number).includes(weekday)) continue
    if (
      !timesOverlap(
        lessonStartTime,
        lessonEndTime,
        other.lessonStartTime,
        other.lessonEndTime,
      )
    ) {
      continue
    }
    const key = `room:${other._id}`
    if (!seen.has(key)) {
      seen.add(key)
      conflicts.push({
        type: "room",
        groupId: other._id,
        groupName: other.name,
      })
    }
  }

  // One-off lesson overrides that use the same room on this date.
  const dayStart = parseLooseDate(date)

  const lessons = await LessonSession.find({
    orgId,
    date: dayStart,
    canceled: { $ne: true },
    roomId: String(roomId),
    ...(lessonId ? { _id: { $ne: lessonId } } : {}),
    groupId: { $ne: groupId },
  }).select("groupId")

  if (lessons.length) {
    const groupIds = [...new Set(lessons.map((l) => String(l.groupId)))]
    const groups = await Group.find({ _id: { $in: groupIds } }).select("_id name")
    const nameById = new Map(groups.map((g) => [String(g._id), g.name]))
    for (const lesson of lessons) {
      const id = String(lesson.groupId)
      const key = `room:${id}`
      if (seen.has(key)) continue
      seen.add(key)
      conflicts.push({
        type: "room",
        groupId: id,
        groupName: nameById.get(id) ?? id,
      })
    }
  }

  // Teacher conflicts for the same date against other groups' weekly schedule.
  if (teacherId) {
    const teacherGroups = await Group.find({
      orgId,
      _id: { $ne: groupId },
      teacherId: String(teacherId),
    }).select("_id name teacherId lessonWeekdays lessonStartTime lessonEndTime")

    for (const other of teacherGroups) {
      if (!(other.lessonWeekdays ?? []).map(Number).includes(weekday)) continue
      if (
        !timesOverlap(
          lessonStartTime,
          lessonEndTime,
          other.lessonStartTime,
          other.lessonEndTime,
        )
      ) {
        continue
      }
      const key = `teacher:${other._id}`
      if (seen.has(key)) continue
      seen.add(key)
      conflicts.push({
        type: "teacher",
        groupId: other._id,
        groupName: other.name,
      })
    }
  }

  return conflicts
}

function parseLooseDate(value) {
  if (value instanceof Date) return value
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split("-").map(Number)
    return new Date(Date.UTC(y, m - 1, d))
  }
  return value
}

export function assertNoConflicts(conflicts, confirmConflicts) {
  if (!conflicts?.length) return
  if (confirmConflicts === true) return
  throw ApiError.conflict("Schedule conflicts", { conflicts })
}

export async function resolveRoomRef(roomId, orgId) {
  if (!roomId) return null
  const room = await Room.findOne({ _id: roomId, orgId })
  if (!room) return null
  return {
    id: room._id,
    name: room.name,
    capacity: typeof room.capacity === "number" ? room.capacity : null,
    archived: room.archived === true,
  }
}

export async function assertRoomAssignable(roomId, orgId, { allowArchived = false } = {}) {
  if (roomId === null || roomId === undefined || roomId === "") return null
  const room = await Room.findOne({ _id: roomId, orgId })
  if (!room) throw ApiError.badRequest("Room not found")
  if (!allowArchived && room.archived) {
    throw ApiError.badRequest("Archived room cannot be assigned to new groups")
  }
  return room
}
