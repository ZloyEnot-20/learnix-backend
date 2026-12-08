import { Router } from "express"
import * as ctrl from "../controllers/group.controller.js"
import { protect } from "../middleware/protect.js"
import { isStaff, isAdmin } from "../middleware/authorize.js"
import { validate } from "../middleware/validate.js"
import {
  createGroupSchema,
  updateGroupSchema,
  groupMemberSchema,
  idParamSchema,
  groupWorkspaceQuerySchema,
} from "../validators/schemas.js"

const router = Router()
router.use(...protect, isStaff)

router.get("/", ctrl.listGroups)
router.post("/", validate(createGroupSchema), ctrl.createGroup)
router.get("/:id/workspace", validate(groupWorkspaceQuerySchema), ctrl.getGroupWorkspace)
router.get("/:id", validate(idParamSchema), ctrl.getGroup)
router.patch("/:id", validate(updateGroupSchema), ctrl.updateGroup)
router.delete("/:id", isAdmin, validate(idParamSchema), ctrl.deleteGroup)
router.post("/:id/members", validate(groupMemberSchema), ctrl.addMember)
router.delete("/:id/members", validate(groupMemberSchema), ctrl.removeMember)

export default router
