import mongoose from "mongoose"
import { uid } from "../utils/ids.js"
import { LEAD_SOURCES } from "./LeadStage.js"

const commentSchema = new mongoose.Schema(
  {
    id: { type: String, default: () => uid("lcm") },
    text: { type: String, required: true, trim: true, maxlength: 2000 },
    authorId: { type: String, required: true },
    authorName: { type: String, default: "" },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false },
)

const stageHistorySchema = new mongoose.Schema(
  {
    fromStageId: { type: String, default: null },
    toStageId: { type: String, required: true },
    changedById: { type: String, default: null },
    changedByName: { type: String, default: "" },
    note: { type: String, default: "" },
    at: { type: Date, default: Date.now },
  },
  { _id: false },
)

const leadSchema = new mongoose.Schema(
  {
    _id: { type: String, default: () => uid("lead") },
    orgId: { type: String, required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    phone: { type: String, required: true, trim: true, maxlength: 40 },
    parentName: { type: String, default: "", trim: true, maxlength: 120 },
    parentPhone: { type: String, default: "", trim: true, maxlength: 40 },
    subjectId: { type: String, default: null, index: true },
    source: {
      type: String,
      enum: LEAD_SOURCES,
      default: "other",
      index: true,
    },
    stageId: { type: String, required: true, index: true },
    lossReason: { type: String, default: null },
    assigneeId: { type: String, default: null, index: true },
    /** Expected deal / course fee for pipeline totals (education CRM). */
    estimatedValue: { type: Number, default: 0, min: 0 },
    notes: { type: String, default: "", maxlength: 4000 },
    comments: { type: [commentSchema], default: [] },
    stageHistory: { type: [stageHistorySchema], default: [] },
    studentId: { type: String, default: null },
    convertedAt: { type: Date, default: null },
  },
  { timestamps: true, _id: false },
)

leadSchema.index({ orgId: 1, stageId: 1, createdAt: -1 })
leadSchema.index({ orgId: 1, assigneeId: 1, createdAt: -1 })
leadSchema.index({ orgId: 1, source: 1, createdAt: -1 })
leadSchema.index({ orgId: 1, phone: 1 })

leadSchema.methods.toSafeJSON = function toSafeJSON() {
  return {
    id: this._id,
    orgId: this.orgId,
    name: this.name,
    phone: this.phone,
    parentName: this.parentName || "",
    parentPhone: this.parentPhone || "",
    subjectId: this.subjectId ?? null,
    source: this.source,
    stageId: this.stageId,
    lossReason: this.lossReason ?? null,
    assigneeId: this.assigneeId ?? null,
    estimatedValue: Number(this.estimatedValue) || 0,
    notes: this.notes || "",
    comments: (this.comments || []).map((c) => ({
      id: c.id,
      text: c.text,
      authorId: c.authorId,
      authorName: c.authorName || "",
      createdAt: c.createdAt,
    })),
    stageHistory: (this.stageHistory || []).map((h) => ({
      fromStageId: h.fromStageId ?? null,
      toStageId: h.toStageId,
      changedById: h.changedById ?? null,
      changedByName: h.changedByName || "",
      note: h.note || "",
      at: h.at,
    })),
    studentId: this.studentId ?? null,
    convertedAt: this.convertedAt ?? null,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  }
}

export const Lead = mongoose.model("Lead", leadSchema)
