import { Router } from "express"
import * as ctrl from "../controllers/botInvite.controller.js"
import { protect } from "../middleware/protect.js"
import { isStaff, requirePermission } from "../middleware/authorize.js"
import { validate } from "../middleware/validate.js"
import {
  createInviteSchema,
  idParamSchema,
  parentMessageSchema,
} from "../validators/schemas.js"

const router = Router()
router.use(...protect)

const canViewSettings = requirePermission("settings", "view", { needScope: "own" })
const canUpdateSettings = requirePermission("settings", "update")
const canCreateSettings = requirePermission("settings", "create")
const canDeleteSettings = requirePermission("settings", "delete")

// Bot-management routes — settings module (LX-41).
router.get("/invites", isStaff, canViewSettings, ctrl.listInvites)
router.post("/invites", isStaff, canCreateSettings, validate(createInviteSchema), ctrl.createInvite)
router.delete("/invites/:id", isStaff, canDeleteSettings, validate(idParamSchema), ctrl.revokeInvite)

router.get("/subscribers", isStaff, canViewSettings, ctrl.listSubscribers)
router.delete(
  "/subscribers/:id",
  isStaff,
  canDeleteSettings,
  validate(idParamSchema),
  ctrl.removeSubscriber,
)

router.get("/claims", isStaff, canViewSettings, ctrl.listClaims)

router.get("/parent-messages", isStaff, canViewSettings, ctrl.listParentMessages)
router.post(
  "/parent-messages",
  isStaff,
  canUpdateSettings,
  validate(parentMessageSchema),
  ctrl.sendParentMessage,
)

export default router
