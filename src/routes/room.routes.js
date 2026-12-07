import { Router } from "express"
import { protect } from "../middleware/protect.js"
import { isStaff, isAdmin } from "../middleware/authorize.js"
import { validate } from "../middleware/validate.js"
import { z } from "zod"
import * as ctrl from "../controllers/room.controller.js"

const router = Router()
router.use(...protect, isStaff)

const createBody = {
  body: z.object({
    name: z.string().min(1).max(120),
    capacity: z.number().int().positive().nullable().optional(),
  }),
}

const updateBody = {
  params: z.object({ id: z.string().min(1) }),
  body: z.object({
    name: z.string().min(1).max(120).optional(),
    capacity: z.number().int().positive().nullable().optional(),
    archived: z.boolean().optional(),
  }),
}

router.get("/", ctrl.listRooms)
router.post("/", isAdmin, validate(createBody), ctrl.createRoom)
router.patch("/:id", isAdmin, validate(updateBody), ctrl.updateRoom)

export default router
