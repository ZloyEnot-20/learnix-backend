import mongoose from "mongoose"
import { uid } from "../utils/ids.js"

const subjectSchema = new mongoose.Schema(
  {
    _id: { type: String, default: () => uid("subj") },
    orgId: { type: String, required: true, index: true },
    key: { type: String, trim: true },
    nameUz: { type: String, required: true, trim: true },
    nameRu: { type: String, required: true, trim: true },
    nameEn: { type: String, required: true, trim: true },
    isEnglish: { type: Boolean, default: false },
    isHidden: { type: Boolean, default: false },
    sortOrder: { type: Number, default: 100 },
  },
  { timestamps: true, _id: false },
)

subjectSchema.index({ orgId: 1, key: 1 }, { unique: true, sparse: true })
subjectSchema.index({ orgId: 1, sortOrder: 1 })

subjectSchema.methods.toSafeJSON = function toSafeJSON() {
  return {
    id: this._id,
    orgId: this.orgId,
    key: this.key ?? null,
    nameUz: this.nameUz,
    nameRu: this.nameRu,
    nameEn: this.nameEn,
    isEnglish: this.isEnglish === true,
    isHidden: this.isHidden === true,
    sortOrder: this.sortOrder ?? 100,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  }
}

export const Subject = mongoose.model("Subject", subjectSchema)
