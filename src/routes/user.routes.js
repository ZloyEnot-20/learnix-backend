import { Router } from "express"
import { z } from "zod"
import * as ctrl from "../controllers/user.controller.js"
import * as roleCtrl from "../controllers/role.controller.js"
import { protect } from "../middleware/protect.js"
import { isStaff, requirePermission } from "../middleware/authorize.js"
import { validate } from "../middleware/validate.js"
import {
  createUserSchema,
  updateUserSchema,
  updateUserPermissionsSchema,
  idParamSchema,
} from "../validators/schemas.js"

const router = Router()
router.use(...protect, isStaff)

router.get("/", requirePermission("staff", "view"), ctrl.listUsers)
router.get(
  "/permissions/catalog",
  requirePermission("staff", "view"),
  ctrl.listPermissionCatalog,
)
router.post("/", requirePermission("staff", "create"), validate(createUserSchema), ctrl.createUser)
router.get("/:id", requirePermission("staff", "view"), validate(idParamSchema), ctrl.getUser)
router.patch(
  "/:id",
  requirePermission("staff", "update"),
  validate(updateUserSchema),
  ctrl.updateUser,
)
router.patch(
  "/:id/permissions",
  requirePermission("staff", "update"),
  validate(updateUserPermissionsSchema),
  ctrl.updateUserPermissions,
)
router.patch(
  "/:id/role",
  requirePermission("staff", "update"),
  validate({
    params: z.object({ id: z.string().min(1) }),
    body: z.object({
      roleId: z.string().min(1),
      teaches: z.boolean().optional(),
    }),
  }),
  roleCtrl.assignUserRole,
)
router.post(
  "/:id/reset-password",
  requirePermission("staff", "update"),
  validate(idParamSchema),
  ctrl.resetUserPassword,
)
router.delete(
  "/:id",
  requirePermission("staff", "delete"),
  validate(idParamSchema),
  ctrl.deleteUser,
)

export default router
