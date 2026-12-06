import express from 'express'
import { resolvePublicFrontendBase } from './publicFrontendUrl.js'
import {
  calendarLocale,
  createCalendarConsent,
  exchangeCalendarCode,
  getGoogleCalendarConfig,
  hashCalendarState,
  sealRefreshToken,
} from './services/googleCalendar.js'

const BASE_PATH = '/api/seller/plugins/google-calendar'
const CABINET_PATH = '/owner-test/plugins'
const NATIVE_RETURN_URL = 'sellyourbrick://owner-test/plugins'

const isSeller = (user) =>
  Number(user?.id) > 0 && ['seller', 'owner'].includes(user.role) && Number(user.is_blocked) !== 1

const isCalendarState = (state) => typeof state === 'string' && /^[a-zA-Z0-9_-]{43}$/.test(state)
const isCalendarCode = (code) => typeof code === 'string' && code.length > 0 && code.length <= 2048

export function registerGoogleCalendarRoutes(app, {
  getPrisma,
  resolveSession,
  config = getGoogleCalendarConfig(),
  exchangeCode = exchangeCalendarCode,
  frontendBase = resolvePublicFrontendBase(),
}) {
  const router = express.Router()
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    res.set('Referrer-Policy', 'no-referrer')
    next()
  })

  router.get('/callback', async (req, res, next) => {
    const destination = (native, result, grant) => {
      const url = new URL(native ? NATIVE_RETURN_URL : new URL(CABINET_PATH, frontendBase))
      if (result) url.searchParams.set('calendar', result)
      if (grant) url.hash = new URLSearchParams(grant).toString()
      return res.redirect(303, url.href)
    }
    const { state, code, error } = req.query
    if (!config || !isCalendarState(state)) return destination(false, 'error')

    try {
      const [attempt] = await getPrisma().$queryRaw`
        SELECT oauth_native FROM seller_google_calendars
        WHERE oauth_state_hash = ${hashCalendarState(state)} AND oauth_expires_at > now()
      `
      if (!attempt) return destination(false, 'error')
      if (error === 'access_denied') return destination(attempt.oauth_native, 'cancelled')
      if (!isCalendarCode(code)) return destination(attempt.oauth_native, 'error')
      return destination(attempt.oauth_native, null, { calendarCode: code, calendarState: state })
    } catch (callbackError) {
      return next(callbackError)
    }
  })

  router.use(async (req, res, next) => {
    try {
      const session = await resolveSession(req)
      if (!session) return res.sendStatus(401)
      if (!isSeller(session.user)) return res.sendStatus(403)
      res.locals.sellerId = Number(session.user.id)
      return next()
    } catch (error) {
      return next(error)
    }
  })

  router.get('/', async (_req, res, next) => {
    if (!config) return res.json({ status: 'unavailable' })
    try {
      const [connection] = await getPrisma().$queryRaw`
        SELECT refresh_token IS NOT NULL AS connected, needs_reconnect
        FROM seller_google_calendars WHERE seller_id = ${res.locals.sellerId}
      `
      const status = connection?.needs_reconnect ? 'reconnect' : connection?.connected ? 'connected' : 'disconnected'
      return res.json({ status })
    } catch (error) {
      return next(error)
    }
  })

  router.post('/connect', express.json({ limit: '1kb' }), async (req, res, next) => {
    if (!config) return res.sendStatus(503)
    const consent = createCalendarConsent(config)
    try {
      await getPrisma().$executeRaw`
        INSERT INTO seller_google_calendars (seller_id, oauth_state_hash, oauth_expires_at, oauth_locale, oauth_native)
        VALUES (${res.locals.sellerId}, ${hashCalendarState(consent.state)}, now() + interval '10 minutes',
                ${calendarLocale(req.body?.locale)}, ${req.body?.native === true})
        ON CONFLICT (seller_id) DO UPDATE SET oauth_state_hash = EXCLUDED.oauth_state_hash,
          oauth_expires_at = EXCLUDED.oauth_expires_at, oauth_locale = EXCLUDED.oauth_locale,
          oauth_native = EXCLUDED.oauth_native
      `
      return res.json({ url: consent.url })
    } catch (error) {
      return next(error)
    }
  })

  router.post('/complete', express.json({ limit: '4kb' }), async (req, res, next) => {
    if (!config) return res.sendStatus(503)
    const { code, state } = req.body || {}
    if (!isCalendarState(state) || !isCalendarCode(code)) return res.sendStatus(400)
    const sellerId = res.locals.sellerId
    try {
      const connected = await getPrisma().$transaction(async (tx) => {
        // The consent must be completed by the seller session that started it.
        const [attempt] = await tx.$queryRaw`
          SELECT oauth_locale FROM seller_google_calendars
          WHERE seller_id = ${sellerId} AND oauth_state_hash = ${hashCalendarState(state)}
            AND oauth_expires_at > now()
          FOR NO KEY UPDATE
        `
        if (!attempt) return false

        await tx.$executeRaw`
          UPDATE seller_google_calendars
          SET oauth_state_hash = NULL, oauth_expires_at = NULL, oauth_locale = NULL, oauth_native = false
          WHERE seller_id = ${sellerId}
        `
        let refreshToken
        try {
          refreshToken = await exchangeCode(config, code, state)
        } catch (error) {
          console.warn('[google-calendar] consent failed', error.status || error.name)
          return false
        }
        await tx.$executeRaw`
          UPDATE seller_google_calendars
          SET refresh_token = ${sealRefreshToken(config.key, sellerId, refreshToken)},
              locale = ${attempt.oauth_locale}, needs_reconnect = false
          WHERE seller_id = ${sellerId}
        `
        await tx.$executeRaw`
          INSERT INTO seller_google_calendar_outbox (seller_id, booking_id)
          SELECT ${sellerId}, b.id
          FROM seller_test_drive_properties p
          JOIN test_drive_bookings b
            ON p.id = b.property_id AND p.property_table = canonical_test_drive_property_table(b.property_table)
          WHERE p.seller_id = ${sellerId} AND b.status IN ('pending', 'paid', 'approved')
            AND b.end_date >= to_char(current_date, 'YYYY-MM-DD')
          ON CONFLICT (seller_id, booking_id) DO UPDATE
            SET revision = seller_google_calendar_outbox.revision + 1, attempts = 0, run_after = now()
        `
        return true
      }, { timeout: 12_000 })
      return connected ? res.json({ status: 'connected', result: 'connected' }) : res.sendStatus(400)
    } catch (error) {
      return next(error)
    }
  })

  router.delete('/', async (_req, res, next) => {
    try {
      await getPrisma().$executeRaw`
        DELETE FROM seller_google_calendars WHERE seller_id = ${res.locals.sellerId}
      `
      return res.json({ status: 'disconnected' })
    } catch (error) {
      return next(error)
    }
  })

  router.use((error, _req, res, _next) => {
    console.warn('[google-calendar] request failed', error.code || error.name)
    res.sendStatus(error.status === 400 || error.status === 413 ? error.status : 503)
  })
  app.use(BASE_PATH, router)
}
