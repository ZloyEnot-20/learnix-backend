import { Router } from "express"
import { protect } from "../middleware/protect.js"
import { isStaff, isAdmin } from "../middleware/authorize.js"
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

router.get("/meta", ctrl.subjectsMeta)
router.get("/", ctrl.listSubjects)
router.post("/", isAdmin, validate(createBody), ctrl.createSubject)
router.patch("/:id", isAdmin, validate(updateBody), ctrl.updateSubject)

export default router
