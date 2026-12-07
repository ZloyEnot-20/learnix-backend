import mongoose from "mongoose"
import { uid } from "../utils/ids.js"

const expenseCategorySchema = new mongoose.Schema(
  {
    _id: { type: String, default: () => uid("exc") },
    orgId: { type: String, required: true, index: true },
    name: { type: String, required: true, trim: true },
    key: { type: String, trim: true },
    isDefault: { type: Boolean, default: false },
    archived: { type: Boolean, default: false },
    sortOrder: { type: Number, default: 100 },
  },
  { timestamps: true, _id: false },
)

expenseCategorySchema.index({ orgId: 1, archived: 1, sortOrder: 1 })

expenseCategorySchema.methods.toSafeJSON = function toSafeJSON() {
  return {
    id: this._id,
    name: this.name,
    key: this.key ?? null,
    isDefault: this.isDefault === true,
    archived: this.archived === true,
    sortOrder: this.sortOrder ?? 100,
  }
}

export const ExpenseCategory = mongoose.model("ExpenseCategory", expenseCategorySchema)
