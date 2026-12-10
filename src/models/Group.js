import mongoose from "mongoose"
import { uid } from "../utils/ids.js"

/**
 * Group metadata. Membership is stored on User.groupId — not duplicated here.
 * API responses include a computed `studentIds` array for convenience.
 */
const groupSchema = new mongoose.Schema(
  {
    _id: { type: String, default: () => uid("grp") },
    orgId: { type: String, required: true, index: true },
    /** Branch / filial within the organization (nullable until backfill). */
    branchId: { type: String, ref: "Branch", default: null, index: true },
    name: { type: String, required: true, trim: true },
    description: { type: String, trim: true },
    teacherId: { type: String, ref: "User" },
    /** Curriculum subject from org catalog (LX-7). */
    subjectId: { type: String, ref: "Subject" },
    monthlyFee: { type: Number, min: 0 },
    /** JS weekday indices: 0 = Sun … 6 = Sat */
    lessonWeekdays: { type: [Number], default: undefined },
    /** HH:mm (24h), local org timezone assumed client-side */
    lessonStartTime: { type: String, trim: true },
    lessonEndTime: { type: String, trim: true },
    /** Optional classroom (LX-37). */
    roomId: { type: String, ref: "Room", default: null },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false },
)

groupSchema.index({ orgId: 1, branchId: 1 })

export const Group = mongoose.model("Group", groupSchema)
