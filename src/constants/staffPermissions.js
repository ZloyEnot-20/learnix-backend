/** Granular staff permissions (extra grants on top of the assigned role). */
export const STAFF_PERMISSIONS = {
  STUDENTS_VIEW_ALL: "students.view_all",
  GROUPS_VIEW_ALL: "groups.view_all",
  HOMEWORK_VIEW_ALL: "homework.view_all",
  CONTROL_WORKS_VIEW_ALL: "control_works.view_all",
  PAYMENTS_VIEW_ALL: "payments.view_all",
  ENTRY_TESTS_VIEW_ALL: "entry_tests.view_all",
  LEADS_VIEW_ALL: "leads.view_all",
  LEADS_MANAGE: "leads.manage",
  LEADS_REASSIGN: "leads.reassign",
  ATTENDANCE_VIEW_ALL: "attendance.view_all",
  EXPENSES_VIEW_ALL: "expenses.view_all",
  EXPENSES_MANAGE: "expenses.manage",
  PAYROLL_VIEW_ALL: "payroll.view_all",
  SETTINGS_VIEW: "settings.view_all",
  BOT_MANAGE: "bot.manage",
  NOTIFICATIONS_SEND: "notifications.manage",
  STAFF_VIEW: "staff.view_all",
  AUDIT_VIEW: "audit.view_all",
  FINANCE_CREATE: "payments.manage",
}

export const STAFF_PERMISSION_VALUES = Object.values(STAFF_PERMISSIONS)

export const STAFF_PERMISSION_CATALOG = [
  {
    key: STAFF_PERMISSIONS.STUDENTS_VIEW_ALL,
    label: "View all students",
    description: "See every student in the organization, not only those in assigned groups.",
  },
  {
    key: STAFF_PERMISSIONS.GROUPS_VIEW_ALL,
    label: "View all groups",
    description: "See and open every group, not only groups assigned to this teacher.",
  },
  {
    key: STAFF_PERMISSIONS.ATTENDANCE_VIEW_ALL,
    label: "View all attendance",
    description: "See attendance for all groups, not only assigned ones.",
  },
  {
    key: STAFF_PERMISSIONS.HOMEWORK_VIEW_ALL,
    label: "View all homework",
    description: "See homework for all groups, not only assigned ones.",
  },
  {
    key: STAFF_PERMISSIONS.CONTROL_WORKS_VIEW_ALL,
    label: "View all progress tests",
    description: "See progress tests for all groups.",
  },
  {
    key: STAFF_PERMISSIONS.ENTRY_TESTS_VIEW_ALL,
    label: "View all entry tests",
    description: "See entry / placement tests for all candidates.",
  },
  {
    key: STAFF_PERMISSIONS.LEADS_VIEW_ALL,
    label: "View leads pipeline",
    description: "Open the leads board and see candidates in the sales funnel.",
  },
  {
    key: STAFF_PERMISSIONS.LEADS_MANAGE,
    label: "Manage leads",
    description: "Create, move, and edit leads in the sales pipeline.",
  },
  {
    key: STAFF_PERMISSIONS.LEADS_REASSIGN,
    label: "Reassign leads",
    description: "Change the assignee on leads that already have an owner.",
  },
  {
    key: STAFF_PERMISSIONS.PAYMENTS_VIEW_ALL,
    label: "View all payments",
    description: "See payment records for all groups and students.",
  },
  {
    key: STAFF_PERMISSIONS.FINANCE_CREATE,
    label: "Manage payments",
    description: "Create and update payment records and cash operations.",
  },
  {
    key: STAFF_PERMISSIONS.EXPENSES_VIEW_ALL,
    label: "View expenses",
    description: "See organization expense records.",
  },
  {
    key: STAFF_PERMISSIONS.EXPENSES_MANAGE,
    label: "Manage expenses",
    description: "Create and edit organization expenses.",
  },
  {
    key: STAFF_PERMISSIONS.PAYROLL_VIEW_ALL,
    label: "View payroll",
    description: "See payroll information beyond own payouts.",
  },
  {
    key: STAFF_PERMISSIONS.NOTIFICATIONS_SEND,
    label: "Send notifications",
    description: "Send push notifications and announcements to students.",
  },
  {
    key: STAFF_PERMISSIONS.BOT_MANAGE,
    label: "Manage Telegram bot",
    description: "Manage bot invites, access codes, and subscribers.",
  },
  {
    key: STAFF_PERMISSIONS.SETTINGS_VIEW,
    label: "View settings",
    description: "Open organization settings (rooms, homework rules, etc.).",
  },
  {
    key: STAFF_PERMISSIONS.STAFF_VIEW,
    label: "View staff list",
    description: "See the staff directory in the admin panel.",
  },
  {
    key: STAFF_PERMISSIONS.AUDIT_VIEW,
    label: "View audit log",
    description: "Open organization activity / audit logs.",
  },
]
