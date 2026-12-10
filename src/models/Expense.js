import mongoose from "mongoose"
import { uid } from "../utils/ids.js"

const expenseSchema = new mongoose.Schema(
  {
    _id: { type: String, default: () => uid("exp") },
    orgId: { type: String, required: true, index: true },
    branchId: { type: String, ref: "Branch", default: null, index: true },
    amount: { type: Number, required: true, min: 0 },
    /** expense = outflow, income = misc inflow (tuition stays on Payment) */
    kind: {
      type: String,
      enum: ["expense", "income"],
      default: "expense",
      index: true,
    },
    categoryId: { type: String, ref: "ExpenseCategory", required: true, index: true },
    date: { type: Date, required: true, index: true },
    method: {
      type: String,
      enum: ["cash", "card", "transfer"],
      required: true,
    },
    comment: { type: String, trim: true },
    createdBy: { type: String, ref: "User", required: true },
  },
  { timestamps: true, _id: false },
)

expenseSchema.index({ orgId: 1, date: -1 })
expenseSchema.index({ orgId: 1, branchId: 1, date: -1 })

expenseSchema.methods.toSafeJSON = function toSafeJSON(extra = {}) {
  return {
    id: this._id,
    branchId: this.branchId ?? null,
    amount: this.amount,
    kind: this.kind === "income" ? "income" : "expense",
    categoryId: this.categoryId,
    date: this.date,
    method: this.method,
    comment: this.comment ?? null,
    createdBy: this.createdBy,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
    ...extra,
  }
}

export const Expense = mongoose.model("Expense", expenseSchema)
