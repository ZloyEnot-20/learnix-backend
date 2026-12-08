import { Router } from "express"
import * as ctrl from "../controllers/payment.controller.js"
import { protect } from "../middleware/protect.js"
import { isStaff, requirePermission } from "../middleware/authorize.js"
import { validate } from "../middleware/validate.js"
import {
  createPaymentSchema,
  updatePaymentSchema,
  recordPaymentSchema,
  idParamSchema,
  groupSummariesQuerySchema,
} from "../validators/schemas.js"
import * as invoiceCtrl from "../controllers/invoice.controller.js"
import { isAdmin } from "../middleware/authorize.js"

const router = Router()
router.use(...protect, isStaff)

router.get("/", requirePermission("payments", "view", { needScope: "own" }), ctrl.listPayments)
router.post("/", requirePermission("payments", "create"), validate(createPaymentSchema), ctrl.createPayment)
router.post("/generate-month", isAdmin, invoiceCtrl.generateInvoices)
router.post("/refresh-overdue", isAdmin, invoiceCtrl.refreshOverdue)
router.get(
  "/group-summaries",
  validate(groupSummariesQuerySchema),
  ctrl.groupFinanceSummaries,
)
router.get("/group/:id/summary", validate(idParamSchema), ctrl.groupFinanceSummary)
router.patch("/:id", validate(updatePaymentSchema), ctrl.updatePayment)
router.delete("/:id", validate(idParamSchema), ctrl.deletePayment)
router.post("/:id/paid", validate(recordPaymentSchema), ctrl.markPaid)
router.post("/:id/unpaid", validate(idParamSchema), ctrl.markUnpaid)

export default router
