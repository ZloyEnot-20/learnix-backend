/**
 * Canonical org calendar clock: fixed UTC+5 (Asia/Tashkent, no DST).
 * All business “today / this month / periodMonth” boundaries must use this module —
 * never the Node host timezone and never a client device clock.
 */

export const ORG_TIMEZONE = "Asia/Tashkent"
/** Fixed offset; Tashkent has no daylight-saving time. */
export const ORG_UTC_OFFSET_MS = 5 * 60 * 60 * 1000

/**
 * Wall-clock parts in org timezone for an absolute instant.
 * @param {Date|number|string} [input]
 */
export function orgWallParts(input = Date.now()) {
  const ms = input instanceof Date ? input.getTime() : new Date(input).getTime()
  if (!Number.isFinite(ms)) {
    return orgWallParts(Date.now())
  }
  const shifted = new Date(ms + ORG_UTC_OFFSET_MS)
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    second: shifted.getUTCSeconds(),
    ms: shifted.getUTCMilliseconds(),
  }
}

/** Absolute UTC ms for an org-local civil datetime. */
export function orgLocalToUtcMs({
  year,
  month,
  day,
  hour = 0,
  minute = 0,
  second = 0,
  ms = 0,
}) {
  return Date.UTC(year, month - 1, day, hour, minute, second, ms) - ORG_UTC_OFFSET_MS
}

export function orgTodayDateString(input = Date.now()) {
  const { year, month, day } = orgWallParts(input)
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`
}

export function orgCurrentPeriodMonth(input = Date.now()) {
  const { year, month } = orgWallParts(input)
  return `${year}-${String(month).padStart(2, "0")}`
}

export function orgStartOfToday(input = Date.now()) {
  const { year, month, day } = orgWallParts(input)
  return new Date(orgLocalToUtcMs({ year, month, day }))
}

export function orgEndOfToday(input = Date.now()) {
  const { year, month, day } = orgWallParts(input)
  return new Date(orgLocalToUtcMs({ year, month, day, hour: 23, minute: 59, second: 59, ms: 999 }))
}

export function orgStartOfMonth(input = Date.now()) {
  const { year, month } = orgWallParts(input)
  return new Date(orgLocalToUtcMs({ year, month, day: 1 }))
}

export function orgDaysAgoDate(days, input = Date.now()) {
  const start = orgStartOfToday(input)
  return new Date(start.getTime() - Math.max(0, Number(days) || 0) * 24 * 60 * 60 * 1000)
}

/** YYYY-MM-DD in org TZ for an ISO/Date instant (membership joins, due dates, etc.). */
export function orgDateKeyFromInstant(input) {
  if (input == null || input === "") return ""
  if (typeof input === "string" && /^\d{4}-\d{2}-\d{2}/.test(input) && !input.includes("T")) {
    return input.slice(0, 10)
  }
  const ms = input instanceof Date ? input.getTime() : new Date(input).getTime()
  if (!Number.isFinite(ms)) return ""
  return orgTodayDateString(ms)
}

/** Period month YYYY-MM from an instant in org TZ. */
export function orgPeriodMonthFromInstant(input) {
  if (input == null || input === "") return ""
  if (typeof input === "string" && /^\d{4}-\d{2}$/.test(input)) return input
  if (typeof input === "string" && /^\d{4}-\d{2}-\d{2}/.test(input) && !input.includes("T")) {
    return input.slice(0, 7)
  }
  const ms = input instanceof Date ? input.getTime() : new Date(input).getTime()
  if (!Number.isFinite(ms)) return ""
  return orgCurrentPeriodMonth(ms)
}

export function shiftPeriodMonth(periodMonth, delta) {
  const [year, month] = String(periodMonth).split("-").map(Number)
  if (!year || !month) return orgCurrentPeriodMonth()
  const d = new Date(Date.UTC(year, month - 1 + Number(delta || 0), 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`
}

/**
 * Snapshot for APIs / clients. Clients must use these fields (or /health clock)
 * instead of the device calendar for business periods.
 */
export function getOrgClock(input = Date.now()) {
  const nowMs = input instanceof Date ? input.getTime() : Number(input)
  const safeMs = Number.isFinite(nowMs) ? nowMs : Date.now()
  const today = orgTodayDateString(safeMs)
  const periodMonth = orgCurrentPeriodMonth(safeMs)
  return {
    tz: ORG_TIMEZONE,
    utcOffsetMinutes: ORG_UTC_OFFSET_MS / 60_000,
    nowMs: safeMs,
    today,
    periodMonth,
    monthStartMs: orgStartOfMonth(safeMs).getTime(),
    todayStartMs: orgStartOfToday(safeMs).getTime(),
    todayEndMs: orgEndOfToday(safeMs).getTime(),
  }
}
