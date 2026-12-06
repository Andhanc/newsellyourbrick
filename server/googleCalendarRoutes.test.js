import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { once } from 'node:events'
import test from 'node:test'
import express from 'express'
import pg from 'pg'
import prismaPkg from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import { registerGoogleCalendarRoutes } from './googleCalendarRoutes.js'
import { createCalendarConsent, exchangeCalendarCode, syncCalendarOutbox } from './services/googleCalendar.js'

const config = {
  clientId: 'calendar-test-client',
  clientSecret: 'calendar-test-secret',
  redirectUri: 'http://localhost/api/seller/plugins/google-calendar/callback',
  key: randomBytes(32),
}

test('calendar consent requests offline access and redeems the code with the original PKCE verifier', async () => {
  const consent = createCalendarConsent(config)
  const url = new URL(consent.url)
  const scope = 'https://www.googleapis.com/auth/calendar.events.owned'
  assert.equal(url.searchParams.get('scope'), scope)
  assert.equal(url.searchParams.get('access_type'), 'offline')
  assert.equal(url.searchParams.get('state'), consent.state)

  const token = await exchangeCalendarCode(config, 'code', consent.state, async (_url, { body }) => {
    const expectedChallenge = createHash('sha256').update(body.get('code_verifier')).digest('base64url')
    assert.equal(url.searchParams.get('code_challenge'), expectedChallenge)
    assert.equal(body.get('redirect_uri'), config.redirectUri)
    return Response.json({ access_token: 'access', refresh_token: 'refresh', scope })
  })
  assert.equal(token, 'refresh')
})

const databaseUrl = process.env.GOOGLE_CALENDAR_TEST_DATABASE_URL
test('seller calendar connects, backfills, updates and removes bookings through the durable queue', {
  skip: !databaseUrl && 'Set GOOGLE_CALENDAR_TEST_DATABASE_URL to run against PostgreSQL',
}, async (t) => {
  const schema = `calendar_test_${randomBytes(8).toString('hex')}`
  const admin = new pg.Pool({ connectionString: databaseUrl })
  await admin.query(`CREATE SCHEMA ${schema}`)
  const connect = { connectionString: databaseUrl, options: `-c search_path=${schema}` }
  const db = new pg.Pool(connect)
  const prisma = new prismaPkg.PrismaClient({ adapter: new PrismaPg(connect) })
  t.after(async () => {
    await prisma.$disconnect()
    await db.end()
    await admin.query(`DROP SCHEMA ${schema} CASCADE`)
    await admin.end()
  })
  await db.query(`
    CREATE TABLE users (id int PRIMARY KEY, role text, is_blocked int);
    CREATE TABLE properties_apartments (id int, user_id int, title text);
    CREATE TABLE properties_houses (id int, user_id int, title text);
    CREATE TABLE properties (id int, user_id int, title text);
    CREATE TABLE test_drive_bookings (
      id int PRIMARY KEY, property_id int, property_table text, status text, start_date text, end_date text
    );
    INSERT INTO users VALUES (1, 'seller', 0), (2, 'buyer', 0), (3, 'seller', 0);
    INSERT INTO properties_houses VALUES (42, 1, 'Дом');
    INSERT INTO properties_apartments VALUES (42, 3, 'Другой объект');
  `)
  await db.query(await readFile(new URL(
    '../prisma/migrations/20261205120000_seller_google_calendar/migration.sql', import.meta.url,
  ), 'utf8'))
  await db.query(`
    INSERT INTO test_drive_bookings VALUES (1, 42, 'houses', 'paid', '2099-12-27', '2099-12-31');
    INSERT INTO test_drive_bookings VALUES (2, 42, 'apartments', 'pending', '2099-12-27', '2099-12-31');
  `)

  const app = express()
  registerGoogleCalendarRoutes(app, {
    getPrisma: () => prisma,
    config,
    resolveSession: (req) => {
      if (req.get('Authorization') === 'Bearer seller') return { user: { id: 1, role: 'seller' } }
      if (req.get('Authorization') === 'Bearer other-seller') return { user: { id: 3, role: 'seller' } }
      if (req.get('Authorization') === 'Bearer buyer') return { user: { id: 2, role: 'buyer' } }
      return null
    },
    exchangeCode: (_config, code) => {
      assert.equal(code, 'google-code')
      return 'refresh'
    },
    frontendBase: 'https://example.com',
  })
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const api = `http://127.0.0.1:${server.address().port}/api/seller/plugins/google-calendar`
  const seller = { Authorization: 'Bearer seller', 'Content-Type': 'application/json' }

  assert.equal((await fetch(api)).status, 401)
  assert.equal((await fetch(api, { headers: { Authorization: 'Bearer buyer' } })).status, 403)
  const start = await fetch(`${api}/connect`, {
    method: 'POST', headers: seller, body: JSON.stringify({ locale: 'ru-RU', native: true }),
  })
  assert.equal(start.status, 200)
  const state = new URL((await start.json()).url).searchParams.get('state')
  const callbackUrl = `${api}/callback?code=google-code&state=${state}`
  const callback = await fetch(callbackUrl, { redirect: 'manual' })
  const destination = new URL(callback.headers.get('location'))
  assert.equal(destination.protocol, 'sellyourbrick:')
  assert.equal(destination.host, 'owner-test')
  assert.equal(destination.pathname, '/plugins')
  const fragment = new URLSearchParams(destination.hash.slice(1))
  const grant = { code: fragment.get('calendarCode'), state: fragment.get('calendarState') }
  const complete = (headers = seller) => fetch(`${api}/complete`, {
    method: 'POST', headers, body: JSON.stringify(grant),
  })
  assert.equal((await complete({ ...seller, Authorization: 'Bearer other-seller' })).status, 400)
  assert.deepEqual(await (await fetch(api, { headers: seller })).json(), { status: 'disconnected' })
  assert.deepEqual(await (await complete()).json(), { status: 'connected', result: 'connected' })
  assert.equal((await complete()).status, 400)
  assert.equal((await fetch(callbackUrl, { redirect: 'manual' })).headers.get('location'),
    'https://example.com/owner-test/plugins?calendar=error')
  assert.deepEqual(await (await fetch(api, { headers: seller })).json(), { status: 'connected' })

  const events = new Map()
  let shouldFail = false
  const sync = () => syncCalendarOutbox(prisma, config, { fetcher: async (url, { method, body }) => {
    if (url === 'https://oauth2.googleapis.com/token') {
      assert.equal(body.get('refresh_token'), 'refresh')
      return Response.json({ access_token: 'access' })
    }
    if (shouldFail) return Response.json({}, { status: 503 })
    const id = url.split('/').at(-1)
    if (method === 'POST') {
      const event = JSON.parse(body)
      events.set(event.id, event)
    } else if (!events.has(id)) {
      return new Response(null, { status: 404 })
    } else if (method === 'PATCH') {
      events.set(id, { ...events.get(id), ...JSON.parse(body) })
    } else if (method === 'DELETE') {
      events.delete(id)
    }
    return new Response(null, { status: 204 })
  } })

  await sync()
  assert.equal(events.size, 1)
  const [id, paid] = [...events.entries()][0]
  assert.equal(paid.status, 'tentative')
  assert.equal(paid.summary, 'Нужно подтвердить · Тест-драйв · Дом')
  assert.equal(paid.end.date, '2100-01-01')

  await db.query(`
    UPDATE test_drive_bookings SET status = 'approved' WHERE id = 1;
    INSERT INTO test_drive_bookings VALUES (3, 42, 'houses', 'pending', '2100-01-02', '2100-01-06');
  `)
  await sync()
  assert.equal(events.size, 2)
  assert.equal(events.get(id).summary, 'Подтверждена · Тест-драйв · Дом')
  assert.equal(events.get(id).status, 'confirmed')

  await db.query("UPDATE test_drive_bookings SET status = 'cancelled' WHERE id = 1")
  shouldFail = true
  await sync()
  assert.equal(events.size, 2)
  assert.equal((await db.query('SELECT attempts FROM seller_google_calendar_outbox')).rows[0].attempts, 1)
  shouldFail = false
  await db.query('UPDATE seller_google_calendar_outbox SET run_after = now()')
  await sync()
  assert.equal(events.has(id), false)

  assert.deepEqual(await (await fetch(api, { method: 'DELETE', headers: seller })).json(), { status: 'disconnected' })
  await db.query("UPDATE test_drive_bookings SET status = 'approved' WHERE id = 3")
  await sync()
  assert.equal([...events.values()][0].status, 'tentative')
})
