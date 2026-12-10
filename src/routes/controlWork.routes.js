import { Router } from "express"
import * as ctrl from "../controllers/controlWork.controller.js"
import { protect } from "../middleware/protect.js"
import { isStaff, requirePermission } from "../middleware/authorize.js"
import { validate } from "../middleware/validate.js"
import {
  completeControlWorkStepSchema,
  createControlWorkSchema,
  idParamSchema,
  reportControlWorkViolationSchema,
  startControlWorkSchema,
} from "../validators/schemas.js"

const router = Router()
router.use(...protect)

router.get("/mine", ctrl.myControlWorks)
router.get("/mine/summary", ctrl.myControlWorksSummary)
router.post("/start", validate(startControlWorkSchema), ctrl.startControlWork)
router.post("/pause", validate(startControlWorkSchema), ctrl.pauseControlWork)
router.post(
  "/violation",
  validate(reportControlWorkViolationSchema),
  ctrl.reportControlWorkViolation,
)
router.post(
  "/step",
  validate(completeControlWorkStepSchema),
  ctrl.completeControlWorkStep,
)

router.get(
  "/",
  isStaff,
  requirePermission("homework", "view", { needScope: "own" }),
  ctrl.listControlWorks,
)
router.post(
  "/",
  isStaff,
  requirePermission("homework", "create"),
  validate(createControlWorkSchema),
  ctrl.createControlWork,
)
router.get(
  "/submissions",
  isStaff,
  requirePermission("homework", "view", { needScope: "own" }),
  ctrl.listControlWorkSubmissions,
)
router.get("/:id", validate(idParamSchema), ctrl.getControlWork)
router.delete(
  "/:id",
  isStaff,
  requirePermission("homework", "delete"),
  validate(idParamSchema),
  ctrl.deleteControlWork,
)

export default router
