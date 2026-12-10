import { isProd } from "../config/env.js"

const DEV_ORIGINS = [
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "http://localhost:8081",
  "http://127.0.0.1:8081",
]

/** Parse comma-separated CORS_ORIGINS; in production at least one origin is required. */
export function parseCorsOrigins(raw = process.env.CORS_ORIGINS ?? "", { corsDisabled = false } = {}) {
  if (corsDisabled) return []

  const origins = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)

  // Local web (localhost / 127.0.0.1) must work even when CORS_ORIGINS lists prod URLs.
  if (!isProd) {
    return [...new Set([...DEV_ORIGINS, ...origins])]
  }
  if (origins.length > 0) return origins
  throw new Error("CORS_ORIGINS must be set in production (comma-separated frontend URLs)")
}

export function createCorsOptions(origins) {
  return {
    origin(origin, callback) {
      // Same-origin / server-to-server / curl — no Origin header.
      if (!origin) return callback(null, true)
      if (origins.includes(origin)) return callback(null, true)
      callback(null, false)
    },
    credentials: true,
  }
}

/** Strict allow-list or permissive mode when CORS_DISABLED=true. */
export function resolveCorsOptions({ corsDisabled = false, corsOriginsRaw = "" } = {}) {
  if (corsDisabled) {
    return { origin: true, credentials: true }
  }
  return createCorsOptions(parseCorsOrigins(corsOriginsRaw, { corsDisabled }))
}
