import mongoose from "mongoose"
import { uid } from "../utils/ids.js"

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
    isWon: { type: Boolean, default: false },
    isLost: { type: Boolean, default: false },
  },
  { timestamps: true, _id: false },
)

leadStageSchema.index({ orgId: 1, key: 1 }, { unique: true })
leadStageSchema.index({ orgId: 1, sortOrder: 1 })

leadStageSchema.methods.toSafeJSON = function toSafeJSON() {
  return {
    id: this._id,
    orgId: this.orgId,
    key: this.key,
    nameUz: this.nameUz,
    nameRu: this.nameRu,
    nameEn: this.nameEn,
    sortOrder: this.sortOrder ?? 100,
    isWon: this.isWon === true,
    isLost: this.isLost === true,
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
    isWon: false,
    isLost: false,
  },
  {
    key: "contacted",
    nameUz: "Bog'lanildi",
    nameRu: "Связались",
    nameEn: "Contacted",
    sortOrder: 20,
    isWon: false,
    isLost: false,
  },
  {
    key: "trial",
    nameUz: "Sinov darsi",
    nameRu: "Пробный урок",
    nameEn: "Trial lesson",
    sortOrder: 30,
    isWon: false,
    isLost: false,
  },
  {
    key: "paid",
    nameUz: "To'ladi",
    nameRu: "Оплатил",
    nameEn: "Paid",
    sortOrder: 40,
    isWon: true,
    isLost: false,
  },
  {
    key: "lost",
    nameUz: "Rad etildi",
    nameRu: "Отказ",
    nameEn: "Lost",
    sortOrder: 50,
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
