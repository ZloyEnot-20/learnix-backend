export const LOCALES = ["uz", "ru", "en"]
export const DEFAULT_LOCALE = "uz"

export function normalizeLocale(value) {
  if (typeof value !== "string") return DEFAULT_LOCALE
  const locale = value.trim().toLowerCase()
  return LOCALES.includes(locale) ? locale : DEFAULT_LOCALE
}
