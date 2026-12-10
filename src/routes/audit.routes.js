import { Router } from "express"
import * as ctrl from "../controllers/audit.controller.js"
import { protect } from "../middleware/protect.js"
import { isStaff, requirePermission } from "../middleware/authorize.js"

const router = Router()
router.use(...protect, isStaff)

router.get("/", requirePermission("staff", "view"), ctrl.listAuditLogs)
router.get("/meta", requirePermission("staff", "view"), ctrl.getAuditCategories)

export default router
