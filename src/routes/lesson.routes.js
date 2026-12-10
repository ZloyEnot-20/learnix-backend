import { Router } from "express"
import * as ctrl from "../controllers/lesson.controller.js"
import { protect } from "../middleware/protect.js"
import { isStaff, requirePermission } from "../middleware/authorize.js"
import { validate } from "../middleware/validate.js"
import {
  createLessonSchema,
  updateLessonSchema,
  idParamSchema,
  listLessonsSchema,
  deleteLessonSchema,
} from "../validators/schemas.js"

const router = Router()
router.use(...protect, isStaff)

router.get(
  "/",
  requirePermission("attendance", "view", { needScope: "own" }),
  validate(listLessonsSchema),
  ctrl.listLessons,
)
router.post(
  "/",
  requirePermission("attendance", "create"),
  validate(createLessonSchema),
  ctrl.createLesson,
)
router.get(
  "/:id",
  requirePermission("attendance", "view", { needScope: "own" }),
  validate(idParamSchema),
  ctrl.getLesson,
)
router.patch(
  "/:id",
  requirePermission("attendance", "update"),
  validate(updateLessonSchema),
  ctrl.updateLesson,
)
router.delete(
  "/:id",
  requirePermission("attendance", "delete"),
  validate(deleteLessonSchema),
  ctrl.deleteLesson,
)

export default router
