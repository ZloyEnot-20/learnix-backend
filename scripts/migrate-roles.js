/**
 * Seed preset roles per org and assign roles to existing staff.
 * Usage: node scripts/migrate-roles.js
 */
import mongoose from "mongoose"
import { env } from "../src/config/env.js"
import { User } from "../src/models/User.js"
import { ensureOrgPresetRoles, migrateOrgUserRoles } from "../src/services/rbac.service.js"

async function main() {
  await mongoose.connect(env.mongoUri, {
    serverSelectionTimeoutMS: 10_000,
    dbName: env.dbName,
  })
  const orgIds = await User.distinct("orgId", { orgId: { $ne: null } })
  console.log(`Orgs: ${orgIds.length}`)

  let totalUpdated = 0
  for (const orgId of orgIds) {
    await ensureOrgPresetRoles(orgId)
    const { updated } = await migrateOrgUserRoles(orgId)
    totalUpdated += updated
    console.log(`  ${orgId}: assigned ${updated}`)
  }

  console.log(`Done. Users updated: ${totalUpdated}`)
  await mongoose.disconnect()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
