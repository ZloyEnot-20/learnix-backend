import { getOrganizationModel } from "../models/platform/Organization.js"
import { Subject } from "../models/Subject.js"
import { ensureLeadStages } from "./lead.service.js"
import { Lead } from "../models/Lead.js"
import { LEAD_SOURCES } from "../models/LeadStage.js"

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

/** Normalize phone for CRM storage (keep digits and leading +). */
export function normalizeLeadPhone(raw) {
  const value = String(raw ?? "").trim()
  if (!value) return ""
  const hasPlus = value.startsWith("+")
  const digits = value.replace(/\D/g, "")
  if (digits.length < 7) return ""
  return hasPlus || digits.length >= 11 ? `+${digits}` : digits
}

/**
 * Resolve learning center from deep-link token, subdomain, id, or exact name.
 * @param {string} token
 */
export async function resolveOrgForBotApply(token) {
  const raw = String(token ?? "").trim()
  if (!raw) return null

  const Organization = getOrganizationModel()
  let org = await Organization.findById(raw).lean()
  if (!org) {
    org = await Organization.findOne({ subdomain: raw.toLowerCase() }).lean()
  }
  if (!org) {
    org = await Organization.findOne({
      name: { $regex: `^${escapeRegex(raw)}$`, $options: "i" },
    }).lean()
  }
  if (!org) return null
  if (org.status && org.status !== "active") return null
  return org
}

/** When the platform has exactly one active org, use it for public applications. */
export async function resolveDefaultApplyOrg() {
  const Organization = getOrganizationModel()
  const orgs = await Organization.find({
    $or: [{ status: "active" }, { status: { $exists: false } }, { status: null }],
  })
    .limit(2)
    .lean()
  return orgs.length === 1 ? orgs[0] : null
}

/** Best-effort subject match by localized name; otherwise null. */
export async function matchSubjectByInterest(orgId, interest) {
  const q = String(interest ?? "").trim()
  if (!orgId || !q) return null
  const subjects = await Subject.find({
    orgId,
    isHidden: { $ne: true },
  })
    .select("_id nameUz nameRu nameEn key")
    .lean()
  const needle = q.toLowerCase()
  const exact = subjects.find((s) =>
    [s.nameUz, s.nameRu, s.nameEn, s.key]
      .filter(Boolean)
      .some((n) => String(n).trim().toLowerCase() === needle),
  )
  if (exact) return exact
  const partial = subjects.find((s) =>
    [s.nameUz, s.nameRu, s.nameEn]
      .filter(Boolean)
      .some((n) => String(n).toLowerCase().includes(needle) || needle.includes(String(n).toLowerCase())),
  )
  return partial || null
}

/**
 * Create a CRM lead from the Telegram interest application (no staff actor).
 */
export async function createLeadFromBot({
  orgId,
  name,
  phone,
  parentName = "",
  parentPhone = "",
  subjectId = null,
  interest = "",
  notes = "",
  telegram = {},
}) {
  if (!orgId) throw new Error("orgId required")
  const cleanName = String(name ?? "").trim().slice(0, 120)
  const cleanPhone = normalizeLeadPhone(phone)
  if (!cleanName || !cleanPhone) throw new Error("name and phone required")

  const stages = await ensureLeadStages(orgId)
  const newStage = stages.find((s) => s.key === "new") || stages[0]
  if (!newStage) throw new Error("No pipeline stages configured")

  const source = LEAD_SOURCES.includes("telegram") ? "telegram" : "other"
  const metaLines = []
  if (telegram.username) metaLines.push(`Telegram: @${String(telegram.username).replace(/^@/, "")}`)
  if (telegram.chatId) metaLines.push(`chatId: ${telegram.chatId}`)
  if (telegram.parentDisplayName) metaLines.push(`TG name: ${telegram.parentDisplayName}`)
  if (interest) metaLines.push(`Interest: ${String(interest).trim()}`)

  const noteParts = [String(notes ?? "").trim(), metaLines.length ? metaLines.join("\n") : ""]
    .filter(Boolean)
    .join("\n\n")
    .slice(0, 4000)

  const lead = await Lead.create({
    orgId,
    name: cleanName,
    phone: cleanPhone,
    parentName: String(parentName ?? "").trim().slice(0, 120),
    parentPhone: normalizeLeadPhone(parentPhone) || "",
    subjectId: subjectId || null,
    source,
    stageId: newStage._id,
    assigneeId: null,
    estimatedValue: 0,
    notes: noteParts,
    stageHistory: [
      {
        fromStageId: null,
        toStageId: newStage._id,
        changedById: null,
        changedByName: "Telegram bot",
        note: "created_via_telegram",
        at: new Date(),
      },
    ],
  })

  return lead.toSafeJSON()
}
