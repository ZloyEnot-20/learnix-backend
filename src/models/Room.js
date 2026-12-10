import mongoose from "mongoose"
import { uid } from "../utils/ids.js"

const roomSchema = new mongoose.Schema(
  {
    _id: { type: String, default: () => uid("room") },
    orgId: { type: String, required: true, index: true },
    branchId: { type: String, ref: "Branch", default: null, index: true },
    name: { type: String, required: true, trim: true },
    capacity: { type: Number, min: 1, default: null },
    archived: { type: Boolean, default: false, index: true },
  },
  { timestamps: true, _id: false },
)

roomSchema.index({ orgId: 1, archived: 1, name: 1 })
roomSchema.index({ orgId: 1, branchId: 1, archived: 1 })

roomSchema.methods.toSafeJSON = function toSafeJSON() {
  return {
    id: this._id,
    branchId: this.branchId ?? null,
    name: this.name,
    capacity: typeof this.capacity === "number" ? this.capacity : null,
    archived: this.archived === true,
  }
}

export const Room = mongoose.model("Room", roomSchema)
