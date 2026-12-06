import { Subject } from "../models/Subject.js"
import { asyncHandler } from "../utils/asyncHandler.js"
import { ApiError } from "../utils/ApiError.js"
import { tenantFilter, withOrgId } from "../services/tenantScope.service.js"
import {
  ensureOrgDefaultSubjects,
  orgHasEnglishGroups,
} from "../services/subject.service.js"
import { isAdminType } from "../constants/userTypes.js"

export const listSubjects = asyncHandler(async (req, res) => {
  const orgId = req.user.orgId
  if (!orgId && req.user.type !== "super_admin") {
    throw ApiError.badRequest("Organization required")
  }
  if (orgId) await ensureOrgDefaultSubjects(orgId)

  const filter = { ...tenantFilter(req) }
  const includeHidden = req.query.all === "1" || req.query.all === "true"
  if (!includeHidden) filter.isHidden = { $ne: true }

  const subjects = await Subject.find(filter).sort({ sortOrder: 1, nameUz: 1 })
  res.json(subjects.map((s) => s.toSafeJSON()))
})

export const subjectsMeta = asyncHandler(async (req, res) => {
  const orgId = req.user.orgId
  if (orgId) await ensureOrgDefaultSubjects(orgId)
  const hasEnglishGroups = orgId ? await orgHasEnglishGroups(orgId) : true
  res.json({ hasEnglishGroups })
})

export const createSubject = asyncHandler(async (req, res) => {
  if (!isAdminType(req.user.type)) throw ApiError.forbidden()
  const orgId = req.user.orgId
  if (!orgId) throw ApiError.badRequest("Organization required")
  await ensureOrgDefaultSubjects(orgId)

  const { nameUz, nameRu, nameEn, isEnglish, sortOrder } = req.body
  const subject = await Subject.create(
    withOrgId(req, {
      nameUz,
      nameRu,
      nameEn,
      isEnglish: isEnglish === true,
      isHidden: false,
      sortOrder: typeof sortOrder === "number" ? sortOrder : 200,
    }),
  )
  res.status(201).json(subject.toSafeJSON())
})

export const updateSubject = asyncHandler(async (req, res) => {
  if (!isAdminType(req.user.type)) throw ApiError.forbidden()
  const subject = await Subject.findOne({ _id: req.params.id, ...tenantFilter(req) })
  if (!subject) throw ApiError.notFound("Subject not found")

  const { nameUz, nameRu, nameEn, isHidden, isEnglish, sortOrder } = req.body
  if (nameUz !== undefined) subject.nameUz = nameUz
  if (nameRu !== undefined) subject.nameRu = nameRu
  if (nameEn !== undefined) subject.nameEn = nameEn
  if (isHidden !== undefined) subject.isHidden = Boolean(isHidden)
  if (isEnglish !== undefined) subject.isEnglish = Boolean(isEnglish)
  if (sortOrder !== undefined) subject.sortOrder = sortOrder
  await subject.save()
  res.json(subject.toSafeJSON())
})
