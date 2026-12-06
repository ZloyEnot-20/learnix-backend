import { Lead } from "../models/Lead.js"
import {
  DEFAULT_LEAD_STAGES,
  LeadStage,
  LEAD_LOSS_REASONS,
  LEAD_SOURCES,
} from "../models/LeadStage.js"
import { User } from "../models/User.js"
import { ApiError } from "../utils/ApiError.js"
import { assertTenantDoc, tenantFilter, withOrgId } from "./tenantScope.service.js"

export async function ensureLeadStages(orgId) {
  const existing = await LeadStage.find({ orgId }).sort({ sortOrder: 1 })
  if (existing.length > 0) return existing

  const docs = await LeadStage.insertMany(
    DEFAULT_LEAD_STAGES.map((s) => ({
      orgId,
      key: s.key,
      nameUz: s.nameUz,
      nameRu: s.nameRu,
      nameEn: s.nameEn,
      sortOrder: s.sortOrder,
      isWon: s.isWon,
      isLost: s.isLost,
    })),
  )
  return docs.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
}

export async function listStages(req) {
  const { orgId } = tenantFilter(req)
  if (!orgId) throw ApiError.forbidden("Organization context required")
  const stages = await ensureLeadStages(orgId)
  return stages.map((s) => s.toSafeJSON())
}

export async function renameStage(req, stageId, patch) {
  const stage = await assertTenantDoc(LeadStage, stageId, req)
  if (!stage) throw ApiError.notFound("Stage not found")
  if (patch.nameUz != null) stage.nameUz = String(patch.nameUz).trim()
  if (patch.nameRu != null) stage.nameRu = String(patch.nameRu).trim()
  if (patch.nameEn != null) stage.nameEn = String(patch.nameEn).trim()
  if (patch.sortOrder != null) stage.sortOrder = Number(patch.sortOrder)
  await stage.save()
  return stage.toSafeJSON()
}

function buildLeadFilter(req, query = {}) {
  const filter = { ...tenantFilter(req) }
  if (query.stageId) filter.stageId = query.stageId
  if (query.source && LEAD_SOURCES.includes(query.source)) filter.source = query.source
  if (query.assigneeId) filter.assigneeId = query.assigneeId
  if (query.subjectId) filter.subjectId = query.subjectId
  if (query.from || query.to) {
    filter.createdAt = {}
    if (query.from) filter.createdAt.$gte = new Date(query.from)
    if (query.to) filter.createdAt.$lte = new Date(query.to)
  }
  if (query.q) {
    const q = String(query.q).trim()
    if (q) {
      filter.$or = [
        { name: { $regex: q, $options: "i" } },
        { phone: { $regex: q, $options: "i" } },
        { parentName: { $regex: q, $options: "i" } },
      ]
    }
  }

  // Own-scope: only assigned to me when caller only has :own (enforced by middleware needScope;
  // if they have all, filter stays wide). Optional query mine=1 forces own.
  if (query.mine === "1" || query.mine === "true") {
    filter.assigneeId = req.user.id
  }

  return filter
}

export async function listLeads(req, query = {}) {
  const filter = buildLeadFilter(req, query)
  const leads = await Lead.find(filter).sort({ updatedAt: -1 }).limit(500)
  return leads.map((l) => l.toSafeJSON())
}

export async function getLead(req, id) {
  const lead = await assertTenantDoc(Lead, id, req)
  if (!lead) throw ApiError.notFound("Lead not found")
  return lead.toSafeJSON()
}

export async function createLead(req, input) {
  const { orgId } = tenantFilter(req)
  const stages = await ensureLeadStages(orgId)
  const newStage = stages.find((s) => s.key === "new") || stages[0]
  if (!newStage) throw ApiError.badRequest("No pipeline stages configured")

  const source = LEAD_SOURCES.includes(input.source) ? input.source : "other"
  const lead = await Lead.create(
    withOrgId(req, {
      name: String(input.name).trim(),
      phone: String(input.phone).trim(),
      parentName: input.parentName ? String(input.parentName).trim() : "",
      parentPhone: input.parentPhone ? String(input.parentPhone).trim() : "",
      subjectId: input.subjectId || null,
      source,
      stageId: input.stageId || newStage._id,
      assigneeId: input.assigneeId || req.user.id,
      estimatedValue: Math.max(0, Number(input.estimatedValue) || 0),
      notes: input.notes ? String(input.notes).trim() : "",
      stageHistory: [
        {
          fromStageId: null,
          toStageId: input.stageId || newStage._id,
          changedById: req.user.id,
          changedByName: req.user.name || "",
          note: "created",
          at: new Date(),
        },
      ],
    }),
  )
  return lead.toSafeJSON()
}

export async function updateLead(req, id, input) {
  const lead = await assertTenantDoc(Lead, id, req)
  if (!lead) throw ApiError.notFound("Lead not found")

  if (input.name != null) lead.name = String(input.name).trim()
  if (input.phone != null) lead.phone = String(input.phone).trim()
  if (input.parentName != null) lead.parentName = String(input.parentName).trim()
  if (input.parentPhone != null) lead.parentPhone = String(input.parentPhone).trim()
  if (input.subjectId !== undefined) lead.subjectId = input.subjectId || null
  if (input.source != null) {
    if (!LEAD_SOURCES.includes(input.source)) throw ApiError.badRequest("Invalid source")
    lead.source = input.source
  }
  if (input.assigneeId !== undefined) lead.assigneeId = input.assigneeId || null
  if (input.estimatedValue !== undefined) {
    lead.estimatedValue = Math.max(0, Number(input.estimatedValue) || 0)
  }
  if (input.notes != null) lead.notes = String(input.notes).trim()

  await lead.save()
  return lead.toSafeJSON()
}

export async function moveLead(req, id, { stageId, lossReason, note }) {
  const lead = await assertTenantDoc(Lead, id, req)
  if (!lead) throw ApiError.notFound("Lead not found")

  const stage = await assertTenantDoc(LeadStage, stageId, req)
  if (!stage) throw ApiError.notFound("Stage not found")

  if (stage.isLost) {
    if (!lossReason || !LEAD_LOSS_REASONS.includes(lossReason)) {
      throw ApiError.badRequest("lossReason is required when moving to lost stage")
    }
    lead.lossReason = lossReason
  } else {
    lead.lossReason = null
  }

  const fromStageId = lead.stageId
  if (fromStageId !== stageId) {
    lead.stageId = stageId
    lead.stageHistory.push({
      fromStageId,
      toStageId: stageId,
      changedById: req.user.id,
      changedByName: req.user.name || "",
      note: note ? String(note).trim() : "",
      at: new Date(),
    })
  }

  await lead.save()
  return lead.toSafeJSON()
}

export async function addComment(req, id, text) {
  const lead = await assertTenantDoc(Lead, id, req)
  if (!lead) throw ApiError.notFound("Lead not found")
  const trimmed = String(text || "").trim()
  if (!trimmed) throw ApiError.badRequest("Comment text is required")

  lead.comments.push({
    text: trimmed,
    authorId: req.user.id,
    authorName: req.user.name || "",
    createdAt: new Date(),
  })
  await lead.save()
  return lead.toSafeJSON()
}

export async function deleteLead(req, id) {
  const lead = await assertTenantDoc(Lead, id, req)
  if (!lead) throw ApiError.notFound("Lead not found")
  await lead.deleteOne()
  return { ok: true }
}

export function leadMeta() {
  return {
    sources: LEAD_SOURCES,
    lossReasons: LEAD_LOSS_REASONS,
  }
}

/** Staff who can be assigned to leads (admins + teachers in org). */
export async function listAssignees(req) {
  const filter = {
    ...tenantFilter(req),
    type: { $in: ["admin", "teacher"] },
  }
  const users = await User.find(filter).sort({ name: 1 }).select("_id name type avatarUrl")
  return users.map((u) => ({
    id: u._id,
    name: u.name,
    type: u.type,
    avatarUrl: u.avatarUrl ?? null,
  }))
}
