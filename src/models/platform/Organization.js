import { Schema } from "mongoose"
import { getPlatformConnection } from "../../config/platformDb.js"

const organizationSchema = new Schema(
  {
    _id: { type: String, required: true },
    name: { type: String, required: true },
    subdomain: { type: String, required: true },
    status: { type: String, default: "active" },
    plan: { type: String, default: "free" },
    limits: {
      maxStudents: { type: Number, default: 50 },
      maxTeachers: { type: Number, default: 5 },
    },
    trialEndsAt: { type: Date },
    settings: {
      /** When true, students may take screenshots during homework on mobile. */
      allowScreenshots: { type: Boolean, default: false },
      /** When true, entry test UI shows demo autocomplete buttons for staff testing. */
      entryTestAutocomplete: { type: Boolean, default: false },
      /** When true, repeated app exits fail the homework session (strict anti-cheat). */
      failHomeworkOnAppExit: { type: Boolean, default: true },
      /** Day of month when invoices are due (1–28). */
      billingDueDay: { type: Number, default: 5, min: 1, max: 28 },
      /** When true, mid-month join/leave prorates invoice by scheduled lessons. */
      prorateInvoices: { type: Boolean, default: false },
      /** Target % of conducted lessons (teacher KPI). Default 90. */
      conductedLessonsTarget: { type: Number, default: 90, min: 1, max: 100 },
      /** Critical % threshold for conducted lessons. Default 80. */
      conductedLessonsCritical: { type: Number, default: 80, min: 0, max: 99 },
    },
  },
  { timestamps: true, _id: false },
)

export function getOrganizationModel() {
  const conn = getPlatformConnection()
  return conn.models.Organization ?? conn.model("Organization", organizationSchema)
}
