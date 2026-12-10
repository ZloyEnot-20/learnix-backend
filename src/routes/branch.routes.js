import { Router } from "express"
import { protect } from "../middleware/protect.js"
import { isStaff, isAdmin } from "../middleware/authorize.js"
import { validate } from "../middleware/validate.js"
import { z } from "zod"
import * as ctrl from "../controllers/branch.controller.js"

const router = Router()
router.use(...protect, isStaff)

const createBody = {
  body: z.object({
    name: z.string().min(1).max(120),
    address: z.string().max(300).optional().nullable(),
    phone: z.string().max(40).optional().nullable(),
  }),
}

const updateBody = {
  params: z.object({ id: z.string().min(1) }),
  body: z.object({
    name: z.string().min(1).max(120).optional(),
    address: z.string().max(300).optional().nullable(),
    phone: z.string().max(40).optional().nullable(),
  }),
}

router.get("/", ctrl.list)
router.get("/stats", ctrl.stats)
router.post("/", isAdmin, validate(createBody), ctrl.create)
router.patch("/:id", isAdmin, validate(updateBody), ctrl.update)

export default router
