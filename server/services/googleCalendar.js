import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const locales = {
  de: require('../../src/i18n/locales/mainPage/de.json').ownerPlugins,
  en: require('../../src/i18n/locales/mainPage/en.json').ownerPlugins,
  es: require('../../src/i18n/locales/mainPage/es.json').ownerPlugins,
  fr: require('../../src/i18n/locales/mainPage/fr.json').ownerPlugins,
  pl: require('../../src/i18n/locales/mainPage/pl.json').ownerPlugins,
  ru: require('../../src/i18n/locales/mainPage/ru.json').ownerPlugins,
  sv: require('../../src/i18n/locales/mainPage/sv.json').ownerPlugins,
}

const SCOPE = 'https://www.googleapis.com/auth/calendar.events.owned'
const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const EVENTS_URL = 'https://www.googleapis.com/calendar/v3/calendars/primary/events'
const ACTIVE_BOOKING_STATUSES = new Set(['pending', 'paid', 'approved'])

export const calendarLocale = (input) => {
  const language = typeof input === 'string' && input.toLowerCase().split(/[-_]/)[0]
  return Object.hasOwn(locales, language) ? language : 'en'
}

export function getGoogleCalendarConfig(env = process.env) {
  const clientId = env.GOOGLE_CALENDAR_CLIENT_ID?.trim()
  const clientSecret = env.GOOGLE_CALENDAR_CLIENT_SECRET?.trim()
  const redirectUri = env.GOOGLE_CALENDAR_REDIRECT_URI?.trim()
  const rawKey = env.GOOGLE_CALENDAR_TOKEN_KEY?.trim()
  if (!clientId || !clientSecret || !redirectUri || !/^[a-f0-9]{64}$/i.test(rawKey || '')) return null
  return { clientId, clientSecret, redirectUri, key: Buffer.from(rawKey, 'hex') }
}

export const hashCalendarState = (state) => createHash('sha256').update(state).digest('hex')

const codeVerifier = (key, state) =>
  createHmac('sha256', key).update(`google-calendar:${state}`).digest('base64url')

export function createCalendarConsent(config) {
  const state = randomBytes(32).toString('base64url')
  const challenge = createHash('sha256').update(codeVerifier(config.key, state)).digest('base64url')
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth')
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: 'code',
    scope: SCOPE,
    access_type: 'offline',
    prompt: 'consent select_account',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  }).toString()
  return { state, url: url.href }
}

export function sealRefreshToken(key, sellerId, token) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(Buffer.from(String(sellerId)))
  const encrypted = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()])
  return [iv, cipher.getAuthTag(), encrypted].map((buffer) => buffer.toString('base64url')).join('.')
}

function openRefreshToken(key, sellerId, value) {
  const [iv, tag, encrypted] = value.split('.').map((part) => Buffer.from(part, 'base64url'))
  const decipher = createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAAD(Buffer.from(String(sellerId)))
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8')
}

async function requestToken(config, params, fetcher) {
  const response = await fetcher(TOKEN_URL, {
    method: 'POST',
    body: new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      ...params,
    }),
    signal: AbortSignal.timeout(5_000),
  })
  const data = await response.json()
  if (!response.ok || !data.access_token) {
    throw Object.assign(new Error('Google token request failed'), { code: data.error, status: response.status })
  }
  return data
}

export async function exchangeCalendarCode(config, code, state, fetcher = fetch) {
  const data = await requestToken(config, {
    grant_type: 'authorization_code',
    redirect_uri: config.redirectUri,
    code,
    code_verifier: codeVerifier(config.key, state),
  }, fetcher)
  if (!data.refresh_token || !data.scope?.split(' ').includes(SCOPE)) {
    throw new Error('Google did not grant offline calendar access')
  }
  return data.refresh_token
}

function addCalendarDay(day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null
  const date = new Date(`${day}T00:00:00Z`)
  if (Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== day) return null
  date.setUTCDate(date.getUTCDate() + 1)
  return date.toISOString().slice(0, 10)
}

function bookingEvent(booking, locale) {
  if (!booking || !ACTIVE_BOOKING_STATUSES.has(booking.status)) return null
  const end = addCalendarDay(booking.end_date)
  if (!end || !addCalendarDay(booking.start_date) || booking.end_date < booking.start_date) return null
  const copy = locales[locale]
  const confirmed = booking.status === 'approved'
  const status = confirmed ? copy.confirmed : copy.pending
  return {
    summary: `${status} · ${copy.testDrive} · ${booking.title}`,
    start: { date: booking.start_date },
    end: { date: end },
    status: confirmed ? 'confirmed' : 'tentative',
    visibility: 'private',
  }
}

async function syncEvent(clientId, accessToken, sellerId, bookingId, event, fetcher) {
  // Google accepts lowercase base32hex characters in client-assigned event IDs.
  const id = hashCalendarState(`sellyourbrick:test-drive:${clientId}:${sellerId}:${bookingId}`)
  const send = (method, url, payload) => fetcher(url, {
    method,
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: payload ? JSON.stringify(payload) : undefined,
    signal: AbortSignal.timeout(5_000),
  })

  let response
  if (!event) {
    response = await send('DELETE', `${EVENTS_URL}/${id}`)
    if ([404, 410].includes(response.status)) {
      await response.body?.cancel()
      return
    }
  } else {
    response = await send('PATCH', `${EVENTS_URL}/${id}`, event)
    if (response.status === 404) {
      await response.body?.cancel()
      response = await send('POST', EVENTS_URL, { ...event, id })
      if (response.status === 409) {
        await response.body?.cancel()
        response = await send('PATCH', `${EVENTS_URL}/${id}`, event)
      }
    }
  }
  if (response.ok) {
    await response.body?.cancel()
  } else {
    const error = await response.json().catch(() => null)
    const reason = error?.error?.errors?.[0]?.reason
    throw Object.assign(new Error('Google Calendar event request failed'), {
      status: response.status,
      code: response.status === 403 && reason === 'insufficientPermissions' ? 'invalid_grant' : undefined,
    })
  }
}

export async function syncCalendarOutbox(prisma, config, { fetcher = fetch } = {}) {
  // A seller's jobs are serialized across server instances. Booking writes can still
  // replace a queued revision while an earlier revision is being sent to Google.
  const accessTokens = new Map()
  for (let i = 0; i < 12; i += 1) {
    const found = await prisma.$transaction(async (tx) => {
      const [connection] = await tx.$queryRaw`
        SELECT c.seller_id, c.refresh_token, c.locale
        FROM seller_google_calendars c
        JOIN users u ON u.id = c.seller_id
        JOIN LATERAL (
          SELECT run_after FROM seller_google_calendar_outbox
          WHERE seller_id = c.seller_id AND run_after <= now()
          ORDER BY run_after LIMIT 1
        ) job ON true
        WHERE c.refresh_token IS NOT NULL AND NOT c.needs_reconnect
          AND u.role IN ('seller', 'owner') AND COALESCE(u.is_blocked, 0) <> 1
        ORDER BY job.run_after
        LIMIT 1 FOR NO KEY UPDATE OF c SKIP LOCKED
      `
      if (!connection) return false

      const sellerId = connection.seller_id
      const [job] = await tx.$queryRaw`
        SELECT booking_id, revision, attempts
        FROM seller_google_calendar_outbox
        WHERE seller_id = ${sellerId} AND run_after <= now()
        ORDER BY run_after, booking_id LIMIT 1
      `
      if (!job) return false

      const [booking] = await tx.$queryRaw`
        SELECT b.status, b.start_date, b.end_date, p.title
        FROM test_drive_bookings b
        JOIN seller_test_drive_properties p
          ON p.id = b.property_id AND p.property_table = canonical_test_drive_property_table(b.property_table)
        WHERE b.id = ${job.booking_id} AND p.seller_id = ${sellerId}
      `

      try {
        const encrypted = connection.refresh_token
        let token = accessTokens.get(encrypted)
        if (!token) {
          const data = await requestToken(config, {
            grant_type: 'refresh_token',
            refresh_token: openRefreshToken(config.key, sellerId, encrypted),
          }, fetcher)
          token = data.access_token
          accessTokens.set(encrypted, token)
        }
        await syncEvent(config.clientId, token, sellerId, job.booking_id, bookingEvent(booking, connection.locale), fetcher)
      } catch (error) {
        if (error.code === 'invalid_grant' || error.status === 401) {
          await tx.$executeRaw`
            UPDATE seller_google_calendars SET needs_reconnect = true WHERE seller_id = ${sellerId}
          `
        } else {
          const delay = Math.min(3600, 5 * 2 ** Math.min(job.attempts, 10))
          await tx.$executeRaw`
            UPDATE seller_google_calendar_outbox
            SET attempts = attempts + 1, run_after = now() + ${delay} * interval '1 second'
            WHERE seller_id = ${sellerId} AND booking_id = ${job.booking_id} AND revision = ${job.revision}
          `
          console.warn('[google-calendar] sync failed', error.status || error.name)
        }
        return true
      }

      await tx.$executeRaw`
        DELETE FROM seller_google_calendar_outbox
        WHERE seller_id = ${sellerId} AND booking_id = ${job.booking_id} AND revision = ${job.revision}
      `
      return true
    }, { timeout: 25_000 })
    if (!found) break
  }
}

export function startGoogleCalendarSync(getPrisma, config = getGoogleCalendarConfig()) {
  if (!config) return
  let running = false
  setInterval(async () => {
    if (running) return
    running = true
    try {
      await syncCalendarOutbox(getPrisma(), config)
    } catch (error) {
      console.warn('[google-calendar] worker failed', error.code || error.name)
    } finally {
      running = false
    }
  }, 2_000).unref()
}
