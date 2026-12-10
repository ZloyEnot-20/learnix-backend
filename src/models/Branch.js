import mongoose from "mongoose"
import { uid } from "../utils/ids.js"

/** Fixed default branch name for every organization (product requirement). */
export const DEFAULT_BRANCH_NAME = "Админ"

const branchSchema = new mongoose.Schema(
  {
    _id: { type: String, default: () => uid("br") },
    orgId: { type: String, required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    address: { type: String, trim: true, maxlength: 300, default: "" },
    phone: { type: String, trim: true, maxlength: 40, default: "" },
    isDefault: { type: Boolean, default: false, index: true },
    /** Set after one-time legacy docs backfill for this org. */
    backfilledAt: { type: Date, default: null },
  },
  { timestamps: true, _id: false },
)

branchSchema.index({ orgId: 1, name: 1 }, { unique: true })
branchSchema.index({ orgId: 1, isDefault: 1 })

branchSchema.methods.toSafeJSON = function toSafeJSON() {
  return {
    id: this._id,
    orgId: this.orgId,
    name: this.name,
    address: this.address || "",
    phone: this.phone || "",
    isDefault: this.isDefault === true,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  }
}

export const Branch = mongoose.model("Branch", branchSchema)
