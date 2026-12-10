import { Router } from "express"
import * as ctrl from "../controllers/admin.controller.js"
import { protect } from "../middleware/protect.js"
import { isStaff, requirePermission } from "../middleware/authorize.js"
import { validate } from "../middleware/validate.js"
import {
  adminBroadcastSchema,
  adminReadAllAlertsSchema,
  adminAlertReadSchema,
} from "../validators/schemas.js"
import { ApiError } from "../utils/ApiError.js"
import { canAccessAdminAlerts } from "../services/admin.service.js"

const router = Router()
router.use(...protect)

function canViewAlerts(req, _res, next) {
  if (!req.user) return next(ApiError.unauthorized())
  if (!canAccessAdminAlerts(req.user)) {
    return next(ApiError.forbidden("You don't have access to this resource"))
  }
  next()
}

router.get("/dashboard", isStaff, requirePermission("students", "view", { needScope: "own" }), ctrl.dashboard)
router.get("/online", isStaff, requirePermission("staff", "view"), ctrl.onlineUsers)
router.get("/teachers", isStaff, requirePermission("staff", "view", { needScope: "own" }), ctrl.teachers)
router.get(
  "/homework-review",
  isStaff,
  requirePermission("homework", "view", { needScope: "own" }),
  ctrl.homeworkReviewQueue,
)

router.post(
  "/notifications/broadcast",
  requirePermission("students", "update"),
  validate(adminBroadcastSchema),
  ctrl.broadcastNotification,
)
router.get(
  "/notifications/history",
  requirePermission("students", "view"),
  ctrl.broadcastHistory,
)

router.get("/alerts", isStaff, canViewAlerts, ctrl.alerts)
router.patch("/alerts/read", isStaff, canViewAlerts, validate(adminAlertReadSchema), ctrl.readAlert)
router.post("/alerts/read-all", isStaff, canViewAlerts, validate(adminReadAllAlertsSchema), ctrl.readAllAlerts)

export default router
