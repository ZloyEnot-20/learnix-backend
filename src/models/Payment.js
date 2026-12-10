import mongoose from "mongoose"
import { uid } from "../utils/ids.js"

const paymentSchema = new mongoose.Schema(
  {
    _id: { type: String, default: () => uid("pay") },
    orgId: { type: String, required: true, index: true },
    branchId: { type: String, ref: "Branch", default: null, index: true },
    studentId: { type: String, ref: "User", required: true, index: true },
    groupId: { type: String, ref: "Group", required: true },
    amount: { type: Number, required: true, min: 0 },
    paidAmount: { type: Number, min: 0, default: 0 },
    /** YYYY-MM billing period */
    periodMonth: { type: String, index: true },
    periodLabel: { type: String, required: true },
    dueDate: { type: Date, required: true },
    paidDate: { type: Date },
    /** Last payment method used when collecting money */
    method: {
      type: String,
      enum: ["cash", "card", "transfer"],
      default: undefined,
    },
    discountAmount: { type: Number, min: 0, default: 0 },
    status: {
      type: String,
      enum: ["pending", "partial", "paid", "overdue"],
      default: "pending",
    },
    notes: { type: String },
    /** Staff user who recorded the last payment / created the paid record */
    createdBy: { type: String, ref: "User", default: null, index: true },
  },
  { _id: false },
)

export const Payment = mongoose.model("Payment", paymentSchema)
