import { DEFAULT_LOCALE, normalizeLocale } from "../constants/locales.js"

const MESSAGES = {
  forbidden: {
    uz: "Ruxsat yo'q",
    ru: "Нет доступа",
    en: "Forbidden",
  },
  not_found: {
    uz: "Topilmadi",
    ru: "Не найдено",
    en: "Not found",
  },
  validation: {
    uz: "Noto'g'ri ma'lumotlar",
    ru: "Неверные данные",
    en: "Invalid data",
  },
  unauthorized: {
    uz: "Avtorizatsiya talab qilinadi",
    ru: "Требуется авторизация",
    en: "Unauthorized",
  },
}

export function t(locale, key) {
  const loc = normalizeLocale(locale)
  return MESSAGES[key]?.[loc] ?? MESSAGES[key]?.[DEFAULT_LOCALE] ?? key
}

export function messageForCode(code, locale = DEFAULT_LOCALE) {
  return t(locale, code)
}
