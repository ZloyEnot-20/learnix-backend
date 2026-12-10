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

const router = Router()
router.use(...protect, isStaff)

router.get("/", requirePermission("payments", "view", { needScope: "own" }), ctrl.listPayments)
router.post("/", requirePermission("payments", "create"), validate(createPaymentSchema), ctrl.createPayment)
router.post(
  "/generate-month",
  requirePermission("payments", "create"),
  invoiceCtrl.generateInvoices,
)
router.post(
  "/refresh-overdue",
  requirePermission("payments", "update"),
  invoiceCtrl.refreshOverdue,
)
router.get(
  "/group-summaries",
  requirePermission("payments", "view", { needScope: "own" }),
  validate(groupSummariesQuerySchema),
  ctrl.groupFinanceSummaries,
)
router.get(
  "/group/:id/summary",
  requirePermission("payments", "view", { needScope: "own" }),
  validate(idParamSchema),
  ctrl.groupFinanceSummary,
)
router.patch(
  "/:id",
  requirePermission("payments", "update"),
  validate(updatePaymentSchema),
  ctrl.updatePayment,
)
router.delete(
  "/:id",
  requirePermission("payments", "delete"),
  validate(idParamSchema),
  ctrl.deletePayment,
)
router.post(
  "/:id/paid",
  requirePermission("payments", "update"),
  validate(recordPaymentSchema),
  ctrl.markPaid,
)
router.post(
  "/:id/unpaid",
  requirePermission("payments", "update"),
  validate(idParamSchema),
  ctrl.markUnpaid,
)

export default router
