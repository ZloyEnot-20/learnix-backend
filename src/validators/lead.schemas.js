import { z } from "zod"

const sourceEnum = z.enum(["instagram", "telegram", "website", "referral", "other"])
const priorityEnum = z.enum(["low", "medium", "high"])
const lossEnum = z.enum([
  "price",
  "location",
  "schedule",
  "competitor",
  "no_answer",
  "not_interested",
  "other",
])

export const idParamSchema = {
  params: z.object({ id: z.string().min(1) }),
}

export const createLeadSchema = {
  body: z.object({
    name: z.string().min(1).max(120),
    phone: z.string().min(5).max(40),
    parentName: z.string().max(120).optional(),
    parentPhone: z.string().max(40).optional(),
    subjectId: z.string().min(1).nullable().optional(),
    source: sourceEnum.optional(),
    stageId: z.string().min(1).optional(),
    assigneeId: z.string().min(1).nullable().optional(),
    priority: priorityEnum.optional(),
    estimatedValue: z.coerce.number().min(0).max(1_000_000_000).optional(),
    notes: z.string().max(4000).optional(),
  }),
}

export const updateLeadSchema = {
  params: z.object({ id: z.string().min(1) }),
  body: z.object({
    name: z.string().min(1).max(120).optional(),
    phone: z.string().min(5).max(40).optional(),
    parentName: z.string().max(120).optional(),
    parentPhone: z.string().max(40).optional(),
    subjectId: z.string().min(1).nullable().optional(),
    source: sourceEnum.optional(),
    assigneeId: z.string().min(1).nullable().optional(),
    priority: priorityEnum.optional(),
    estimatedValue: z.coerce.number().min(0).max(1_000_000_000).optional(),
    notes: z.string().max(4000).optional(),
  }),
}

export const moveLeadSchema = {
  params: z.object({ id: z.string().min(1) }),
  body: z.object({
    stageId: z.string().min(1),
    lossReason: lossEnum.optional(),
    note: z.string().max(2000).optional(),
  }),
}

export const commentLeadSchema = {
  params: z.object({ id: z.string().min(1) }),
  body: z.object({
    text: z.string().min(1).max(2000),
  }),
}

export const createFollowUpSchema = {
  params: z.object({ id: z.string().min(1) }),
  body: z.object({
    text: z.string().min(1).max(2000),
    dueAt: z.coerce.date(),
  }),
}

export const cancelFollowUpSchema = {
  params: z.object({
    id: z.string().min(1),
    followUpId: z.string().min(1),
  }),
}

const stageColor = z
  .string()
  .regex(/^#[0-9A-Fa-f]{6}$/, "Invalid hex color")
  .optional()

export const renameStageSchema = {
  params: z.object({ id: z.string().min(1) }),
  body: z.object({
    nameUz: z.string().min(1).max(80).optional(),
    nameRu: z.string().min(1).max(80).optional(),
    nameEn: z.string().min(1).max(80).optional(),
    sortOrder: z.number().int().optional(),
    color: stageColor,
    columnColor: stageColor,
  }),
}

export const createStageSchema = {
  body: z
    .object({
      nameUz: z.string().min(1).max(80).optional(),
      nameRu: z.string().min(1).max(80).optional(),
      nameEn: z.string().min(1).max(80).optional(),
      name: z.string().min(1).max(80).optional(),
      sortOrder: z.number().int().optional(),
      color: stageColor,
      columnColor: stageColor,
    })
    .refine((v) => Boolean(v.name || v.nameUz || v.nameRu || v.nameEn), {
      message: "Stage name is required",
    }),
}
