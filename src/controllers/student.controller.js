import { User } from "../models/User.js"
import { Group } from "../models/Group.js"
import { Submission } from "../models/Submission.js"
import { Payment } from "../models/Payment.js"
import { effectivePaidAmount } from "../services/paymentStatus.service.js"
import { StudentLanguageProfile } from "../models/StudentLanguageProfile.js"
import { asyncHandler } from "../utils/asyncHandler.js"
import { ApiError } from "../utils/ApiError.js"
import { hashPassword } from "../utils/password.js"
import {
  addStudentToGroup,
  removeStudentFromGroup,
  ensureLoginField,
  findStudentById,
  createStudentClaim,
  softDeleteStudent,
  reactivateStudent,
  isStudentActive,
} from "../services/student.service.js"
import { suggestLogins, generatePassword, normalizeLogin } from "../utils/login.js"
import { computeStudentLevel } from "../services/gamification.service.js"
import { buildIeltsProfile, buildIeltsSummaries } from "../services/ieltsProfile.service.js"
import {
  getStudentLanguageProfile,
  buildLanguageProfileSummaries,
  getStudentLanguageProfileDebug,
} from "../services/studentLanguageProfile.service.js"
import { buildLevelCatalogue } from "../config/language-profile.js"
import {
  getStudentTopicMasteries as loadStudentTopicMasteries,
  getTopicCatalogue,
} from "../services/ieltsLanguageProfile.service.js"
import { recomputeStudentLanguageProfileNow } from "../services/languageProfileQueue.js"
import { getProfileScoreHistory } from "../services/languageProfileSnapshot.service.js"
import {
  buildRecommendations,
  buildHomeworkCandidates,
} from "../services/studentRecommendations.service.js"
import { recordAudit } from "../services/audit.service.js"
import {
  assertOrgGroup,
  assertStudentInOrg,
  resolveOrgId,
  tenantFilter,
  withOrgId,
} from "../services/tenantScope.service.js"
import { assertCanAddStudent } from "../services/orgLimits.service.js"
import { assertSelectableGroup, studentListFilter } from "../services/group.service.js"
import { notify } from "../services/notification.service.js"
import {
  registerPushToken as savePushToken,
  unregisterPushToken as removePushToken,
} from "../services/push-token.service.js"

export const listStudents = asyncHandler(async (req, res) => {
  const users = await User.find(await studentListFilter(req)).sort({ joinedAt: -1 })
  for (const u of users) {
    if (!u.login && u.email) await ensureLoginField(u)
  }
  res.json(users.map((u) => u.toStudentJSON()))
})

export const loginSuggestions = asyncHandler(async (req, res) => {
  const name = String(req.query.name ?? "").trim()
  if (!name) return res.json([])
  const suggestions = await suggestLogins(name, resolveOrgId(req))
  res.json(suggestions)
})

export const getStudent = asyncHandler(async (req, res) => {
  const student = await assertStudentInOrg(req.params.id, req)
  if (!student) throw ApiError.notFound("Student not found")
  if (req.user.type === "student" && req.user.id !== student._id) {
    throw ApiError.forbidden()
  }
  res.json(student.toStudentJSON())
})

export const createStudent = asyncHandler(async (req, res) => {
  const { name, login, email, phone, groupId, notes } = req.body
  const normalizedLogin = normalizeLogin(login)
  if (!normalizedLogin) throw ApiError.badRequest("Login is required")

  const orgId = resolveOrgId(req)
  const taken = await User.findOne({
    orgId,
    $or: [{ login: normalizedLogin }, { email: normalizedLogin }],
  })
  if (taken) throw ApiError.conflict(`Login "${normalizedLogin}" is already taken`)

  const normalizedEmail = email?.trim()?.toLowerCase()
  if (normalizedEmail) {
    const emailTaken = await User.findOne({ orgId, email: normalizedEmail })
    if (emailTaken) throw ApiError.conflict("Email is already registered")
  }

  if (groupId) assertSelectableGroup(await assertOrgGroup(groupId, req))

  await assertCanAddStudent(orgId)

  const plainPassword = generatePassword()
  const passwordHash = await hashPassword(plainPassword)

  const userPayload = withOrgId(req, {
    login: normalizedLogin,
    name: name.trim(),
    phone: phone?.trim() || undefined,
    type: "student",
    passwordHash,
    groupId: groupId || undefined,
    notes: notes?.trim() || undefined,
  })
  if (normalizedEmail) userPayload.email = normalizedEmail

  let user = await User.create(userPayload)

  if (groupId) {
    await addStudentToGroup(groupId, user._id)
    user = await User.findById(user._id)
  }

  let groupName = null
  if (groupId) {
    const g = await Group.findById(groupId).select("name")
    groupName = g?.name ?? null
  }

  // The password is delivered to the student via the Telegram bot once they
  // enter this one-time confirmation code, so it isn't surfaced to staff.
  const { code, expiresAt } = await createStudentClaim(user._id, plainPassword)

  await recordAudit({
    req,
    action: "create",
    category: "students",
    targetType: "student",
    targetId: user._id,
    targetLabel: user.name,
    details: { login: user.login, groupId: groupId ?? null, groupName },
  })

  res.status(201).json({
    student: user.toStudentJSON(),
    confirmation: { login: user.login, code, expiresAt },
  })
})

/** Staff: (re)generate a fresh confirmation code + password for a student. */
export const regenerateClaim = asyncHandler(async (req, res) => {
  const student = await assertStudentInOrg(req.params.id, req)
  if (!student) throw ApiError.notFound("Student not found")

  const plainPassword = generatePassword()
  student.passwordHash = await hashPassword(plainPassword)
  await student.save()

  const { code, expiresAt } = await createStudentClaim(student._id, plainPassword)

  await recordAudit({
    req,
    action: "regenerate_claim",
    category: "students",
    targetType: "student",
    targetId: student._id,
    targetLabel: student.name,
  })

  res.json({ login: student.login, code, expiresAt })
})

export const updateStudent = asyncHandler(async (req, res) => {
  const prev = await assertStudentInOrg(req.params.id, req)
  if (!prev) throw ApiError.notFound("Student not found")

  const patch = { ...req.body }
  delete patch.monthlyFee
  const orgId = prev.orgId
  if (patch.login !== undefined) {
    const normalizedLogin = normalizeLogin(patch.login)
    if (!normalizedLogin) throw ApiError.badRequest("Login is required")
    const taken = await User.findOne({
      _id: { $ne: prev._id },
      orgId,
      $or: [{ login: normalizedLogin }, { email: normalizedLogin }],
    })
    if (taken) throw ApiError.conflict(`Login "${normalizedLogin}" is already taken`)
    patch.login = normalizedLogin
  }
  if (patch.email !== undefined) {
    const normalizedEmail = patch.email?.trim()?.toLowerCase()
    if (!normalizedEmail) {
      delete patch.email
    } else {
      const emailTaken = await User.findOne({ _id: { $ne: prev._id }, orgId, email: normalizedEmail })
      if (emailTaken) throw ApiError.conflict("Email is already registered")
      patch.email = normalizedEmail
    }
  }

  if (patch.groupId) assertSelectableGroup(await assertOrgGroup(patch.groupId, req))

  const unset = {}
  if (patch.targetBand === null) {
    unset.targetBand = 1
    delete patch.targetBand
  }
  if (patch.targetExamDate === null) {
    unset.targetExamDate = 1
    delete patch.targetExamDate
  }

  const nextGroup = patch.groupId
  const shouldUnsetEmail =
    patch.email === undefined && Object.prototype.hasOwnProperty.call(req.body, "email")

  let student = shouldUnsetEmail
    ? await User.findByIdAndUpdate(
        prev._id,
        Object.keys(unset).length
          ? { $set: patch, $unset: { ...unset, email: 1 } }
          : { $set: patch, $unset: { email: 1 } },
        { new: true },
      )
    : Object.keys(unset).length
      ? await User.findByIdAndUpdate(prev._id, { $set: patch, $unset: unset }, { new: true })
      : await User.findByIdAndUpdate(prev._id, patch, { new: true })

  if (nextGroup !== undefined && nextGroup !== prev.groupId) {
    if (prev.groupId) await removeStudentFromGroup(prev.groupId, student._id)
    if (nextGroup) await addStudentToGroup(nextGroup, student._id)
    student = await User.findById(student._id)
  }

  const auditDetails = {}
  if (nextGroup !== undefined && nextGroup !== prev.groupId) {
    const [fromGroup, toGroup] = await Promise.all([
      prev.groupId ? Group.findById(prev.groupId).select("name") : null,
      nextGroup ? Group.findById(nextGroup).select("name") : null,
    ])
    auditDetails.groupChange = {
      fromGroupId: prev.groupId ?? null,
      fromGroupName: fromGroup?.name ?? null,
      toGroupId: nextGroup ?? null,
      toGroupName: toGroup?.name ?? null,
    }
  }

  await recordAudit({
    req,
    action: "update",
    category: "students",
    targetType: "student",
    targetId: student._id,
    targetLabel: student.name,
    details: Object.keys(auditDetails).length ? auditDetails : null,
  })

  if (auditDetails.groupChange) {
    const fromName = auditDetails.groupChange.fromGroupName ?? "No group"
    const toName = auditDetails.groupChange.toGroupName ?? "No group"
    await notify(student._id, {
      type: "system",
      title: "Group update",
      message: `You have been moved from ${fromName} to ${toName}.`,
      data: {
        kind: "group_change",
        fromGroupId: auditDetails.groupChange.fromGroupId,
        toGroupId: auditDetails.groupChange.toGroupId,
      },
    })
  }

  res.json(student.toStudentJSON())
})

/** Staff: send a custom in-app notification to a student. */
export const sendStudentNotification = asyncHandler(async (req, res) => {
  const student = await assertStudentInOrg(req.params.id, req)
  if (!student) throw ApiError.notFound("Student not found")

  const { title, message, type } = req.body
  const note = await notify(student._id, {
    type: type ?? "system",
    title: title.trim(),
    message: message.trim(),
    data: { sentBy: req.user.id, sentByName: req.user.name },
  })

  await recordAudit({
    req,
    action: "notify",
    category: "students",
    targetType: "student",
    targetId: student._id,
    targetLabel: student.name,
    details: { title: note.title },
  })

  res.status(201).json({
    id: note._id,
    studentId: note.studentId,
    type: note.type,
    title: note.title,
    message: note.message,
    read: note.read,
    createdAt: note.createdAt,
  })
})

export const deleteStudent = asyncHandler(async (req, res) => {
  const student = await assertStudentInOrg(req.params.id, req)
  if (!student) throw ApiError.notFound("Student not found")
  let groupName = null
  if (student.groupId) {
    const g = await Group.findById(student.groupId).select("name")
    groupName = g?.name ?? null
  }
  if (student.groupId) await removeStudentFromGroup(student.groupId, student._id)
  await User.deleteOne({ _id: student._id })
  await Submission.deleteMany({ studentId: student._id })
  await Payment.deleteMany({ studentId: student._id })

  await recordAudit({
    req,
    action: "delete",
    category: "students",
    targetType: "student",
    targetId: student._id,
    targetLabel: student.name,
    details: groupName ? { groupName } : null,
  })

  res.json({ ok: true })
})

/** Staff: block (deactivate) a student account without deleting data. */
export const blockStudent = asyncHandler(async (req, res) => {
  const student = await assertStudentInOrg(req.params.id, req)
  if (!student) throw ApiError.notFound("Student not found")
  if (!isStudentActive(student)) {
    throw ApiError.badRequest("Account is already blocked")
  }
  await softDeleteStudent(student)
  await recordAudit({
    req,
    action: "block",
    category: "students",
    targetType: "student",
    targetId: student._id,
    targetLabel: student.name,
  })
  res.json(student.toStudentJSON())
})

/** Staff: unblock a previously deactivated student account. */
export const unblockStudent = asyncHandler(async (req, res) => {
  const student = await User.findOne({
    _id: req.params.id,
    type: "student",
    ...tenantFilter(req),
  })
  if (!student) throw ApiError.notFound("Student not found")
  if (isStudentActive(student)) {
    throw ApiError.badRequest("Account is already active")
  }
  await reactivateStudent(student)
  await recordAudit({
    req,
    action: "unblock",
    category: "students",
    targetType: "student",
    targetId: student._id,
    targetLabel: student.name,
  })
  res.json(student.toStudentJSON())
})

/** Staff: reset a student's password and return a new claim code. */
export const resetStudentPassword = asyncHandler(async (req, res) => {
  const student = await assertStudentInOrg(req.params.id, req)
  if (!student) throw ApiError.notFound("Student not found")
  if (!isStudentActive(student)) {
    throw ApiError.badRequest("Cannot reset password for a blocked account")
  }

  const plainPassword = generatePassword()
  student.passwordHash = await hashPassword(plainPassword)
  await student.save()
  const claim = await createStudentClaim(student._id, plainPassword)

  await recordAudit({
    req,
    action: "reset_password",
    category: "students",
    targetType: "student",
    targetId: student._id,
    targetLabel: student.name,
  })

  res.json({
    login: student.login ?? student.email ?? "",
    password: plainPassword,
    confirmation: {
      login: student.login ?? student.email ?? "",
      code: claim.code,
      expiresAt: claim.expiresAt,
    },
  })
})

/** Student: soft-delete own account (sets deletedAt, marks inactive). */
export const deleteMyAccount = asyncHandler(async (req, res) => {
  const studentId = req.params.id
  if (req.user.type !== "student" || req.user.id !== studentId) {
    throw ApiError.forbidden()
  }

  const student = await findStudentById(studentId)
  if (!student) throw ApiError.notFound("Student not found")
  if (!isStudentActive(student)) {
    throw ApiError.badRequest("Account is already deactivated")
  }

  let groupName = null
  if (student.groupId) {
    const g = await Group.findById(student.groupId).select("name")
    groupName = g?.name ?? null
  }

  await softDeleteStudent(student)

  await recordAudit({
    req,
    action: "self_delete",
    category: "students",
    targetType: "student",
    targetId: student._id,
    targetLabel: student.name,
    details: groupName ? { groupName } : null,
  })

  res.json({ ok: true, deletedAt: student.deletedAt })
})

/** Student: register an FCM device token for push notifications. */
export const registerPushToken = asyncHandler(async (req, res) => {
  const studentId = req.params.id
  if (req.user.type !== "student" || req.user.id !== studentId) {
    throw ApiError.forbidden()
  }

  const student = await findStudentById(studentId)
  if (!student) throw ApiError.notFound("Student not found")
  if (!isStudentActive(student)) {
    throw ApiError.badRequest("Account is deactivated")
  }

  const { token, platform } = req.body
  await savePushToken(studentId, student.orgId, { token, platform })
  res.json({ ok: true })
})

/** Student: remove a single FCM device token (e.g. on logout). */
export const unregisterPushToken = asyncHandler(async (req, res) => {
  const studentId = req.params.id
  if (req.user.type !== "student" || req.user.id !== studentId) {
    throw ApiError.forbidden()
  }

  const student = await findStudentById(studentId)
  if (!student) throw ApiError.notFound("Student not found")

  const { token } = req.body
  await removePushToken(studentId, token)
  res.json({ ok: true })
})

/** Group + teacher names for the student's own profile (no group list access). */
export const getStudentContext = asyncHandler(async (req, res) => {
  const studentId = req.params.id
  if (req.user.type === "student" && req.user.id !== studentId) {
    throw ApiError.forbidden()
  }
  if (req.user.type !== "student") {
    await assertStudentInOrg(studentId, req)
  }

  const student = await findStudentById(studentId)
  if (!student) throw ApiError.notFound("Student not found")

  let groupName = null
  let teacherName = null
  let lessonSchedule = null
  if (student.groupId) {
    const group = await Group.findById(student.groupId)
    groupName = group?.name ?? null
    if (group?.teacherId) {
      const teacher = await User.findById(group.teacherId).select("name")
      teacherName = teacher?.name ?? null
    }
    if (
      group?.lessonWeekdays?.length &&
      group.lessonStartTime &&
      group.lessonEndTime
    ) {
      const startTime = String(group.lessonStartTime).trim().slice(0, 5)
      const endTime = String(group.lessonEndTime).trim().slice(0, 5)
      lessonSchedule = {
        weekdays: group.lessonWeekdays,
        startTime,
        endTime,
      }
    }
  }
  res.json({ groupName, teacherName, lessonSchedule })
})

/** Gamification level/points summary for a student. */
export const getStudentLevel = asyncHandler(async (req, res) => {
  const studentId = req.params.id
  if (req.user.type === "student" && req.user.id !== studentId) {
    throw ApiError.forbidden()
  }
  if (req.user.type !== "student") {
    await assertStudentInOrg(studentId, req)
  }
  const summary = await computeStudentLevel(studentId)
  res.json(summary)
})

/** Derived progress summary used by the student dashboard. */
export const getStudentProgress = asyncHandler(async (req, res) => {
  const studentId = req.params.id
  if (req.user.type === "student" && req.user.id !== studentId) {
    throw ApiError.forbidden()
  }
  if (req.user.type !== "student") {
    await assertStudentInOrg(studentId, req)
  }

  const [subs, payments] = await Promise.all([
    Submission.find({ studentId }),
    Payment.find({ studentId }),
  ])

  const completed = subs.filter((s) => s.status === "graded" || s.status === "submitted")
  const scored = subs.filter((s) => typeof s.score === "number")
  const averageScore = scored.length
    ? scored.reduce((a, b) => a + (b.score ?? 0), 0) / scored.length
    : null

  const unpaid = payments.filter((p) => {
    const paid = effectivePaidAmount(p)
    return paid < (p.amount ?? 0)
  })
  const upcomingPayment = [...unpaid].sort(
    (a, b) => new Date(a.dueDate) - new Date(b.dueDate),
  )[0]
  const unpaidTotal = unpaid.reduce((sum, p) => {
    const remaining = Math.max(0, (p.amount ?? 0) - effectivePaidAmount(p))
    return sum + remaining
  }, 0)
  const paidTotal = payments.reduce((sum, p) => sum + effectivePaidAmount(p), 0)

  res.json({
    totalHomework: subs.length,
    completedHomework: completed.length,
    pendingHomework: subs.length - completed.length,
    averageScore,
    upcomingPayment: upcomingPayment ?? null,
    unpaidTotal,
    paidTotal,
  })
})

/** Full IELTS profile for teacher student card. */
export const getIeltsProfile = asyncHandler(async (req, res) => {
  const student = await assertStudentInOrg(req.params.id, req)
  if (!student) throw ApiError.notFound("Student not found")
  if (req.user.type === "student" && req.user.id !== student._id) {
    throw ApiError.forbidden()
  }
  const profile = await buildIeltsProfile(student)
  res.json(profile)
})

/** Compact IELTS summaries for all students (staff list view). */
export const getIeltsSummaries = asyncHandler(async (req, res) => {
  const users = await User.find(await studentListFilter(req)).lean()
  const summaries = await buildIeltsSummaries(users)
  res.json(summaries)
})

/** Full Learnix language profile (grammar, vocabulary, speaking). */
export const getLanguageProfile = asyncHandler(async (req, res) => {
  const student = await assertStudentInOrg(req.params.id, req)
  if (!student) throw ApiError.notFound("Student not found")
  if (req.user.type === "student" && req.user.id !== student._id) {
    throw ApiError.forbidden()
  }
  const force = req.query.force === "true" || req.query.force === "1"
  const profile = await getStudentLanguageProfile(student._id, { force })
  res.json(profile)
})

/** Diagnostic breakdown of score computation. */
export const getLanguageProfileDebug = asyncHandler(async (req, res) => {
  const student = await assertStudentInOrg(req.params.id, req)
  if (!student) throw ApiError.notFound("Student not found")
  if (req.user.type === "student" && req.user.id !== student._id) {
    throw ApiError.forbidden()
  }
  const debug = await getStudentLanguageProfileDebug(student._id)
  res.json(debug)
})

/** Staff: compact language profile summaries for student list. */
export const getLanguageProfileSummaries = asyncHandler(async (req, res) => {
  const users = await User.find(await studentListFilter(req)).lean()
  const summaries = await buildLanguageProfileSummaries(users)
  res.json(summaries)
})

function percentile(sorted, p) {
  if (!sorted.length) return 0
  const idx = (sorted.length - 1) * p
  const lo = Math.floor(idx)
  const hi = Math.ceil(idx)
  if (lo === hi) return sorted[lo]
  const w = idx - lo
  return sorted[lo] * (1 - w) + sorted[hi] * w
}

function scoreStats(values) {
  const nums = values.filter((v) => typeof v === "number" && !Number.isNaN(v))
  if (!nums.length) {
    return { count: 0, avg: 0, median: 0, p75: 0, p90: 0, p95: 0 }
  }
  nums.sort((a, b) => a - b)
  const sum = nums.reduce((a, b) => a + b, 0)
  return {
    count: nums.length,
    avg: Math.round((sum / nums.length) * 10) / 10,
    median: Math.round(percentile(nums, 0.5) * 10) / 10,
    p75: Math.round(percentile(nums, 0.75) * 10) / 10,
    p90: Math.round(percentile(nums, 0.9) * 10) / 10,
    p95: Math.round(percentile(nums, 0.95) * 10) / 10,
  }
}

/** Staff: distribution analytics across language profile scores (internal). */
export const getLanguageProfileScoreDistribution = asyncHandler(async (req, res) => {
  const orgId = resolveOrgId(req)
  // Only include profiles in current org scope.
  const profiles = await StudentLanguageProfile.find(orgId ? { orgId } : {})
    .select("grammar.score vocabulary.score speaking.score overall.score")
    .lean()

  const grammarScores = profiles.map((p) => p.grammar?.score ?? 0)
  const vocabularyScores = profiles.map((p) => p.vocabulary?.score ?? 0)
  const speakingScores = profiles.map((p) => p.speaking?.score ?? 0)
  const overallScores = profiles.map((p) => p.overall?.score ?? 0)

  res.json({
    orgId: orgId ?? null,
    totalProfiles: profiles.length,
    grammar: scoreStats(grammarScores),
    vocabulary: scoreStats(vocabularyScores),
    speaking: scoreStats(speakingScores),
    overall: scoreStats(overallScores),
  })
})

/** Learnix level scale with grammar topics per level (admin roadmap). */
export const getLanguageProfileLevelCatalogue = asyncHandler(async (req, res) => {
  res.json(buildLevelCatalogue())
})

/** IELTS topic catalogue (CEFR levels, band ranges, weights). */
export const getIeltsTopicCatalogue = asyncHandler(async (req, res) => {
  res.json(getTopicCatalogue())
})

/** Per-topic mastery records for a student. */
export const getStudentTopicMasteries = asyncHandler(async (req, res) => {
  const student = await assertStudentInOrg(req.params.id, req)
  if (!student) throw ApiError.notFound("Student not found")
  if (req.user.type === "student" && req.user.id !== student._id) {
    throw ApiError.forbidden()
  }
  const category = req.query.category ? String(req.query.category) : undefined
  const masteries = await loadStudentTopicMasteries(student._id, { category })
  res.json(masteries)
})

/** IELTS estimation + recommendations (from persisted profile). */
export const getIeltsEstimation = asyncHandler(async (req, res) => {
  const student = await assertStudentInOrg(req.params.id, req)
  if (!student) throw ApiError.notFound("Student not found")
  if (req.user.type === "student" && req.user.id !== student._id) {
    throw ApiError.forbidden()
  }
  const force = req.query.force === "true" || req.query.force === "1"
  const profile = await getStudentLanguageProfile(student._id, { force })
  if (!profile) throw ApiError.notFound("Profile not found")
  res.json({
    studentId: profile.studentId,
    cefrProfile: profile.cefrProfile ?? {},
    grammarCefrProfile: profile.grammarCefrProfile ?? {},
    vocabularyCefrProfile: profile.vocabularyCefrProfile ?? {},
    ieltsEstimation: profile.ieltsEstimation ?? {},
    ieltsRecommendation: profile.ieltsRecommendation ?? {},
    lastComputedAt: profile.lastComputedAt,
  })
})

/** Staff: force immediate profile recompute. */
export const recomputeLanguageProfile = asyncHandler(async (req, res) => {
  const student = await assertStudentInOrg(req.params.id, req)
  if (!student) throw ApiError.notFound("Student not found")
  const profile = await recomputeStudentLanguageProfileNow(student._id)
  res.json(profile)
})

/** Score history for progress charts. */
export const getLanguageProfileHistory = asyncHandler(async (req, res) => {
  const student = await assertStudentInOrg(req.params.id, req)
  if (!student) throw ApiError.notFound("Student not found")
  if (req.user.type === "student" && req.user.id !== student._id) {
    throw ApiError.forbidden()
  }
  const history = await getProfileScoreHistory(student._id)
  res.json(history)
})

/** Recommended topics + homework candidates (no auto-assign). */
export const getRecommendedHomework = asyncHandler(async (req, res) => {
  const student = await assertStudentInOrg(req.params.id, req)
  if (!student) throw ApiError.notFound("Student not found")
  if (req.user.type === "student" && req.user.id !== student._id) {
    throw ApiError.forbidden()
  }

  const profile = await getStudentLanguageProfile(student._id)
  if (!profile) {
    return res.json({ recommendations: [], homeworkCandidates: [] })
  }

  const recommendations = profile.recommendations?.length
    ? profile.recommendations
    : buildRecommendations(profile)
  const homeworkCandidates = await buildHomeworkCandidates(profile, recommendations)

  res.json({ recommendations, homeworkCandidates })
})
