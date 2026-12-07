import { Room } from "../models/Room.js"
import { asyncHandler } from "../utils/asyncHandler.js"
import { ApiError } from "../utils/ApiError.js"
import { tenantFilter, withOrgId } from "../services/tenantScope.service.js"
import { isAdminType } from "../constants/userTypes.js"

function normalizeCapacity(value) {
  if (value === undefined) return undefined
  if (value === null || value === "") return null
  const n = Number(value)
  if (!Number.isFinite(n) || n < 1) {
    throw ApiError.badRequest("Capacity must be a positive number or empty")
  }
  return Math.floor(n)
}

export const listRooms = asyncHandler(async (req, res) => {
  const orgId = req.user.orgId
  if (!orgId && req.user.type !== "super_admin") {
    throw ApiError.badRequest("Organization required")
  }

  const filter = { ...tenantFilter(req) }
  const includeArchived = req.query.all === "1" || req.query.all === "true"
  if (!includeArchived) filter.archived = { $ne: true }

  const rooms = await Room.find(filter).sort({ name: 1 })
  res.json(rooms.map((room) => room.toSafeJSON()))
})

export const createRoom = asyncHandler(async (req, res) => {
  if (!isAdminType(req.user.type)) throw ApiError.forbidden()
  const orgId = req.user.orgId
  if (!orgId) throw ApiError.badRequest("Organization required")

  const name = String(req.body.name ?? "").trim()
  if (!name) throw ApiError.badRequest("Name is required")

  const capacity = normalizeCapacity(req.body.capacity)
  const room = await Room.create(
    withOrgId(req, {
      name,
      capacity: capacity === undefined ? null : capacity,
      archived: false,
    }),
  )
  res.status(201).json(room.toSafeJSON())
})

export const updateRoom = asyncHandler(async (req, res) => {
  if (!isAdminType(req.user.type)) throw ApiError.forbidden()
  const room = await Room.findOne({ _id: req.params.id, ...tenantFilter(req) })
  if (!room) throw ApiError.notFound("Room not found")

  if (req.body.name !== undefined) {
    const name = String(req.body.name ?? "").trim()
    if (!name) throw ApiError.badRequest("Name is required")
    room.name = name
  }

  if (req.body.capacity !== undefined) {
    room.capacity = normalizeCapacity(req.body.capacity)
  }

  if (req.body.archived !== undefined) {
    room.archived = Boolean(req.body.archived)
  }

  await room.save()
  res.json(room.toSafeJSON())
})
