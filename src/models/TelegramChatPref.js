import mongoose from "mongoose"
import { uid } from "../utils/ids.js"

/**
 * Preferred Telegram bot UI language per chat (ru | uz).
 * Used for interactive replies and parent push notifications.
 */
const telegramChatPrefSchema = new mongoose.Schema(
  {
    _id: { type: String, default: () => uid("tgpref") },
    chatId: { type: String, required: true, unique: true, index: true },
    lang: { type: String, required: true, enum: ["uz", "ru"], default: "uz" },
    updatedAt: { type: Date, default: Date.now },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false },
)

export const TelegramChatPref = mongoose.model("TelegramChatPref", telegramChatPrefSchema)
