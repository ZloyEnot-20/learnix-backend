import { Router } from "express"
import { protect } from "../middleware/protect.js"
import { isStaff, isAdmin } from "../middleware/authorize.js"
import { validate } from "../middleware/validate.js"
import { z } from "zod"
import * as ctrl from "../controllers/role.controller.js"

const router = Router()
router.use(...protect, isStaff)

router.get("/", ctrl.listRoles)
router.post(
  "/",
  isAdmin,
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
  isAdmin,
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
