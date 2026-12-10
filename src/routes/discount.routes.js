import { Router } from "express"
import { protect } from "../middleware/protect.js"
import { isStaff, requirePermission } from "../middleware/authorize.js"
import { validate } from "../middleware/validate.js"
import { z } from "zod"
import * as ctrl from "../controllers/discount.controller.js"

const router = Router()
router.use(...protect, isStaff)

router.get(
  "/reasons",
  requirePermission("payments", "view", { needScope: "own" }),
  ctrl.listDiscountReasons,
)
router.post(
  "/reasons",
  requirePermission("payments", "create"),
  validate({
    body: z.object({ name: z.string().min(1).max(120) }),
  }),
  ctrl.createDiscountReason,
)

router.get(
  "/report",
  requirePermission("payments", "view", { needScope: "own" }),
  ctrl.discountReport,
)
router.get("/", requirePermission("payments", "view", { needScope: "own" }), ctrl.listDiscounts)
router.post(
  "/",
  requirePermission("payments", "create"),
  validate({
    body: z.object({
      studentId: z.string().min(1),
      groupId: z.string().min(1),
      type: z.enum(["percent", "amount"]),
      value: z.number().nonnegative(),
      reasonId: z.string().min(1),
      fromMonth: z.string().regex(/^\d{4}-\d{2}$/),
      toMonth: z.string().regex(/^\d{4}-\d{2}$/).nullable().optional(),
    }),
  }),
  ctrl.createDiscount,
)
router.patch(
  "/:id",
  requirePermission("payments", "update"),
  validate({
    params: z.object({ id: z.string().min(1) }),
    body: z.object({
      type: z.enum(["percent", "amount"]).optional(),
      value: z.number().nonnegative().optional(),
      reasonId: z.string().min(1).optional(),
      fromMonth: z.string().regex(/^\d{4}-\d{2}$/).optional(),
      toMonth: z.string().regex(/^\d{4}-\d{2}$/).nullable().optional(),
      active: z.boolean().optional(),
    }),
  }),
  ctrl.updateDiscount,
)

export default router
