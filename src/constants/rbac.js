/**
 * Role-based access catalog (LX-9 / LX-40).
 * Permission strings: `module.action` or `module.action:own` / `module.action:all`.
 * Missing scope means `all` for staff modules, except teacher presets use `:own`.
 */

export const RBAC_MODULES = [
  "leads",
  "students",
  "groups",
  "attendance",
  "homework",
  "payments",
  "expenses",
  "payroll",
  "staff",
  "settings",
]

export const RBAC_ACTIONS = ["view", "create", "update", "delete"]

export const RBAC_SCOPES = ["own", "all"]

export function perm(module, action, scope = "all") {
  if (scope === "all") return `${module}.${action}`
  return `${module}.${action}:${scope}`
}

function allActions(module, scope = "all") {
  return RBAC_ACTIONS.map((action) => perm(module, action, scope))
}

/** Built-in role keys seeded per org. */
export const PRESET_ROLE_KEYS = [
  "owner",
  "director",
  "administrator",
  "accountant",
  "sales",
  "teacher",
]

export const PRESET_ROLES = {
  owner: {
    key: "owner",
    name: "Владелец",
    nameEn: "Owner",
    teachesDefault: false,
    permissions: RBAC_MODULES.flatMap((m) => allActions(m, "all")),
  },
  director: {
    key: "director",
    name: "Директор",
    nameEn: "Director",
    teachesDefault: false,
    // Everything operational; settings without org-delete (enforced elsewhere).
    permissions: RBAC_MODULES.flatMap((m) => allActions(m, "all")),
  },
  administrator: {
    key: "administrator",
    name: "Администратор",
    nameEn: "Administrator",
    teachesDefault: false,
    permissions: [
      ...allActions("leads"),
      ...allActions("students"),
      ...allActions("groups"),
      ...allActions("attendance"),
      ...allActions("homework"),
      perm("payments", "view"),
      perm("payments", "create"),
      perm("payments", "update"),
      perm("settings", "view"),
    ],
  },
  accountant: {
    key: "accountant",
    name: "Бухгалтер",
    nameEn: "Accountant",
    teachesDefault: false,
    permissions: [
      ...allActions("payments"),
      ...allActions("expenses"),
      ...allActions("payroll"),
      perm("students", "view"),
      perm("groups", "view"),
    ],
  },
  sales: {
    key: "sales",
    name: "Продажи",
    nameEn: "Sales",
    teachesDefault: false,
    permissions: [
      ...allActions("leads"),
      perm("students", "view"),
      perm("students", "create"),
      perm("groups", "view"),
    ],
  },
  teacher: {
    key: "teacher",
    name: "Учитель",
    nameEn: "Teacher",
    teachesDefault: true,
    permissions: [
      perm("students", "view", "own"),
      perm("groups", "view", "own"),
      perm("attendance", "view", "own"),
      perm("attendance", "update", "own"),
      perm("homework", "view", "own"),
      perm("homework", "create", "own"),
      perm("homework", "update", "own"),
      perm("payroll", "view", "own"),
    ],
  },
}

/** Staff roles that can be assigned when creating users (excludes owner). */
export const ASSIGNABLE_PRESET_KEYS = [
  "director",
  "administrator",
  "accountant",
  "sales",
  "teacher",
]

export function parsePermission(raw) {
  if (typeof raw !== "string") return null
  const [base, scopeRaw] = raw.split(":")
  const [module, action] = (base ?? "").split(".")
  if (!module || !action) return null
  const scope = scopeRaw === "own" ? "own" : "all"
  return { module, action, scope }
}

/** Map a preset role key to User.type for account creation. */
export function userTypeForRoleKey(roleKey, actorType) {
  if (roleKey === "super_admin" && actorType === "super_admin") return "super_admin"
  if (roleKey === "teacher") return "teacher"
  return "admin"
}
