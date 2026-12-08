/**
 * Fill mock attendance, canceled lessons, and completed homework for groups
 * that already have students (skips ENTRY TEST).
 *
 * Usage: node scripts/seed-group-metrics-mock.mjs
 */
import { setServers } from "node:dns"
import mongoose from "mongoose"
import { env } from "../src/config/env.js"
import { Group } from "../src/models/Group.js"
import { Homework } from "../src/models/Homework.js"
import { LessonSession } from "../src/models/LessonSession.js"
import { Submission } from "../src/models/Submission.js"
import { User } from "../src/models/User.js"
import { uid } from "../src/utils/ids.js"

setServers(["8.8.8.8", "8.8.4.4", "1.1.1.1"])

const TOPICS = [
  "Warm-up & review",
  "Grammar focus",
  "Listening practice",
  "Speaking clinic",
  "Reading skills",
  "Vocabulary boost",
  "Writing workshop",
  "Exam strategy",
]
const HW_TITLES = [
  "Weekly review worksheet",
  "Grammar drills",
  "Listening comprehension",
  "Vocabulary set",
  "Short writing task",
  "Speaking prep notes",
]
const CANCEL_REASONS = [
  "Teacher sick leave",
  "Public holiday",
  "Room unavailable",
  "Weather / transport issues",
]

function hash(str) {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function mulberry32(seed) {
  let t = seed >>> 0
  return () => {
    t += 0x6d2b79f5
    let r = Math.imul(t ^ (t >>> 15), 1 | t)
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r)
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296
  }
}

function formatDateOnly(date) {
  const y = date.getUTCFullYear()
  const m = String(date.getUTCMonth() + 1).padStart(2, "0")
  const d = String(date.getUTCDate()).padStart(2, "0")
  return `${y}-${m}-${d}`
}

function utcDateOnly(date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))
}

function daysAgo(n, from = new Date()) {
  const d = utcDateOnly(from)
  d.setUTCDate(d.getUTCDate() - n)
  return d
}

function pickStatus(rand) {
  const x = rand()
  if (x < 0.72) return "present"
  if (x < 0.82) return "late"
  if (x < 0.9) return "excused"
  return "absent"
}

function isEntryTest(name) {
  return /^entry\s*test$/i.test(String(name || "").trim())
}

function scheduledDates(from, to, weekdays) {
  const days = weekdays?.length ? weekdays : [1, 3, 5]
  const out = []
  const cur = utcDateOnly(from)
  const end = utcDateOnly(to)
  while (cur <= end) {
    if (days.includes(cur.getUTCDay())) out.push(new Date(cur))
    cur.setUTCDate(cur.getUTCDate() + 1)
  }
  return out
}

async function ensureLessons(group, students, rand) {
  const studentIds = students.map((s) => s._id)
  const existing = await LessonSession.find({ groupId: group._id }).select("_id date").lean()
  const existingKeys = new Set(existing.map((l) => formatDateOnly(l.date)))

  const earliestJoin = students.reduce((min, s) => {
    const joined = s.groupJoinedAt || s.joinedAt || s.createdAt
    if (!joined) return min
    const d = utcDateOnly(new Date(joined))
    return d < min ? d : min
  }, daysAgo(90))

  // Cover from the earlier of (90 days ago, student join) through today,
  // so charts always have recent points even if old schedule lessons exist.
  const from = earliestJoin < daysAgo(90) ? earliestJoin : daysAgo(90)
  const to = daysAgo(0)
  const dates = scheduledDates(from, to, group.lessonWeekdays)
  const docs = []
  for (const date of dates) {
    const key = formatDateOnly(date)
    if (existingKeys.has(key)) continue
    docs.push({
      _id: uid("lsn"),
      orgId: group.orgId,
      groupId: group._id,
      date,
      topic: TOPICS[Math.floor(rand() * TOPICS.length)],
      fromSchedule: true,
      canceled: false,
      attendanceMarked: false,
      attendance: studentIds.map((studentId) => ({ studentId })),
      createdAt: date,
      updatedAt: date,
    })
  }
  if (docs.length) {
    try {
      await LessonSession.insertMany(docs, { ordered: false })
    } catch (err) {
      if (err?.code !== 11000) throw err
    }
  }
  return { created: docs.length }
}

async function fillAttendanceAndCancels(group, students, rand) {
  const today = utcDateOnly(new Date())
  const lessons = await LessonSession.find({
    groupId: group._id,
    date: { $lte: today },
  }).sort({ date: 1 })

  let marked = 0
  let canceled = 0

  for (const lesson of lessons) {
    const lessonDay = formatDateOnly(lesson.date)
    const eligible = students.filter((s) => {
      const joined = s.groupJoinedAt || s.joinedAt || s.createdAt
      if (!joined) return true
      return formatDateOnly(new Date(joined)) <= lessonDay
    })
    const eligibleIds = eligible.map((s) => s._id)

    // Already finished lessons keep their data; only enrich empty ones.
    if (lesson.canceled) {
      if (!lesson.cancelFault) {
        const faultRoll = rand()
        lesson.cancelFault =
          faultRoll < 0.55 ? "teacher" : faultRoll < 0.75 ? "student" : faultRoll < 0.9 ? "admin" : "external"
        lesson.updatedAt = new Date()
        await lesson.save()
      }
      continue
    }
    if (lesson.attendanceMarked) {
      // Ensure attendance rows cover current eligible students if empty statuses.
      const hasStatuses = (lesson.attendance || []).some((row) => row.status)
      if (hasStatuses) continue
    }

    const cancelRoll = rand()
    const shouldCancel =
      !lesson.attendanceMarked &&
      eligibleIds.length > 0 &&
      cancelRoll < 0.1 &&
      // keep some early lessons as held so charts have signal
      lessons.indexOf(lesson) > 2

    if (shouldCancel) {
      lesson.canceled = true
      lesson.cancelReason = CANCEL_REASONS[Math.floor(rand() * CANCEL_REASONS.length)]
      // Mostly teacher fault so conducted KPI has signal; some neutral cancels too.
      const faultRoll = rand()
      lesson.cancelFault =
        faultRoll < 0.55 ? "teacher" : faultRoll < 0.75 ? "student" : faultRoll < 0.9 ? "admin" : "external"
      lesson.attendanceMarked = false
      lesson.attendance = eligibleIds.map((studentId) => ({ studentId }))
      lesson.updatedAt = new Date()
      await lesson.save()
      canceled += 1
      continue
    }

    if (!eligibleIds.length) continue

    const attendance = eligibleIds.map((studentId) => ({
      studentId,
      status: pickStatus(rand),
    }))
    // Nudge overall rate: bump a couple absents to present for healthier averages
    if (rand() < 0.35) {
      for (const row of attendance) {
        if (row.status === "absent" && rand() < 0.5) row.status = "present"
      }
    }

    lesson.attendance = attendance
    lesson.attendanceMarked = true
    if (!lesson.topic?.trim()) {
      lesson.topic = TOPICS[Math.floor(rand() * TOPICS.length)]
    }
    lesson.updatedAt = new Date()
    await lesson.save()
    marked += 1
  }

  return { marked, canceled, past: lessons.length }
}

async function ensureHomework(group, rand) {
  let list = await Homework.find({ groupId: group._id }).sort({ dueAt: 1 })
  if (list.length >= 3) return { created: 0, list }

  const created = []
  const base = daysAgo(56)
  for (let i = 0; i < 5; i++) {
    const due = new Date(base)
    due.setUTCDate(due.getUTCDate() + i * 10)
    const doc = await Homework.create({
      _id: uid("hw"),
      orgId: group.orgId,
      title: HW_TITLES[i % HW_TITLES.length],
      description: "Mock homework for group metrics charts",
      subject: ["grammar", "vocabulary", "reading", "listening", "writing"][i % 5],
      curriculumSubjectId: group.subjectId || undefined,
      groupId: group._id,
      dueAt: due,
      estimatedMinutes: 20 + Math.floor(rand() * 25),
      createdBy: group.teacherId || "System",
      createdAt: new Date(due.getTime() - 3 * 24 * 3600 * 1000),
    })
    created.push(doc)
  }
  list = await Homework.find({ groupId: group._id }).sort({ dueAt: 1 })
  return { created: created.length, list }
}

async function fillHomeworkSubs(group, students, homeworkList, rand) {
  let upserted = 0
  for (const hw of homeworkList) {
    for (const student of students) {
      const seed = hash(`${hw._id}:${student._id}`)
      const r = mulberry32(seed)()
      // ~18% never started
      if (r < 0.18) continue

      const existing = await Submission.findOne({
        homeworkId: hw._id,
        studentId: student._id,
      })
      if (existing && (existing.status === "submitted" || existing.status === "graded")) {
        continue
      }

      const done = r < 0.82
      const graded = done && r < 0.55
      const score = graded ? Math.round(55 + mulberry32(seed ^ 0x9e3779b9)() * 45) : undefined
      const submittedAt = done
        ? new Date(
            new Date(hw.dueAt).getTime() -
              Math.floor(mulberry32(seed ^ 0x85ebca6b)() * 4) * 24 * 3600 * 1000,
          )
        : undefined

      const payload = {
        orgId: group.orgId,
        homeworkId: hw._id,
        studentId: student._id,
        topic: hw.subject || hw.title,
        subject: hw.subject,
        homeworkTitle: hw.title,
        assignedAt: hw.createdAt || new Date(hw.dueAt.getTime() - 3 * 24 * 3600 * 1000),
        status: graded ? "graded" : done ? "submitted" : "in_progress",
        integrityStatus: "ok",
        score,
        startedAt: submittedAt
          ? new Date(submittedAt.getTime() - 35 * 60 * 1000)
          : new Date(hw.createdAt || Date.now()),
        submittedAt,
        elapsedSeconds: done ? 600 + Math.floor(mulberry32(seed ^ 7)() * 1800) : 120,
        entryCount: done ? 1 + Math.floor(mulberry32(seed ^ 3)() * 3) : 1,
        events: [
          { at: hw.createdAt || new Date(), type: "assigned" },
          ...(done
            ? [
                { at: submittedAt, type: "submit" },
                ...(graded ? [{ at: submittedAt, type: "graded" }] : []),
              ]
            : [{ at: new Date(), type: "start" }]),
        ],
        attempt: done
          ? {
              totalQuestions: 10,
              correctCount: Math.round(((score ?? 70) / 100) * 10),
              durationSeconds: 600,
              passed: (score ?? 70) >= 70,
              mode: "full",
            }
          : undefined,
      }

      if (existing) {
        Object.assign(existing, payload)
        await existing.save()
      } else {
        await Submission.create({ _id: uid("sub"), ...payload })
      }
      upserted += 1
    }
  }
  return { upserted }
}

async function main() {
  await mongoose.connect(env.mongoUri, {
    serverSelectionTimeoutMS: 20_000,
    dbName: env.dbName,
  })

  const groups = await Group.find({}).lean()
  let touched = 0

  for (const group of groups) {
    if (isEntryTest(group.name)) continue
    if (!group.orgId) {
      console.log(`[skip] ${group.name} — missing orgId`)
      continue
    }

    const students = await User.find({ type: "student", groupId: group._id })
      .select("_id name groupJoinedAt joinedAt createdAt")
      .lean()
    if (!students.length) continue

    const rand = mulberry32(hash(group._id))

    // For brand-new members, backdate join so attendance charts have history.
    const mockJoin = daysAgo(60)
    for (const s of students) {
      const joined = s.groupJoinedAt || s.joinedAt || s.createdAt
      if (joined && utcDateOnly(new Date(joined)) > daysAgo(14)) {
        await User.updateOne(
          { _id: s._id },
          { $set: { groupJoinedAt: mockJoin } },
        )
        s.groupJoinedAt = mockJoin
      }
    }

    const lessonsEnsured = await ensureLessons(group, students, rand)
    const attendance = await fillAttendanceAndCancels(group, students, rand)
    const hw = await ensureHomework(group, rand)
    const subs = await fillHomeworkSubs(group, students, hw.list, rand)

    touched += 1
    console.log(
      `[ok] ${group.name} · students=${students.length}` +
        ` · lessons+${lessonsEnsured.created}` +
        ` · marked=${attendance.marked}` +
        ` · canceled=${attendance.canceled}` +
        ` · hw+${hw.created}` +
        ` · subs=${subs.upserted}`,
    )
  }

  console.log(`[done] updated ${touched} group(s)`)
  await mongoose.disconnect()
}

main().catch(async (err) => {
  console.error("[seed-group-metrics-mock] failed:", err)
  await mongoose.disconnect().catch(() => {})
  process.exit(1)
})
