/**
 * Seed N demo leads into the first org that has (or can get) pipeline stages.
 * Usage: node scripts/seed-test-leads.mjs [count=100]
 */
import { setServers } from "node:dns"
import mongoose from "mongoose"
import { env } from "../src/config/env.js"
import { Lead } from "../src/models/Lead.js"
import {
  DEFAULT_LEAD_STAGES,
  LeadStage,
  LEAD_LOSS_REASONS,
  LEAD_SOURCES,
} from "../src/models/LeadStage.js"
import { Subject } from "../src/models/Subject.js"
import { User } from "../src/models/User.js"
import { uid } from "../src/utils/ids.js"

setServers(["8.8.8.8", "8.8.4.4", "1.1.1.1"])

const COUNT = Math.max(1, Number(process.argv[2]) || 100)

const FIRST_NAMES = [
  "Aziza", "Dilshod", "Malika", "Jasur", "Nilufar", "Bekzod", "Sevara", "Farhod",
  "Madina", "Sardor", "Kamola", "Oybek", "Zarina", "Timur", "Lola", "Rustam",
  "Shahnoza", "Alisher", "Gulnora", "Javlon", "Nodira", "Ulugbek", "Yulduz", "Sherzod",
]
const LAST_NAMES = [
  "Karimova", "Toshmatov", "Rakhimova", "Usmanov", "Abdullayeva", "Ismoilov",
  "Nazarova", "Saidov", "Yusupova", "Ergashev", "Aliyeva", "Khasanov",
]
const NOTES = [
  "Интересуется IELTS",
  "Хочет пробный урок",
  "Спросил про расписание",
  "Перезвон вечером",
  "Рекомендация друга",
  "Смотрел Instagram",
  "",
  "",
]

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)]
}

function phone(i) {
  const n = String(90_000_00_00 + i).padStart(9, "0")
  return `+998${n.slice(0, 2)}${n.slice(2, 5)}${n.slice(5, 7)}${n.slice(7, 9)}`
}

async function ensureStages(orgId) {
  let stages = await LeadStage.find({ orgId }).sort({ sortOrder: 1 })
  if (stages.length > 0) return stages
  stages = await LeadStage.insertMany(
    DEFAULT_LEAD_STAGES.map((s) => ({
      orgId,
      key: s.key,
      nameUz: s.nameUz,
      nameRu: s.nameRu,
      nameEn: s.nameEn,
      sortOrder: s.sortOrder,
      isWon: s.isWon,
      isLost: s.isLost,
    })),
  )
  return stages.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
}

async function main() {
  await mongoose.connect(env.mongoUri, {
    serverSelectionTimeoutMS: 15_000,
    dbName: env.dbName,
  })

  const orgIds = await User.distinct("orgId", { orgId: { $ne: null } })
  if (!orgIds.length) throw new Error("No orgs found")

  // Prefer org that already has lead stages / existing leads
  let orgId = null
  for (const id of orgIds) {
    const n = await LeadStage.countDocuments({ orgId: id })
    if (n > 0) {
      orgId = id
      break
    }
  }
  if (!orgId) orgId = orgIds[0]

  const stages = await ensureStages(orgId)
  const staff = await User.find({
    orgId,
    type: { $in: ["admin", "manager", "teacher", "owner"] },
  })
    .select("_id name")
    .lean()
  const subjects = await Subject.find({ orgId }).select("_id").lean()
  const assigneeIds = staff.map((u) => u._id)
  const subjectIds = subjects.map((s) => s._id)

  const docs = []
  const now = Date.now()
  for (let i = 1; i <= COUNT; i++) {
    const stage = stages[i % stages.length]
    const name = `${pick(FIRST_NAMES)} ${pick(LAST_NAMES)}`
    const source = pick(LEAD_SOURCES)
    const assigneeId = assigneeIds.length ? pick(assigneeIds) : null
    const subjectId = subjectIds.length && Math.random() > 0.25 ? pick(subjectIds) : null
    const estimatedValue = Math.random() > 0.35 ? pick([500_000, 800_000, 1_200_000, 1_500_000, 2_000_000, 2_500_000]) : 0
    const isLost = stage.isLost === true
    const createdAt = new Date(now - Math.floor(Math.random() * 45) * 86_400_000 - Math.floor(Math.random() * 86_400_000))

    docs.push({
      _id: uid("lead"),
      orgId,
      name: `${name} #${i}`,
      phone: phone(i),
      parentName: Math.random() > 0.4 ? `${pick(FIRST_NAMES)} ${pick(LAST_NAMES)}` : "",
      parentPhone: "",
      subjectId,
      source,
      stageId: stage._id,
      lossReason: isLost ? pick(LEAD_LOSS_REASONS) : null,
      assigneeId,
      estimatedValue,
      notes: pick(NOTES),
      comments: [],
      stageHistory: [
        {
          fromStageId: null,
          toStageId: stage._id,
          changedById: assigneeId,
          changedByName: "seed",
          note: "seed-test",
          at: createdAt,
        },
      ],
      createdAt,
      updatedAt: createdAt,
    })
  }

  const result = await Lead.insertMany(docs, { ordered: false })
  console.log(`Inserted ${result.length} leads into org ${orgId}`)
  const byStage = {}
  for (const s of stages) {
    byStage[s.key] = await Lead.countDocuments({ orgId, stageId: s._id })
  }
  console.log("Counts by stage:", byStage)
  await mongoose.disconnect()
}

main().catch(async (err) => {
  console.error(err)
  try {
    await mongoose.disconnect()
  } catch {
    /* ignore */
  }
  process.exit(1)
})
