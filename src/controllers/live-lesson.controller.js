import { asyncHandler } from "../utils/asyncHandler.js"
import { ApiError } from "../utils/ApiError.js"
import { assertOrgGroup, assertTenantDoc, withOpsIds } from "../services/tenantScope.service.js"
import { assertSelectableGroup, findStudentIdsInGroup } from "../services/group.service.js"
import { isStaffType } from "../constants/userTypes.js"
import * as bookService from "../services/book.service.js"
import * as liveLessonService from "../services/live-lesson.service.js"
import { notifyMany } from "../services/notification.service.js"
import { emitLessonPresence, emitLessonState } from "../realtime/live-lesson.io.js"
import { LiveLesson } from "../models/LiveLesson.js"

function pushState(session) {
  const state = liveLessonService.serialize(session)
  emitLessonState(session._id, state)
  return state
}

async function loadTeacherSession(req) {
  const session = await assertTenantDoc(LiveLesson, req.params.id, req)
  await assertOrgGroup(session.groupId, req)
  return session
}

/** Platform books — available to every authenticated tenant user. */
export const listBooks = asyncHandler(async (_req, res) => {
  const books = await bookService.listBooks()
  res.json(books)
})

export const getBook = asyncHandler(async (req, res) => {
  const book = await bookService.loadBook(req.params.bookId)
  const staff = isStaffType(req.user.type)
  res.json({
    bookId: book.bookId,
    book: book.book ?? null,
    pages: book.pages ?? [],
    units: (book.units ?? []).map((u) => ({
      unit_number: u.unit_number,
      title: u.title,
      subtitle: u.subtitle ?? null,
      ready: Array.isArray(u.sections) && u.sections.length > 0,
      exerciseIds: bookService.flattenUnitExerciseIds(u),
      pages: (book.pages ?? []).filter((p) => Number(p.unit) === Number(u.unit_number)),
    })),
    // Full unit payloads are fetched per-unit; answer_key / CD URLs only for staff
    ...(staff
      ? {
          answer_key: book.answer_key ?? {},
          ...(book.audio_urls && Object.keys(book.audio_urls).length > 0
            ? { audio_urls: book.audio_urls }
            : {}),
        }
      : {}),
  })
})

export const getBookUnit = asyncHandler(async (req, res) => {
  const staff = isStaffType(req.user.type)
  const result = await bookService.getUnit(req.params.bookId, req.params.unitNumber, {
    includeAnswers: staff,
  })
  res.json(result)
})

/** Teacher: org catalog of open + finished live lessons. */
export const listLiveLessons = asyncHandler(async (req, res) => {
  const { orgId, branchId } = withOpsIds(req)
  const data = await liveLessonService.listSessions(orgId, {
    limit: req.query.limit,
    branchId: branchId || null,
  })
  res.json(data)
})

export const createLiveLesson = asyncHandler(async (req, res) => {
  const { groupId, bookId, unitNumber } = req.body
  const group = assertSelectableGroup(await assertOrgGroup(groupId, req))
  const { orgId, branchId } = withOpsIds(req)

  const session = await liveLessonService.createSession({
    orgId,
    branchId: branchId || group.branchId || null,
    groupId: group._id,
    bookId: bookId || bookService.BOOK_ID,
    teacherId: req.user.id,
    unitNumber,
  })

  res.status(201).json(pushState(session))
})

export const getLiveLesson = asyncHandler(async (req, res) => {
  const session = await loadTeacherSession(req)
  res.json(liveLessonService.serialize(session))
})

export const startLiveLesson = asyncHandler(async (req, res) => {
  await loadTeacherSession(req)
  const session = await liveLessonService.start(req.params.id)

  const studentIds = await findStudentIdsInGroup(session.groupId, session.orgId)
  const unitLabel = session.currentUnit != null ? `Unit ${session.currentUnit}` : "class"
  await notifyMany(studentIds, {
    type: "system",
    title: "Live lesson started",
    message: `Your teacher started ${unitLabel}. Tap to join.`,
    data: {
      kind: "live_lesson",
      path: "/live-lesson",
      liveLessonId: String(session._id),
      groupId: String(session.groupId),
      bookId: session.bookId ? String(session.bookId) : undefined,
      unitNumber: session.currentUnit ?? undefined,
    },
  }).catch(() => {})

  res.json(pushState(session))
})

export const pauseLiveLesson = asyncHandler(async (req, res) => {
  await loadTeacherSession(req)
  const session = await liveLessonService.pause(req.params.id)
  res.json(pushState(session))
})

export const resumeLiveLesson = asyncHandler(async (req, res) => {
  await loadTeacherSession(req)
  const session = await liveLessonService.resume(req.params.id)
  res.json(pushState(session))
})

export const finishLiveLesson = asyncHandler(async (req, res) => {
  await loadTeacherSession(req)
  const session = await liveLessonService.finish(req.params.id)
  res.json(pushState(session))
})

export const assignUnit = asyncHandler(async (req, res) => {
  await loadTeacherSession(req)
  const session = await liveLessonService.assignUnit(req.params.id, req.body.unitNumber)
  res.json(pushState(session))
})

export const completeUnit = asyncHandler(async (req, res) => {
  await loadTeacherSession(req)
  const session = await liveLessonService.completeUnit(req.params.id)
  res.json(pushState(session))
})

export const selectExercise = asyncHandler(async (req, res) => {
  await loadTeacherSession(req)
  const { exerciseId, openForStudents } = req.body
  const session = await liveLessonService.setCurrentExercise(req.params.id, exerciseId, {
    openForStudents,
  })
  res.json(pushState(session))
})

export const setOpenForStudents = asyncHandler(async (req, res) => {
  await loadTeacherSession(req)
  const session = await liveLessonService.openForStudents(req.params.id, req.body.openForStudents)
  res.json(pushState(session))
})

/** Student: peek active lesson for their group (null if none). */
export const getActiveForMe = asyncHandler(async (req, res) => {
  if (req.user.type !== "student") {
    throw ApiError.forbidden("Only students can view their live lesson")
  }
  const session = await liveLessonService.getActiveForStudent(req.user.id)
  if (!session) {
    res.json(null)
    return
  }
  res.json(liveLessonService.serialize(session))
})

/** Student: join the active lesson for their group (no code). */
export const joinActiveForMe = asyncHandler(async (req, res) => {
  if (req.user.type !== "student") {
    throw ApiError.forbidden("Only students can join a live lesson")
  }
  const session = await liveLessonService.studentJoinActive(req.user.id)
  res.json(pushState(session))
})

export const joinLiveLesson = asyncHandler(async (req, res) => {
  if (req.user.type !== "student") {
    throw ApiError.forbidden("Only students can join a live lesson")
  }
  const session = await liveLessonService.studentJoin(req.params.id, req.user.id)
  res.json(pushState(session))
})

export const studentProgress = asyncHandler(async (req, res) => {
  if (req.user.type !== "student") {
    throw ApiError.forbidden("Only students can update progress")
  }
  const session = await liveLessonService.studentProgress(req.params.id, req.user.id, req.body)
  const state = pushState(session)
  const entry = (session.students ?? []).find((s) => String(s.studentId) === String(req.user.id))
  if (entry) {
    emitLessonPresence(session._id, {
      sessionId: String(session._id),
      studentId: String(req.user.id),
      status: entry.status,
      progress: entry.progress ?? 0,
      score: entry.score ?? null,
      scoreDetail: entry.scoreDetail ?? null,
      answers: entry.answers ?? null,
      lastSeenAt: entry.lastSeenAt ? new Date(entry.lastSeenAt).toISOString() : undefined,
    })
  }
  res.json(state)
})

/** Heartbeat returns a small presence patch — does not fan-out full lesson state via REST. */
export const studentHeartbeat = asyncHandler(async (req, res) => {
  if (req.user.type !== "student") {
    throw ApiError.forbidden("Only students can send heartbeats")
  }
  const patch = await liveLessonService.studentHeartbeat(req.params.id, req.user.id)
  emitLessonPresence(patch.sessionId, patch)
  res.json(patch)
})
