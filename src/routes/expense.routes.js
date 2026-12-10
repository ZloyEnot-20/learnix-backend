import { Router } from "express"
import { protect } from "../middleware/protect.js"
import { isStaff, requirePermission } from "../middleware/authorize.js"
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
  requirePermission("expenses", "create"),
  validate({ body: z.object({ name: z.string().min(1).max(120) }) }),
  ctrl.createExpenseCategory,
)
router.patch(
  "/categories/:id",
  requirePermission("expenses", "update"),
  validate({ body: z.object({ name: z.string().min(1).max(120) }) }),
  ctrl.updateExpenseCategory,
)
router.delete(
  "/categories/:id",
  requirePermission("expenses", "delete"),
  ctrl.deleteExpenseCategory,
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
      kind: z.enum(["expense", "income"]).optional(),
    }),
  }),
  ctrl.createExpense,
)

router.patch(
  "/:id",
  requirePermission("expenses", "update", { needScope: "own" }),
  validate({
    body: z.object({
      amount: z.number().nonnegative().optional(),
      categoryId: z.string().min(1).optional(),
      date: z.string().optional(),
      method: z.enum(["cash", "card", "transfer"]).optional(),
      comment: z.string().max(1000).optional().nullable(),
      kind: z.enum(["expense", "income"]).optional(),
    }),
  }),
  ctrl.updateExpense,
)

router.delete(
  "/:id",
  requirePermission("expenses", "delete", { needScope: "own" }),
  ctrl.deleteExpense,
)

export default router
