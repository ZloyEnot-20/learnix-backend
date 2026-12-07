import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { PRESET_ROLES } from "../constants/rbac.js"
import {
  hasRbacPermission as check,
  applyLegacyPermissionGrants,
} from "../services/rbac.service.js"

describe("RBAC presets", () => {
  it("accountant cannot view leads", () => {
    const perms = PRESET_ROLES.accountant.permissions
    assert.equal(check(perms, "leads", "view"), false)
    assert.equal(check(perms, "payments", "view"), true)
  })

  it("teacher has own-scope homework view", () => {
    const perms = PRESET_ROLES.teacher.permissions
    assert.equal(check(perms, "homework", "view", { needScope: "own" }), true)
    assert.equal(check(perms, "payroll", "view", { needScope: "own" }), true)
    assert.equal(check(perms, "staff", "view"), false)
  })

  it("owner can view everything", () => {
    const perms = PRESET_ROLES.owner.permissions
    assert.equal(check(perms, "leads", "delete"), true)
    assert.equal(check(perms, "settings", "update"), true)
  })

  it("sales can manage leads but not payroll", () => {
    const perms = PRESET_ROLES.sales.permissions
    assert.equal(check(perms, "leads", "create"), true)
    assert.equal(check(perms, "payroll", "view"), false)
  })

  it("legacy view_all upgrades own-scope to all", () => {
    const merged = applyLegacyPermissionGrants(PRESET_ROLES.teacher.permissions, [
      "students.view_all",
      "leads.manage",
    ])
    assert.equal(check(merged, "students", "view"), true)
    assert.equal(check(merged, "leads", "create"), true)
  })
})
