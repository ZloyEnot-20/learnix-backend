import { connectPlatformDB } from "../config/platformDb.js"
import { getOrganizationModel } from "../models/platform/Organization.js"

async function ensurePlatformDb() {
  await connectPlatformDB()
}

export function formatOrgSettings(org) {
  const dueDay = Number(org?.settings?.billingDueDay)
  return {
    allowScreenshots: org?.settings?.allowScreenshots === true,
    entryTestAutocomplete: org?.settings?.entryTestAutocomplete === true,
    failHomeworkOnAppExit: org?.settings?.failHomeworkOnAppExit !== false,
    billingDueDay: Number.isFinite(dueDay) && dueDay >= 1 && dueDay <= 28 ? dueDay : 5,
    prorateInvoices: org?.settings?.prorateInvoices === true,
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
    }
  }

  await ensurePlatformDb()
  const Organization = getOrganizationModel()
  const org = await Organization.findById(orgId).lean()
  return formatOrgSettings(org)
}
