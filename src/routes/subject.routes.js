import { Router } from "express"
import { protect } from "../middleware/protect.js"
import { isStaff, requirePermission } from "../middleware/authorize.js"
import { validate } from "../middleware/validate.js"
import { z } from "zod"
import * as ctrl from "../controllers/subject.controller.js"

const router = Router()
router.use(...protect, isStaff)

const createBody = {
  body: z.object({
    nameUz: z.string().min(1).max(120),
    nameRu: z.string().min(1).max(120),
    nameEn: z.string().min(1).max(120),
    isEnglish: z.boolean().optional(),
    sortOrder: z.number().int().optional(),
  }),
}

const updateBody = {
  params: z.object({ id: z.string().min(1) }),
  body: z.object({
    nameUz: z.string().min(1).max(120).optional(),
    nameRu: z.string().min(1).max(120).optional(),
    nameEn: z.string().min(1).max(120).optional(),
    isEnglish: z.boolean().optional(),
    isHidden: z.boolean().optional(),
    sortOrder: z.number().int().optional(),
  }),
}

// Catalog read: any staff (leads/groups/homework UIs need subjects without settings.view).
router.get("/", ctrl.listSubjects)
router.post("/", requirePermission("settings", "create"), validate(createBody), ctrl.createSubject)
router.patch(
  "/:id",
  requirePermission("settings", "update"),
  validate(updateBody),
  ctrl.updateSubject,
)

export default router
