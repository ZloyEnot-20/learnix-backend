import { asyncHandler } from "../utils/asyncHandler.js"
import { ApiError } from "../utils/ApiError.js"
import { opsFilter, tenantFilter } from "../services/tenantScope.service.js"
import {
  getDashboardStats,
  listTeachersOverview,
  listHomeworkReviewQueue,
  listOnlineUsers,
  sendBroadcast,
  listBroadcastHistory,
  listAdminAlerts,
  shouldListLeadOnlyAlerts,
  markAlertRead,
  markAllAlertsRead,
} from "../services/admin.service.js"

/** Org+branch for entities that carry branchId; org-only for broadcasts/alert reads. */
function branchAwareFilter(req) {
  return opsFilter(req)
}

export const dashboard = asyncHandler(async (req, res) => {
  const stats = await getDashboardStats(branchAwareFilter(req), req.user)
  res.json(stats)
})

export const onlineUsers = asyncHandler(async (req, res) => {
  const rows = await listOnlineUsers(branchAwareFilter(req))
  res.json(rows)
})

export const teachers = asyncHandler(async (req, res) => {
  const rows = await listTeachersOverview(branchAwareFilter(req))
  res.json(rows)
})

export const homeworkReviewQueue = asyncHandler(async (req, res) => {
  const rows = await listHomeworkReviewQueue(branchAwareFilter(req))
  res.json(rows)
})

export const broadcastNotification = asyncHandler(async (req, res) => {
  const { audience, audienceId, title, message } = req.body
  try {
    const record = await sendBroadcast({
      orgId: req.user.orgId,
      sentBy: { id: req.user.id, name: req.user.name },
      audience,
      audienceId,
      title: title.trim(),
      message: message.trim(),
    })
    res.status(201).json(record)
  } catch (err) {
    throw ApiError.badRequest(err.message ?? "Could not send notification")
  }
})

export const broadcastHistory = asyncHandler(async (req, res) => {
  const rows = await listBroadcastHistory(tenantFilter(req))
  res.json(rows)
})

export const alerts = asyncHandler(async (req, res) => {
  // Alerts aggregate branch-scoped entities; read-state is org-wide.
  const rows = await listAdminAlerts(branchAwareFilter(req), req.user.id, {
    leadOnly: shouldListLeadOnlyAlerts(req.user),
  })
  res.json(rows)
})

export const readAlert = asyncHandler(async (req, res) => {
  await markAlertRead(tenantFilter(req), req.user.id, req.body.alertKey)
  res.json({ ok: true })
})

export const readAllAlerts = asyncHandler(async (req, res) => {
  const keys = Array.isArray(req.body?.alertKeys) ? req.body.alertKeys : []
  await markAllAlertsRead(tenantFilter(req), req.user.id, keys)
  res.json({ ok: true })
})
