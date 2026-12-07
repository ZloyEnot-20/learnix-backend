import mongoose from "mongoose"
import { uid } from "../utils/ids.js"

const discountReasonSchema = new mongoose.Schema(
  {
    _id: { type: String, default: () => uid("drc") },
    orgId: { type: String, required: true, index: true },
    name: { type: String, required: true, trim: true },
    isDefault: { type: Boolean, default: false },
    archived: { type: Boolean, default: false },
    sortOrder: { type: Number, default: 100 },
  },
  { timestamps: true, _id: false },
)

discountReasonSchema.index({ orgId: 1, archived: 1, sortOrder: 1 })

discountReasonSchema.methods.toSafeJSON = function toSafeJSON() {
  return {
    id: this._id,
    name: this.name,
    isDefault: this.isDefault === true,
    archived: this.archived === true,
    sortOrder: this.sortOrder ?? 100,
  }
}

export const DiscountReason = mongoose.model("DiscountReason", discountReasonSchema)
