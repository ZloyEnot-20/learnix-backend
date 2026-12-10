import { Branch, DEFAULT_BRANCH_NAME } from "../models/Branch.js"
import { Group } from "../models/Group.js"
import { User } from "../models/User.js"
import { Room } from "../models/Room.js"
import { Lead } from "../models/Lead.js"
import { Payment } from "../models/Payment.js"
import { Expense } from "../models/Expense.js"
import { Discount } from "../models/Discount.js"
import { Homework } from "../models/Homework.js"
import { LessonSession } from "../models/LessonSession.js"
import { LiveLesson } from "../models/LiveLesson.js"
import { EntryTest } from "../models/EntryTest.js"
import { ControlWork } from "../models/ControlWork.js"
import { Submission } from "../models/Submission.js"
import { StudentActivity } from "../models/StudentActivity.js"
import { ApiError } from "../utils/ApiError.js"
import { effectivePaidAmount } from "./paymentStatus.service.js"
import { currentPeriodMonth, paymentPeriodMonth } from "./invoice.service.js"
import { orgLocalToUtcMs } from "../lib/org-time.js"

/** Collections that carry nullable branchId and must be backfilled to the default branch. */
const BRANCH_SCOPED_MODELS = [
  Group,
  User,
  Room,
  Lead,
  Payment,
  Expense,
  Discount,
  Homework,
  LessonSession,
  LiveLesson,
  EntryTest,
  ControlWork,
  Submission,
  StudentActivity,
]

async function backfillOrgDocs(orgId, branchId) {
  const filter = {
    orgId,
    $or: [{ branchId: null }, { branchId: { $exists: false } }, { branchId: "" }],
  }
  await Promise.all(
    BRANCH_SCOPED_MODELS.map((Model) => Model.updateMany(filter, { $set: { branchId } })),
  )
}

/**
 * Ensure the org has a default «Админ» branch and backfill legacy docs once.
 * Safe to call on every list; creation is idempotent.
 */
export async function ensureDefaultBranch(orgId) {
  if (!orgId) throw ApiError.badRequest("Organization required")

  let branch = await Branch.findOne({ orgId, isDefault: true })
  if (!branch) {
    branch = await Branch.findOne({ orgId, name: DEFAULT_BRANCH_NAME })
  }
  if (!branch) {
    const any = await Branch.findOne({ orgId }).sort({ createdAt: 1 })
    if (any) {
      any.isDefault = true
      if (!any.name?.trim()) any.name = DEFAULT_BRANCH_NAME
      await any.save()
      branch = any
    } else {
      branch = await Branch.create({
        orgId,
        name: DEFAULT_BRANCH_NAME,
        address: "",
        phone: "",
        isDefault: true,
      })
    }
  } else if (!branch.isDefault) {
    branch.isDefault = true
    await branch.save()
  }

  if (!branch.backfilledAt) {
    await backfillOrgDocs(orgId, branch._id)
    branch.backfilledAt = new Date()
    await branch.save()
  }
  return branch
}

export async function listBranches(orgId) {
  await ensureDefaultBranch(orgId)
  return Branch.find({ orgId }).sort({ isDefault: -1, name: 1 })
}

export async function findOrgBranch(orgId, branchId) {
  if (!orgId || !branchId) return null
  return Branch.findOne({ _id: branchId, orgId })
}

export async function createBranch(orgId, { name, address, phone }) {
  await ensureDefaultBranch(orgId)
  const trimmed = String(name ?? "").trim()
  if (!trimmed) throw ApiError.badRequest("Name is required")
  if (trimmed.length > 120) throw ApiError.badRequest("Name is too long")

  const exists = await Branch.exists({ orgId, name: trimmed })
  if (exists) throw ApiError.conflict("A branch with this name already exists")

  return Branch.create({
    orgId,
    name: trimmed,
    address: String(address ?? "").trim(),
    phone: String(phone ?? "").trim(),
    isDefault: false,
  })
}

export async function renameBranch(orgId, branchId, name) {
  const branch = await Branch.findOne({ _id: branchId, orgId })
  if (!branch) throw ApiError.notFound("Branch not found")

  const trimmed = String(name ?? "").trim()
  if (!trimmed) throw ApiError.badRequest("Name is required")
  if (trimmed.length > 120) throw ApiError.badRequest("Name is too long")

  const clash = await Branch.exists({
    orgId,
    name: trimmed,
    _id: { $ne: branchId },
  })
  if (clash) throw ApiError.conflict("A branch with this name already exists")

  branch.name = trimmed
  await branch.save()
  return branch
}

export async function updateBranch(orgId, branchId, patch) {
  const branch = await Branch.findOne({ _id: branchId, orgId })
  if (!branch) throw ApiError.notFound("Branch not found")

  if (patch.name !== undefined) {
    const trimmed = String(patch.name ?? "").trim()
    if (!trimmed) throw ApiError.badRequest("Name is required")
    if (trimmed.length > 120) throw ApiError.badRequest("Name is too long")
    const clash = await Branch.exists({
      orgId,
      name: trimmed,
      _id: { $ne: branchId },
    })
    if (clash) throw ApiError.conflict("A branch with this name already exists")
    branch.name = trimmed
  }
  if (patch.address !== undefined) {
    branch.address = String(patch.address ?? "").trim()
  }
  if (patch.phone !== undefined) {
    branch.phone = String(patch.phone ?? "").trim()
  }

  await branch.save()
  return branch
}

function countMapFromAgg(rows) {
  const map = new Map()
  for (const row of rows) {
    if (!row?._id) continue
    map.set(String(row._id), Number(row.count) || 0)
  }
  return map
}

function monthDateRange(periodMonth) {
  const [year, month] = String(periodMonth).split("-").map(Number)
  const from = new Date(orgLocalToUtcMs({ year, month, day: 1 }))
  const nextMonth = month === 12 ? 1 : month + 1
  const nextYear = month === 12 ? year + 1 : year
  const to = new Date(orgLocalToUtcMs({ year: nextYear, month: nextMonth, day: 1 }))
  return { from, to }
}

/**
 * Per-branch operational + cash snapshot for the given billing month (default: current).
 * `profit` = gross inflow (tuition + misc income), no expense deduction.
 * Net (profit − expense) is computed on the client in the totals row.
 */
export async function listBranchStats(orgId, periodMonth = currentPeriodMonth()) {
  if (!orgId) throw ApiError.badRequest("Organization required")
  if (!/^\d{4}-\d{2}$/.test(String(periodMonth))) {
    throw ApiError.badRequest("month must be YYYY-MM")
  }

  await ensureDefaultBranch(orgId)
  const branches = await Branch.find({ orgId }).sort({ isDefault: -1, name: 1 })
  const branchIds = branches.map((b) => b._id)

  const { from, to } = monthDateRange(periodMonth)

  const [studentRows, teacherRows, groupRows, payments, ledgerEntries] = await Promise.all([
    User.aggregate([
      {
        $match: {
          orgId,
          type: "student",
          deletedAt: null,
          branchId: { $in: branchIds },
        },
      },
      { $group: { _id: "$branchId", count: { $sum: 1 } } },
    ]),
    User.aggregate([
      {
        $match: {
          orgId,
          type: "teacher",
          deletedAt: null,
          branchId: { $in: branchIds },
        },
      },
      { $group: { _id: "$branchId", count: { $sum: 1 } } },
    ]),
    Group.aggregate([
      { $match: { orgId, branchId: { $in: branchIds } } },
      { $group: { _id: "$branchId", count: { $sum: 1 } } },
    ]),
    Payment.find({ orgId, branchId: { $in: branchIds } }),
    Expense.find({
      orgId,
      branchId: { $in: branchIds },
      date: { $gte: from, $lt: to },
    }),
  ])

  const studentsByBranch = countMapFromAgg(studentRows)
  const teachersByBranch = countMapFromAgg(teacherRows)
  const groupsByBranch = countMapFromAgg(groupRows)

  const receivedByBranch = new Map()
  for (const payment of payments) {
    if (paymentPeriodMonth(payment) !== periodMonth) continue
    const bid = payment.branchId ? String(payment.branchId) : null
    if (!bid) continue
    receivedByBranch.set(bid, (receivedByBranch.get(bid) || 0) + effectivePaidAmount(payment))
  }

  const spentByBranch = new Map()
  for (const entry of ledgerEntries) {
    const bid = entry.branchId ? String(entry.branchId) : null
    if (!bid) continue
    const amount = Number(entry.amount) || 0
    if (entry.kind === "income") {
      receivedByBranch.set(bid, (receivedByBranch.get(bid) || 0) + amount)
    } else {
      spentByBranch.set(bid, (spentByBranch.get(bid) || 0) + amount)
    }
  }

  return {
    periodMonth,
    branches: branches.map((branch) => {
      const id = String(branch._id)
      const received = receivedByBranch.get(id) || 0
      const expense = spentByBranch.get(id) || 0
      return {
        branchId: id,
        students: studentsByBranch.get(id) || 0,
        teachers: teachersByBranch.get(id) || 0,
        groups: groupsByBranch.get(id) || 0,
        profit: received,
        expense,
      }
    }),
  }
}
