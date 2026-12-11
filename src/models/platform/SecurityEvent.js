import { Schema } from "mongoose"
import { getPlatformConnection } from "../../config/platformDb.js"

const securityEventSchema = new Schema(
  {
    _id: { type: String, required: true },
    type: { type: String, enum: ["rate_limit"], default: "rate_limit", index: true },
    limiter: {
      type: String,
      enum: ["api", "auth", "entry_test"],
      required: true,
      index: true,
    },
    method: { type: String, required: true },
    path: { type: String, required: true, index: true },
    statusCode: { type: Number, default: 429 },
    ip: { type: String, index: true },
    userAgent: { type: String },
    orgId: { type: String, index: true, default: null },
    orgName: { type: String, default: null },
    userId: { type: String, index: true, default: null },
    userName: { type: String, default: null },
    userType: { type: String, default: null },
    limit: { type: Number },
    windowMs: { type: Number },
    hitCount: { type: Number, default: 1 },
  },
  { timestamps: { createdAt: true, updatedAt: true }, _id: false },
)

securityEventSchema.index({ createdAt: -1 })
securityEventSchema.index({ orgId: 1, createdAt: -1 })
securityEventSchema.index({ ip: 1, createdAt: -1 })

export function getSecurityEventModel() {
  const conn = getPlatformConnection()
  return conn.models.SecurityEvent ?? conn.model("SecurityEvent", securityEventSchema)
}
