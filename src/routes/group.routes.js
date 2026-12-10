import { Router } from "express"
import * as ctrl from "../controllers/group.controller.js"
import { protect } from "../middleware/protect.js"
import { isStaff, requirePermission } from "../middleware/authorize.js"
import { validate } from "../middleware/validate.js"
import {
  createGroupSchema,
  updateGroupSchema,
  groupMemberSchema,
  idParamSchema,
  groupWorkspaceQuerySchema,
  groupSummariesQuerySchema,
} from "../validators/schemas.js"

const router = Router()
router.use(...protect, isStaff)

router.get("/", requirePermission("groups", "view", { needScope: "own" }), ctrl.listGroups)
router.post("/", requirePermission("groups", "create"), validate(createGroupSchema), ctrl.createGroup)
router.get(
  "/attendance-summaries",
  requirePermission("groups", "view", { needScope: "own" }),
  validate(groupSummariesQuerySchema),
  ctrl.groupAttendanceSummaries,
)
router.get(
  "/:id/workspace",
  requirePermission("groups", "view", { needScope: "own" }),
  validate(groupWorkspaceQuerySchema),
  ctrl.getGroupWorkspace,
)
router.get(
  "/:id",
  requirePermission("groups", "view", { needScope: "own" }),
  validate(idParamSchema),
  ctrl.getGroup,
)
router.patch(
  "/:id",
  requirePermission("groups", "update"),
  validate(updateGroupSchema),
  ctrl.updateGroup,
)
router.delete(
  "/:id",
  requirePermission("groups", "delete"),
  validate(idParamSchema),
  ctrl.deleteGroup,
)
router.post(
  "/:id/members",
  requirePermission("groups", "update"),
  validate(groupMemberSchema),
  ctrl.addMember,
)
router.delete(
  "/:id/members",
  requirePermission("groups", "update"),
  validate(groupMemberSchema),
  ctrl.removeMember,
)

export default router
