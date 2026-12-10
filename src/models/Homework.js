import mongoose from "mongoose"
import { uid } from "../utils/ids.js"

const homeworkSchema = new mongoose.Schema(
  {
    _id: { type: String, default: () => uid("hw") },
    orgId: { type: String, required: true, index: true },
    branchId: { type: String, ref: "Branch", default: null, index: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, default: "", trim: true },
    /**
     * English skill type (optional for non-English groups).
     * Curriculum subject lives in curriculumSubjectId (LX-33).
     */
    subject: {
      type: String,
      enum: ["reading", "listening", "writing", "speaking", "grammar", "vocabulary"],
      required: false,
    },
    /** Subject from org catalog (= group subject). */
    curriculumSubjectId: { type: String, ref: "Subject" },
    groupId: { type: String, ref: "Group", required: true },
    dueAt: { type: Date, required: true },
    estimatedMinutes: { type: Number, default: 0, min: 0 },
    createdBy: { type: String, default: "System" },
    exerciseSlug: { type: String },
    timeLimitMinutes: { type: Number, min: 0 },
    /**
     * When true (grammar/vocabulary), student must reach requiredAccuracy
     * via retries before the submission is considered completed.
     */
    masteryMode: { type: Boolean, default: false },
    /** Fraction 0–1; default 0.9 (90%). Only used when masteryMode is true. */
    requiredAccuracy: { type: Number, min: 0, max: 1, default: 0.9 },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false },
)

export const Homework = mongoose.model("Homework", homeworkSchema)
