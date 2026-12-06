import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { PrismaPg } from '@prisma/adapter-pg'
import prismaPackage from '@prisma/client'
import express from 'express'
import pg from 'pg'
import { registerSellerCrmRoutes } from './sellerCrmRoutes.js'

async function serve(t, options) {
  const app = express()
  registerSellerCrmRoutes(app, options)
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { server.closeAllConnections(); server.close() })
  return (path, { token, method = 'GET', body } = {}) => fetch(
    `http://127.0.0.1:${server.address().port}/api/seller/crm${path}`, {
      method, headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    },
  )
}

test('CRM requires a seller session and keeps responses private', async (t) => {
  const request = await serve(t, {
    getPrisma: () => assert.fail('Unauthorized requests must not access the CRM database'),
    resolveSession: async (req) => req.get('authorization') ? { user: { id: 1, role: 'buyer' } } : null,
  })
  const anonymous = await request('')
  assert.equal(anonymous.status, 401)
  assert.equal(anonymous.headers.get('cache-control'), 'no-store')
  assert.equal((await request('', { token: 'buyer' })).status, 403)
})

const databaseUrl = process.env.SELLER_CRM_TEST_DATABASE_URL
test('CRM persists seller-scoped entities and merges platform activity by buyer and listing', {
  skip: !databaseUrl && 'Set SELLER_CRM_TEST_DATABASE_URL to test PostgreSQL persistence',
}, async (t) => {
  const schema = `crm_test_${randomBytes(8).toString('hex')}`
  const admin = new pg.Pool({ connectionString: databaseUrl })
  await admin.query(`CREATE SCHEMA ${schema}`)
  const connection = { connectionString: databaseUrl, options: `-c search_path=${schema}` }
  const db = new pg.Pool(connection)
  const prisma = new prismaPackage.PrismaClient({ adapter: new PrismaPg(connection, { schema }) })
  t.after(async () => {
    await prisma.$disconnect()
    await db.end()
    await admin.query(`DROP SCHEMA ${schema} CASCADE`)
    await admin.end()
  })
  await db.query(`
    CREATE TABLE users (id int PRIMARY KEY, first_name text, last_name text, email text, country text);
    CREATE TABLE properties (id int, user_id int, title text, location text, price float, currency text, photos text,
      property_type text, is_auction int, test_timer_end_date text, auction_end_date text, moderation_status text);
    CREATE TABLE properties_apartments (LIKE properties);
    CREATE TABLE properties_houses (LIKE properties);
    ALTER TABLE properties_apartments
      ADD COLUMN sale_type text, ADD COLUMN is_debt int, ADD COLUMN has_debt int, ADD COLUMN purchase_request_id int,
      ADD COLUMN reserved_until text, ADD COLUMN buy_now_completed_at text, ADD COLUMN buy_now_winner_user_id int;
    ALTER TABLE properties_houses
      ADD COLUMN sale_type text, ADD COLUMN is_debt int, ADD COLUMN has_debt int, ADD COLUMN purchase_request_id int,
      ADD COLUMN reserved_until text, ADD COLUMN buy_now_completed_at text, ADD COLUMN buy_now_winner_user_id int;
    CREATE TABLE test_drive_bookings (id int PRIMARY KEY, user_id int, property_id int,
      property_table text, status text, start_date text, end_date text, created_at timestamptz);
    CREATE TABLE purchase_requests (id int PRIMARY KEY, seller_id text, buyer_id text, buyer_name text,
      buyer_email text, buyer_phone text, status text, property_id int, property_table text,
      property_type text, property_title text, request_date text, updated_at text, property_price float, property_currency text);
    CREATE TABLE bids (id int PRIMARY KEY, user_id int, property_id int, property_table text, bid_amount float, created_at timestamptz);
    CREATE TABLE auction_winners (id int PRIMARY KEY, user_id int, property_id int, property_table text,
      winning_bid_amount float, currency text, won_at text, updated_at text, status text, deposit_paid int);
    CREATE TABLE property_shares (id int PRIMARY KEY, buyer_id int, property_id int, property_type text,
      total_price float, currency text, shares_count int, purchase_date timestamptz, status text);
    CREATE TABLE stripe_payments (id int PRIMARY KEY, user_id int, plan_key text, status text, billing_reason text, paid_at text);
    INSERT INTO users VALUES (1,'Seller',NULL,NULL,NULL), (2,'Owner',NULL,NULL,NULL), (3,'Test','Buyer','buyer@example.test','ES'), (4,'Second','Buyer',NULL,'DE');
    INSERT INTO properties_houses (id,user_id,title,location,price,currency,property_type,is_auction,auction_end_date) VALUES
      (42,1,'House','Málaga',200000,'EUR','house',0,NULL),
      (44,1,'Auction','Málaga',250000,'EUR','villa',1,'2099-12-06'),
      (45,1,'Sold villa','Alicante',300000,'EUR','villa',0,NULL);
    UPDATE properties_houses SET buy_now_completed_at='2026-12-06', buy_now_winner_user_id=4 WHERE id=45;
    UPDATE properties_houses SET is_debt=1, moderation_status='approved' WHERE id=44;
    INSERT INTO properties_apartments (id,user_id,title,location,price,currency,property_type) VALUES
      (42,2,'Apartment','Valencia',100000,'EUR','apartment');
    INSERT INTO test_drive_bookings VALUES
      (11,3,42,'houses','approved','2026-12-06','2026-12-07',now()),
      (12,3,42,'apartments','pending','2026-12-06','2026-12-07',now());
    INSERT INTO purchase_requests VALUES
      (13,'1','3','Test Buyer','buyer@example.test','+34000000000','processing',42,NULL,'house','House','2026-12-06',NULL,200000,'EUR');
    INSERT INTO bids VALUES
      (21,3,44,'houses',210000,now()), (22,4,44,'properties_houses',215000,now()),
      (23,3,42,NULL,120000,now()), (24,4,42,'apartments',130000,now());
    INSERT INTO auction_winners VALUES
      (25,3,42,'houses',200000,'EUR','2026-12-05',NULL,'pending_deposit',0);
    INSERT INTO property_shares VALUES
      (26,3,42,'house',1200.50,'EUR',3,now(),'completed'),
      (27,4,42,'apartment',300,'EUR',1,now(),'completed');
    INSERT INTO stripe_payments VALUES
      (28,3,'property_reservation','paid','{"purchase_request_id":13,"purchase_variant":"auctionWinner"}','2026-12-06');
  `)
  const migration = new URL('../prisma/migrations/20261206153000_seller_crm/migration.sql', import.meta.url)
  await db.query(await readFile(migration, 'utf8'))
  const request = await serve(t, {
    getPrisma: () => prisma,
    resolveSession: async (req) => {
      const userId = Number(req.get('authorization')?.replace(/^Bearer /, ''))
      return [1, 2].includes(userId) ? { user: { id: userId, role: 'seller' } } : null
    },
  })
  const send = (path, method, body, token = '1') => request(path, { token, method, body })
  const add = async (path, body, token) => {
    const response = await send(path, 'POST', body, token)
    assert.equal(response.status, 201)
    return response.json()
  }
  const snapshot = async (token = '1') => {
    const response = await send('', 'GET', null, token)
    assert.equal(response.status, 200)
    return response.json()
  }

  const initial = await snapshot()
  assert.equal(initial.sellerId, 1)
  assert.deepEqual(initial.properties.map((property) => property.key), ['properties_houses:45', 'properties_houses:44', 'properties_houses:42'])
  assert.deepEqual(initial.inbound.map((event) => event.id).sort((a, b) => a - b), [11, 13, 21, 22, 25, 26, 45])
  const reservation = initial.inbound.find((event) => event.id === 13)
  const leader = initial.inbound.find((event) => event.id === 22)
  assert.deepEqual([reservation.stage, reservation.status, reservation.channel], ['reserved', 'reserve_paid', 'auction'])
  assert.deepEqual([leader.status, leader.channel, leader.buyerId], ['leading_bid', 'debt', 4])
  assert.equal(leader.buyerCountry, 'DE')
  assert.equal(reservation.buyerCountry, 'ES')
  assert.equal(initial.inbound.find((event) => event.id === 26).quantity, 3)
  assert.equal(initial.inbound.find((event) => event.id === 45).stage, 'won')
  assert.notEqual(initial.inbound.find((event) => event.id === 26).caseKey, reservation.caseKey)
  assert.equal((await send('/inbound/bid/23', 'POST', {})).status, 404)
  assert.equal((await send('/inbound/winner/25', 'POST', {}, '2')).status, 404)
  assert.equal((await send('/inbound/share/27', 'POST', {})).status, 404)
  assert.ok(initial.inbound.every((event) => ['buyerName', 'email', 'phone'].every((field) => !Object.hasOwn(event, field))))
  assert.equal((await send('/inbound/booking/12', 'POST', {})).status, 404)
  assert.equal((await send('/inbound/reservation/13', 'POST', {}, '2')).status, 404)
  const imports = await Promise.all([
    send('/inbound/booking/11', 'POST', {}),
    send('/inbound/reservation/13', 'POST', {}),
  ])
  for (const result of imports) assert.equal(result.status, 200)
  assert.equal((await imports[0].json()).id, (await imports[1].json()).id)

  const contact = await add('/contacts', { name: 'Offline Buyer', phone: '+34000000001' })
  const property = await add('/properties', { title: 'Offline Property', price: 0, currency: 'EUR' })
  const payload = { title: 'Offline Deal', contact_id: contact.id, property_key: `crm:${property.id}` }
  assert.equal((await send('/deals', 'POST', payload, '2')).status, 404)
  assert.equal((await send('/deals', 'POST', { ...payload, property_key: 'properties_apartments:42' })).status, 404)
  const deal = await add('/deals', payload)
  assert.equal((await send(`/deals/${deal.id}`, 'PATCH', { stage: 'won' }, '2')).status, 404)
  assert.equal((await send(`/deals/${deal.id}`, 'PATCH', { stage: 'negotiation' })).status, 200)
  assert.equal((await send(`/contacts/${contact.id}`, 'PATCH', { name: 'Buyer updated', email: '' })).status, 200)
  assert.equal((await send('/activities', 'POST', { kind: 'note', title: 'No deal' })).status, 400)
  const note = await add('/activities', { deal_id: deal.id, kind: 'note', title: 'Notes from viewing' })
  const activity = await add('/activities', { deal_id: deal.id, kind: 'call', title: 'Call back', due_at: '2026-12-07T10:00:00.000Z' })
  assert.equal((await send(`/activities/${note.id}`, 'PATCH', { completed: true })).status, 404)
  assert.equal((await send(`/activities/${activity.id}`, 'PATCH', { completed: true }, '2')).status, 404)
  assert.equal((await send(`/activities/${activity.id}`, 'PATCH', { completed: true })).status, 200)
  await db.query("INSERT INTO test_drive_bookings VALUES (14,4,42,'houses','pending','2026-12-08','2026-12-09',now())")
  const manual = await add('/deals', { title: 'Existing lead', contact_id: contact.id, stage: 'working' })
  assert.equal((await send('/inbound/booking/14', 'POST', { dealId: deal.id })).status, 409)
  const linked = await send('/inbound/booking/14', 'POST', { dealId: manual.id })
  assert.equal(linked.status, 200)
  const linkedDeal = await linked.json()
  assert.equal(linkedDeal.id, manual.id)
  assert.equal(linkedDeal.property_key, 'properties_houses:42')
  assert.equal(linkedDeal.stage, 'working')

  const final = await snapshot()
  assert.equal(final.deals.length, 3)
  assert.equal(final.inbound.find((event) => event.id === 14).dealId, manual.id)
  assert.equal(final.deals.find((item) => item.id === deal.id).stage, 'negotiation')
  assert.equal(final.contacts.length, 2)
  assert.ok(final.contacts.every((contact) => Object.keys(contact).sort().join() === 'buyer_id,id'))
  assert.ok(final.activities.find((item) => item.id === activity.id).completed_at)
  const other = await snapshot('2')
  assert.equal(other.sellerId, 2)
  assert.equal(other.deals.length, 0)
  assert.deepEqual(other.inbound.map((event) => event.id).sort((a, b) => a - b), [12, 23, 24, 27])
  assert.equal(other.contacts.length, 0)
  assert.equal(other.activities.length, 0)
})
