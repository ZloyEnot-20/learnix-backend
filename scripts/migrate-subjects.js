/**
 * Seed default subjects per org and backfill group/homework curriculumSubjectId.
 * Usage: node scripts/migrate-subjects.js
 */
import mongoose from "mongoose"
import { env } from "../src/config/env.js"
import { Group } from "../src/models/Group.js"
import { Homework } from "../src/models/Homework.js"
import { User } from "../src/models/User.js"
import {
  ensureOrgDefaultSubjects,
  getEnglishSubjectId,
} from "../src/services/subject.service.js"

async function main() {
  await mongoose.connect(env.mongoUri, {
    serverSelectionTimeoutMS: 10_000,
    dbName: env.dbName,
  })
  const orgIds = await User.distinct("orgId", { orgId: { $ne: null } })
  console.log(`Orgs: ${orgIds.length}`)

  let groupsUpdated = 0
  let hwUpdated = 0

  for (const orgId of orgIds) {
    await ensureOrgDefaultSubjects(orgId)
    const englishId = await getEnglishSubjectId(orgId)
    if (!englishId) continue

    const gRes = await Group.updateMany(
      { orgId, $or: [{ subjectId: { $exists: false } }, { subjectId: null }] },
      { $set: { subjectId: englishId } },
    )
    groupsUpdated += gRes.modifiedCount ?? 0

    const groups = await Group.find({ orgId }).select("_id subjectId").lean()
    for (const g of groups) {
      if (!g.subjectId) continue
      const hRes = await Homework.updateMany(
        {
          orgId,
          groupId: g._id,
          $or: [{ curriculumSubjectId: { $exists: false } }, { curriculumSubjectId: null }],
        },
        { $set: { curriculumSubjectId: g.subjectId } },
      )
      hwUpdated += hRes.modifiedCount ?? 0
    }
  }

  console.log(`Groups updated: ${groupsUpdated}, homework updated: ${hwUpdated}`)
  await mongoose.disconnect()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
