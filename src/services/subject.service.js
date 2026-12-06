import { Subject } from "../models/Subject.js"
import { Group } from "../models/Group.js"
import { DEFAULT_SUBJECTS } from "../constants/defaultSubjects.js"

export function subjectSummary(doc) {
  if (!doc) return null
  return {
    id: doc._id ?? doc.id,
    nameUz: doc.nameUz,
    nameRu: doc.nameRu,
    nameEn: doc.nameEn,
    isEnglish: doc.isEnglish === true,
    isHidden: doc.isHidden === true,
  }
}

/** Idempotent seed of the 7 default subjects for an org. */
export async function ensureOrgDefaultSubjects(orgId) {
  if (!orgId) return []
  const existing = await Subject.find({ orgId }).lean()
  const byKey = new Map(existing.filter((s) => s.key).map((s) => [s.key, s]))
  const created = []

  for (const def of DEFAULT_SUBJECTS) {
    if (byKey.has(def.key)) continue
    const doc = await Subject.create({
      orgId,
      key: def.key,
      nameUz: def.nameUz,
      nameRu: def.nameRu,
      nameEn: def.nameEn,
      isEnglish: def.isEnglish,
      isHidden: false,
      sortOrder: def.sortOrder,
    })
    created.push(doc)
    byKey.set(def.key, doc)
  }

  return [...byKey.values()]
}

export async function getEnglishSubjectId(orgId) {
  await ensureOrgDefaultSubjects(orgId)
  const english = await Subject.findOne({ orgId, isEnglish: true, isHidden: false }).sort({
    sortOrder: 1,
  })
  return english?._id ?? null
}

export async function orgHasEnglishGroups(orgId) {
  if (!orgId) return false
  const englishSubjects = await Subject.find({ orgId, isEnglish: true }).select("_id").lean()
  if (!englishSubjects.length) return false
  const ids = englishSubjects.map((s) => s._id)
  const count = await Group.countDocuments({
    orgId,
    subjectId: { $in: ids },
  })
  return count > 0
}

export async function loadSubjectsByIds(ids) {
  const unique = [...new Set((ids ?? []).filter(Boolean).map(String))]
  if (!unique.length) return new Map()
  const docs = await Subject.find({ _id: { $in: unique } }).lean()
  return new Map(docs.map((d) => [String(d._id), d]))
}
