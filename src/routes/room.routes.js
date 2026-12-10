import { Router } from "express"
import { protect } from "../middleware/protect.js"
import { isStaff, requirePermission } from "../middleware/authorize.js"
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

// Catalog read: any staff (group forms need rooms without settings.view).
router.get("/", ctrl.listRooms)
router.post("/", requirePermission("settings", "create"), validate(createBody), ctrl.createRoom)
router.patch("/:id", requirePermission("settings", "update"), validate(updateBody), ctrl.updateRoom)

export default router
