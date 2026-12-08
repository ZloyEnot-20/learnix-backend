import { Router } from "express"
import * as ctrl from "../controllers/admin.controller.js"
import { protect } from "../middleware/protect.js"
import { isStaff, isAdmin } from "../middleware/authorize.js"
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

router.get("/dashboard", isStaff, ctrl.dashboard)
router.get("/online", isStaff, ctrl.onlineUsers)
router.get("/teachers", isStaff, ctrl.teachers)
router.get("/homework-review", isStaff, ctrl.homeworkReviewQueue)

router.post("/notifications/broadcast", isAdmin, validate(adminBroadcastSchema), ctrl.broadcastNotification)
router.get("/notifications/history", isAdmin, ctrl.broadcastHistory)

router.get("/alerts", isStaff, canViewAlerts, ctrl.alerts)
router.patch("/alerts/read", isStaff, canViewAlerts, validate(adminAlertReadSchema), ctrl.readAlert)
router.post("/alerts/read-all", isStaff, canViewAlerts, validate(adminReadAllAlertsSchema), ctrl.readAllAlerts)

export default router
