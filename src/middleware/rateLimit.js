import rateLimit from "express-rate-limit"
import { recordRateLimitHit } from "../services/securityEvent.service.js"

const WINDOW_MS = 15 * 60 * 1000 // 15 minutes

function withSecurityLog(limiterName, max, message) {
  return rateLimit({
    windowMs: WINDOW_MS,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    message,
    handler: (req, res, _next, options) => {
      recordRateLimitHit(req, { limiter: limiterName, limit: max, windowMs: WINDOW_MS })
      res.status(options.statusCode).json(options.message)
    },
  })
}

/** Strict limiter for authentication endpoints (login / register / refresh). */
export const authLimiter = withSecurityLog("auth", 20, {
  error: "Too many attempts. Please try again later.",
})

/** Public entry-test endpoints (phone lookup, no login). */
export const entryTestPublicLimiter = withSecurityLog("entry_test", 40, {
  error: "Too many entry-test requests. Please try again later.",
})

/** Generic limiter for the rest of the API. */
export const apiLimiter = withSecurityLog("api", 1200, {
  error: "Too many requests. Please slow down.",
})
