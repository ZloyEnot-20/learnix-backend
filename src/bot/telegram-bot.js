/**
 * Learnix Telegram bot — ota-onalar uchun (parent notifications).
 *
 * G'oya: bot ota-onalarga farzandining BARCHA o'quv faoliyati haqida
 * xabar beradi (yangi vazifalar, yakunlangan ishlar, baholar, eslatmalar).
 *
 * Oqim:
 *   1. /start — bot markaz bergan bir martalik "taklif kodini" so'raydi.
 *   2. Kod to'g'ri va amal qilsa — chat shu o'quvchiga "ulanadi" (ParentLink) va
 *      kod ishlatilgan deb belgilanadi. Bitta chat bir nechta farzandni
 *      kuzatishi mumkin. Kod noto'g'ri bo'lsa — qayta so'raydi (cheklov bilan).
 *   3. Bildirishnomalar backend tomonidan DARHOL yuboriladi (notify() →
 *      telegram.service). Yangilanishlar: webhook (TELEGRAM_WEBHOOK_URL) yoki
 *      long-polling (getUpdates) — webhook bo'lmasa bot o'zi poll qiladi.
 *
 * Ishga tushirish:  npm run dev (pm2)  yoki  npm run bot
 */
import "../config/mongoose.js"
import { env } from "../config/env.js"
import { connectDB, disconnectDB } from "../config/db.js"
import { connectPlatformDB, disconnectPlatformDB } from "../config/platformDb.js"
import { User } from "../models/User.js"
import { Homework } from "../models/Homework.js"
import { Submission } from "../models/Submission.js"
import { ParentLink } from "../models/ParentLink.js"
import { BotInvite, normaliseInviteCode } from "../models/BotInvite.js"
import { StudentClaim } from "../models/StudentClaim.js"
import { TelegramChatPref } from "../models/TelegramChatPref.js"
import {
  tg,
  sendMessage,
  sendMessageWithMenu,
  esc,
  fmtDate,
  invalidateKeyboardCache,
  reconcilePending,
} from "../services/telegram.service.js"
import { redeemOwnerClaim } from "../services/ownerClaim.service.js"
import {
  deleteTelegramWebhook,
  isTelegramWebhookConfigured,
} from "../services/telegram-webhook.service.js"
import { logDbConnectionFailure } from "../config/dbConnectHint.js"
import { fileURLToPath, pathToFileURL } from "node:url"
import path from "node:path"
import {
  DEFAULT_LANG,
  applyCancelKeyboard,
  applyConfirmKeyboard,
  applyPhoneKeyboard,
  applySkipKeyboard,
  botCommands,
  btn,
  copy,
  languageKeyboard,
  matchBtn,
  matchLangChoice,
  resolveLang,
  resolveMenuCommand,
  statusLine,
} from "./telegram-copy.js"
import {
  createLeadFromBot,
  matchSubjectByInterest,
  normalizeLeadPhone,
  resolveDefaultApplyOrg,
  resolveOrgForBotApply,
} from "../services/botLead.service.js"

const TOKEN = env.telegram.botToken

// Bir martalik taklif kodi: 8 ta belgi (harf/raqam). Ota-ona o'quvchi ID sini
// emas, balki markaz bergan kodni yuboradi — bu xavfsizroq.
const INVITE_CODE_RE = /^[A-Z0-9]{8}$/
// O'quvchi tasdiqlash kodi: 6 xonali raqam (markaz bergan bir martalik kod).
const CLAIM_CODE_RE = /^\d{6}$/

// Foydalanuvchi /start dan keyin tanlagan rol (o'quvchi yoki ota-ona).
// Kodni qaysi oqimda qabul qilishni aniqlash uchun ishlatiladi.
const ROLE_STUDENT = "student"
const ROLE_PARENT = "parent"
const ROLE_ORG = "organization"
const pendingRole = new Map() // chatId -> "student" | "parent" | "organization"
/** After /start without pref or /til — next language button continues the flow. */
const awaitingLang = new Map() // chatId -> "start" | "change"
/** Interest application wizard: chatId -> draft state. */
const pendingApply = new Map()
/** Deep-link org hint from /start apply_<token> until the user opens the form. */
const applyOrgHint = new Map() // chatId -> { orgId, orgName }

const APPLY_STEPS = Object.freeze({
  ORG: "org",
  NAME: "name",
  PHONE: "phone",
  PARENT_NAME: "parentName",
  PARENT_PHONE: "parentPhone",
  INTEREST: "interest",
  NOTES: "notes",
  CONFIRM: "confirm",
})

function clearApply(chatId) {
  pendingApply.delete(String(chatId))
}

function parseStartPayload(text) {
  const parts = String(text ?? "")
    .trim()
    .split(/\s+/)
  return parts[1] || ""
}

function parseApplyToken(payload) {
  const raw = String(payload ?? "").trim()
  if (!raw) return null
  const lower = raw.toLowerCase()
  if (lower.startsWith("apply_")) return raw.slice(6)
  if (lower.startsWith("apply-")) return raw.slice(6)
  if (lower === "apply") return ""
  return null
}

// Muvaffaqiyatsiz ulanish urinishlari uchun cheklov (kodlarni terib topishga qarshi).
const MAX_ATTEMPTS = 5
const ATTEMPT_WINDOW_MS = 60_000
const attempts = new Map() // chatId -> { count, windowStart }

// Buyruq javoblari uchun: yuborish xatosi botni yiqitmasligi kerak.
// Har bir javobda doimiy pastki menyu biriktiriladi.
function send(chatId, text, extra = {}, lang = DEFAULT_LANG) {
  return sendMessageWithMenu(chatId, text, extra, lang).catch((err) =>
    console.error("[bot] sendMessage error:", err.message),
  )
}

async function getSavedLang(chatId) {
  const pref = await TelegramChatPref.findOne({ chatId: String(chatId) }).select("lang").lean()
  if (pref?.lang === "ru" || pref?.lang === "uz") return pref.lang
  return null
}

async function resolveChatLang(chatId, languageCode) {
  return (await getSavedLang(chatId)) ?? resolveLang(languageCode)
}

async function saveChatLang(chatId, lang) {
  const key = String(chatId)
  await TelegramChatPref.findOneAndUpdate(
    { chatId: key },
    { $set: { lang, updatedAt: new Date() }, $setOnInsert: { chatId: key, createdAt: new Date() } },
    { upsert: true, new: true },
  )
  invalidateKeyboardCache(key)
}

async function promptLanguage(chatId, reason = "change") {
  awaitingLang.set(String(chatId), reason)
  return sendMessage(chatId, copy.chooseLanguage(), {
    reply_markup: languageKeyboard(),
  }).catch((err) => console.error("[bot] sendMessage error:", err.message))
}

async function sendWelcome(chatId, lang) {
  const children = await getChildren(chatId)
  if (children.length > 0) {
    const names = children.map((c) => `• ${esc(c.student.name)}`).join("\n")
    await send(chatId, copy.welcomeLinked(lang, names), {}, lang)
    return
  }
  await send(chatId, copy.welcomeNew(lang), {}, lang)
}

async function sendApplyPrompt(chatId, lang, text, replyMarkup) {
  return sendMessage(chatId, text, { reply_markup: replyMarkup }).catch((err) =>
    console.error("[bot] sendMessage error:", err.message),
  )
}

async function beginApplyFlow(chatId, lang, preferredOrg = null) {
  pendingRole.delete(chatId)
  const draft = {
    step: APPLY_STEPS.ORG,
    orgId: preferredOrg?.orgId || null,
    orgName: preferredOrg?.orgName || "",
    name: "",
    phone: "",
    parentName: "",
    parentPhone: "",
    interest: "",
    notes: "",
    subjectId: null,
  }

  if (!draft.orgId) {
    const linked = await ParentLink.findOne({ chatId: String(chatId) }).select("orgId").lean()
    if (linked?.orgId) {
      const org = await resolveOrgForBotApply(linked.orgId)
      if (org) {
        draft.orgId = org._id
        draft.orgName = org.name
      }
    }
  }

  if (!draft.orgId) {
    const fallback = await resolveDefaultApplyOrg()
    if (fallback) {
      draft.orgId = fallback._id
      draft.orgName = fallback.name
    }
  }

  if (draft.orgId) {
    draft.step = APPLY_STEPS.NAME
    pendingApply.set(String(chatId), draft)
    await sendApplyPrompt(
      chatId,
      lang,
      `${copy.applyOrgSet(lang, esc(draft.orgName))}\n\n${copy.applyAskName(lang)}`,
      applyCancelKeyboard(lang),
    )
    return
  }

  pendingApply.set(String(chatId), draft)
  await sendApplyPrompt(chatId, lang, copy.applyAskOrg(lang), applyCancelKeyboard(lang))
}

function buildApplySummary(lang, draft) {
  return copy.applySummary(lang, {
    orgNameHtml: esc(draft.orgName || "—"),
    nameHtml: esc(draft.name || "—"),
    phoneHtml: esc(draft.phone || "—"),
    parentNameHtml: draft.parentName ? esc(draft.parentName) : "",
    parentPhoneHtml: draft.parentPhone ? esc(draft.parentPhone) : "",
    interestHtml: draft.interest ? esc(draft.interest) : "",
    notesHtml: draft.notes ? esc(draft.notes) : "",
  })
}

async function advanceApplyAfterOrg(chatId, lang, draft) {
  draft.step = APPLY_STEPS.NAME
  pendingApply.set(String(chatId), draft)
  await sendApplyPrompt(
    chatId,
    lang,
    `${copy.applyOrgSet(lang, esc(draft.orgName))}\n\n${copy.applyAskName(lang)}`,
    applyCancelKeyboard(lang),
  )
}

async function handleApplyContact(chatId, lang, phone, draft) {
  const normalized = normalizeLeadPhone(phone)
  if (!normalized) {
    await sendApplyPrompt(chatId, lang, copy.applyBadPhone(lang), applyPhoneKeyboard(lang))
    return
  }
  draft.phone = normalized
  draft.step = APPLY_STEPS.PARENT_NAME
  pendingApply.set(String(chatId), draft)
  await sendApplyPrompt(chatId, lang, copy.applyAskParentName(lang), applySkipKeyboard(lang))
}

async function submitApplyDraft(chatId, lang, draft, telegramMeta) {
  try {
    const subject =
      draft.subjectId ||
      (await matchSubjectByInterest(draft.orgId, draft.interest))?._id ||
      null
    await createLeadFromBot({
      orgId: draft.orgId,
      name: draft.name,
      phone: draft.phone,
      parentName: draft.parentName,
      parentPhone: draft.parentPhone,
      subjectId: subject,
      interest: draft.interest,
      notes: draft.notes,
      telegram: telegramMeta,
    })
    clearApply(chatId)
    applyOrgHint.delete(String(chatId))
    await send(chatId, copy.applySubmitted(lang, esc(draft.orgName)), {}, lang)
  } catch (err) {
    console.error("[bot] createLeadFromBot error:", err.message)
    await sendApplyPrompt(chatId, lang, copy.applyError(lang), applyConfirmKeyboard(lang))
  }
}

async function handleApplyMessage(chatId, lang, text, msg) {
  const draft = pendingApply.get(String(chatId))
  if (!draft) return false

  if (matchBtn(text, "cancel")) {
    clearApply(chatId)
    await send(chatId, copy.applyCancelled(lang), {}, lang)
    return true
  }

  if (draft.step === APPLY_STEPS.ORG) {
    const org = await resolveOrgForBotApply(text)
    if (!org) {
      await sendApplyPrompt(chatId, lang, copy.applyOrgNotFound(lang), applyCancelKeyboard(lang))
      return true
    }
    draft.orgId = org._id
    draft.orgName = org.name
    await advanceApplyAfterOrg(chatId, lang, draft)
    return true
  }

  if (draft.step === APPLY_STEPS.NAME) {
    const name = text.trim()
    if (name.length < 2) {
      await sendApplyPrompt(chatId, lang, copy.applyNeedName(lang), applyCancelKeyboard(lang))
      return true
    }
    draft.name = name.slice(0, 120)
    draft.step = APPLY_STEPS.PHONE
    pendingApply.set(String(chatId), draft)
    await sendApplyPrompt(chatId, lang, copy.applyAskPhone(lang), applyPhoneKeyboard(lang))
    return true
  }

  if (draft.step === APPLY_STEPS.PHONE) {
    const normalized = normalizeLeadPhone(text)
    if (!normalized) {
      await sendApplyPrompt(chatId, lang, copy.applyBadPhone(lang), applyPhoneKeyboard(lang))
      return true
    }
    draft.phone = normalized
    draft.step = APPLY_STEPS.PARENT_NAME
    pendingApply.set(String(chatId), draft)
    await sendApplyPrompt(chatId, lang, copy.applyAskParentName(lang), applySkipKeyboard(lang))
    return true
  }

  if (draft.step === APPLY_STEPS.PARENT_NAME) {
    if (!matchBtn(text, "skip")) {
      draft.parentName = text.trim().slice(0, 120)
    } else {
      draft.parentName = ""
    }
    draft.step = APPLY_STEPS.PARENT_PHONE
    pendingApply.set(String(chatId), draft)
    await sendApplyPrompt(chatId, lang, copy.applyAskParentPhone(lang), applySkipKeyboard(lang))
    return true
  }

  if (draft.step === APPLY_STEPS.PARENT_PHONE) {
    if (!matchBtn(text, "skip")) {
      const normalized = normalizeLeadPhone(text)
      if (!normalized) {
        await sendApplyPrompt(chatId, lang, copy.applyBadPhone(lang), applySkipKeyboard(lang))
        return true
      }
      draft.parentPhone = normalized
    } else {
      draft.parentPhone = ""
    }
    draft.step = APPLY_STEPS.INTEREST
    pendingApply.set(String(chatId), draft)
    await sendApplyPrompt(chatId, lang, copy.applyAskInterest(lang), applySkipKeyboard(lang))
    return true
  }

  if (draft.step === APPLY_STEPS.INTEREST) {
    if (!matchBtn(text, "skip")) {
      draft.interest = text.trim().slice(0, 200)
      const matched = await matchSubjectByInterest(draft.orgId, draft.interest)
      draft.subjectId = matched?._id || null
    } else {
      draft.interest = ""
      draft.subjectId = null
    }
    draft.step = APPLY_STEPS.NOTES
    pendingApply.set(String(chatId), draft)
    await sendApplyPrompt(chatId, lang, copy.applyAskNotes(lang), applySkipKeyboard(lang))
    return true
  }

  if (draft.step === APPLY_STEPS.NOTES) {
    if (!matchBtn(text, "skip")) {
      draft.notes = text.trim().slice(0, 1000)
    } else {
      draft.notes = ""
    }
    draft.step = APPLY_STEPS.CONFIRM
    pendingApply.set(String(chatId), draft)
    await sendApplyPrompt(chatId, lang, buildApplySummary(lang, draft), applyConfirmKeyboard(lang))
    return true
  }

  if (draft.step === APPLY_STEPS.CONFIRM) {
    if (!matchBtn(text, "confirm")) {
      await sendApplyPrompt(chatId, lang, buildApplySummary(lang, draft), applyConfirmKeyboard(lang))
      return true
    }
    const parentName =
      [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(" ") || undefined
    await submitApplyDraft(chatId, lang, draft, {
      chatId: String(chatId),
      username: msg.from?.username,
      parentDisplayName: parentName,
    })
    return true
  }

  return true
}

// ─── Cheklov (rate limiting) ──────────────────────────────────────────────────
function tooManyAttempts(chatId) {
  const now = Date.now()
  const rec = attempts.get(chatId)
  if (!rec || now - rec.windowStart > ATTEMPT_WINDOW_MS) {
    attempts.set(chatId, { count: 1, windowStart: now })
    return false
  }
  rec.count += 1
  return rec.count > MAX_ATTEMPTS
}

function resetAttempts(chatId) {
  attempts.delete(chatId)
}

// ─── Ma'lumotlar ──────────────────────────────────────────────────────────────
/** Ushbu chat kuzatayotgan barcha farzandlar (link + student). */
async function getChildren(chatId) {
  const links = await ParentLink.find({ chatId }).lean()
  if (links.length === 0) return []
  const students = await User.find({
    _id: { $in: links.map((l) => l.studentId) },
    type: "student",
  }).lean()
  const byId = new Map(students.map((s) => [s._id, s]))
  return links
    .map((link) => ({ link, student: byId.get(link.studentId) }))
    .filter((x) => x.student)
}

/**
 * O'quvchi 6 xonali tasdiqlash kodini kiritganda — uning login/parolini yuboradi.
 * Kod bir martalik: ishlatilgach belgilanadi va vaqtinchalik parol o'chiriladi.
 */
async function redeemStudentClaim(chatId, rawCode, lang = DEFAULT_LANG) {
  const code = String(rawCode ?? "").replace(/\D/g, "")
  if (!CLAIM_CODE_RE.test(code)) {
    await send(chatId, copy.claimBadFormat(lang), {}, lang)
    return
  }

  const claim = await StudentClaim.findOne({ code, usedAt: null }).select("+password")
  if (!claim) {
    await send(chatId, copy.claimNotFound(lang), {}, lang)
    return
  }
  if (new Date(claim.expiresAt).getTime() < Date.now()) {
    await send(chatId, copy.claimExpired(lang), {}, lang)
    return
  }

  const student = await User.findOne({ _id: claim.studentId, type: "student" }).lean()
  if (!student) {
    await send(chatId, copy.claimStudentMissing(lang), {}, lang)
    return
  }

  const password = claim.password
  // Bir martalik: kodni ishlatilgan deb belgilaymiz va parolni o'chiramiz.
  claim.usedAt = new Date()
  claim.usedByChatId = chatId
  claim.password = null
  await claim.save()

  resetAttempts(chatId)
  pendingRole.delete(chatId)

  await send(
    chatId,
    copy.claimCredentials(lang, {
      nameHtml: esc(student.name),
      loginHtml: esc(student.login),
      passwordHtml: esc(password),
    }),
    {},
    lang,
  )
}

async function buildTasksMessage(studentId, childName, lang = DEFAULT_LANG) {
  const subs = await Submission.find({ studentId }).lean()
  const hwById = new Map(
    (await Homework.find({ _id: { $in: subs.map((s) => s.homeworkId) } }).lean()).map((h) => [
      h._id,
      h,
    ]),
  )
  const active = subs
    .filter((s) => s.status === "pending" || s.status === "in_progress")
    .map((s) => ({ sub: s, hw: hwById.get(s.homeworkId) }))
    .filter((x) => x.hw)
    .sort((a, b) => new Date(a.hw.dueAt) - new Date(b.hw.dueAt))

  const header = copy.tasksHeader(lang, esc(childName))
  if (active.length === 0) {
    return `${header}\n\n${copy.tasksEmpty(lang)}`
  }
  const items = active.map(({ sub, hw }) =>
    [
      `<b>${esc(hw.title)}</b>`,
      statusLine(sub.status, lang),
      copy.taskDue(lang, fmtDate(hw.dueAt)),
    ].join("\n"),
  )
  return `${header}\n\n${items.join("\n\n")}`
}

async function buildResultsMessage(studentId, childName, lang = DEFAULT_LANG) {
  const subs = await Submission.find({
    studentId,
    status: { $in: ["submitted", "graded"] },
  })
    .sort({ submittedAt: -1 })
    .limit(10)
    .lean()
  const header = copy.resultsHeader(lang, esc(childName))
  if (subs.length === 0) {
    return `${header}\n\n${copy.resultsEmpty(lang)}`
  }
  const hwById = new Map(
    (await Homework.find({ _id: { $in: subs.map((s) => s.homeworkId) } }).lean()).map((h) => [
      h._id,
      h,
    ]),
  )
  const items = subs.map((s) => {
    const hw = hwById.get(s.homeworkId)
    const title = hw ? esc(hw.title) : copy.fallbackTaskTitle(lang)
    const score =
      typeof s.score === "number" ? copy.scoreLine(lang, s.score.toFixed(1)) : null
    const acc =
      s.attempt && s.attempt.totalQuestions
        ? copy.correctLine(lang, s.attempt.correctCount, s.attempt.totalQuestions)
        : null
    return [`<b>${title}</b>`, statusLine(s.status, lang), score, acc].filter(Boolean).join("\n")
  })
  return `${header}\n\n${items.join("\n\n")}`
}

async function buildSummary(child, lang = DEFAULT_LANG) {
  const [tasks, results] = await Promise.all([
    buildTasksMessage(child.student._id, child.student.name, lang),
    buildResultsMessage(child.student._id, child.student.name, lang),
  ])
  return `${tasks}\n\n${results}`
}

// ─── Xabarlarni qayta ishlash ────────────────────────────────────────────────
async function handleMessage(msg) {
  const chatId = String(msg.chat.id)
  let lang = await resolveChatLang(chatId, msg.from?.language_code)

  // Telefon ulashish: ariza oqimida yoki ParentLink uchun.
  if (msg.contact) {
    if (msg.contact.user_id && String(msg.contact.user_id) !== String(msg.from?.id)) {
      return void send(chatId, copy.contactNotOwn(lang), {}, lang)
    }
    const phone = msg.contact.phone_number
    const draft = pendingApply.get(String(chatId))
    if (draft?.step === APPLY_STEPS.PHONE) {
      await handleApplyContact(chatId, lang, phone, draft)
      return
    }
    const res = await ParentLink.updateMany({ chatId }, { phone })
    if (!res.matchedCount) {
      return void send(chatId, copy.contactNeedLink(lang), {}, lang)
    }
    return void send(chatId, copy.contactSaved(lang), {}, lang)
  }

  let text = (msg.text ?? "").trim()
  if (!text) return

  // Til tanlash (Русский / O'zbekcha) — istalgan vaqtda.
  const chosenLang = matchLangChoice(text)
  if (chosenLang) {
    await saveChatLang(chatId, chosenLang)
    lang = chosenLang
    const reason = awaitingLang.get(chatId) ?? "change"
    awaitingLang.delete(chatId)
    await send(chatId, copy.languageSet(lang), {}, lang)
    if (reason === "start") {
      pendingRole.delete(chatId)
      const hint = applyOrgHint.get(String(chatId))
      if (hint?.autoStart) {
        applyOrgHint.set(String(chatId), { orgId: hint.orgId, orgName: hint.orgName })
        await beginApplyFlow(chatId, lang, hint)
        return
      }
      await sendWelcome(chatId, lang)
    }
    return
  }

  // Pastdagi navigatsiya tugmalari — tegishli buyruqqa aylantiramiz.
  const menuCmd = resolveMenuCommand(text)
  if (menuCmd) text = menuCmd

  const username = msg.from?.username ? `@${msg.from.username}` : undefined
  const parentName =
    [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(" ") || undefined

  // Buyruqlar
  if (text.startsWith("/")) {
    const cmd = text.split(/\s+/)[0].toLowerCase().replace(/@.*$/, "")

    if (cmd === "/start") {
      pendingRole.delete(chatId)
      clearApply(chatId)
      const payload = parseStartPayload(text)
      const applyToken = parseApplyToken(payload)
      if (applyToken !== null) {
        let preferred = null
        if (applyToken) {
          const org = await resolveOrgForBotApply(applyToken)
          if (org) preferred = { orgId: org._id, orgName: org.name, autoStart: true }
        } else {
          preferred = { autoStart: true }
        }
        if (preferred) applyOrgHint.set(String(chatId), preferred)
      }

      const saved = await getSavedLang(chatId)
      if (!saved) {
        await promptLanguage(chatId, "start")
        return
      }
      const hint = applyOrgHint.get(String(chatId))
      if (hint?.autoStart) {
        applyOrgHint.set(String(chatId), {
          orgId: hint.orgId,
          orgName: hint.orgName,
        })
        await beginApplyFlow(chatId, lang, hint.orgId ? hint : null)
        return
      }
      await sendWelcome(chatId, lang)
      return
    }

    if (cmd === "/til" || cmd === "/lang" || cmd === "/language") {
      await promptLanguage(chatId, "change")
      return
    }

    if (cmd === "/yordam") return void send(chatId, copy.help(lang), {}, lang)

    const children = await getChildren(chatId)
    if (children.length === 0) {
      await send(chatId, copy.needLink(lang), {}, lang)
      return
    }

    if (cmd === "/vazifalar") {
      await Promise.all(
        children.map(async (c) =>
          send(chatId, await buildTasksMessage(c.student._id, c.student.name, lang), {}, lang),
        ),
      )
      return
    }
    if (cmd === "/natijalar") {
      await Promise.all(
        children.map(async (c) =>
          send(chatId, await buildResultsMessage(c.student._id, c.student.name, lang), {}, lang),
        ),
      )
      return
    }
    if (cmd === "/farzandlarim") {
      const names = children
        .map((c) => copy.childLinkedSince(lang, esc(c.student.name), fmtDate(c.link.createdAt)))
        .join("\n\n")
      return void send(chatId, copy.childrenList(lang, names), {}, lang)
    }
    if (cmd === "/uzish") {
      await ParentLink.deleteMany({ chatId })
      invalidateKeyboardCache(chatId)
      return void send(chatId, copy.unlinked(lang), {}, lang)
    }
    return void send(chatId, copy.unknownCommand(lang), {}, lang)
  }

  // ─── O'qishga ariza (lead) ────────────────────────────────────────────────
  if (matchBtn(text, "apply")) {
    const hint = applyOrgHint.get(String(chatId))
    await beginApplyFlow(chatId, lang, hint?.orgId ? hint : null)
    return
  }

  if (pendingApply.has(String(chatId))) {
    await handleApplyMessage(chatId, lang, text, msg)
    return
  }

  // ─── Rolni tanlash (o'quvchi yoki ota-ona) ────────────────────────────────
  if (matchBtn(text, "student")) {
    pendingRole.set(chatId, ROLE_STUDENT)
    await send(chatId, copy.roleStudent(lang), {}, lang)
    return
  }
  if (matchBtn(text, "parent")) {
    pendingRole.set(chatId, ROLE_PARENT)
    await send(chatId, copy.roleParent(lang), {}, lang)
    return
  }
  if (matchBtn(text, "org")) {
    pendingRole.set(chatId, ROLE_ORG)
    await send(chatId, copy.roleOrg(lang), {}, lang)
    return
  }

  // ─── Kodni qabul qilish (rolga yoki format bo'yicha) ──────────────────────
  if (tooManyAttempts(chatId)) {
    await send(chatId, copy.tooManyAttempts(lang), {}, lang)
    return
  }

  const role = pendingRole.get(chatId)
  const digitsOnly = text.replace(/\D/g, "")
  const looksLikeClaim =
    CLAIM_CODE_RE.test(digitsOnly) && digitsOnly === text.replace(/\s/g, "")

  if (role === ROLE_ORG) {
    const result = await redeemOwnerClaim(chatId, text, lang)
    if (result.ok) {
      resetAttempts(chatId)
      pendingRole.delete(chatId)
    }
    await send(chatId, result.message, {}, lang)
    return
  }

  if (!role && looksLikeClaim) {
    await send(chatId, copy.chooseRoleForClaim(lang), {}, lang)
    return
  }

  if (role === ROLE_STUDENT) {
    await redeemStudentClaim(chatId, text, lang)
    return
  }

  const code = normaliseInviteCode(text)
  if (!INVITE_CODE_RE.test(code)) {
    await send(chatId, copy.inviteBadFormat(lang), {}, lang)
    return
  }

  const invite = await BotInvite.findOne({ code })
  if (!invite) {
    await send(chatId, copy.inviteNotFound(lang), {}, lang)
    return
  }
  if (invite.usedAt) {
    await send(chatId, copy.inviteUsed(lang), {}, lang)
    return
  }
  if (new Date(invite.expiresAt).getTime() < Date.now()) {
    await send(chatId, copy.inviteExpired(lang), {}, lang)
    return
  }

  const student = await User.findOne({ _id: invite.studentId, type: "student" })
  if (!student) {
    await send(chatId, copy.inviteStudentMissing(lang), {}, lang)
    return
  }

  resetAttempts(chatId)
  pendingRole.delete(chatId)

  const existing = await ParentLink.findOne({ chatId, studentId: student._id })
  if (existing) {
    await send(chatId, copy.alreadyLinked(lang, esc(student.name)), {}, lang)
    return
  }

  // Yangi bildirishnomalardan boshlash uchun "hozir" dan watermark qo'yamiz
  // (eski tarix qayta yuborilmaydi); o'rniga joriy holatni ko'rsatamiz.
  try {
    await ParentLink.create({
      orgId: invite.orgId,
      chatId,
      studentId: student._id,
      parentName,
      username,
      lastNotifiedAt: new Date(),
    })
    invalidateKeyboardCache(chatId)
  } catch (err) {
    console.error("[bot] ParentLink.create error:", err.message)
    await send(chatId, copy.linkError(lang), {}, lang)
    return
  }
  // Kodni bir martalik qilib belgilash.
  invite.usedAt = new Date()
  invite.usedByChatId = chatId
  invite.parentName = parentName ?? null
  await invite.save()

  await send(
    chatId,
    copy.linked(lang, esc(student.name), btn("contact", lang)),
    {},
    lang,
  )
  await send(chatId, await buildSummary({ student }, lang), {}, lang)
}

export async function handleTelegramUpdate(update) {
  if (!update?.message) return
  await handleMessage(update.message).catch((err) =>
    console.error("[bot] handler error:", err.message),
  )
}

/** Register Telegram command menu (default + ru/uz). Safe to call from API webhook mode. */
export async function registerBotCommands() {
  await tg("setMyCommands", {
    commands: botCommands(DEFAULT_LANG),
  }).catch((err) => console.warn("[bot] setMyCommands:", err.message))

  await tg("setMyCommands", {
    commands: botCommands("ru"),
    language_code: "ru",
  }).catch((err) => console.warn("[bot] setMyCommands ru:", err.message))

  await tg("setMyCommands", {
    commands: botCommands("uz"),
    language_code: "uz",
  }).catch((err) => console.warn("[bot] setMyCommands uz:", err.message))
}

/** Long-polling: setTimeout zanjirida getUpdates (while yo'q, bir vaqtda bitta so'rov). */
function startPolling(abortSignal) {
  let offset = 0
  let busy = false
  const retryMs = env.telegram.pollIntervalMs
  const timeoutSec = env.telegram.pollTimeoutSec

  const schedule = (delayMs = 0) => {
    if (abortSignal.aborted) return
    setTimeout(tick, delayMs)
  }

  const tick = async () => {
    if (abortSignal.aborted) return
    if (busy) {
      schedule(100)
      return
    }
    busy = true
    try {
      const updates = await tg(
        "getUpdates",
        { offset, timeout: timeoutSec, allowed_updates: ["message"] },
        { signal: abortSignal },
      )
      for (const update of updates) {
        offset = update.update_id + 1
        await handleTelegramUpdate(update).catch((err) =>
          console.error("[bot] handler error:", err.message),
        )
      }
      schedule(0)
    } catch (err) {
      if (abortSignal.aborted) return
      console.error("[bot] getUpdates error:", err.message)
      schedule(retryMs)
    } finally {
      busy = false
    }
  }

  schedule(0)
}

async function main() {
  if (!TOKEN) {
    console.error("[bot] TELEGRAM_BOT_TOKEN is not set. Add it to backend/.env")
    process.exit(1)
  }

  if (isTelegramWebhookConfigured()) {
    console.log(
      "[bot] webhook mode — updates handled by ielts-backend (POST webhook), bot process not needed",
    )
    process.exit(0)
  }

  try {
    await connectDB()
    await connectPlatformDB()
  } catch (err) {
    await logDbConnectionFailure("bot startup", err)
    process.exit(1)
  }
  const me = await tg("getMe", {})
  console.log(`[bot] started as @${me.username}`)

  await registerBotCommands()

  // Dev polling: zaxira reconcile shu jarayonda (prod webhook — backend da).
  reconcilePending().catch((err) => console.error("[bot] reconcile error:", err.message))
  const reconcileTimer = setInterval(() => {
    reconcilePending().catch((err) => console.error("[bot] reconcile error:", err.message))
  }, env.telegram.reconcileIntervalMs)

  const abort = new AbortController()

  await deleteTelegramWebhook()
  console.log("[bot] polling mode — getUpdates (development only)")
  startPolling(abort.signal)
  const shutdown = async () => {
    abort.abort()
    clearInterval(reconcileTimer)
    await Promise.all([disconnectDB().catch(() => {}), disconnectPlatformDB().catch(() => {})])
    console.log("[bot] stopped")
    process.exit(0)
  }
  process.on("SIGINT", shutdown)
  process.on("SIGTERM", shutdown)

  await new Promise((resolve) => {
    abort.signal.addEventListener("abort", resolve, { once: true })
  })
}

/** node src/bot/telegram-bot.js — да; import из API — нет; PM2 — да (argv[1] = ProcessContainerFork.js). */
function shouldStartBot() {
  const modulePath = fileURLToPath(import.meta.url)
  const entry = process.argv[1]
  if (entry) {
    if (import.meta.url === pathToFileURL(entry).href) return true
    if (path.resolve(entry) === modulePath) return true
  }
  const pmExec = process.env.pm_exec_path
  if (pmExec && path.resolve(pmExec) === modulePath) return true
  return process.env.name === "ielts-bot"
}

if (shouldStartBot()) {
  main().catch((err) => {
    console.error("[bot] fatal:", err.message)
    process.exit(1)
  })
}
