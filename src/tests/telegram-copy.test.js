import { describe, it } from "node:test"
import assert from "node:assert/strict"
import {
  resolveLang,
  resolveMenuCommand,
  matchBtn,
  matchLangChoice,
  LANG_CHOICE,
  languageKeyboard,
  btn,
  copy,
  statusLine,
  subjectLabel,
  fmtDateLong,
} from "../bot/telegram-copy.js"

describe("telegram-copy resolveLang", () => {
  it("defaults to uz", () => {
    assert.equal(resolveLang(undefined), "uz")
    assert.equal(resolveLang("en"), "uz")
  })

  it("detects ru and uz", () => {
    assert.equal(resolveLang("ru"), "ru")
    assert.equal(resolveLang("ru-RU"), "ru")
    assert.equal(resolveLang("uz"), "uz")
  })
})

describe("telegram-copy language selection", () => {
  it("matches fixed language choice labels", () => {
    assert.equal(matchLangChoice(LANG_CHOICE.ru), "ru")
    assert.equal(matchLangChoice(LANG_CHOICE.uz), "uz")
    assert.equal(matchLangChoice("English"), null)
  })

  it("exposes bilingual language picker keyboard", () => {
    const kb = languageKeyboard()
    assert.deepEqual(kb.keyboard, [[{ text: "Русский" }, { text: "O'zbekcha" }]])
  })

  it("maps language menu button to /til", () => {
    assert.equal(resolveMenuCommand("Til"), "/til")
    assert.equal(resolveMenuCommand("Язык"), "/til")
    assert.equal(btn("language", "uz"), "Til")
    assert.equal(btn("language", "ru"), "Язык")
  })

  it("chooseLanguage is bilingual", () => {
    const text = copy.chooseLanguage()
    assert.match(text, /Tilni tanlang/)
    assert.match(text, /Выберите язык/)
    assert.match(text, /Русский/)
    assert.match(text, /O'zbekcha/)
  })
})

describe("telegram-copy buttons", () => {
  it("maps menu buttons without emoji", () => {
    assert.equal(btn("tasks", "uz"), "Vazifalar")
    assert.equal(btn("tasks", "ru"), "Задания")
    assert.ok(!btn("tasks", "uz").includes("📋"))
  })

  it("matches legacy emoji buttons", () => {
    assert.equal(matchBtn("📋 Vazifalar", "tasks"), true)
    assert.equal(matchBtn("Vazifalar", "tasks"), true)
    assert.equal(matchBtn("Задания", "tasks"), true)
    assert.equal(resolveMenuCommand("📊 Natijalar"), "/natijalar")
    assert.equal(resolveMenuCommand("Результаты"), "/natijalar")
  })
})

describe("telegram-copy interactive messages", () => {
  it("welcome linked — ru/uz structure", () => {
    const ru = copy.welcomeLinked("ru", "• Test XX")
    const uz = copy.welcomeLinked("uz", "• Test XX")
    assert.match(ru, /Добро пожаловать в Learnix/)
    assert.match(ru, /Подключённые ученики/)
    assert.match(ru, /Test XX/)
    assert.ok(!ru.includes("👋"))
    assert.match(uz, /Learnix ga xush kelibsiz/)
    assert.ok(!uz.includes("👋"))
  })

  it("invite bad format — concrete next step", () => {
    const ru = copy.inviteBadFormat("ru")
    assert.match(ru, /8 символов/)
    assert.match(ru, /QK7M2P9D/)
    assert.ok(!ru.includes("❌"))
  })

  it("linked parent — calm CTA for phone", () => {
    const ru = copy.linked("ru", "Marjona Maqsudova", "Поделиться номером телефона")
    assert.match(ru, /Ребёнок добавлен/)
    assert.match(ru, /Marjona Maqsudova/)
    assert.match(ru, /Поделиться номером телефона/)
    assert.ok(!ru.includes("✅"))
  })

  it("tasks and results headers", () => {
    assert.equal(copy.tasksHeader("ru", "Test XX"), "<b>Задания</b> · Test XX")
    assert.match(copy.resultsEmpty("ru"), /Пока нет опубликованных результатов/)
    assert.match(copy.resultsEmpty("uz"), /Hali e'lon qilingan natija yo'q/)
  })

  it("does not mix languages in a single string", () => {
    const ru = copy.roleParent("ru")
    const uz = copy.roleParent("uz")
    assert.ok(!/[А-Яа-яЁё]/.test(uz))
    assert.match(ru, /Родитель/)
    assert.ok(!ru.includes("Ota-ona"))
    assert.ok(!uz.includes("Родитель"))
  })
})

describe("telegram-copy notification fragments", () => {
  it("attendance is factual without blame", () => {
    const ru = copy.attendanceStatus("ru", "absent", "Marjona")
    assert.match(ru, /отсутствовал/)
    assert.ok(!/плохо| Panиш|накаж/i.test(ru))
    assert.ok(!ru.includes("❌"))
  })

  it("homework / result titles without emoji", () => {
    assert.equal(copy.newHomework("ru"), "<b>Новое домашнее задание</b>")
    assert.equal(copy.homeworkCompleted("uz"), "<b>Vazifa bajarildi</b>")
    assert.ok(!copy.newHomework("uz").includes("📋"))
  })

  it("status and subject labels localized", () => {
    assert.match(statusLine("pending", "ru"), /Не начато/)
    assert.equal(subjectLabel("grammar", "ru"), "Грамматика")
    assert.equal(subjectLabel("grammar", "uz"), "Grammatika")
  })

  it("formats long dates", () => {
    assert.equal(fmtDateLong("2026-11-29", "ru"), "29 ноября 2026")
    assert.equal(fmtDateLong("2026-11-29", "uz"), "29 noyabr 2026 yil")
  })
})

describe("telegram-copy help and commands", () => {
  it("help lists commands", () => {
    assert.match(copy.help("ru"), /\/vazifalar/)
    assert.match(copy.help("uz"), /\/natijalar/)
    assert.match(copy.help("ru"), /\/til/)
    assert.match(copy.help("uz"), /\/til/)
  })
})

describe("telegram-copy apply / interest lead", () => {
  it("exposes apply button on role keyboard", () => {
    assert.equal(matchBtn(btn("apply", "uz"), "apply"), true)
    assert.equal(matchBtn(btn("apply", "ru"), "apply"), true)
    assert.match(copy.welcomeNew("ru"), /Заявка на обучение/)
    assert.match(copy.welcomeNew("uz"), /O'qishga ariza/)
  })

  it("builds bilingual apply summary", () => {
    const ru = copy.applySummary("ru", {
      orgNameHtml: "Demo",
      nameHtml: "Ali",
      phoneHtml: "+998901112233",
      parentNameHtml: "",
      parentPhoneHtml: "",
      interestHtml: "English",
      notesHtml: "",
    })
    assert.match(ru, /Проверьте заявку/)
    assert.match(ru, /Ali/)
    assert.match(ru, /English/)
  })
})
