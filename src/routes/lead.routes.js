import { Router } from "express"
import * as ctrl from "../controllers/lead.controller.js"
import { protect } from "../middleware/protect.js"
import { isStaff, requirePermission } from "../middleware/authorize.js"
import { validate } from "../middleware/validate.js"
import {
  cancelFollowUpSchema,
  commentLeadSchema,
  createFollowUpSchema,
  createLeadSchema,
  createStageSchema,
  idParamSchema,
  moveLeadSchema,
  renameStageSchema,
  updateLeadSchema,
} from "../validators/lead.schemas.js"

const router = Router()
router.use(...protect, isStaff)

router.get("/meta", requirePermission("leads", "view", { needScope: "own" }), ctrl.meta)
router.get("/assignees", requirePermission("leads", "view", { needScope: "own" }), ctrl.listAssignees)
router.get("/stages", requirePermission("leads", "view", { needScope: "own" }), ctrl.listStages)
router.post(
  "/stages",
  requirePermission("leads", "update"),
  validate(createStageSchema),
  ctrl.createStage,
)
router.patch(
  "/stages/:id",
  requirePermission("leads", "update"),
  validate(renameStageSchema),
  ctrl.renameStage,
)
router.delete(
  "/stages/:id",
  requirePermission("leads", "update"),
  validate(idParamSchema),
  ctrl.deleteStage,
)

router.get("/board", requirePermission("leads", "view", { needScope: "own" }), ctrl.listBoard)
router.get("/", requirePermission("leads", "view", { needScope: "own" }), ctrl.listLeads)
router.post("/", requirePermission("leads", "create"), validate(createLeadSchema), ctrl.createLead)
router.get("/:id", requirePermission("leads", "view", { needScope: "own" }), validate(idParamSchema), ctrl.getLead)
router.patch(
  "/:id",
  requirePermission("leads", "update"),
  validate(updateLeadSchema),
  ctrl.updateLead,
)
router.post(
  "/:id/move",
  requirePermission("leads", "update"),
  validate(moveLeadSchema),
  ctrl.moveLead,
)
router.post(
  "/:id/assign-to-me",
  requirePermission("leads", "update"),
  validate(idParamSchema),
  ctrl.assignLeadToMe,
)
router.post(
  "/:id/comments",
  requirePermission("leads", "update"),
  validate(commentLeadSchema),
  ctrl.addComment,
)
router.post(
  "/:id/follow-ups",
  requirePermission("leads", "update"),
  validate(createFollowUpSchema),
  ctrl.addFollowUp,
)
router.post(
  "/:id/follow-ups/:followUpId/cancel",
  requirePermission("leads", "update"),
  validate(cancelFollowUpSchema),
  ctrl.cancelFollowUp,
)
router.delete(
  "/:id",
  requirePermission("leads", "delete"),
  validate(idParamSchema),
  ctrl.deleteLead,
)

export default router
