import { connectPlatformDB } from "../config/platformDb.js"
import { getOrganizationModel } from "../models/platform/Organization.js"

async function ensurePlatformDb() {
  await connectPlatformDB()
}

function clampPercent(value, fallback, min, max) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.round(n)))
}

export function formatOrgSettings(org) {
  const dueDay = Number(org?.settings?.billingDueDay)
  const target = clampPercent(org?.settings?.conductedLessonsTarget, 90, 1, 100)
  let critical = clampPercent(org?.settings?.conductedLessonsCritical, 80, 0, 99)
  if (critical >= target) critical = Math.max(0, target - 1)
  return {
    allowScreenshots: org?.settings?.allowScreenshots === true,
    entryTestAutocomplete: org?.settings?.entryTestAutocomplete === true,
    failHomeworkOnAppExit: org?.settings?.failHomeworkOnAppExit !== false,
    billingDueDay: Number.isFinite(dueDay) && dueDay >= 1 && dueDay <= 28 ? dueDay : 5,
    prorateInvoices: org?.settings?.prorateInvoices === true,
    conductedLessonsTarget: target,
    conductedLessonsCritical: critical,
  }
}

export async function getOrgSettings(orgId) {
  if (!orgId) {
    return {
      allowScreenshots: false,
      entryTestAutocomplete: false,
      failHomeworkOnAppExit: true,
      billingDueDay: 5,
      prorateInvoices: false,
      conductedLessonsTarget: 90,
      conductedLessonsCritical: 80,
    }
  }

  await ensurePlatformDb()
  const Organization = getOrganizationModel()
  const org = await Organization.findById(orgId).lean()
  return formatOrgSettings(org)
}
