import { Router } from "express"
import { protect } from "../middleware/protect.js"
import { isStaff, requirePermission } from "../middleware/authorize.js"
import { validate } from "../middleware/validate.js"
import { z } from "zod"
import * as ctrl from "../controllers/role.controller.js"

const router = Router()
router.use(...protect, isStaff)

router.get("/", requirePermission("staff", "view"), ctrl.listRoles)
router.post(
  "/",
  requirePermission("staff", "create"),
  validate({
    body: z.object({
      name: z.string().min(1).max(120),
      copyFromKey: z.string().optional(),
      permissions: z.array(z.string()).optional(),
      teachesDefault: z.boolean().optional(),
    }),
  }),
  ctrl.createRole,
)
router.patch(
  "/:id",
  requirePermission("staff", "update"),
  validate({
    params: z.object({ id: z.string().min(1) }),
    body: z.object({
      name: z.string().min(1).max(120).optional(),
      permissions: z.array(z.string()).optional(),
      teachesDefault: z.boolean().optional(),
    }),
  }),
  ctrl.updateRole,
)

export default router
