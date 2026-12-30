import { createRequire } from 'node:module'
import { sendPushToUserSafely } from './pushNotifications.js'

const require = createRequire(import.meta.url)

export async function notifyDueSellerTasks(prisma, send = sendPushToUserSafely, now = new Date()) {
  const activities = prisma.seller_crm_activities
  const pending = { timer_mode: 'push', completed_at: null, timer_notified_at: null }
  const due = await activities.findMany({
    where: { ...pending, due_at: { lte: now, gte: new Date(+now - 86400000) } },
    orderBy: { due_at: 'asc' },
    take: 100,
    select: { id: true, seller_id: true, due_at: true, timer_locale: true, title: true },
  })
  for (const task of due) {
    const locale = ['ru', 'en', 'de', 'es', 'fr', 'pl', 'sv'].includes(task.timer_locale) ? task.timer_locale : 'en'
    const { taskTimer } = require(`../../src/i18n/locales/mainPage/${locale}.json`).sellerStudio
    // Claim only this deadline. Other workers, completion and rescheduling can race the scan.
    const where = { ...pending, id: task.id, due_at: task.due_at }
    const claim = await activities.updateMany({ where, data: { timer_notified_at: now } })
    if (!claim.count) continue
    const result = await send(task.seller_id, {
      title: taskTimer.expired,
      body: task.title,
      data: { path: '/owner-test/crm', taskId: task.id },
    }, 'seller-task-timer')
    if (result.error && +now - +task.due_at < 60000) {
      await activities.updateMany({
        where: { ...where, timer_notified_at: now },
        data: { timer_notified_at: null },
      })
    }
  }
}

export function startSellerTaskTimers(getPrisma) {
  async function poll() {
    try {
      await notifyDueSellerTasks(getPrisma())
    } catch (error) {
      console.warn('[seller-task-timer]', error.message)
    } finally {
      setTimeout(poll, 5000).unref()
    }
  }
  void poll()
}
