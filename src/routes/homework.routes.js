import { Router } from "express"
import * as ctrl from "../controllers/homework.controller.js"
import { protect } from "../middleware/protect.js"
import { isStaff, requirePermission } from "../middleware/authorize.js"
import { validate } from "../middleware/validate.js"
import {
  createHomeworkSchema,
  gradeSubmissionSchema,
  recordAttemptSchema,
  reportViolationSchema,
  saveHomeworkProgressSchema,
  startHomeworkSchema,
  recordHomeworkEntrySchema,
  idParamSchema,
} from "../validators/schemas.js"

const router = Router()
router.use(...protect)

const canViewHw = requirePermission("homework", "view", { needScope: "own" })
const canCreateHw = requirePermission("homework", "create")
const canUpdateHw = requirePermission("homework", "update")
const canDeleteHw = requirePermission("homework", "delete")

// Student-facing
router.get("/check", isStaff, canViewHw, ctrl.homeworkCheck)
router.get("/mine", ctrl.myHomework)
router.get("/mine/summary", ctrl.myHomeworkSummary)
router.post("/entry", validate(recordHomeworkEntrySchema), ctrl.recordHomeworkEntry)
router.post("/start", validate(startHomeworkSchema), ctrl.startHomework)
router.post("/pause", validate(startHomeworkSchema), ctrl.pauseHomework)
router.post("/progress", validate(saveHomeworkProgressSchema), ctrl.saveHomeworkProgress)
router.post("/violation", validate(reportViolationSchema), ctrl.reportViolation)
router.post("/attempt", validate(recordAttemptSchema), ctrl.recordAttempt)

// Staff
router.get("/", isStaff, canViewHw, ctrl.listHomework)
router.post("/", isStaff, canCreateHw, validate(createHomeworkSchema), ctrl.createHomework)
router.get("/submissions", isStaff, canViewHw, ctrl.listSubmissions)
router.patch(
  "/submissions/:id",
  isStaff,
  canUpdateHw,
  validate(gradeSubmissionSchema),
  ctrl.gradeSubmission,
)
router.post(
  "/submissions/:id/transcribe",
  isStaff,
  canUpdateHw,
  validate(idParamSchema),
  ctrl.transcribeSubmission,
)
router.post(
  "/submissions/:id/retry",
  isStaff,
  canUpdateHw,
  validate(idParamSchema),
  ctrl.retrySubmission,
)
router.get("/:id/details", isStaff, canViewHw, validate(idParamSchema), ctrl.getHomeworkDetails)
router.get("/:id", validate(idParamSchema), ctrl.getHomework)
router.delete("/:id", isStaff, canDeleteHw, validate(idParamSchema), ctrl.deleteHomework)

export default router
