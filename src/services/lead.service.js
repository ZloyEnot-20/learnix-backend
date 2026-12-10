import { Lead } from "../models/Lead.js"
import { LeadCounter } from "../models/LeadCounter.js"
import {
  DEFAULT_COLUMN_COLOR,
  DEFAULT_LEAD_STAGES,
  DEFAULT_STAGE_COLORS,
  LEAD_CLAIM_STAGE_KEY,
  LeadStage,
  LEAD_LOSS_REASONS,
  LEAD_SOURCES,
  PROTECTED_LEAD_STAGE_KEYS,
  STAGE_COLOR_PALETTE,
} from "../models/LeadStage.js"
import { STAFF_PERMISSIONS } from "../constants/staffPermissions.js"
import { User } from "../models/User.js"
import { ApiError } from "../utils/ApiError.js"
import { hasStaffPermission } from "./permissions.service.js"
import { hasRbacPermission } from "./rbac.service.js"
import {
  assertTenantDoc,
  assertOpsDoc,
  tenantFilter,
  opsFilter,
  withOrgId,
  withOpsIds,
} from "./tenantScope.service.js"

const LEAD_NAME_MAX = 120
const TRAILING_LEAD_NUMBER_RE = /\s*#\d+\s*$/

/** Strip a previous `#N` suffix so recreate/import doesn't stack numbers. */
function baseLeadName(raw) {
  return String(raw ?? "")
    .trim()
    .replace(TRAILING_LEAD_NUMBER_RE, "")
    .trim()
}

/** `Name #42`, truncated to schema maxlength. */
function nameWithLeadNumber(baseName, number) {
  const suffix = ` #${number}`
  const maxBase = Math.max(1, LEAD_NAME_MAX - suffix.length)
  const base = String(baseName || "").trim().slice(0, maxBase) || "Lead"
  return `${base}${suffix}`
}

/**
 * Next org-scoped lead number. Bootstraps from max(existing.number) on first use
 * so restarts / missing counters stay contiguous with historical data.
 */
async function allocateLeadNumber(orgId) {
  const existing = await LeadCounter.findById(orgId).select("_id").lean()
  if (!existing) {
    const maxRow = await Lead.findOne({ orgId, number: { $type: "number" } })
      .sort({ number: -1 })
      .select("number")
      .lean()
    const start = Number(maxRow?.number) > 0 ? Number(maxRow.number) : 0
    try {
      await LeadCounter.create({ _id: orgId, seq: start })
    } catch (err) {
      // Concurrent bootstrap — continue to $inc below.
      if (err?.code !== 11000) throw err
    }
  }
  const doc = await LeadCounter.findOneAndUpdate(
    { _id: orgId },
    { $inc: { seq: 1 } },
    { new: true, upsert: true },
  )
  return doc.seq
}

const ACTIVE_STAGE_FILTER = { deletedAt: null }
const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/

function normalizeStageColor(raw) {
  if (raw == null || raw === "") return null
  const value = String(raw).trim()
  if (!HEX_COLOR_RE.test(value)) {
    throw ApiError.badRequest("Invalid stage color")
  }
  return value.toLowerCase()
}

async function ensureDefaultStageRows(orgId) {
  for (const def of DEFAULT_LEAD_STAGES) {
    const existing = await LeadStage.findOne({ orgId, key: def.key })
    if (!existing) {
      await LeadStage.create({
        orgId,
        key: def.key,
        nameUz: def.nameUz,
        nameRu: def.nameRu,
        nameEn: def.nameEn,
        sortOrder: def.sortOrder,
        color: def.color || DEFAULT_STAGE_COLORS[def.key] || null,
        columnColor: def.columnColor || DEFAULT_COLUMN_COLOR,
        isWon: def.isWon === true,
        isLost: def.isLost === true,
        deletedAt: null,
      })
      continue
    }
    // Revive soft-deleted built-ins (esp. "new" / claim stage).
    if (existing.deletedAt) {
      existing.deletedAt = null
      if (!existing.color) {
        existing.color = def.color || DEFAULT_STAGE_COLORS[def.key] || null
      }
      if (!existing.columnColor) existing.columnColor = DEFAULT_COLUMN_COLOR
      await existing.save()
    }
  }
}

export async function ensureLeadStages(orgId) {
  const any = await LeadStage.exists({ orgId })
  if (!any) {
    await LeadStage.insertMany(
      DEFAULT_LEAD_STAGES.map((s) => ({
        orgId,
        key: s.key,
        nameUz: s.nameUz,
        nameRu: s.nameRu,
        nameEn: s.nameEn,
        sortOrder: s.sortOrder,
        color: s.color || DEFAULT_STAGE_COLORS[s.key] || null,
        columnColor: s.columnColor || DEFAULT_COLUMN_COLOR,
        isWon: s.isWon,
        isLost: s.isLost,
        deletedAt: null,
      })),
    )
  } else {
    await ensureDefaultStageRows(orgId)
    // Backfill accent / column colors for stages created before those fields existed.
    const missing = await LeadStage.find({
      orgId,
      ...ACTIVE_STAGE_FILTER,
      $or: [
        { color: null },
        { color: "" },
        { color: { $exists: false } },
        { columnColor: null },
        { columnColor: "" },
        { columnColor: { $exists: false } },
      ],
    })
    for (const stage of missing) {
      let dirty = false
      if (!stage.color) {
        stage.color =
          DEFAULT_STAGE_COLORS[stage.key] ||
          STAGE_COLOR_PALETTE[(stage.sortOrder ?? 0) % STAGE_COLOR_PALETTE.length]
        dirty = true
      }
      if (!stage.columnColor) {
        stage.columnColor = DEFAULT_COLUMN_COLOR
        dirty = true
      }
      if (dirty) await stage.save()
    }
  }
  return LeadStage.find({ orgId, ...ACTIVE_STAGE_FILTER }).sort({ sortOrder: 1 })
}

function canReassignLeads(req) {
  if (hasStaffPermission(req, STAFF_PERMISSIONS.LEADS_REASSIGN)) return true
  const perms = req.user?.rbacPermissions
  return hasRbacPermission(perms, "leads", "reassign", { needScope: "all" })
}

export async function listStages(req) {
  const { orgId } = tenantFilter(req)
  if (!orgId) throw ApiError.forbidden("Organization context required")
  const stages = await ensureLeadStages(orgId)
  return stages.map((s) => s.toSafeJSON())
}

export async function renameStage(req, stageId, patch) {
  const stage = await assertTenantDoc(LeadStage, stageId, req)
  if (!stage || stage.deletedAt) throw ApiError.notFound("Stage not found")
  if (patch.nameUz != null) stage.nameUz = String(patch.nameUz).trim()
  if (patch.nameRu != null) stage.nameRu = String(patch.nameRu).trim()
  if (patch.nameEn != null) stage.nameEn = String(patch.nameEn).trim()
  if (patch.sortOrder != null) stage.sortOrder = Number(patch.sortOrder)
  if (patch.color !== undefined) {
    const next = normalizeStageColor(patch.color)
    if (next) stage.color = next
  }
  if (patch.columnColor !== undefined) {
    const next = normalizeStageColor(patch.columnColor)
    if (next) stage.columnColor = next
  }
  await stage.save()
  return stage.toSafeJSON()
}

function slugifyStageKey(raw) {
  const base = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40)
  return base || "stage"
}

export async function createStage(req, input = {}) {
  const { orgId } = tenantFilter(req)
  if (!orgId) throw ApiError.forbidden("Organization context required")
  await ensureLeadStages(orgId)

  const fallback = String(input.name || input.nameEn || input.nameRu || input.nameUz || "").trim()
  const nameUz = String(input.nameUz || fallback).trim()
  const nameRu = String(input.nameRu || fallback).trim()
  const nameEn = String(input.nameEn || fallback).trim()
  if (!nameUz || !nameRu || !nameEn) {
    throw ApiError.badRequest("Stage name is required")
  }

  const baseKey = slugifyStageKey(nameEn || nameRu || nameUz)
  let key = baseKey
  let n = 1
  while (await LeadStage.exists({ orgId, key })) {
    key = `${baseKey}_${n++}`
  }

  let sortOrder = input.sortOrder != null ? Number(input.sortOrder) : null
  if (sortOrder == null || Number.isNaN(sortOrder)) {
    const last = await LeadStage.findOne({ orgId, ...ACTIVE_STAGE_FILTER })
      .sort({ sortOrder: -1 })
      .select("sortOrder")
    sortOrder = (last?.sortOrder ?? 0) + 10
  }

  const color =
    normalizeStageColor(input.color) ||
    STAGE_COLOR_PALETTE[Math.floor(sortOrder / 10) % STAGE_COLOR_PALETTE.length]
  const columnColor = normalizeStageColor(input.columnColor) || DEFAULT_COLUMN_COLOR

  const stage = await LeadStage.create(
    withOrgId(req, {
      key,
      nameUz,
      nameRu,
      nameEn,
      sortOrder,
      color,
      columnColor,
      isWon: false,
      isLost: false,
      deletedAt: null,
    }),
  )
  return stage.toSafeJSON()
}

export async function deleteStage(req, stageId) {
  const stage = await assertTenantDoc(LeadStage, stageId, req)
  if (!stage || stage.deletedAt) throw ApiError.notFound("Stage not found")
  if (PROTECTED_LEAD_STAGE_KEYS.includes(stage.key)) {
    throw ApiError.badRequest("Cannot delete the New pipeline column")
  }

  const { orgId } = tenantFilter(req)
  const activeCount = await LeadStage.countDocuments({ orgId, ...ACTIVE_STAGE_FILTER })
  if (activeCount <= 1) {
    throw ApiError.badRequest("Cannot delete the last pipeline column")
  }

  // Never dump leads back into "New" (claim-only entry). Prefer the claim stage.
  const fallback =
    (await LeadStage.findOne({
      orgId,
      ...ACTIVE_STAGE_FILTER,
      key: LEAD_CLAIM_STAGE_KEY,
      _id: { $ne: stageId },
    })) ||
    (await LeadStage.findOne({
      orgId,
      ...ACTIVE_STAGE_FILTER,
      key: { $ne: "new" },
      _id: { $ne: stageId },
    }).sort({ sortOrder: 1 })) ||
    (await LeadStage.findOne({
      orgId,
      ...ACTIVE_STAGE_FILTER,
      _id: { $ne: stageId },
    }).sort({ sortOrder: 1 }))

  if (fallback) {
    await Lead.updateMany(
      { orgId, stageId },
      {
        $set: { stageId: fallback._id },
        $push: {
          stageHistory: {
            fromStageId: stageId,
            toStageId: fallback._id,
            changedById: req.user?.id || null,
            changedByName: req.user?.name || "",
            note: "stage_deleted",
            at: new Date(),
          },
        },
      },
    )
  }

  stage.deletedAt = new Date()
  await stage.save()
  return stage.toSafeJSON()
}

/** Inclusive day bounds for YYYY-MM-DD; full timestamps parse as Date. */
function parseCreatedAtBound(value, edge) {
  const raw = String(value ?? "").trim()
  if (!raw) return new Date(NaN)
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return new Date(`${raw}T${edge === "end" ? "23:59:59.999" : "00:00:00.000"}`)
  }
  return new Date(raw)
}

function buildLeadFilter(req, query = {}) {
  const filter = { ...opsFilter(req) }
  if (query.stageId) filter.stageId = query.stageId
  if (query.source && LEAD_SOURCES.includes(query.source)) filter.source = query.source
  if (query.assigneeId) filter.assigneeId = query.assigneeId
  if (query.subjectId) filter.subjectId = query.subjectId
  if (query.from || query.to) {
    filter.createdAt = {}
    if (query.from) filter.createdAt.$gte = parseCreatedAtBound(query.from, "start")
    if (query.to) filter.createdAt.$lte = parseCreatedAtBound(query.to, "end")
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

const DEFAULT_LEAD_PAGE_SIZE = 10
const MAX_LEAD_PAGE_SIZE = 100

function parseLeadPageSize(raw, fallback = DEFAULT_LEAD_PAGE_SIZE) {
  const n = Number(raw)
  if (!Number.isFinite(n)) return fallback
  return Math.min(MAX_LEAD_PAGE_SIZE, Math.max(1, Math.floor(n)))
}

function parseLeadOffset(raw) {
  const n = Number(raw)
  if (!Number.isFinite(n) || n < 0) return 0
  return Math.floor(n)
}

/**
 * Paginated leads list.
 * Pass `limit` to get `{ items, total, limit, offset, hasMore }`.
 * Without `limit`, returns a flat array (legacy, capped at 500).
 */
export async function listLeads(req, query = {}) {
  const filter = buildLeadFilter(req, query)
  const paginate = query.limit != null && query.limit !== ""
  if (!paginate) {
    const leads = await Lead.find(filter).sort({ updatedAt: -1 }).limit(500)
    return leads.map((l) => l.toSafeJSON())
  }

  const limit = parseLeadPageSize(query.limit)
  const offset = parseLeadOffset(query.offset)
  const [leads, total] = await Promise.all([
    Lead.find(filter).sort({ updatedAt: -1 }).skip(offset).limit(limit),
    Lead.countDocuments(filter),
  ])
  const items = leads.map((l) => l.toSafeJSON())
  return {
    items,
    total,
    limit,
    offset,
    hasMore: offset + items.length < total,
  }
}

/**
 * Pipeline open: first `limit` leads per stage + totals (one round-trip).
 */
export async function listBoard(req, query = {}) {
  const { orgId } = tenantFilter(req)
  if (!orgId) throw ApiError.forbidden("Organization context required")

  const stages = await ensureLeadStages(orgId)
  const limit = parseLeadPageSize(query.limit, DEFAULT_LEAD_PAGE_SIZE)
  const baseQuery = { ...query }
  delete baseQuery.stageId
  delete baseQuery.limit
  delete baseQuery.offset

  const columns = {}
  await Promise.all(
    stages.map(async (stage) => {
      const filter = buildLeadFilter(req, { ...baseQuery, stageId: stage._id })
      const [leads, total] = await Promise.all([
        Lead.find(filter).sort({ updatedAt: -1 }).limit(limit),
        Lead.countDocuments(filter),
      ])
      const items = leads.map((l) => l.toSafeJSON())
      columns[stage._id] = {
        items,
        total,
        limit,
        offset: 0,
        hasMore: items.length < total,
      }
    }),
  )

  return {
    stages: stages.map((s) => s.toSafeJSON()),
    columns,
    limit,
  }
}

export async function getLead(req, id) {
  const lead = await assertOpsDoc(Lead, id, req)
  if (!lead) throw ApiError.notFound("Lead not found")
  return lead.toSafeJSON()
}

export async function createLead(req, input) {
  const { orgId } = tenantFilter(req)
  const stages = await ensureLeadStages(orgId)
  const newStage = stages.find((s) => s.key === "new") || stages[0]
  if (!newStage) throw ApiError.badRequest("No pipeline stages configured")

  const source = LEAD_SOURCES.includes(input.source) ? input.source : "other"
  const number = await allocateLeadNumber(orgId)
  const name = nameWithLeadNumber(baseLeadName(input.name), number)
  const lead = await Lead.create(
    withOpsIds(req, {
      number,
      name,
      phone: String(input.phone).trim(),
      parentName: input.parentName ? String(input.parentName).trim() : "",
      parentPhone: input.parentPhone ? String(input.parentPhone).trim() : "",
      subjectId: input.subjectId || null,
      source,
      stageId: input.stageId || newStage._id,
      // New leads stay unassigned until claimed ("Assign to me").
      assigneeId: input.assigneeId !== undefined ? input.assigneeId || null : null,
      priority: ["low", "medium", "high"].includes(input.priority) ? input.priority : "medium",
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
  const lead = await assertOpsDoc(Lead, id, req)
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
  if (input.assigneeId !== undefined) {
    const nextAssignee = input.assigneeId || null
    const prevAssignee = lead.assigneeId || null
    if (nextAssignee !== prevAssignee) {
      const claimingSelf = nextAssignee === req.user?.id && !prevAssignee
      if (!claimingSelf && !canReassignLeads(req)) {
        throw ApiError.forbidden("You don't have permission to reassign leads")
      }
      lead.assigneeId = nextAssignee
    }
  }
  if (input.priority != null) {
    if (!["low", "medium", "high"].includes(input.priority)) {
      throw ApiError.badRequest("Invalid priority")
    }
    lead.priority = input.priority
  }
  if (input.estimatedValue !== undefined) {
    lead.estimatedValue = Math.max(0, Number(input.estimatedValue) || 0)
  }
  if (input.notes != null) lead.notes = String(input.notes).trim()

  await lead.save()
  return lead.toSafeJSON()
}

export async function moveLead(req, id, { stageId, lossReason, note }) {
  const lead = await assertOpsDoc(Lead, id, req)
  if (!lead) throw ApiError.notFound("Lead not found")

  const stage = await assertTenantDoc(LeadStage, stageId, req)
  if (!stage || stage.deletedAt) throw ApiError.notFound("Stage not found")

  // Leads leave "New" via claim; they cannot be moved back into it.
  if (stage.key === "new" && lead.stageId !== stageId) {
    throw ApiError.badRequest("Cannot move a lead back to the New stage")
  }

  const trimmedNote = note ? String(note).trim() : ""

  if (stage.isLost) {
    if (!lossReason || !LEAD_LOSS_REASONS.includes(lossReason)) {
      throw ApiError.badRequest("lossReason is required when moving to lost stage")
    }
    if (!trimmedNote) {
      throw ApiError.badRequest("Comment is required when moving to lost stage")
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
      note: trimmedNote,
      at: new Date(),
    })
    if (stage.isLost && trimmedNote) {
      lead.comments.push({
        text: trimmedNote,
        authorId: req.user.id,
        authorName: req.user.name || "",
      })
    }
  }

  await lead.save()
  return lead.toSafeJSON()
}

/**
 * Claim a lead: set assignee to the current user and, when still in "New",
 * move it into the "Need to contact" column.
 */
export async function assignLeadToMe(req, id) {
  const lead = await assertOpsDoc(Lead, id, req)
  if (!lead) throw ApiError.notFound("Lead not found")

  const { orgId } = tenantFilter(req)
  const stages = await ensureLeadStages(orgId)
  const newStage = stages.find((s) => s.key === "new")
  const claimStage =
    stages.find((s) => s.key === LEAD_CLAIM_STAGE_KEY) ||
    stages.find((s) => s.key === "contacted") ||
    stages.find((s) => s.key !== "new")

  if (!claimStage) throw ApiError.badRequest("No claim stage configured")

  const prevAssignee = lead.assigneeId || null
  if (prevAssignee && prevAssignee !== req.user.id && !canReassignLeads(req)) {
    throw ApiError.forbidden("You don't have permission to reassign leads")
  }

  lead.assigneeId = req.user.id

  const fromStageId = lead.stageId
  const inNew = newStage && fromStageId === newStage._id
  if (inNew && fromStageId !== claimStage._id) {
    lead.stageId = claimStage._id
    lead.stageHistory.push({
      fromStageId,
      toStageId: claimStage._id,
      changedById: req.user.id,
      changedByName: req.user.name || "",
      note: "assigned_to_me",
      at: new Date(),
    })
  }

  await lead.save()
  return lead.toSafeJSON()
}

export async function addComment(req, id, text) {
  const lead = await assertOpsDoc(Lead, id, req)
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

export async function addFollowUp(req, id, { text, dueAt }) {
  const lead = await assertOpsDoc(Lead, id, req)
  if (!lead) throw ApiError.notFound("Lead not found")
  const trimmed = String(text || "").trim()
  if (!trimmed) throw ApiError.badRequest("Follow-up text is required")
  const due = dueAt instanceof Date ? dueAt : new Date(dueAt)
  if (Number.isNaN(due.getTime())) throw ApiError.badRequest("Invalid dueAt")
  if (due.getTime() <= Date.now()) {
    throw ApiError.badRequest("dueAt must be in the future")
  }

  const now = new Date()
  lead.comments.push({
    text: trimmed,
    authorId: req.user.id,
    authorName: req.user.name || "",
    createdAt: now,
  })
  lead.followUps.push({
    text: trimmed,
    dueAt: due,
    createdById: req.user.id,
    createdByName: req.user.name || "",
    createdAt: now,
    cancelledAt: null,
  })
  await lead.save()
  return lead.toSafeJSON()
}

export async function cancelFollowUp(req, id, followUpId) {
  const lead = await assertOpsDoc(Lead, id, req)
  if (!lead) throw ApiError.notFound("Lead not found")
  const fu = (lead.followUps || []).find((f) => f.id === followUpId)
  if (!fu) throw ApiError.notFound("Follow-up not found")
  if (fu.cancelledAt) return lead.toSafeJSON()
  fu.cancelledAt = new Date()
  await lead.save()
  return lead.toSafeJSON()
}

export async function deleteLead(req, id) {
  const lead = await assertOpsDoc(Lead, id, req)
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
    ...opsFilter(req),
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
