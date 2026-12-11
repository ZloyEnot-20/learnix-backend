import { randomBytes } from "node:crypto"
import jwt from "jsonwebtoken"
import { connectPlatformDB } from "../config/platformDb.js"
import { env } from "../config/env.js"
import { getSecurityEventModel } from "../models/platform/SecurityEvent.js"
import { getOrganizationModel } from "../models/platform/Organization.js"
import { User } from "../models/User.js"

/** In-memory throttle: same IP+path+limiter → at most one new row every N ms (bump hitCount). */
const THROTTLE_MS = 15_000
const recentKeys = new Map()

function uid(prefix = "sec") {
  const time = Date.now().toString(36)
  const rand = randomBytes(4).toString("hex").slice(0, 5)
  return `${prefix}_${time}_${rand}`
}

function clientIp(req) {
  const forwarded = req.headers["x-forwarded-for"]
  if (typeof forwarded === "string" && forwarded.trim()) {
    return forwarded.split(",")[0].trim()
  }
  return req.ip || req.socket?.remoteAddress || null
}

async function resolveActor(req) {
  const header = req.headers.authorization ?? ""
  const token = header.startsWith("Bearer ") ? header.slice(7) : null
  if (!token) {
    return { userId: null, userName: null, userType: null, orgId: null, orgName: null }
  }

  let payload
  try {
    payload = jwt.verify(token, env.jwt.accessSecret)
  } catch {
    return { userId: null, userName: null, userType: null, orgId: null, orgName: null }
  }

  if (payload.sub === "guest" || payload.type === "guest") {
    return { userId: "guest", userName: "Guest", userType: "guest", orgId: null, orgName: null }
  }

  try {
    const user = await User.findById(payload.sub).select("name type orgId").lean()
    if (!user) {
      return { userId: String(payload.sub), userName: null, userType: payload.type ?? null, orgId: null, orgName: null }
    }

    let orgName = null
    if (user.orgId) {
      try {
        await connectPlatformDB()
        const Organization = getOrganizationModel()
        const org = await Organization.findById(user.orgId).select("name").lean()
        orgName = org?.name ?? null
      } catch {
        /* platform DB optional for logging */
      }
    }

    return {
      userId: String(user._id),
      userName: user.name ?? null,
      userType: user.type ?? null,
      orgId: user.orgId ?? null,
      orgName,
    }
  } catch {
    return {
      userId: String(payload.sub),
      userName: null,
      userType: payload.type ?? null,
      orgId: null,
      orgName: null,
    }
  }
}

/**
 * Persist a rate-limit / spam attempt to the platform SecurityEvent collection.
 * Fire-and-forget — never throws to the request path.
 */
export function recordRateLimitHit(req, { limiter, limit, windowMs }) {
  void (async () => {
    try {
      const ip = clientIp(req)
      const method = (req.method || "GET").toUpperCase()
      const path = req.originalUrl || req.url || "/"
      const key = `${limiter}|${ip}|${method}|${path.split("?")[0]}`
      const now = Date.now()
      const prev = recentKeys.get(key)

      await connectPlatformDB()
      const SecurityEvent = getSecurityEventModel()

      if (prev && now - prev.at < THROTTLE_MS && prev.id) {
        await SecurityEvent.updateOne({ _id: prev.id }, { $inc: { hitCount: 1 } })
        recentKeys.set(key, { ...prev, at: now })
        return
      }

      const actor = await resolveActor(req)
      const id = uid("sec")
      await SecurityEvent.create({
        _id: id,
        type: "rate_limit",
        limiter,
        method,
        path: path.slice(0, 500),
        statusCode: 429,
        ip,
        userAgent: String(req.headers["user-agent"] || "").slice(0, 400) || null,
        orgId: actor.orgId,
        orgName: actor.orgName,
        userId: actor.userId,
        userName: actor.userName,
        userType: actor.userType,
        limit,
        windowMs,
        hitCount: 1,
      })
      recentKeys.set(key, { id, at: now })

      // Bound memory for long-running processes
      if (recentKeys.size > 5000) {
        const cutoff = now - THROTTLE_MS * 2
        for (const [k, v] of recentKeys) {
          if (v.at < cutoff) recentKeys.delete(k)
        }
      }
    } catch (err) {
      console.error("[security-event]", err?.message || err)
    }
  })()
}
