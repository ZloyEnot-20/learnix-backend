/**
 * Learnix Telegram bot copy — UX texts in Uzbek and Russian.
 * parse_mode: HTML. Escape dynamic values with esc() before interpolation.
 */

export const DEFAULT_LANG = "uz"
export const SUPPORTED_LANGS = ["uz", "ru"]

/** Fixed labels for language choice (same in both UIs). */
export const LANG_CHOICE = {
  ru: "Русский",
  uz: "O'zbekcha",
}

/** @param {string | undefined | null} languageCode Telegram language_code */
export function resolveLang(languageCode) {
  if (!languageCode) return DEFAULT_LANG
  const code = String(languageCode).toLowerCase()
  if (code.startsWith("ru")) return "ru"
  if (code.startsWith("uz")) return "uz"
  return DEFAULT_LANG
}

/** @param {string | undefined | null} value */
export function normalizeBotLang(value) {
  if (!value) return null
  const code = String(value).toLowerCase()
  if (code === "ru" || code.startsWith("ru")) return "ru"
  if (code === "uz" || code.startsWith("uz")) return "uz"
  return null
}

/** @param {string | undefined | null} text */
export function matchLangChoice(text) {
  const value = String(text ?? "").trim()
  if (value === LANG_CHOICE.ru) return "ru"
  if (value === LANG_CHOICE.uz) return "uz"
  return null
}

function pick(lang, dict) {
  return dict[lang] ?? dict[DEFAULT_LANG]
}

// ─── Reply keyboard labels (no decorative emoji) ───────────────────────────────
export const BTN = {
  student: { uz: "Men o'quvchiman", ru: "Я ученик" },
  parent: { uz: "Men ota-onaman", ru: "Я родитель" },
  org: { uz: "Men tashkilotman", ru: "Я представитель организации" },
  apply: { uz: "O'qishga ariza", ru: "Заявка на обучение" },
  tasks: { uz: "Vazifalar", ru: "Задания" },
  results: { uz: "Natijalar", ru: "Результаты" },
  children: { uz: "Farzandlarim", ru: "Мои дети" },
  help: { uz: "Yordam", ru: "Помощь" },
  contact: { uz: "Telefon raqamni ulashish", ru: "Поделиться номером телефона" },
  language: { uz: "Til", ru: "Язык" },
  skip: { uz: "O'tkazib yuborish", ru: "Пропустить" },
  cancel: { uz: "Bekor qilish", ru: "Отмена" },
  confirm: { uz: "Tasdiqlash", ru: "Подтвердить" },
}

/** Legacy labels (emoji) — keep matching so old keyboards still work. */
const BTN_LEGACY = {
  student: "👨‍🎓 Men o'quvchiman",
  parent: "👨‍👩‍👧 Men ota-onaman",
  org: "🏢 Men tashkilotman",
  apply: "📝 O'qishga ariza",
  tasks: "📋 Vazifalar",
  results: "📊 Natijalar",
  children: "👨‍👩‍👧 Farzandlarim",
  help: "ℹ️ Yordam",
  contact: "📱 Telefon raqamni ulashish",
  language: "🌐 Til",
  skip: "⏭ O'tkazib yuborish",
  cancel: "❌ Bekor qilish",
  confirm: "✅ Tasdiqlash",
}

export function btn(key, lang = DEFAULT_LANG) {
  return pick(lang, BTN[key])
}

export function allBtnLabels(key) {
  return [...new Set([BTN[key].uz, BTN[key].ru, BTN_LEGACY[key]].filter(Boolean))]
}

export function matchBtn(text, key) {
  return allBtnLabels(key).includes(text)
}

export function roleKeyboard(lang = DEFAULT_LANG) {
  return {
    keyboard: [
      [{ text: btn("apply", lang) }],
      [{ text: btn("student", lang) }],
      [{ text: btn("parent", lang) }],
      [{ text: btn("org", lang) }],
      [{ text: btn("help", lang) }, { text: btn("language", lang) }],
    ],
    resize_keyboard: true,
    is_persistent: true,
  }
}

/** Temporary keyboard while collecting an interest application. */
export function applyCancelKeyboard(lang = DEFAULT_LANG) {
  return {
    keyboard: [[{ text: btn("cancel", lang) }]],
    resize_keyboard: true,
    is_persistent: true,
  }
}

export function applySkipKeyboard(lang = DEFAULT_LANG) {
  return {
    keyboard: [[{ text: btn("skip", lang) }], [{ text: btn("cancel", lang) }]],
    resize_keyboard: true,
    is_persistent: true,
  }
}

export function applyPhoneKeyboard(lang = DEFAULT_LANG) {
  return {
    keyboard: [
      [{ text: btn("contact", lang), request_contact: true }],
      [{ text: btn("cancel", lang) }],
    ],
    resize_keyboard: true,
    is_persistent: true,
  }
}

export function applyConfirmKeyboard(lang = DEFAULT_LANG) {
  return {
    keyboard: [[{ text: btn("confirm", lang) }], [{ text: btn("cancel", lang) }]],
    resize_keyboard: true,
    is_persistent: true,
  }
}

export function menuKeyboard(lang = DEFAULT_LANG) {
  return {
    keyboard: [
      [{ text: btn("tasks", lang) }, { text: btn("results", lang) }],
      [{ text: btn("children", lang) }, { text: btn("apply", lang) }],
      [{ text: btn("help", lang) }, { text: btn("language", lang) }],
      [{ text: btn("contact", lang), request_contact: true }],
    ],
    resize_keyboard: true,
    is_persistent: true,
  }
}

/** Language picker shown on /start (first time) and /til. */
export function languageKeyboard() {
  return {
    keyboard: [[{ text: LANG_CHOICE.ru }, { text: LANG_CHOICE.uz }]],
    resize_keyboard: true,
    is_persistent: true,
  }
}

/** Map any known menu button label → command. */
export function resolveMenuCommand(text) {
  if (matchBtn(text, "tasks")) return "/vazifalar"
  if (matchBtn(text, "results")) return "/natijalar"
  if (matchBtn(text, "children")) return "/farzandlarim"
  if (matchBtn(text, "help")) return "/yordam"
  if (matchBtn(text, "language")) return "/til"
  return null
}

// ─── Subject / status labels ───────────────────────────────────────────────────
const SUBJECT_LABEL = {
  reading: { uz: "O'qish", ru: "Чтение" },
  listening: { uz: "Tinglash", ru: "Аудирование" },
  writing: { uz: "Yozish", ru: "Письмо" },
  speaking: { uz: "Gapirish", ru: "Говорение" },
  grammar: { uz: "Grammatika", ru: "Грамматика" },
  vocabulary: { uz: "Lug'at", ru: "Лексика" },
}

export function subjectLabel(subject, lang = DEFAULT_LANG) {
  const entry = SUBJECT_LABEL[subject]
  if (!entry) return pick(lang, { uz: "Dars", ru: "Предмет" })
  return pick(lang, entry)
}

const STATUS_PLAIN = {
  pending: { uz: "Hali bajarilmagan", ru: "Не начато" },
  in_progress: { uz: "Bajarilmoqda", ru: "В процессе" },
  submitted: { uz: "Bajarildi", ru: "Выполнено" },
  graded: { uz: "Tekshirildi", ru: "Проверено" },
}

export function statusPlain(status, lang = DEFAULT_LANG) {
  const entry = STATUS_PLAIN[status]
  if (!entry) return pick(lang, STATUS_PLAIN.pending)
  return pick(lang, entry)
}

const STATUS_LINE = {
  pending: { uz: "Holat: Boshlanmagan", ru: "Статус: Не начато" },
  in_progress: { uz: "Holat: Bajarilyapti", ru: "Статус: В процессе" },
  submitted: { uz: "Holat: Topshirilgan", ru: "Статус: Сдано" },
  graded: { uz: "Holat: Baholangan", ru: "Статус: Оценено" },
}

export function statusLine(status, lang = DEFAULT_LANG) {
  const entry = STATUS_LINE[status]
  if (!entry) return pick(lang, STATUS_LINE.pending)
  return pick(lang, entry)
}

const MONTHS = {
  uz: [
    "yanvar",
    "fevral",
    "mart",
    "aprel",
    "may",
    "iyun",
    "iyul",
    "avgust",
    "sentabr",
    "oktabr",
    "noyabr",
    "dekabr",
  ],
  ru: [
    "января",
    "февраля",
    "марта",
    "апреля",
    "мая",
    "июня",
    "июля",
    "августа",
    "сентября",
    "октября",
    "ноября",
    "декабря",
  ],
}

export function fmtDateLong(date, lang = DEFAULT_LANG) {
  if (!date) return "—"
  const months = MONTHS[lang] ?? MONTHS.uz
  const iso = String(date).match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (iso) {
    const [, y, m, day] = iso
    const label = `${Number(day)} ${months[Number(m) - 1]} ${y}`
    return lang === "ru" ? label : `${label} yil`
  }
  const d = new Date(date)
  if (Number.isNaN(d.getTime())) return String(date)
  const label = `${d.getUTCDate()} ${months[d.getUTCMonth()]} ${d.getUTCFullYear()}`
  return lang === "ru" ? label : `${label} yil`
}

// ─── Bot command menu ──────────────────────────────────────────────────────────
export function botCommands(lang = DEFAULT_LANG) {
  return pick(lang, {
    uz: [
      { command: "start", description: "Botni ishga tushirish" },
      { command: "vazifalar", description: "Joriy vazifalar" },
      { command: "natijalar", description: "Oxirgi natijalar" },
      { command: "farzandlarim", description: "Farzandlar ro'yxati" },
      { command: "til", description: "Tilni tanlash (ru/uz)" },
      { command: "yordam", description: "Yordam" },
      { command: "uzish", description: "Kuzatuvni to'xtatish" },
    ],
    ru: [
      { command: "start", description: "Запустить бота" },
      { command: "vazifalar", description: "Текущие задания" },
      { command: "natijalar", description: "Последние результаты" },
      { command: "farzandlarim", description: "Список детей" },
      { command: "til", description: "Выбор языка (ru/uz)" },
      { command: "yordam", description: "Помощь" },
      { command: "uzish", description: "Отключить уведомления" },
    ],
  })
}

// ─── Interactive bot messages ──────────────────────────────────────────────────
export const copy = {
  chooseLanguage() {
    return [
      "<b>Tilni tanlang / Выберите язык</b>",
      "",
      `${LANG_CHOICE.ru} — русский`,
      `${LANG_CHOICE.uz} — o'zbekcha`,
    ].join("\n")
  },

  languageSet(lang = DEFAULT_LANG) {
    return pick(lang, {
      uz: "Til saqlandi: <b>O'zbekcha</b>.",
      ru: "Язык сохранён: <b>русский</b>.",
    })
  },

  help(lang = DEFAULT_LANG) {
    return pick(lang, {
      uz:
        "<b>Buyruqlar</b>\n" +
        "/vazifalar — joriy vazifalar\n" +
        "/natijalar — oxirgi natijalar\n" +
        "/farzandlarim — farzandlar ro'yxati\n" +
        "/til — tilni tanlash\n" +
        "/uzish — kuzatuvni to'xtatish\n" +
        "/yordam — yordam",
      ru:
        "<b>Команды</b>\n" +
        "/vazifalar — текущие задания\n" +
        "/natijalar — последние результаты\n" +
        "/farzandlarim — список детей\n" +
        "/til — выбор языка\n" +
        "/uzish — отключить уведомления\n" +
        "/yordam — помощь",
    })
  },

  welcomeLinked(lang, namesBlock) {
    return pick(lang, {
      uz: [
        "<b>Learnix ga xush kelibsiz</b>",
        "",
        "Ulangan o'quvchilar:",
        namesBlock,
        "",
        "Pastdagi menyu orqali vazifalar va natijalarni ko'rishingiz mumkin.",
        "Yana o'quvchi qo'shish uchun uning taklif kodini yuboring.",
      ].join("\n"),
      ru: [
        "<b>Добро пожаловать в Learnix</b>",
        "",
        "Подключённые ученики:",
        namesBlock,
        "",
        "Через меню ниже вы можете просматривать задания и результаты обучения.",
        "Чтобы добавить ещё одного ученика, отправьте его пригласительный код.",
      ].join("\n"),
    })
  },

  welcomeNew(lang) {
    const student = btn("student", lang)
    const parent = btn("parent", lang)
    const org = btn("org", lang)
    const apply = btn("apply", lang)
    return pick(lang, {
      uz: [
        "<b>Learnix ga xush kelibsiz</b>",
        "",
        "Kim sifatida davom etasiz?",
        "",
        `${apply} — o'qishga qiziqish bildirib, ariza qoldirasiz.`,
        `${student} — login va parol olasiz.`,
        `${parent} — farzandingiz o'qishini kuzatasiz.`,
        `${org} — tashkilot egasi sifatida login va parol olasiz.`,
      ].join("\n"),
      ru: [
        "<b>Добро пожаловать в Learnix</b>",
        "",
        "Выберите роль, чтобы продолжить:",
        "",
        `${apply} — оставьте заявку, если хотите учиться.`,
        `${student} — получите логин и пароль.`,
        `${parent} — следите за обучением ребёнка.`,
        `${org} — получите логин и пароль владельца организации.`,
      ].join("\n"),
    })
  },

  applyAskOrg(lang) {
    return pick(lang, {
      uz: [
        "<b>O'qishga ariza</b>",
        "",
        "O'quv markazi <b>subdomenini</b> yoki nomini yuboring.",
        "Masalan: <code>demo</code>",
      ].join("\n"),
      ru: [
        "<b>Заявка на обучение</b>",
        "",
        "Отправьте <b>субдомен</b> или название учебного центра.",
        "Например: <code>demo</code>",
      ].join("\n"),
    })
  },

  applyOrgNotFound(lang) {
    return pick(lang, {
      uz: "Markaz topilmadi. Subdomen yoki nomni tekshirib, qayta yuboring — yoki bekor qiling.",
      ru: "Центр не найден. Проверьте субдомен или название и отправьте снова — или отмените заявку.",
    })
  },

  applyOrgSet(lang, orgNameHtml) {
    return pick(lang, {
      uz: `Markaz: <b>${orgNameHtml}</b>`,
      ru: `Центр: <b>${orgNameHtml}</b>`,
    })
  },

  applyAskName(lang) {
    return pick(lang, {
      uz: "O'quvchining <b>to'liq ismini</b> yozing.",
      ru: "Напишите <b>полное имя</b> ученика.",
    })
  },

  applyAskPhone(lang) {
    return pick(lang, {
      uz: [
        "O'quvchining <b>telefon raqamini</b> yuboring.",
        "Qulayroq: pastdagi tugma orqali raqamingizni ulashing yoki +998... formatida yozing.",
      ].join("\n"),
      ru: [
        "Отправьте <b>телефон</b> ученика.",
        "Удобнее нажать кнопку ниже и поделиться номером — или напишите в формате +998...",
      ].join("\n"),
    })
  },

  applyBadPhone(lang) {
    return pick(lang, {
      uz: "Telefon raqami noto'g'ri. Masalan: <code>+998901234567</code>",
      ru: "Некорректный телефон. Например: <code>+998901234567</code>",
    })
  },

  applyAskParentName(lang) {
    return pick(lang, {
      uz: "Ota-ona (yoki vasiy) ismini yozing — yoki o'tkazib yuboring.",
      ru: "Напишите имя родителя (или опекуна) — или пропустите шаг.",
    })
  },

  applyAskParentPhone(lang) {
    return pick(lang, {
      uz: "Ota-ona telefonini yozing — yoki o'tkazib yuboring.",
      ru: "Напишите телефон родителя — или пропустите шаг.",
    })
  },

  applyAskInterest(lang) {
    return pick(lang, {
      uz: "Qaysi fan / kursga qiziqasiz? Masalan: Ingliz tili, Matematika.",
      ru: "Какой предмет / курс интересует? Например: Английский, Математика.",
    })
  },

  applyAskNotes(lang) {
    return pick(lang, {
      uz: "Qo'shimcha izoh (qulay vaqt, savol) — yoki o'tkazib yuboring.",
      ru: "Дополнительный комментарий (удобное время, вопрос) — или пропустите.",
    })
  },

  applySummary(lang, fields) {
    const lines = [
      pick(lang, { uz: "<b>Arizani tekshiring</b>", ru: "<b>Проверьте заявку</b>" }),
      "",
      pick(lang, { uz: `Markaz: <b>${fields.orgNameHtml}</b>`, ru: `Центр: <b>${fields.orgNameHtml}</b>` }),
      pick(lang, { uz: `O'quvchi: <b>${fields.nameHtml}</b>`, ru: `Ученик: <b>${fields.nameHtml}</b>` }),
      pick(lang, { uz: `Telefon: <b>${fields.phoneHtml}</b>`, ru: `Телефон: <b>${fields.phoneHtml}</b>` }),
    ]
    if (fields.parentNameHtml) {
      lines.push(
        pick(lang, {
          uz: `Ota-ona: <b>${fields.parentNameHtml}</b>`,
          ru: `Родитель: <b>${fields.parentNameHtml}</b>`,
        }),
      )
    }
    if (fields.parentPhoneHtml) {
      lines.push(
        pick(lang, {
          uz: `Ota-ona tel.: <b>${fields.parentPhoneHtml}</b>`,
          ru: `Тел. родителя: <b>${fields.parentPhoneHtml}</b>`,
        }),
      )
    }
    if (fields.interestHtml) {
      lines.push(
        pick(lang, {
          uz: `Qiziqish: <b>${fields.interestHtml}</b>`,
          ru: `Интерес: <b>${fields.interestHtml}</b>`,
        }),
      )
    }
    if (fields.notesHtml) {
      lines.push(
        pick(lang, {
          uz: `Izoh: ${fields.notesHtml}`,
          ru: `Комментарий: ${fields.notesHtml}`,
        }),
      )
    }
    lines.push(
      "",
      pick(lang, {
        uz: "Hammasi to'g'ri bo'lsa — <b>Tasdiqlash</b> ni bosing.",
        ru: "Если всё верно — нажмите <b>Подтвердить</b>.",
      }),
    )
    return lines.join("\n")
  },

  applySubmitted(lang, orgNameHtml) {
    return pick(lang, {
      uz: [
        "<b>Ariza qabul qilindi</b>",
        "",
        `${orgNameHtml} markazi tez orada bog'lanadi.`,
        "Rahmat!",
      ].join("\n"),
      ru: [
        "<b>Заявка принята</b>",
        "",
        `Центр ${orgNameHtml} скоро свяжется с вами.`,
        "Спасибо!",
      ].join("\n"),
    })
  },

  applyCancelled(lang) {
    return pick(lang, {
      uz: "Ariza bekor qilindi. Kerak bo'lsa, menyudan qayta boshlashingiz mumkin.",
      ru: "Заявка отменена. При необходимости начните снова из меню.",
    })
  },

  applyError(lang) {
    return pick(lang, {
      uz: "Arizani saqlab bo'lmadi. Keyinroq qayta urinib ko'ring.",
      ru: "Не удалось сохранить заявку. Попробуйте позже.",
    })
  },

  applyNeedName(lang) {
    return pick(lang, {
      uz: "Ism kamida 2 belgidan iborat bo'lishi kerak.",
      ru: "Имя должно быть не короче 2 символов.",
    })
  },

  needLink(lang) {
    return pick(lang, {
      uz: "Avval farzandingizni ulang — markaz bergan <b>taklif kodini</b> yuboring.",
      ru: "Сначала привяжите ученика — отправьте <b>пригласительный код</b>, выданный учебным центром.",
    })
  },

  childrenList(lang, namesBlock) {
    return pick(lang, {
      uz: ["<b>Farzandlar</b>", "", namesBlock].join("\n"),
      ru: ["<b>Мои дети</b>", "", namesBlock].join("\n"),
    })
  },

  childLinkedSince(lang, nameHtml, since) {
    return pick(lang, {
      uz: `• <b>${nameHtml}</b>\n  ${since} dan beri`,
      ru: `• <b>${nameHtml}</b>\n  с ${since}`,
    })
  },

  unlinked(lang) {
    return pick(lang, {
      uz: ["<b>Kuzatuv to'xtatildi</b>", "", "Qayta ulanish uchun taklif kodini yuboring."].join(
        "\n",
      ),
      ru: [
        "<b>Уведомления отключены</b>",
        "",
        "Чтобы снова получать обновления, отправьте пригласительный код.",
      ].join("\n"),
    })
  },

  unknownCommand(lang) {
    return pick(lang, {
      uz: `Noma'lum buyruq.\n\n${this.help("uz")}`,
      ru: `Неизвестная команда.\n\n${this.help("ru")}`,
    })
  },

  roleStudent(lang) {
    return pick(lang, {
      uz: [
        "<b>O'quvchi</b>",
        "",
        "Markaz bergan <b>6 xonali kodni</b> yuboring.",
        "Misol: <code>048213</code>",
        "",
        "Kod tasdiqlansa, login va parolingizni yuboramiz.",
      ].join("\n"),
      ru: [
        "<b>Ученик</b>",
        "",
        "Отправьте <b>6-значный код</b>, выданный учебным центром.",
        "Пример: <code>048213</code>",
        "",
        "После подтверждения мы отправим логин и пароль.",
      ].join("\n"),
    })
  },

  roleParent(lang) {
    return pick(lang, {
      uz: [
        "<b>Ota-ona</b>",
        "",
        "Markaz bergan <b>8 belgilik taklif kodini</b> yuboring.",
        "Misol: <code>QK7M2P9D</code>",
      ].join("\n"),
      ru: [
        "<b>Родитель</b>",
        "",
        "Отправьте <b>пригласительный код из 8 символов</b>, выданный учебным центром.",
        "Пример: <code>QK7M2P9D</code>",
      ].join("\n"),
    })
  },

  roleOrg(lang) {
    return pick(lang, {
      uz: [
        "<b>Tashkilot</b>",
        "",
        "Platforma bergan <b>6 xonali tasdiqlash kodini</b> yuboring.",
        "Misol: <code>048213</code>",
        "",
        "Kod tasdiqlansa, tashkilot login va parolini yuboramiz.",
      ].join("\n"),
      ru: [
        "<b>Организация</b>",
        "",
        "Отправьте <b>6-значный код подтверждения</b> от платформы.",
        "Пример: <code>048213</code>",
        "",
        "После подтверждения мы отправим логин и пароль организации.",
      ].join("\n"),
    })
  },

  tooManyAttempts(lang) {
    return pick(lang, {
      uz: "Juda ko'p urinish. Bir daqiqadan so'ng qayta urinib ko'ring.",
      ru: "Слишком много попыток. Подождите минуту и попробуйте снова.",
    })
  },

  chooseRoleForClaim(lang) {
    const student = btn("student", lang)
    const org = btn("org", lang)
    return pick(lang, {
      uz: [
        "<b>Avval rolni tanlang</b>",
        "",
        "6 xonali kodni yuborishdan oldin tanlang:",
        `${student} — o'quvchi sifatida`,
        `${org} — tashkilot egasi sifatida`,
      ].join("\n"),
      ru: [
        "<b>Сначала выберите роль</b>",
        "",
        "Перед отправкой 6-значного кода выберите:",
        `${student} — как ученик`,
        `${org} — как владелец организации`,
      ].join("\n"),
    })
  },

  // Student claim
  claimBadFormat(lang) {
    return pick(lang, {
      uz: [
        "<b>Noto'g'ri format</b>",
        "",
        "Kod 6 ta raqamdan iborat bo'lishi kerak.",
        "Misol: <code>048213</code>",
        "",
        "Tekshirib, qayta yuboring.",
      ].join("\n"),
      ru: [
        "<b>Неверный формат кода</b>",
        "",
        "Код должен содержать 6 цифр.",
        "Пример: <code>048213</code>",
        "",
        "Проверьте код и отправьте его ещё раз.",
      ].join("\n"),
    })
  },

  claimNotFound(lang) {
    return pick(lang, {
      uz: "Bunday kod topilmadi yoki allaqachon ishlatilgan. Markazga murojaat qiling.",
      ru: "Код не найден или уже использован. Обратитесь в учебный центр.",
    })
  },

  claimExpired(lang) {
    return pick(lang, {
      uz: "Bu kodning muddati tugagan. Markazdan yangi kod so'rang.",
      ru: "Срок действия кода истёк. Запросите новый код в учебном центре.",
    })
  },

  claimStudentMissing(lang) {
    return pick(lang, {
      uz: "Bu kodga bog'langan o'quvchi topilmadi. Markazga murojaat qiling.",
      ru: "Ученик, связанный с этим кодом, не найден. Обратитесь в учебный центр.",
    })
  },

  claimCredentials(lang, { nameHtml, loginHtml, passwordHtml }) {
    return pick(lang, {
      uz: [
        "<b>Kirish ma'lumotlari</b>",
        "",
        nameHtml,
        `Login: <code>${loginHtml}</code>`,
        `Parol: <code>${passwordHtml}</code>`,
        "",
        "Saytga shu login va parol bilan kiring. Parolni hech kimga bermang.",
      ].join("\n"),
      ru: [
        "<b>Данные для входа</b>",
        "",
        nameHtml,
        `Логин: <code>${loginHtml}</code>`,
        `Пароль: <code>${passwordHtml}</code>`,
        "",
        "Войдите на сайт с этими данными. Никому не сообщайте пароль.",
      ].join("\n"),
    })
  },

  // Invite / parent link
  inviteBadFormat(lang) {
    return pick(lang, {
      uz: [
        "<b>Noto'g'ri format</b>",
        "",
        "Taklif kodi 8 belgidan iborat bo'lishi kerak.",
        "Misol: <code>QK7M2P9D</code>",
        "",
        "Tekshirib, qayta yuboring.",
      ].join("\n"),
      ru: [
        "<b>Неверный формат кода</b>",
        "",
        "Пригласительный код должен содержать 8 символов.",
        "Пример: <code>QK7M2P9D</code>",
        "",
        "Проверьте код и отправьте его ещё раз.",
      ].join("\n"),
    })
  },

  inviteNotFound(lang) {
    return pick(lang, {
      uz: "Bunday taklif kodi topilmadi. Tekshirib, qayta yuboring.",
      ru: "Пригласительный код не найден. Проверьте его и отправьте ещё раз.",
    })
  },

  inviteUsed(lang) {
    return pick(lang, {
      uz: "Bu kod allaqachon ishlatilgan. Markazdan yangi kod so'rang.",
      ru: "Этот код уже использован. Запросите новый код в учебном центре.",
    })
  },

  inviteExpired(lang) {
    return pick(lang, {
      uz: "Bu kodning muddati tugagan. Markazdan yangi kod so'rang.",
      ru: "Срок действия кода истёк. Запросите новый код в учебном центре.",
    })
  },

  inviteStudentMissing(lang) {
    return pick(lang, {
      uz: "Bu kodga bog'langan o'quvchi topilmadi. Markazga murojaat qiling.",
      ru: "Ученик, связанный с этим кодом, не найден. Обратитесь в учебный центр.",
    })
  },

  alreadyLinked(lang, nameHtml) {
    return pick(lang, {
      uz: `Siz allaqachon <b>${nameHtml}</b> ni kuzatyapsiz.`,
      ru: `Вы уже следите за обучением ученика <b>${nameHtml}</b>.`,
    })
  },

  linkError(lang) {
    return pick(lang, {
      uz: "Ulanishda xatolik yuz berdi. Birozdan so'ng qayta urinib ko'ring yoki markazga murojaat qiling.",
      ru: "Не удалось привязать ученика. Попробуйте позже или обратитесь в учебный центр.",
    })
  },

  linked(lang, nameHtml, contactBtn) {
    return pick(lang, {
      uz: [
        "<b>O'quvchi qo'shildi</b>",
        "",
        `Endi siz <b>${nameHtml}</b> o'qishini kuzatishingiz mumkin.`,
        "",
        `Ro'yxatdan o'tishni yakunlash uchun pastdagi «${contactBtn}» tugmasi orqali telefon raqamingizni ulashing.`,
      ].join("\n"),
      ru: [
        "<b>Ребёнок добавлен</b>",
        "",
        `Теперь вы можете следить за обучением <b>${nameHtml}</b>.`,
        "",
        `Для завершения регистрации поделитесь номером телефона с помощью кнопки «${contactBtn}» ниже.`,
      ].join("\n"),
    })
  },

  // Contact
  contactNotOwn(lang) {
    return pick(lang, {
      uz: "Faqat <b>o'zingizning</b> telefon raqamingizni ulashing.",
      ru: "Поделитесь только <b>своим</b> номером телефона.",
    })
  },

  contactNeedLink(lang) {
    return pick(lang, {
      uz: "Avval taklif kodini yuborib, farzandingizni ulang.",
      ru: "Сначала отправьте пригласительный код и привяжите ученика.",
    })
  },

  contactSaved(lang) {
    return pick(lang, {
      uz: "Telefon raqamingiz saqlandi.",
      ru: "Номер телефона сохранён.",
    })
  },

  // Tasks / results
  tasksHeader(lang, childNameHtml) {
    return pick(lang, {
      uz: `<b>Vazifalar</b> · ${childNameHtml}`,
      ru: `<b>Задания</b> · ${childNameHtml}`,
    })
  },

  tasksEmpty(lang) {
    return pick(lang, {
      uz: "Faol vazifa yo'q.",
      ru: "Сейчас нет активных заданий.",
    })
  },

  taskDue(lang, dateStr) {
    return pick(lang, {
      uz: `Topshirish muddati: ${dateStr}`,
      ru: `Срок сдачи: ${dateStr}`,
    })
  },

  resultsHeader(lang, childNameHtml) {
    return pick(lang, {
      uz: `<b>Natijalar</b> · ${childNameHtml}`,
      ru: `<b>Результаты</b> · ${childNameHtml}`,
    })
  },

  resultsEmpty(lang) {
    return pick(lang, {
      uz: [
        "Hali e'lon qilingan natija yo'q.",
        "",
        "Tekshiruvdan so'ng bu yerda baholar va statistika paydo bo'ladi.",
      ].join("\n"),
      ru: [
        "Пока нет опубликованных результатов.",
        "",
        "После проверки выполненных заданий здесь появятся оценки и статистика обучения.",
      ].join("\n"),
    })
  },

  scoreLine(lang, score) {
    return pick(lang, {
      uz: `Ball: <b>${score}</b>`,
      ru: `Оценка: <b>${score}</b>`,
    })
  },

  correctLine(lang, correct, total) {
    return pick(lang, {
      uz: `To'g'ri javoblar: ${correct}/${total}`,
      ru: `Верных ответов: ${correct}/${total}`,
    })
  },

  fallbackTaskTitle(lang) {
    return pick(lang, { uz: "Vazifa", ru: "Задание" })
  },

  // Owner claim
  ownerBadFormat(lang) {
    return pick(lang, {
      uz: [
        "<b>Noto'g'ri format</b>",
        "",
        "Kod 6 ta raqamdan iborat bo'lishi kerak.",
        "Misol: <code>048213</code>",
        "",
        "Tekshirib, qayta yuboring.",
      ].join("\n"),
      ru: [
        "<b>Неверный формат кода</b>",
        "",
        "Код должен содержать 6 цифр.",
        "Пример: <code>048213</code>",
        "",
        "Проверьте код и отправьте его ещё раз.",
      ].join("\n"),
    })
  },

  ownerNotFound(lang) {
    return pick(lang, {
      uz: "Bunday kod topilmadi yoki allaqachon ishlatilgan. Platforma administratoriga murojaat qiling.",
      ru: "Код не найден или уже использован. Обратитесь к администратору платформы.",
    })
  },

  ownerExpired(lang) {
    return pick(lang, {
      uz: "Bu kodning muddati tugagan. Platformadan yangi kod so'rang.",
      ru: "Срок действия кода истёк. Запросите новый код у администратора платформы.",
    })
  },

  ownerMissing(lang) {
    return pick(lang, {
      uz: "Tashkilot egasi topilmadi. Platforma administratoriga murojaat qiling.",
      ru: "Владелец организации не найден. Обратитесь к администратору платформы.",
    })
  },

  ownerCredentials(lang, { orgHtml, nameHtml, loginHtml, passwordHtml }) {
    return pick(lang, {
      uz: [
        "<b>Tashkilot kirish ma'lumotlari</b>",
        "",
        orgHtml,
        nameHtml,
        `Login: <code>${loginHtml}</code>`,
        `Parol: <code>${passwordHtml}</code>`,
        "",
        "Saytga shu login va parol bilan kiring. Parolni hech kimga bermang.",
      ].join("\n"),
      ru: [
        "<b>Данные для входа в организацию</b>",
        "",
        orgHtml,
        nameHtml,
        `Логин: <code>${loginHtml}</code>`,
        `Пароль: <code>${passwordHtml}</code>`,
        "",
        "Войдите на сайт с этими данными. Никому не сообщайте пароль.",
      ].join("\n"),
    })
  },

  ownerOrgFallback(lang) {
    return pick(lang, { uz: "tashkilotingiz", ru: "ваша организация" })
  },

  // Parent notifications
  childLabel(lang, nameHtml) {
    return pick(lang, {
      uz: `O'quvchi: <b>${nameHtml}</b>`,
      ru: `Ученик: <b>${nameHtml}</b>`,
    })
  },

  subjectLine(lang, label) {
    return pick(lang, {
      uz: `Fan: ${label}`,
      ru: `Предмет: ${label}`,
    })
  },

  taskLine(lang, titleHtml) {
    return pick(lang, {
      uz: `Vazifa: <b>${titleHtml}</b>`,
      ru: `Задание: <b>${titleHtml}</b>`,
    })
  },

  dueLine(lang, dateHtml) {
    return pick(lang, {
      uz: `Topshirish muddati: <b>${dateHtml}</b>`,
      ru: `Срок сдачи: <b>${dateHtml}</b>`,
    })
  },

  statusDetail(lang, statusText) {
    return pick(lang, {
      uz: `Holat: ${statusText}`,
      ru: `Статус: ${statusText}`,
    })
  },

  newHomework(lang) {
    return pick(lang, {
      uz: "<b>Yangi uy vazifasi</b>",
      ru: "<b>Новое домашнее задание</b>",
    })
  },

  homeworkCompleted(lang) {
    return pick(lang, {
      uz: "<b>Vazifa bajarildi</b>",
      ru: "<b>Задание выполнено</b>",
    })
  },

  homeworkGraded(lang) {
    return pick(lang, {
      uz: "<b>Vazifa tekshirildi</b>",
      ru: "<b>Задание проверено</b>",
    })
  },

  reminder(lang) {
    return pick(lang, {
      uz: "<b>Eslatma</b>",
      ru: "<b>Напоминание</b>",
    })
  },

  achievement(lang) {
    return pick(lang, {
      uz: "<b>Yangi yutuq</b>",
      ru: "<b>Новое достижение</b>",
    })
  },

  entryTest(lang) {
    return pick(lang, {
      uz: "<b>Kirish testi</b>",
      ru: "<b>Входной тест</b>",
    })
  },

  attendanceHeader(lang) {
    return pick(lang, {
      uz: "<b>Davomat</b>",
      ru: "<b>Посещаемость</b>",
    })
  },

  attendanceStatus(lang, status, nameHtml) {
    const map = {
      present: {
        uz: `O'quvchi <b>${nameHtml}</b> darsga keldi.`,
        ru: `Ученик <b>${nameHtml}</b> присутствовал на занятии.`,
      },
      absent: {
        uz: `O'quvchi <b>${nameHtml}</b> darsga kelmadi.`,
        ru: `Ученик <b>${nameHtml}</b> отсутствовал на занятии.`,
      },
      late: {
        uz: `O'quvchi <b>${nameHtml}</b> darsga kechikib keldi.`,
        ru: `Ученик <b>${nameHtml}</b> опоздал на занятие.`,
      },
      excused: {
        uz: `O'quvchi <b>${nameHtml}</b> sababli yo'q deb belgilandi.`,
        ru: `Ученик <b>${nameHtml}</b> отмечен как отсутствующий по уважительной причине.`,
      },
      default: {
        uz: `O'quvchi <b>${nameHtml}</b> uchun davomat belgilandi.`,
        ru: `Для ученика <b>${nameHtml}</b> отмечена посещаемость.`,
      },
    }
    return pick(lang, map[status] ?? map.default)
  },

  attendanceDate(lang, dateHtml) {
    return pick(lang, {
      uz: `Dars sanasi: <b>${dateHtml}</b>`,
      ru: `Дата занятия: <b>${dateHtml}</b>`,
    })
  },

  attendanceCanceled(lang) {
    return pick(lang, {
      uz: "Dars bekor qilindi.",
      ru: "Занятие отменено.",
    })
  },

  systemMessage(lang, titleHtml) {
    return pick(lang, {
      uz: `<b>${titleHtml}</b>`,
      ru: `<b>${titleHtml}</b>`,
    })
  },

  genericMessage(lang) {
    return pick(lang, {
      uz: "<b>Xabar</b>",
      ru: "<b>Сообщение</b>",
    })
  },

  remainingNone(lang) {
    return pick(lang, {
      uz: "Boshqa faol vazifa yo'q.",
      ru: "Других активных заданий нет.",
    })
  },

  remainingHeader(lang, count) {
    return pick(lang, {
      uz: `<b>Qolgan vazifalar (${count})</b>`,
      ru: `<b>Оставшиеся задания (${count})</b>`,
    })
  },

  remainingItem(lang, title, due) {
    return pick(lang, {
      uz: `• ${title} — ${due} gacha`,
      ru: `• ${title} — до ${due}`,
    })
  },

  defaultChildName(lang) {
    return pick(lang, { uz: "O'quvchi", ru: "Ученик" })
  },
}
