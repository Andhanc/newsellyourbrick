import { createRequire } from 'node:module'
import { z } from 'zod'
import { normalizeWhatsAppChatDigits, sendWhatsAppDigits } from '../whatsappOutbound.js'
import { calendarLocale } from './googleCalendar.js'

const require = createRequire(import.meta.url)
const preference = z.strictObject({ enabled: z.boolean(), locale: z.string().max(32) })

export function attachSellerWhatsApp(router, getPrisma, handle, ready = () => false) {
  async function settings(req, res) {
    const sellerId = res.locals.sellerId
    const change = req.method === 'POST' ? preference.parse(req.body) : null
    const state = await getPrisma().$transaction(async (tx) => {
      const [profile] = await tx.$queryRaw`
        SELECT phone_number FROM users WHERE id = ${sellerId} FOR SHARE
      `
      const phone = normalizeWhatsAppChatDigits(profile?.phone_number)
      if (change?.enabled) {
        if (!phone) return null
        await tx.$executeRaw`
          INSERT INTO seller_whatsapp_alerts (seller_id, locale)
          VALUES (${sellerId}, ${calendarLocale(change.locale)})
          ON CONFLICT (seller_id) DO UPDATE SET locale = EXCLUDED.locale
        `
      } else if (change) {
        await tx.$executeRaw`DELETE FROM seller_whatsapp_alerts WHERE seller_id = ${sellerId}`
      }
      const [row] = await tx.$queryRaw`
        SELECT EXISTS (SELECT FROM seller_whatsapp_alerts WHERE seller_id = ${sellerId}) AS enabled
      `
      return { enabled: row.enabled, phone: phone ? '••• ' + phone.slice(-4) : null, ready: ready() }
    })
    return state ? res.json(state) : res.sendStatus(409)
  }
  router.get('/whatsapp', handle(settings))
  router.post('/whatsapp', handle(settings))
}

function bookingMessage(job) {
  const locale = calendarLocale(job.locale)
  const { ownerPlugins, ownerCrm } = require(`../../src/i18n/locales/mainPage/${locale}.json`)
  const format = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' })
  const date = (value) => format.format(new Date(value.slice(0, 10)))
  const status = ownerCrm.status[job.status] || ownerCrm.status.unknown
  return ['SellYourBrick', ownerPlugins.testDrive + ' #' + job.booking_id + ' · ' + status,
    date(job.start_date) + ' – ' + date(job.end_date)].join('\n')
}

export async function flushSellerWhatsApp(prisma, send = sendWhatsAppDigits) {
  for (let i = 0; i < 12; i++) {
    // Lease without holding a booking lock during WhatsApp I/O. A new revision supersedes a pending one.
    const [job] = await prisma.$queryRaw`
      WITH due AS (
        SELECT seller_id, booking_id FROM seller_whatsapp_outbox
        WHERE run_after <= now() ORDER BY run_after LIMIT 1 FOR UPDATE SKIP LOCKED
      ), claim AS (
        UPDATE seller_whatsapp_outbox q SET run_after = now() + interval '2 minutes', attempts = attempts + 1
        FROM due WHERE q.seller_id = due.seller_id AND q.booking_id = due.booking_id
        RETURNING q.*
      )
      SELECT q.*, a.locale, b.status, b.start_date, b.end_date,
        CASE WHEN p.seller_id = q.seller_id AND u.role IN ('seller', 'owner') AND coalesce(u.is_blocked, 0) <> 1
          AND q.changed_at > now() - interval '24 hours' THEN u.phone_number END AS phone
      FROM claim q
      JOIN seller_whatsapp_alerts a ON a.seller_id = q.seller_id
      JOIN users u ON u.id = q.seller_id
      JOIN test_drive_bookings b ON b.id = q.booking_id
      LEFT JOIN seller_test_drive_properties p ON p.id = b.property_id
        AND p.property_table = canonical_test_drive_property_table(b.property_table)
    `
    if (!job) break
    const phone = normalizeWhatsAppChatDigits(job.phone)
    let retry = false
    if (phone) {
      try {
        retry = !(await send(phone, bookingMessage(job))).ok
      } catch {
        retry = true
      }
    }
    if (retry && job.attempts < 10) {
      const minutes = Math.min(60, 2 ** (job.attempts - 1))
      await prisma.$executeRaw`
        UPDATE seller_whatsapp_outbox SET run_after = now() + ${minutes} * interval '1 minute'
        WHERE seller_id = ${job.seller_id} AND booking_id = ${job.booking_id} AND revision = ${job.revision}
      `
    } else {
      await prisma.$executeRaw`
        DELETE FROM seller_whatsapp_outbox
        WHERE seller_id = ${job.seller_id} AND booking_id = ${job.booking_id} AND revision = ${job.revision}
      `
    }
  }
}

export function startSellerWhatsApp(getPrisma, ready) {
  let running = false
  setInterval(async () => {
    if (running || !ready()) return
    running = true
    try {
      await flushSellerWhatsApp(getPrisma())
    } catch (error) {
      console.warn('[seller-whatsapp]', error.code || error.name)
    } finally {
      running = false
    }
  }, 15000).unref()
}
