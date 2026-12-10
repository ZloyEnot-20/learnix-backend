import mongoose from "mongoose"

/**
 * Per-org monotonic sequence for lead numbers (#1, #2, …).
 * `_id` is the orgId.
 */
const leadCounterSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    seq: { type: Number, default: 0, min: 0 },
  },
  { versionKey: false },
)

export const LeadCounter = mongoose.model("LeadCounter", leadCounterSchema)
