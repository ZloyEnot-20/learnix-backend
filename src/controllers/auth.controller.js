import { User } from "../models/User.js"
import { hashPassword, verifyPassword } from "../utils/password.js"
import {
  signAccessToken,
  signGuestAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from "../utils/jwt.js"
import { ApiError } from "../utils/ApiError.js"
import { asyncHandler } from "../utils/asyncHandler.js"
import { ensureLoginField } from "../services/student.service.js"
import { normalizeLogin } from "../utils/login.js"
import { recordAudit } from "../services/audit.service.js"
import { getOrgStatus } from "../services/orgStatus.service.js"
import { env, isProd } from "../config/env.js"

async function orgStatusFor(user) {
  if (!user.orgId || user.type === "super_admin") return null
  return getOrgStatus(user.orgId)
}

function tokensFor(user) {
  return {
    accessToken: signAccessToken(user),
    refreshToken: signRefreshToken(user),
  }
}

async function resolveEnglishAccess(user) {
  if (!user?.orgId || user.type === "super_admin") {
    return { hasEnglishCurriculum: true, teachesEnglish: true }
  }
  const { Group } = await import("../models/Group.js")
  const { Subject } = await import("../models/Subject.js")
  const englishSubjects = await Subject.find({ orgId: user.orgId, isEnglish: true }).select("_id")
  const englishIds = englishSubjects.map((s) => s._id)
  if (!englishIds.length) {
    return { hasEnglishCurriculum: false, teachesEnglish: false }
  }
  const orgHasEnglishGroup = await Group.exists({
    orgId: user.orgId,
    subjectId: { $in: englishIds },
  })
  const hasEnglishCurriculum = Boolean(orgHasEnglishGroup)
  if (user.type === "teacher") {
    const teachesEnglish = Boolean(
      await Group.exists({
        orgId: user.orgId,
        teacherId: String(user._id),
        subjectId: { $in: englishIds },
      }),
    )
    return { hasEnglishCurriculum, teachesEnglish }
  }
  if (user.type === "student") {
    const teachesEnglish = Boolean(
      user.groupId &&
        (await Group.exists({
          orgId: user.orgId,
          _id: user.groupId,
          subjectId: { $in: englishIds },
        })),
    )
    return { hasEnglishCurriculum, teachesEnglish }
  }
  return { hasEnglishCurriculum, teachesEnglish: hasEnglishCurriculum }
}

/** Same shape as GET /auth/me — resolved RBAC, not raw legacy grants. */
async function authUserPayload(user) {
  const { resolveUserAccess } = await import("../services/rbac.service.js")
  const access = await resolveUserAccess(user)
  const english = await resolveEnglishAccess(user)
  const safe = user.toSafeJSON()
  return {
    ...safe,
    role: access.role,
    teaches: access.teaches,
    permissions: access.permissions,
    legacyPermissions: access.legacyPermissions,
    hasEnglishCurriculum: english.hasEnglishCurriculum,
    teachesEnglish: english.teachesEnglish,
  }
}

export const register = asyncHandler(async (req, res) => {
  if (isProd && !env.allowPublicRegistration) {
    throw ApiError.forbidden("Public registration is disabled")
  }

  const { email, password, name } = req.body
  const normalized = email.toLowerCase()

  const existing = await User.findOne({ $or: [{ email: normalized }, { login: normalized }] })
  if (existing) throw ApiError.conflict("Email is already registered")

  const passwordHash = await hashPassword(password)
  const user = await User.create({
    login: normalized,
    email: normalized,
    name,
    type: "student",
    passwordHash,
  })

  const orgStatus = await orgStatusFor(user)
  res.status(201).json({ user: user.toSafeJSON(), orgStatus, ...tokensFor(user) })
})

export const login = asyncHandler(async (req, res) => {
  const { login, password, orgId } = req.body
  const identifier = normalizeLogin(login)

  const query = {
    $or: [{ login: identifier }, { email: identifier }],
  }
  if (orgId) query.orgId = orgId

  // Same login can exist in multiple centers — pick the account whose password
  // matches. If several match (unlikely), require orgId.
  const candidates = await User.find(query).select("+passwordHash")
  const matches = []
  for (const candidate of candidates) {
    if (candidate.deletedAt) continue
    if (await verifyPassword(candidate.passwordHash, password)) {
      matches.push(candidate)
    }
  }

  if (matches.length === 0) throw ApiError.unauthorized("Invalid login or password")
  if (matches.length > 1) {
    throw ApiError.badRequest("Multiple centers match this login. Choose a center.", {
      code: "ORG_REQUIRED",
      orgs: matches.map((u) => ({ orgId: u.orgId, name: u.name, type: u.type })),
    })
  }

  const user = matches[0]

  if (!user.login && user.email) await ensureLoginField(user)

  user.lastLoginAt = new Date()
  user.lastLogoutAt = null
  await user.save()

  await recordAudit({
    req,
    actor: { id: user._id, name: user.name, type: user.type },
    action: "login",
    category: "auth",
    targetType: "user",
    targetId: user._id,
    targetLabel: user.name,
  })

  const orgStatus = await orgStatusFor(user)
  res.json({ user: await authUserPayload(user), orgStatus, ...tokensFor(user) })
})

export const logout = asyncHandler(async (req, res) => {
  if (req.user?.type === "guest" || !req.user?.id) {
    res.json({ ok: true })
    return
  }

  const user = await User.findById(req.user.id)
  if (user && !user.deletedAt) {
    user.lastLogoutAt = new Date()
    await user.save()

    await recordAudit({
      req,
      actor: { id: user._id, name: user.name, type: user.type },
      action: "logout",
      category: "auth",
      targetType: "user",
      targetId: user._id,
      targetLabel: user.name,
    })
  }

  res.json({ ok: true })
})

export const refresh = asyncHandler(async (req, res) => {
  const token = req.body.refreshToken
  if (!token) throw ApiError.unauthorized("Missing refresh token")

  let payload
  try {
    payload = verifyRefreshToken(token)
  } catch {
    throw ApiError.unauthorized("Invalid or expired refresh token")
  }

  const user = await User.findById(payload.sub)
  if (!user) throw ApiError.unauthorized("Account no longer exists")
  if (user.deletedAt) throw ApiError.forbidden("This account has been deactivated")

  res.json(tokensFor(user))
})

export const me = asyncHandler(async (req, res) => {
  if (req.user?.type === "guest") {
    res.json({
      user: {
        id: "guest",
        orgId: null,
        login: "guest",
        email: "",
        name: "Guest",
        type: "guest",
        isPremium: false,
        locale: "uz",
        avatarUrl: null,
        permissions: [],
        role: null,
        teaches: false,
      },
      orgStatus: null,
    })
    return
  }

  const user = await User.findById(req.user.id)
  if (!user) throw ApiError.unauthorized()
  if (user.deletedAt) throw ApiError.forbidden("This account has been deactivated")
  const orgStatus = await orgStatusFor(user)
  res.json({
    user: await authUserPayload(user),
    orgStatus,
  })
})

export const updateMe = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user.id)
  if (!user) throw ApiError.unauthorized()
  if (user.deletedAt) throw ApiError.forbidden("This account has been deactivated")

  const { locale } = req.body
  if (locale !== undefined) {
    const { normalizeLocale } = await import("../constants/locales.js")
    user.locale = normalizeLocale(locale)
  }
  await user.save()

  const orgStatus = await orgStatusFor(user)
  res.json({
    user: await authUserPayload(user),
    orgStatus,
  })
})

export const guest = asyncHandler(async (_req, res) => {
  const accessToken = signGuestAccessToken()
  res.json({
    user: {
      id: "guest",
      orgId: null,
      login: "guest",
      email: "",
      name: "Guest",
      type: "guest",
      isPremium: false,
      avatarUrl: null,
      permissions: [],
    },
    orgStatus: null,
    accessToken,
  })
})
