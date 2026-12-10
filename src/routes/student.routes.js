import { Router } from "express"
import * as ctrl from "../controllers/student.controller.js"
import { protect } from "../middleware/protect.js"
import { isStaff, requirePermission } from "../middleware/authorize.js"
import { validate } from "../middleware/validate.js"
import {
  createStudentSchema,
  updateStudentSchema,
  loginSuggestionsSchema,
  sendStudentNotificationSchema,
  pushTokenRegisterSchema,
  pushTokenUnregisterSchema,
  idParamSchema,
} from "../validators/schemas.js"

const router = Router()
router.use(...protect)

const canViewStudents = requirePermission("students", "view", { needScope: "own" })
const canCreateStudents = requirePermission("students", "create")
const canUpdateStudents = requirePermission("students", "update")
const canDeleteStudents = requirePermission("students", "delete")

// Listing/creating students is staff-only + RBAC.
router.get("/login-suggestions", isStaff, canViewStudents, validate(loginSuggestionsSchema), ctrl.loginSuggestions)
router.get("/ielts-summaries", isStaff, canViewStudents, ctrl.getIeltsSummaries)
router.get("/language-profile-summaries", isStaff, canViewStudents, ctrl.getLanguageProfileSummaries)
router.get("/language-profile/level-catalogue", isStaff, canViewStudents, ctrl.getLanguageProfileLevelCatalogue)
router.get("/language-profile/topic-catalogue", ctrl.getIeltsTopicCatalogue)
router.get("/language-profile/score-distribution", isStaff, canViewStudents, ctrl.getLanguageProfileScoreDistribution)
router.get("/", isStaff, canViewStudents, ctrl.listStudents)
router.post("/", isStaff, canCreateStudents, validate(createStudentSchema), ctrl.createStudent)

// A student can read their own record + progress (ownership checked in ctrl).
router.get("/:id", validate(idParamSchema), ctrl.getStudent)
router.get("/:id/progress", validate(idParamSchema), ctrl.getStudentProgress)
router.get("/:id/ielts-profile", validate(idParamSchema), ctrl.getIeltsProfile)
router.get("/:id/language-profile/debug", validate(idParamSchema), ctrl.getLanguageProfileDebug)
router.get("/:id/language-profile/history", validate(idParamSchema), ctrl.getLanguageProfileHistory)
router.get("/:id/topic-masteries", validate(idParamSchema), ctrl.getStudentTopicMasteries)
router.get("/:id/ielts-estimation", validate(idParamSchema), ctrl.getIeltsEstimation)
router.get("/:id/recommended-homework", validate(idParamSchema), ctrl.getRecommendedHomework)
router.get("/:id/language-profile", validate(idParamSchema), ctrl.getLanguageProfile)
router.post(
  "/:id/language-profile/recompute",
  isStaff,
  canUpdateStudents,
  validate(idParamSchema),
  ctrl.recomputeLanguageProfile,
)
router.get("/:id/level", validate(idParamSchema), ctrl.getStudentLevel)
router.get("/:id/context", validate(idParamSchema), ctrl.getStudentContext)

router.patch("/:id", isStaff, canUpdateStudents, validate(updateStudentSchema), ctrl.updateStudent)
router.post(
  "/:id/notify",
  isStaff,
  canUpdateStudents,
  validate(sendStudentNotificationSchema),
  ctrl.sendStudentNotification,
)
router.post("/:id/claim", isStaff, canUpdateStudents, validate(idParamSchema), ctrl.regenerateClaim)
router.post("/:id/block", isStaff, canUpdateStudents, validate(idParamSchema), ctrl.blockStudent)
router.post("/:id/unblock", isStaff, canUpdateStudents, validate(idParamSchema), ctrl.unblockStudent)
router.post(
  "/:id/reset-password",
  isStaff,
  canUpdateStudents,
  validate(idParamSchema),
  ctrl.resetStudentPassword,
)
router.post("/:id/delete-account", validate(idParamSchema), ctrl.deleteMyAccount)
router.post("/:id/push-token", validate(pushTokenRegisterSchema), ctrl.registerPushToken)
router.delete("/:id/push-token", validate(pushTokenUnregisterSchema), ctrl.unregisterPushToken)
router.delete("/:id", isStaff, canDeleteStudents, validate(idParamSchema), ctrl.deleteStudent)

export default router
