import mongoose from "mongoose"
import { uid } from "../utils/ids.js"

/** Default accent colors keyed by built-in stage key. */
export const DEFAULT_STAGE_COLORS = {
  new: "#94a3b8",
  to_contact: "#6366f1",
  contacted: "#0ea5e9",
  trial: "#fbbf24",
  paid: "#10b981",
  lost: "#f43f5e",
}

/** Built-in stages that cannot be deleted. */
export const PROTECTED_LEAD_STAGE_KEYS = ["new"]

/** Stage key that unassigned "New" leads move into after claim. */
export const LEAD_CLAIM_STAGE_KEY = "to_contact"

/** Default opaque column background. */
export const DEFAULT_COLUMN_COLOR = "#f3f4f6"

/** Palette offered when creating custom columns (cycles by sort order). */
export const STAGE_COLOR_PALETTE = [
  "#94a3b8",
  "#0ea5e9",
  "#38bdf8",
  "#14b8a6",
  "#10b981",
  "#84cc16",
  "#fbbf24",
  "#f59e0b",
  "#f97316",
  "#f43f5e",
  "#e11d48",
  "#a855f7",
  "#8b5cf6",
  "#6366f1",
]

/**
 * Per-org pipeline columns for leads (LX-46).
 * Keys stay stable; names are renamable by the center.
 */
const leadStageSchema = new mongoose.Schema(
  {
    _id: { type: String, default: () => uid("lstg") },
    orgId: { type: String, required: true, index: true },
    key: { type: String, required: true, trim: true },
    nameUz: { type: String, required: true, trim: true },
    nameRu: { type: String, required: true, trim: true },
    nameEn: { type: String, required: true, trim: true },
    sortOrder: { type: Number, default: 100 },
    /** Header stripe accent hex, e.g. #0ea5e9. */
    color: { type: String, default: null, trim: true },
    /** Opaque column / header background hex. Defaults to neutral gray. */
    columnColor: { type: String, default: null, trim: true },
    isWon: { type: Boolean, default: false },
    isLost: { type: Boolean, default: false },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true, _id: false },
)

leadStageSchema.index({ orgId: 1, key: 1 }, { unique: true })
leadStageSchema.index({ orgId: 1, sortOrder: 1 })
leadStageSchema.index({ orgId: 1, deletedAt: 1, sortOrder: 1 })

leadStageSchema.methods.toSafeJSON = function toSafeJSON() {
  return {
    id: this._id,
    orgId: this.orgId,
    key: this.key,
    nameUz: this.nameUz,
    nameRu: this.nameRu,
    nameEn: this.nameEn,
    sortOrder: this.sortOrder ?? 100,
    color: this.color || DEFAULT_STAGE_COLORS[this.key] || null,
    columnColor: this.columnColor || DEFAULT_COLUMN_COLOR,
    isWon: this.isWon === true,
    isLost: this.isLost === true,
    deletedAt: this.deletedAt ?? null,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  }
}

export const LeadStage = mongoose.model("LeadStage", leadStageSchema)

export const DEFAULT_LEAD_STAGES = [
  {
    key: "new",
    nameUz: "Yangi",
    nameRu: "Новая",
    nameEn: "New",
    sortOrder: 10,
    color: DEFAULT_STAGE_COLORS.new,
    isWon: false,
    isLost: false,
  },
  {
    key: "to_contact",
    nameUz: "Bog'lanish kerak",
    nameRu: "Нужно связаться",
    nameEn: "Need to contact",
    sortOrder: 15,
    color: DEFAULT_STAGE_COLORS.to_contact,
    isWon: false,
    isLost: false,
  },
  {
    key: "contacted",
    nameUz: "Bog'lanildi",
    nameRu: "Связались",
    nameEn: "Contacted",
    sortOrder: 20,
    color: DEFAULT_STAGE_COLORS.contacted,
    isWon: false,
    isLost: false,
  },
  {
    key: "trial",
    nameUz: "Sinov darsi",
    nameRu: "Пробный урок",
    nameEn: "Trial lesson",
    sortOrder: 30,
    color: DEFAULT_STAGE_COLORS.trial,
    isWon: false,
    isLost: false,
  },
  {
    key: "paid",
    nameUz: "To'ladi",
    nameRu: "Оплатил",
    nameEn: "Paid",
    sortOrder: 40,
    color: DEFAULT_STAGE_COLORS.paid,
    isWon: true,
    isLost: false,
  },
  {
    key: "lost",
    nameUz: "Rad etildi",
    nameRu: "Отказ",
    nameEn: "Lost",
    sortOrder: 50,
    color: DEFAULT_STAGE_COLORS.lost,
    isWon: false,
    isLost: true,
  },
]

export const LEAD_SOURCES = ["instagram", "telegram", "website", "referral", "other"]

export const LEAD_LOSS_REASONS = [
  "price",
  "location",
  "schedule",
  "competitor",
  "no_answer",
  "not_interested",
  "other",
]
