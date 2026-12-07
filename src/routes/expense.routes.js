import { Router } from "express"
import { protect } from "../middleware/protect.js"
import { isStaff, isAdmin, requirePermission } from "../middleware/authorize.js"
import { validate } from "../middleware/validate.js"
import { z } from "zod"
import * as ctrl from "../controllers/expense.controller.js"

const router = Router()
router.use(...protect, isStaff)

router.get(
  "/categories",
  requirePermission("expenses", "view", { needScope: "own" }),
  ctrl.listExpenseCategories,
)
router.post(
  "/categories",
  isAdmin,
  validate({ body: z.object({ name: z.string().min(1).max(120) }) }),
  ctrl.createExpenseCategory,
)

router.get(
  "/cash",
  requirePermission("payments", "view", { needScope: "own" }),
  ctrl.cashSummary,
)

router.get(
  "/",
  requirePermission("expenses", "view", { needScope: "own" }),
  ctrl.listOrgExpenses,
)
router.post(
  "/",
  requirePermission("expenses", "create", { needScope: "own" }),
  validate({
    body: z.object({
      amount: z.number().nonnegative(),
      categoryId: z.string().min(1),
      date: z.string().optional(),
      method: z.enum(["cash", "card", "transfer"]),
      comment: z.string().max(1000).optional(),
    }),
  }),
  ctrl.createExpense,
)

export default router
