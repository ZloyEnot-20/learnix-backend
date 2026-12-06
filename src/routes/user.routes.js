import { Router } from "express"
import { z } from "zod"
import * as ctrl from "../controllers/user.controller.js"
import * as roleCtrl from "../controllers/role.controller.js"
import { protect } from "../middleware/protect.js"
import { isAdmin } from "../middleware/authorize.js"
import { validate } from "../middleware/validate.js"
import { createUserSchema, updateUserSchema, updateUserPermissionsSchema, idParamSchema } from "../validators/schemas.js"

const router = Router()
router.use(...protect, isAdmin)

router.get("/", ctrl.listUsers)
router.get("/permissions/catalog", ctrl.listPermissionCatalog)
router.post("/", validate(createUserSchema), ctrl.createUser)
router.get("/:id", validate(idParamSchema), ctrl.getUser)
router.patch("/:id", validate(updateUserSchema), ctrl.updateUser)
router.patch("/:id/permissions", validate(updateUserPermissionsSchema), ctrl.updateUserPermissions)
router.patch(
  "/:id/role",
  validate({
    params: z.object({ id: z.string().min(1) }),
    body: z.object({
      roleId: z.string().min(1),
      teaches: z.boolean().optional(),
    }),
  }),
  roleCtrl.assignUserRole,
)
router.post("/:id/reset-password", validate(idParamSchema), ctrl.resetUserPassword)
router.delete("/:id", validate(idParamSchema), ctrl.deleteUser)

export default router
