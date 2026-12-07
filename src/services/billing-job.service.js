import { generateInvoicesForAllOrgs, currentPeriodMonth, refreshOverdueStatuses } from "./invoice.service.js"

const DAY_MS = 24 * 60 * 60 * 1000
let timer = null
let running = false

async function tick() {
  if (running) return
  running = true
  try {
    await refreshOverdueStatuses()
    await generateInvoicesForAllOrgs(currentPeriodMonth())
  } catch (err) {
    console.error("[billing-job]", err?.message || err)
  } finally {
    running = false
  }
}

/** Start a lightweight daily billing job (invoice generation + overdue refresh). */
export function startBillingJob() {
  if (timer) return
  // First run shortly after boot, then once a day.
  setTimeout(() => {
    void tick()
    timer = setInterval(() => void tick(), DAY_MS)
  }, 15_000)
}
