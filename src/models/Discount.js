import mongoose from "mongoose"
import { uid } from "../utils/ids.js"

const discountSchema = new mongoose.Schema(
  {
    _id: { type: String, default: () => uid("dsc") },
    orgId: { type: String, required: true, index: true },
    branchId: { type: String, ref: "Branch", default: null, index: true },
    studentId: { type: String, ref: "User", required: true, index: true },
    groupId: { type: String, ref: "Group", required: true, index: true },
    /** percent | amount */
    type: { type: String, enum: ["percent", "amount"], required: true },
    value: { type: Number, required: true, min: 0 },
    reasonId: { type: String, ref: "DiscountReason", required: true },
    /** Inclusive YYYY-MM */
    fromMonth: { type: String, required: true },
    /** Inclusive YYYY-MM, null = open-ended */
    toMonth: { type: String, default: null },
    active: { type: Boolean, default: true },
  },
  { timestamps: true, _id: false },
)

discountSchema.index({ orgId: 1, studentId: 1, groupId: 1, active: 1 })
discountSchema.index({ orgId: 1, branchId: 1, active: 1 })

discountSchema.methods.toSafeJSON = function toSafeJSON() {
  return {
    id: this._id,
    branchId: this.branchId ?? null,
    studentId: this.studentId,
    groupId: this.groupId,
    type: this.type,
    value: this.value,
    reasonId: this.reasonId,
    fromMonth: this.fromMonth,
    toMonth: this.toMonth ?? null,
    active: this.active !== false,
  }
}

export const Discount = mongoose.model("Discount", discountSchema)
