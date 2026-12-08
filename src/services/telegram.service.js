/**
 * Telegram yuborish + ota-onalar uchun xabar tuzish (umumiy modul).
 *
 * Bu modulni HAM backend (darhol yuborish uchun), HAM bot jarayoni (buyruqlar va
 * zaxira reconcile uchun) ishlatadi. Shu tariqa xabar formati bitta joyda turadi.
 *
 * Dublikatlardan himoya: har bir bildirishnoma har bir chatga ATIGA BIR MARTA
 * yuboriladi. Yuborishdan oldin `deliveredChatIds` ga chatId atomar qo'shiladi;
 * agar allaqachon bo'lsa (yoki boshqa jarayon ulgurgan bo'lsa) — yuborilmaydi.
 */
import { env } from "../config/env.js"
import { Notification } from "../models/Notification.js"
import { ParentLink } from "../models/ParentLink.js"
import { TelegramChatPref } from "../models/TelegramChatPref.js"
import { User } from "../models/User.js"
import { Submission } from "../models/Submission.js"
import { Homework } from "../models/Homework.js"
import {
  DEFAULT_LANG,
  btn,
  copy,
  fmtDateLong,
  menuKeyboard,
  roleKeyboard,
  statusPlain,
  subjectLabel as subjectLabelLocalized,
} from "../bot/telegram-copy.js"

const API = `https://api.telegram.org/bot${env.telegram.botToken}`
const TG_TIMEOUT_MS = Number(process.env.TELEGRAM_API_TIMEOUT_MS ?? 15_000)
const KEYBOARD_CACHE_TTL_MS = 60_000

let reconcileRunning = false
const keyboardCache = new Map() // chatId -> { linked, lang, expiresAt }

// ─── Telegram API ─────────────────────────────────────────────────────────────
export async function tg(method, body, { signal, timeoutMs = TG_TIMEOUT_MS } = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  if (signal) {
    if (signal.aborted) controller.abort()
    else signal.addEventListener("abort", () => controller.abort(), { once: true })
  }
  try {
    const res = await fetch(`${API}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    })
    const data = await res.json()
    if (!data.ok) throw new Error(`Telegram ${method} failed: ${data.description}`)
    return data.result
  } finally {
    clearTimeout(timer)
  }
}

export function sendMessage(chatId, text, extra = {}) {
  return tg("sendMessage", {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    disable_web_page_preview: true,
    ...extra,
  })
}

// ─── Doimiy pastki menyu (reply keyboard) ─────────────────────────────────────
/** @deprecated Prefer btn("student", lang) — kept for imports that compare labels. */
export const BTN_STUDENT = btn("student", DEFAULT_LANG)
export const BTN_PARENT = btn("parent", DEFAULT_LANG)
export const BTN_ORG = btn("org", DEFAULT_LANG)
export const BTN_TASKS = btn("tasks", DEFAULT_LANG)
export const BTN_RESULTS = btn("results", DEFAULT_LANG)
export const BTN_CHILDREN = btn("children", DEFAULT_LANG)
export const BTN_HELP = btn("help", DEFAULT_LANG)
export const BTN_CONTACT = btn("contact", DEFAULT_LANG)

/** Yangi foydalanuvchi — rol tanlash + yordam. */
export const ROLE_KEYBOARD = roleKeyboard(DEFAULT_LANG)

/** Ulangan ota-ona — navigatsiya + telefon ulashish. */
export const MENU_KEYBOARD = menuKeyboard(DEFAULT_LANG)

/** @deprecated Use resolveMenuCommand from telegram-copy. */
export const MENU_BUTTONS = {
  [BTN_TASKS]: "/vazifalar",
  [BTN_RESULTS]: "/natijalar",
  [BTN_CHILDREN]: "/farzandlarim",
  [BTN_HELP]: "/yordam",
}

/** Chat holatiga qarab doimiy klaviaturani qaytaradi (qisqa TTL kesh). */
export async function getKeyboardForChat(chatId, lang = DEFAULT_LANG) {
  const key = String(chatId)
  const cached = keyboardCache.get(key)
  if (cached && cached.expiresAt > Date.now() && cached.lang === lang) {
    return cached.linked ? menuKeyboard(lang) : roleKeyboard(lang)
  }
  const linked = await ParentLink.exists({ chatId: key })
  keyboardCache.set(key, {
    linked: Boolean(linked),
    lang,
    expiresAt: Date.now() + KEYBOARD_CACHE_TTL_MS,
  })
  return linked ? menuKeyboard(lang) : roleKeyboard(lang)
}

/** ParentLink o'zgarganda keshni tozalash. */
export function invalidateKeyboardCache(chatId) {
  if (chatId != null) keyboardCache.delete(String(chatId))
  else keyboardCache.clear()
}

/** Xabar yuboradi va doimiy menyuni biriktiradi (agar boshqa markup berilmagan bo'lsa). */
export async function sendMessageWithMenu(chatId, text, extra = {}, lang = DEFAULT_LANG) {
  const markup = extra.reply_markup ?? (await getKeyboardForChat(chatId, lang))
  return sendMessage(chatId, text, { ...extra, reply_markup: markup })
}

// ─── Matn yordamchilari ─────────────────────────────────────────────────────────
export function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
}

export function fmtDate(date) {
  if (!date) return "—"
  const d = new Date(date)
  const pad = (n) => String(n).padStart(2, "0")
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`
}

/** ISO yoki Date → localized long date. */
export function fmtDateUzLong(date, lang = DEFAULT_LANG) {
  return fmtDateLong(date, lang)
}

/** Sarlavha + qatorlardan toza "karta" tuzish (bo'sh qatorlar tashlanadi). */
export function card(title, lines = []) {
  return [title, ...lines.filter(Boolean)].join("\n")
}

/** @deprecated Decorative subject emoji removed from UX copy. */
export const SUBJECT_EMOJI = {
  reading: "",
  listening: "",
  writing: "",
  speaking: "",
  grammar: "",
  vocabulary: "",
}

export function subjectLabel(subject, lang = DEFAULT_LANG) {
  return subjectLabelLocalized(subject, lang)
}

export const STATUS_UZ = {
  pending: statusPlain("pending", DEFAULT_LANG),
  in_progress: statusPlain("in_progress", DEFAULT_LANG),
  submitted: statusPlain("submitted", DEFAULT_LANG),
  graded: statusPlain("graded", DEFAULT_LANG),
}

function joinLines(lines) {
  return lines.filter((line) => line !== null && line !== undefined).join("\n")
}

/** Bitta bildirishnomadan ota-ona uchun toza karta tuzish. */
export function parentNotificationText(childName, note, lang = DEFAULT_LANG) {
  const d = note.data ?? {}
  const taskName =
    d.homeworkTitle ??
    (note.title?.includes(":") ? note.title.split(":").slice(1).join(":").trim() : note.title)

  const child = copy.childLabel(lang, esc(childName))
  const subjLine = d.subject ? copy.subjectLine(lang, esc(subjectLabel(d.subject, lang))) : null
  const taskLine = taskName ? copy.taskLine(lang, esc(taskName)) : null

  switch (note.type) {
    case "homework": {
      const due = d.dueAt ? copy.dueLine(lang, esc(fmtDate(d.dueAt))) : null
      const status = copy.statusDetail(lang, statusPlain(d.status, lang))
      return joinLines([copy.newHomework(lang), "", child, subjLine, taskLine, due, status])
    }
    case "result": {
      const isCompleted = d.status === "submitted" || /complete/i.test(note.title ?? "")
      const head = isCompleted ? copy.homeworkCompleted(lang) : copy.homeworkGraded(lang)
      const score =
        typeof d.score === "number"
          ? copy.scoreLine(lang, d.score.toFixed(1))
          : (() => {
              const m = (note.message ?? "").match(/(\d(?:\.\d)?)/)
              return m ? copy.scoreLine(lang, m[1]) : null
            })()
      const correct =
        typeof d.correctCount === "number" && typeof d.totalQuestions === "number"
          ? copy.correctLine(lang, d.correctCount, d.totalQuestions)
          : null
      return joinLines([head, "", child, subjLine, taskLine, score, correct])
    }
    case "reminder":
      return joinLines([copy.reminder(lang), "", child, subjLine, taskLine])
    case "achievement":
      return joinLines([copy.achievement(lang), "", child, subjLine, taskLine])
    case "entry_test":
      return joinLines([copy.entryTest(lang), "", child, subjLine, taskLine])
    case "attendance": {
      const dateLine = d.lessonDate
        ? copy.attendanceDate(lang, esc(fmtDateLong(d.lessonDate, lang)))
        : null
      const statusLine = copy.attendanceStatus(lang, d.status, esc(childName))
      const canceledLine = d.canceled ? copy.attendanceCanceled(lang) : null
      return joinLines([
        copy.attendanceHeader(lang),
        "",
        statusLine,
        dateLine ? "" : null,
        dateLine,
        canceledLine,
      ])
    }
    case "system":
      if (d.toParents) {
        const body = note.message?.trim() ? esc(note.message.trim()) : null
        const title = esc(note.title || copy.genericMessage(lang).replace(/<\/?b>/g, ""))
        return joinLines([`<b>${title}</b>`, "", child, body])
      }
      return joinLines([copy.genericMessage(lang), "", child, subjLine, taskLine])
    default:
      return joinLines([copy.genericMessage(lang), "", child, subjLine, taskLine])
  }
}

/**
 * O'quvchining hali bajarilmagan (pending / in_progress) vazifalari ro'yxati.
 * Bajarilgan vazifa haqidagi xabar oxiriga qo'shiladi.
 */
async function remainingTasksBlock(studentId, lang = DEFAULT_LANG) {
  const subs = await Submission.find({
    studentId,
    status: { $in: ["pending", "in_progress"] },
  }).lean()
  if (subs.length === 0) return copy.remainingNone(lang)

  const hwById = new Map(
    (await Homework.find({ _id: { $in: subs.map((s) => s.homeworkId) } }).lean()).map((h) => [
      h._id,
      h,
    ]),
  )
  const items = subs
    .map((s) => hwById.get(s.homeworkId))
    .filter(Boolean)
    .sort((a, b) => new Date(a.dueAt) - new Date(b.dueAt))
    .map((hw) => copy.remainingItem(lang, esc(hw.title), fmtDate(hw.dueAt)))

  if (items.length === 0) return copy.remainingNone(lang)
  return joinLines([copy.remainingHeader(lang, items.length), ...items])
}

/**
 * Bildirishnoma matnini tuzadi. Vazifa bajarilgani haqidagi xabarga qo'shimcha
 * "Qolgan vazifalar" ro'yxati biriktiriladi (DB dan joriy holat bo'yicha).
 */
async function composeMessage(childName, note, lang = DEFAULT_LANG) {
  const base = parentNotificationText(childName, note, lang)
  const isCompletedResult =
    note.type === "result" &&
    (note.data?.status === "submitted" || /complete/i.test(note.title ?? ""))
  if (!isCompletedResult || !note.studentId) return base
  const remaining = await remainingTasksBlock(note.studentId, lang)
  return `${base}\n\n${remaining}`
}

/** Staff manual push and org broadcasts — app + FCM only, not parents' Telegram. */
export function shouldDeliverTelegram(note) {
  if (!note) return false
  const d = note.data ?? {}
  // Explicit staff → parent Telegram messages.
  if (d.toParents) return true
  if (d.sentBy) return false
  if (d.broadcast) return false
  return true
}

// ─── Yetkazib berish (idempotent) ────────────────────────────────────────────
/**
 * Bitta chatga bitta bildirishnomani ATIGA BIR MARTA yuboradi.
 * Avval atomar "egallab olamiz" (deliveredChatIds ga qo'shamiz); faqat shu
 * jarayon egallasa — yuboramiz. Shu bois bir nechta jarayon (backend + bot)
 * baravar ishlasa ham dublikat bo'lmaydi.
 */
async function deliverToChat(chatId, childName, note, lang = DEFAULT_LANG) {
  const claim = await Notification.updateOne(
    { _id: note._id, deliveredChatIds: { $ne: chatId } },
    { $addToSet: { deliveredChatIds: chatId } },
  )
  if (claim.modifiedCount !== 1) return // boshqa jarayon allaqachon yubordi
  try {
    await sendMessage(chatId, await composeMessage(childName, note, lang), {
      reply_markup: await getKeyboardForChat(chatId, lang),
    })
  } catch (err) {
    // Yuborilmadi — keyingi reconcile qayta urinishi uchun belgini qaytaramiz.
    await Notification.updateOne({ _id: note._id }, { $pull: { deliveredChatIds: chatId } }).catch(
      () => {},
    )
    throw err
  }
}

/**
 * Yangi bildirishnomani shu o'quvchini kuzatayotgan barcha ota-ona chatlariga
 * darhol yuboradi (notify() dan chaqiriladi).
 */
async function langByChatIds(chatIds) {
  const ids = [...new Set(chatIds.map(String))]
  if (ids.length === 0) return new Map()
  const prefs = await TelegramChatPref.find({ chatId: { $in: ids } }).select("chatId lang").lean()
  return new Map(
    prefs
      .filter((p) => p.lang === "ru" || p.lang === "uz")
      .map((p) => [String(p.chatId), p.lang]),
  )
}

export async function deliverNotification(note) {
  if (!env.telegram.botToken || !note?.studentId) return
  if (!shouldDeliverTelegram(note)) return

  const [student, links] = await Promise.all([
    User.findById(note.studentId).select("name").lean(),
    ParentLink.find({ studentId: note.studentId }).lean(),
  ])
  if (links.length === 0) return

  const langs = await langByChatIds(links.map((l) => l.chatId))
  const childName = student?.name ?? copy.defaultChildName(DEFAULT_LANG)
  const notifiedAt = note.createdAt ?? new Date()

  await Promise.all(
    links.map(async (link) => {
      try {
        const lang = langs.get(String(link.chatId)) ?? DEFAULT_LANG
        await deliverToChat(link.chatId, childName, note, lang)
        await ParentLink.updateOne({ _id: link._id }, { lastNotifiedAt: notifiedAt })
      } catch (err) {
        console.error(`[tg] deliver ${note._id} to ${link.chatId}:`, err.message)
      }
    }),
  )
}

/**
 * Yuborilmagan bildirishnomalarni qayta urinish (zaxira reconcile).
 * Har bir ParentLink uchun `lastNotifiedAt` dan keyingi, shu chatga hali
 * yetkazilmagan xabarlarni ketma-ket yuboradi.
 */
export async function reconcilePending(limitPerLink = 20) {
  if (!env.telegram.botToken || reconcileRunning) return
  reconcileRunning = true
  try {
    const links = await ParentLink.find({}).lean()
    const langs = await langByChatIds(links.map((l) => l.chatId))
    for (const link of links) {
      const notes = await Notification.find({
        studentId: link.studentId,
        createdAt: { $gt: link.lastNotifiedAt },
        deliveredChatIds: { $ne: link.chatId },
      })
        .sort({ createdAt: 1 })
        .limit(limitPerLink)
        .lean()

      if (notes.length === 0) continue

      const student = await User.findById(link.studentId).select("name").lean()
      const lang = langs.get(String(link.chatId)) ?? DEFAULT_LANG
      const childName = student?.name ?? copy.defaultChildName(lang)

      for (const note of notes) {
        if (!shouldDeliverTelegram(note)) {
          await Notification.updateOne(
            { _id: note._id },
            { $addToSet: { deliveredChatIds: link.chatId } },
          )
          await ParentLink.updateOne({ _id: link._id }, { lastNotifiedAt: note.createdAt })
          continue
        }
        try {
          await deliverToChat(link.chatId, childName, note, lang)
          await ParentLink.updateOne({ _id: link._id }, { lastNotifiedAt: note.createdAt })
        } catch (err) {
          console.error(`[tg] reconcile ${note._id} to ${link.chatId}:`, err.message)
          break
        }
      }
    }
  } finally {
    reconcileRunning = false
  }
}

/** Zaxira reconcile — faqat backend jarayonida (webhook rejimida). */
export function startReconcileTimer() {
  if (!env.telegram.botToken) return () => {}
  reconcilePending().catch((err) => console.error("[tg] reconcile error:", err.message))
  const timer = setInterval(() => {
    reconcilePending().catch((err) => console.error("[tg] reconcile error:", err.message))
  }, env.telegram.reconcileIntervalMs)
  return () => clearInterval(timer)
}
