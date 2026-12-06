import mongoose from "mongoose"
import { uid } from "../utils/ids.js"

const roleSchema = new mongoose.Schema(
  {
    _id: { type: String, default: () => uid("role") },
    orgId: { type: String, required: true, index: true },
    key: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true },
    isPreset: { type: Boolean, default: false },
    teachesDefault: { type: Boolean, default: false },
    permissions: { type: [String], default: [] },
  },
  { timestamps: true, _id: false },
)

roleSchema.index({ orgId: 1, key: 1 }, { unique: true })

roleSchema.methods.toSafeJSON = function toSafeJSON() {
  return {
    id: this._id,
    orgId: this.orgId,
    key: this.key,
    name: this.name,
    isPreset: this.isPreset === true,
    teachesDefault: this.teachesDefault === true,
    permissions: Array.isArray(this.permissions) ? this.permissions : [],
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  }
}

export const Role = mongoose.model("Role", roleSchema)
