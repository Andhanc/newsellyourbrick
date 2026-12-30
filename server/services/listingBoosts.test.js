import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { once } from 'node:events'
import express from 'express'
import { PrismaPg } from '@prisma/adapter-pg'
import prismaPackage from '@prisma/client'
import pg from 'pg'
import { registerSellerCrmRoutes } from '../sellerCrmRoutes.js'
import { boostCheckoutParams, fulfillBoost, markBoosts, sellerPositions } from './listingBoosts.js'

const house = {
  source_table: 'properties_houses',
  property_type: 'villa',
  moderation_status: 'approved',
  price: 500,
  user_id: 1,
  id: 8,
}
const key = 'properties_houses:8'
const tomorrow = new Date(Date.now() + 86400000).toISOString()
const yesterday = new Date(Date.now() - 86400000).toISOString()

test('promotion orders only the paid listing and expires automatically', () => {
  const rows = [
    { ...house, user_id: 2, id: 7, created_at: tomorrow },
    { ...house, source_table: 'properties_apartments', property_type: 'apartment', created_at: yesterday },
    { ...house, created_at: yesterday },
    { ...house, id: 10, moderation_status: 'pending' },
    { ...house, id: 11, buy_now_completed_at: yesterday },
    { ...house, id: 12, property_type: 'commercial' },
    { ...house, id: 13, is_auction: 1, auction_end_date: yesterday },
  ]
  assert.deepEqual(sellerPositions(rows, 3), { positions: [], average: null })
  assert.equal(sellerPositions(rows, 1).average, 2.5)
  markBoosts(rows, new Map([['1/' + key, tomorrow]]))
  const result = sellerPositions(rows, 1)
  assert.deepEqual(result.positions, [
    { key, rank: 1, until: tomorrow },
    { key: 'properties_apartments:8', rank: 3, until: null },
  ])
  assert.equal(result.average, 2)
  assert.equal(sellerPositions(rows, 1, Date.parse(tomorrow)).average, 2.5)
  assert.equal(
    markBoosts([{ ...house, user_id: 2 }], new Map([['1/' + key, tomorrow]]))[0].boost_until,
    undefined,
  )
})

test('dual-format listings compete in buy now but count once in their primary section', () => {
  const rows = [
    house,
    { ...house, id: 9, is_auction: 1, auction_end_date: tomorrow, auction_starting_price: 400 },
  ]
  const result = sellerPositions(rows, 1)
  assert.equal(result.average, 1.5)
  assert.deepEqual(
    result.positions.map((p) => p.rank),
    [1, 2],
  )
})

test('Stripe totals and seller references are checked before any DB access', async () => {
  const params = boostCheckoutParams(null, 1, key, 15)
  assert.equal(params.line_items[0].price_data.unit_amount, 1900)
  assert.match(params.success_url, /boost_session=\{CHECKOUT_SESSION_ID\}/)
  assert.match(params.cancel_url, /boost_cancel=15/)
  const id = 'cs_test_abcd1234'
  const session = {
    ...params,
    id,
    amount_total: 1900,
    currency: 'eur',
    status: 'complete',
    payment_status: 'paid',
  }
  const check = (overrides, seller = 1) =>
    fulfillBoost(
      null,
      { checkout: { sessions: { retrieve: async () => ({ ...session, ...overrides }) } } },
      id,
      seller,
    )
  for (const invalid of [
    { payment_status: 'unpaid' },
    { status: 'open' },
    { currency: 'usd' },
    { amount_total: 1 },
    { metadata: {} },
    { id: 'invalid' },
  ]) {
    assert.equal(await check(invalid), null)
  }
  assert.equal(await check({}, 2), null)
})

const url = process.env.SELLER_CRM_TEST_DATABASE_URL
test('seller checkout, concurrent confirmation and renewal against PostgreSQL', { skip: !url }, async (t) => {
  const schema = 'boost_test_' + Date.now()
  const pool = new pg.Pool({ connectionString: url })
  await pool.query('CREATE SCHEMA ' + schema)
  const db = new prismaPackage.PrismaClient({
    adapter: new PrismaPg({ connectionString: url, options: '-c search_path=' + schema }, { schema }),
  })
  t.after(async () => {
    await db.$disconnect()
    await pool.query('DROP SCHEMA ' + schema + ' CASCADE')
    await pool.end()
  })
  const sql = await readFile(
    new URL('../../prisma/migrations/20261226020000_listing_boosts/migration.sql', import.meta.url),
    'utf8',
  )
  await pool.query(
    'BEGIN; SET LOCAL search_path=' +
      schema +
      ';' +
      `
    CREATE TABLE users(id int PRIMARY KEY);
    INSERT INTO users VALUES (1),(2);
    CREATE TABLE properties_houses(id int PRIMARY KEY, user_id int, moderation_status text, property_type text,
      is_auction int, auction_end_date text, auction_starting_price float, test_timer_end_date text, test_timer_duration int,
      private_club_only int,buy_now_completed_at text, is_shared_ownership int, total_shares int, shares_sold int,
      price float,has_debt int, is_debt int, debt_severity text, buy_now_enabled int, sale_type text, reviewed_at text, created_at text);
    CREATE TABLE properties_apartments (LIKE properties_houses);
    INSERT INTO properties_houses (id,user_id,moderation_status,property_type,price,created_at) VALUES
      (8,1,'approved','villa',500,'2025-01-01'),(9,2,'approved','house',50,'2025-02-01'),(10,1,'pending','house',55,'2025-01-01');
  ` +
      sql +
      ' COMMIT;',
  )
  const app = express()
  let session
  const stripe = {
    checkout: {
      sessions: {
        create: async (params) => {
          session = {
            ...params,
            url: 'https://checkout.stripe.com/',
            amount_total: params.line_items[0].price_data.unit_amount,
            currency: 'eur',
            id: 'cs_test_listing' + params.metadata.days,
            status: 'complete',
            payment_status: 'paid',
          }
          return session
        },
        retrieve: async () => session,
      },
    },
  }
  registerSellerCrmRoutes(app, {
    getPrisma: () => db,
    getStripe: () => stripe,
    resolveSession: async () => ({ user: { id: 1, role: 'seller' } }),
  })
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const request = (path = '', body) =>
    fetch(
      'http://127.0.0.1:' + server.address().port + '/api/seller/crm/promotion' + path,
      body
        ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
        : {},
    )
  const checkout = (overrides = {}) => request('/checkout', { propertyKey: key, days: 15, ...overrides })
  assert.equal((await (await request()).json()).average, 2)
  assert.equal((await checkout({ days: 30 })).status, 400)
  assert.equal((await checkout({ price: 1 })).status, 400)
  assert.equal((await checkout({ propertyKey: 'properties_houses:9' })).status, 404)
  assert.equal((await checkout({ propertyKey: 'properties_houses:10' })).status, 404)
  assert.equal((await checkout()).status, 200)
  const confirm = () => request('/confirm', { id: session.id })
  const [first, duplicate] = await Promise.all([confirm(), confirm()])
  assert.equal(first.status, 200)
  assert.equal(duplicate.status, 200)
  assert.equal(await db.seller_listing_boosts.count(), 1)
  assert.equal((await (await request()).json()).average, 1)
  assert.equal((await checkout({ days: 45 })).status, 200)
  assert.equal(session.amount_total, 3900)
  assert.equal((await confirm()).status, 200)
  const periods = await db.seller_listing_boosts.findMany({ orderBy: { starts_at: 'asc' } })
  assert.equal(periods.length, 2)
  assert.deepEqual(periods[0].ends_at, periods[1].starts_at)
  assert.equal(periods[1].ends_at - periods[0].starts_at, 60 * 86400000)
})
