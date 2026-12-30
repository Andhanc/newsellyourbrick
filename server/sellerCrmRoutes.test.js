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
import { notifyDueSellerTasks } from './services/sellerTaskTimers.js'
import { flushSellerWhatsApp } from './services/sellerWhatsApp.js'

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

test('GET /promotion returns the signed-in seller’s positions within the full catalogue', async (t) => {
  const villa = { property_type: 'villa', moderation_status: 'approved', price: 180000 }
  const request = await serve(t, {
    resolveSession: async () => ({ user: { id: 7, role: 'seller' } }),
    getPrisma: () => ({
      seller_listing_boosts: { findMany: async () => [] },
      properties_apartments: { findMany: async () => [] },
      properties_houses: {
        findMany: async () => [
          { ...villa, id: 1, user_id: 7, created_at: '2026-01-01' },
          { ...villa, id: 2, user_id: 8, created_at: '2026-01-02' },
        ],
      },
    }),
  })
  const response = await request('/promotion')
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), {
    average: 2,
    positions: [{ key: 'properties_houses:1', rank: 2, until: null }],
  })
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
      property_type text, is_auction int, auction_starting_price float, test_timer_end_date text, auction_end_date text, moderation_status text, area float, description text, created_at text, test_timer_duration int);
    CREATE TABLE properties_apartments (LIKE properties);
    CREATE TABLE properties_houses (LIKE properties);
    ALTER TABLE properties_apartments
      ADD COLUMN sale_type text, ADD COLUMN is_debt int, ADD COLUMN has_debt int, ADD COLUMN purchase_request_id int,
      ADD COLUMN reserved_until text, ADD COLUMN buy_now_completed_at text, ADD COLUMN buy_now_winner_user_id int;
    ALTER TABLE properties_houses
      ADD COLUMN sale_type text, ADD COLUMN is_debt int, ADD COLUMN has_debt int, ADD COLUMN purchase_request_id int,
      ADD COLUMN reserved_until text, ADD COLUMN buy_now_completed_at text, ADD COLUMN buy_now_winner_user_id int;
    ALTER TABLE properties ADD COLUMN rejection_reason text, ADD COLUMN bedrooms int, ADD COLUMN rooms int,
      ADD COLUMN total_floors int, ADD COLUMN floor int, ADD COLUMN land_area float;
    ALTER TABLE properties_apartments ADD COLUMN rooms int, ADD COLUMN total_floors int, ADD COLUMN floor int;
    ALTER TABLE properties_houses ADD COLUMN bedrooms int, ADD COLUMN floors int, ADD COLUMN land_area float;
    ALTER TABLE properties_houses ADD COLUMN is_shared_ownership int;
    ALTER TABLE properties_apartments ADD COLUMN is_shared_ownership int;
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
    UPDATE properties_houses SET bedrooms=3, floors=2, land_area=800, auction_starting_price=190000, is_debt=1, moderation_status='approved' WHERE id=44;
    INSERT INTO properties_apartments (id,user_id,title,location,price,currency,property_type) VALUES
      (42,2,'Apartment','Valencia',100000,'EUR','apartment');
    UPDATE properties_apartments SET rooms=2, total_floors=8, floor=5 WHERE id=42;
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
      (29,3,'test_drive_booking','paid','{"type":"test_drive_booking","owner_user_id":1,"booking_id":11,"property_table":"properties_houses","property_id":42,"currency":"eur","stay_major":400,"total_major":900}','2026-12-05'),
      (30,3,'test_drive_booking','paid','{"type":"test_drive_booking","owner_user_id":2,"booking_id":11,"property_table":"properties_houses","property_id":42,"currency":"eur","stay_major":800}','2026-12-06'),
      (31,3,'test_drive_booking','paid','{"type":"test_drive_booking","owner_user_id":1,"booking_id":11,"property_table":"apartments","property_id":42,"currency":"eur","stay_major":950}','2026-12-06'),
      (28,3,'property_reservation','paid','{"purchase_request_id":13,"purchase_variant":"auctionWinner"}','2026-12-06');
    ALTER TABLE auction_winners ADD COLUMN deposit_amount float, ADD COLUMN deposit_due_date text;
    UPDATE test_drive_bookings SET end_date='2099-12-31' WHERE id=11;
  `)
  await db.query(await readFile(new URL('../prisma/migrations/20261225190000_booking_messages/migration.sql',import.meta.url),'utf8'))
  await db.query(await readFile(new URL('../prisma/migrations/20261225233000_seller_studio/migration.sql',import.meta.url),'utf8'))
  await db.query(`ALTER TABLE users ADD COLUMN deposit_amount float DEFAULT 100;
    CREATE TABLE stripe_subscription_state(user_id int primary key,current_period_end text,cancel_at_period_end int,status text,plan_key text,stripe_customer_id text);
    INSERT INTO stripe_subscription_state VALUES (1,'2099-12-30',0,'active','pro','privateStripeId');
    CREATE TABLE transactions(id serial PRIMARY KEY,user_id int,amount float,created_at timestamp DEFAULT now());
    INSERT INTO transactions(user_id,amount) VALUES (1,100),(2,567);`)
  const migration = new URL('../prisma/migrations/20261206153000_seller_crm/migration.sql', import.meta.url)
  await db.query(await readFile(migration, 'utf8'))
  await db.query(await readFile(new URL('../prisma/migrations/20261230210000_seller_task_timers/migration.sql', import.meta.url), 'utf8'))
  const request = await serve(t, {
    getPrisma: () => prisma,
    createSellerBillingPortal:async (_req,id)=>{assert.equal(id,'privateStripeId');return 'https://billing.stripe.com/'},
    resolveSession: async (req) => {
      const userId = Number(req.get('authorization')?.replace(/^Bearer /, ''))
      return [1, 2, 3, 4].includes(userId) ? { user: { id: userId, role: userId > 2 ? 'buyer' : 'seller' } } : null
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

  assert.equal((await send('/contacts','POST',{ name: 'Offline Buyer', phone: '+34000000001' })).status,404)
  // Existing offline contact. New contacts can only originate from a platform interaction.
  const contact = (await db.query("INSERT INTO seller_crm_contacts(seller_id,name) VALUES (1,'Legacy') RETURNING id")).rows[0]
  const property = await add('/properties', { title: 'Offline Property', price: 0, currency: 'EUR' })
  const payload = { title: 'Offline Deal', contact_id: contact.id, property_key: `crm:${property.id}` }
  assert.equal((await send('/deals', 'POST', payload, '2')).status, 404)
  assert.equal((await send('/deals', 'POST', { ...payload, property_key: 'properties_apartments:42' })).status, 404)
  const deal = await add('/deals', payload)
  assert.equal((await send(`/deals/${deal.id}`, 'PATCH', { stage: 'won' }, '2')).status, 404)
  assert.equal((await send(`/deals/${deal.id}`, 'PATCH', { stage: 'negotiation' })).status, 200)
  assert.equal((await send(`/contacts/${contact.id}`, 'PATCH', { name: 'Buyer updated', email: '' })).status, 404)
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

  const timer = { minutes: 1, locale: 'ru', mode: 'push' }
  const timed = { kind: 'task', title: 'Call about the house', timer }
  for (const minutes of [0, -1, 0.1, 527040]) {
    assert.equal((await send('/activities', 'POST', { ...timed, timer: { ...timer, minutes } })).status, 400)
  }
  assert.equal((await send('/activities', 'POST', { ...timed, kind: 'note', deal_id: deal.id })).status, 400)
  assert.equal((await send('/activities', 'POST', { ...timed, due_at: activity.due_at })).status, 400)
  const start = Date.now()
  const alarm = await add('/activities', timed)
  const alarmPath = '/activities/' + alarm.id
  assert.ok(Date.parse(alarm.due_at) >= start + 60000 && Date.parse(alarm.due_at) <= Date.now() + 60000)
  assert.equal(alarm.timer_minutes, 1)
  assert.equal((await send(alarmPath, 'PATCH', { timer }, '2')).status, 404)
  const pushes = []
  const notify = async (id, payload) => { pushes.push({ id, payload }); return { sent: 1 } }
  await notifyDueSellerTasks(prisma, notify, new Date(start))
  assert.equal(pushes.length, 0)
  const due = new Date(Date.parse(alarm.due_at) + 2000)
  await Promise.all([notifyDueSellerTasks(prisma, notify, due), notifyDueSellerTasks(prisma, notify, due)])
  assert.equal(pushes.length, 1)
  assert.equal(pushes[0].id, 1)
  assert.equal(pushes[0].payload.title, 'Время истекло')
  assert.equal(pushes[0].payload.body, timed.title)
  assert.equal(pushes[0].payload.data.path, '/owner-test/crm')
  const changeAlarm = async (body) => {
    assert.equal((await send(alarmPath, 'PATCH', body)).status, 200)
    return (await snapshot()).activities.find((a) => a.id === alarm.id)
  }
  const silent = await changeAlarm({ timer: { ...timer, mode: 'sound' } })
  assert.equal(silent.timer_notified_at, null)
  await notifyDueSellerTasks(prisma, notify, new Date(Date.now() + 70000))
  await changeAlarm({ timer })
  await changeAlarm({ completed: true })
  await notifyDueSellerTasks(prisma, notify, new Date(Date.now() + 70000))
  assert.equal(pushes.length, 1)
  const regular = await changeAlarm({ completed: false, due_at: activity.due_at })
  assert.equal(regular.timer_mode, null)
  assert.equal(regular.timer_minutes, null)
  assert.equal((await send(alarmPath, 'DELETE')).status, 200)

  const task = await add('/activities', { kind: 'task', title: 'Prepare documents', due_at: '2026-12-09T12:00:00.000Z' })
  const taskPath = '/activities/' + task.id
  assert.equal((await send(taskPath, 'DELETE', null, '2')).status, 404)
  assert.equal((await send(taskPath, 'DELETE', null, '3')).status, 403)
  assert.equal((await send('/activities/' + note.id, 'DELETE')).status, 404)
  assert.equal((await send(taskPath, 'DELETE')).status, 200)
  assert.equal((await send(taskPath, 'DELETE')).status, 404)
  assert.equal((await send('/activities/' + activity.id, 'DELETE')).status, 200)
  const afterDelete = await snapshot()
  assert.ok(afterDelete.activities.some((item) => item.id === note.id))
  assert.ok(!afterDelete.activities.some((item) => [task.id, activity.id].includes(item.id)))
  assert.ok(afterDelete.deals.some((item) => item.id === deal.id))

  assert.equal((await send('/billing-portal','POST',{},'2')).status,404)
  assert.equal((await send('/billing-portal','POST',{customer:'privateStripeId'})).status,400)
  assert.equal((await send('/billing-portal','POST',{})).status,200)
  const project={kind:'forecast',propertyKey:'properties_houses:42',content:{price:150000,fee:2,cost:1200}}
  assert.equal((await send('/projects','POST',project,'2')).status,404)
  assert.equal((await send('/projects','POST',{...project,content:{...project.content,fee:-1}})).status,400)
  assert.equal((await send('/projects','POST',project)).status,200)
  assert.equal((await send('/projects','POST',{...project,content:{...project.content,cost:1400}})).status,200)
  assert.equal((await send('/wallet','GET',undefined,'3')).status,403)
  const wallet = await (await send('/wallet')).json()
  assert.deepEqual(wallet.history.map(r=>r.amount),[100])
  assert.equal((await send('/withdrawals','POST',{cents:10001})).status,409)
  assert.equal((await send('/withdrawals','POST',{cents:0})).status,400)
  const withdrawal=await add('/withdrawals',{cents:1000})
  assert.equal((await send('/withdrawals','POST',{cents:1000})).status,409)
  const cancel='/withdrawals/'+withdrawal.id
  assert.equal((await send(cancel,'PATCH',{status:'cancelled'},'2')).status,404)
  assert.equal((await send(cancel,'PATCH',{status:'cancelled'})).status,200)
  assert.equal((await (await send('/wallet')).json()).balance,100)
  const workspace = await (await send('/workspace')).json()
  assert.deepEqual(workspace.inbound.filter(e => e.stay).map(e => e.stay),
    [{ amount: 400, currency: 'EUR', paidAt: '2026-12-05' }])
  assert.doesNotMatch(JSON.stringify(workspace),/privateStripeId/)
  assert.equal(workspace.billing.portal,true)
  assert.equal(workspace.projects.length,1)
  assert.equal(workspace.projects[0].content.cost,1400)
  const villa = workspace.properties.find(p=>p.id===44)
  assert.equal(villa.auction_end_date,'2099-12-06')
  assert.deepEqual([villa.rooms, villa.total_floors, villa.land_area, villa.auction_starting_price], [3, 2, 800, 190000])
  const otherWorkspace = await (await send('/workspace', 'GET', null, '2')).json()
  const apartment = otherWorkspace.properties.find(p=>p.key==='properties_apartments:42')
  assert.deepEqual([apartment.rooms, apartment.total_floors, apartment.floor], [2, 8, 5])
  assert.doesNotMatch(JSON.stringify(workspace),/Test Buyer|buyer@example|34000000000/)
  const path = '/test-drive/11/messages'
  const buyerPath = path + '?side=buyer'
  assert.equal((await send(path, 'GET', null,'2')).status,404)
  assert.equal((await send(path, 'GET', null,'3')).status,403)
  assert.equal((await send(buyerPath, 'GET', null,'4')).status,404)
  assert.equal((await send(buyerPath, 'GET', null,'1')).status,403)
  for(const body of [{topic:'sale'}, {topic:'arrival',text:'Hi'}, {topic:'arrival',recipient:4}]) {
    assert.equal((await send(path,'POST',body)).status,400)
  }
  await add(path,{topic:'arrival'})
  await add(buyerPath,{topic:'confirmed'},'3')
  const history=await (await send(path)).json()
  for(let i=0;i<7;i++)await add(path,{topic:'ready'})
  assert.equal((await send(path,'POST',{topic:'arrival'})).status,429)
  assert.equal((await send('/inbound/booking/11','POST',{seller_id:2})).status,400)
  assert.equal((await send('/deals/'+deal.id,'PATCH',{stage:'won',seller_id:2})).status,400)
  assert.equal((await send('/activities/'+activity.id,'PATCH',{completed:false,seller_id:2})).status,400)
  assert.equal((await send('/contacts/'+contact.id,'PATCH',{seller_id:2})).status,404)
  assert.deepEqual(history.messages.map(m=>[m.topic,m.from_seller]),[['arrival',true],['confirmed',false]])
  await db.query("UPDATE test_drive_bookings SET status='cancelled' WHERE id=11")
  assert.equal((await send(path,'POST',{topic:'keys'})).status,409)

  await db.query("ALTER TABLE users ADD COLUMN role text DEFAULT 'seller', ADD COLUMN phone_number text, ADD COLUMN is_blocked int DEFAULT 0")
  for (const migration of ['20261205120000_seller_google_calendar', '20261226013000_seller_whatsapp_alerts']) {
    await db.query(await readFile(new URL('../prisma/migrations/' + migration + '/migration.sql', import.meta.url), 'utf8'))
  }
  const alerts = '/whatsapp'
  const consent = { enabled: true, locale: 'ru' }
  assert.equal((await send(alerts, 'POST', consent, '3')).status, 403)
  assert.equal((await send(alerts, 'POST', consent)).status, 409)
  await db.query("UPDATE users SET phone_number='+34 600 001 234' WHERE id=1")
  assert.equal((await send(alerts, 'POST', { ...consent, phone: '123456789' })).status, 400)
  assert.deepEqual(await (await send(alerts, 'POST', consent)).json(), { enabled: true, phone: '••• 1234', ready: false })
  assert.equal((await (await send(alerts, 'GET', null, '2')).json()).enabled, false)
  const sent = []
  const deliver = async (phone, text) => { sent.push({ phone, text }); return { ok: true } }
  await db.query(`INSERT INTO test_drive_bookings VALUES
    (51,3,42,'houses','pending','2027-01-03','2027-01-05',now()),
    (52,3,42,'apartments','pending','2027-01-03','2027-01-05',now())`)
  await flushSellerWhatsApp(prisma, async () => ({ ok: false }))
  assert.equal((await db.query('SELECT attempts FROM seller_whatsapp_outbox')).rows[0].attempts, 1)
  await db.query('UPDATE seller_whatsapp_outbox SET run_after=now()')
  await Promise.all([flushSellerWhatsApp(prisma, deliver), flushSellerWhatsApp(prisma, deliver)])
  assert.equal(sent.length, 1)
  assert.equal(sent[0].phone, '34600001234')
  assert.match(sent[0].text, /Тест-драйв #51/)
  assert.doesNotMatch(sent[0].text, /Test Buyer|buyer@example|34000000000/)
  await db.query("UPDATE test_drive_bookings SET status='pending' WHERE id=51")
  await flushSellerWhatsApp(prisma, deliver)
  assert.equal(sent.length, 1)
  await db.query("UPDATE test_drive_bookings SET status='approved' WHERE id=51")
  await flushSellerWhatsApp(prisma, async (phone, text) => {
    await db.query("UPDATE test_drive_bookings SET status='cancelled' WHERE id=51")
    return deliver(phone, text)
  })
  assert.match(sent[1].text, /Подтверждено/)
  assert.match(sent[2].text, /Отменено/)
  await db.query("UPDATE test_drive_bookings SET start_date='2027-01-04' WHERE id=51")
  await send(alerts, 'POST', { ...consent, enabled: false })
  await flushSellerWhatsApp(prisma, deliver)
  assert.equal(sent.length, 3)
  await send(alerts, 'POST', consent)
  await db.query("UPDATE users SET phone_number='+34 600 005 678' WHERE id=1")
  assert.equal((await (await send(alerts)).json()).enabled, false)
})
