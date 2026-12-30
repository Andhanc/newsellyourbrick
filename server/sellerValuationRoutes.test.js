import assert from 'node:assert/strict'
import test from 'node:test'
import { once } from 'node:events'
import express from 'express'
import { registerSellerValuationRoutes } from './sellerValuationRoutes.js'

test('only active sellers can start a valuation, with one run per seller', async (t) => {
  const users = {
    Buyer: { id: 1, role: 'buyer' },
    Blocked: { id: 2, role: 'seller', is_blocked: 1 },
    Seller: { id: 3, role: 'owner' },
  }
  let started
  let finish
  const pending = new Promise((resolve) => { finish = resolve })
  const requestStarted = new Promise((resolve) => { started = resolve })
  const app = express()
  registerSellerValuationRoutes(app, {
    resolveSession: async (req) => users[req.get('authorization')]
      ? { user: users[req.get('authorization')] }
      : null,
    analyze: async (input, { signal }) => {
      started({ input, signal })
      await pending
      return { message: 'Please describe the property.' }
    },
  })
  const server = app.listen(0, '127.0.0.1')
  t.after(() => { finish(); server.close() })
  await once(server, 'listening')

  const input = { locale: 'en', messages: [{ role: 'user', content: 'Help me value my flat' }] }
  const request = (authorization, body = JSON.stringify(input)) => fetch(
    `http://127.0.0.1:${server.address().port}/api/seller/valuation`,
    { method: 'POST', headers: { 'Content-Type': 'application/json', authorization }, body },
  )

  for (const [token, status, code] of [
    ['', 401, 'valuation_auth_required'],
    ['Buyer', 403, 'valuation_forbidden'],
    ['Blocked', 403, 'valuation_forbidden'],
  ]) {
    const response = await request(token)
    assert.equal(response.status, status)
    assert.deepEqual(await response.json(), { success: false, code })
  }
  const invalid = await request('Seller', '{')
  assert.equal(invalid.status, 400)
  assert.deepEqual(await invalid.json(), { success: false, code: 'valuation_invalid_input' })

  const first = request('Seller')
  const startedRequest = await requestStarted
  assert.deepEqual(startedRequest.input, input)
  assert.equal(startedRequest.signal.aborted, false)
  const second = await request('Seller')
  assert.equal(second.status, 429)
  assert.deepEqual(await second.json(), { success: false, code: 'valuation_rate_limited' })

  finish()
  const response = await first
  assert.equal(response.headers.get('Cache-Control'), 'no-store')
  assert.deepEqual(await response.json(), { success: true, message: 'Please describe the property.' })
})

test('lists only owned properties and streams the selected property’s sanitized facts', async (t) => {
  const stored = {
    id: 44, title: 'Personal listing title', area: 77, created_at: '2026-10-10T00:00:00Z',
    country: 'Spain', city: 'Valencia', property_type: 'apartment', elevator: 1, balcony: 0,
    tz_amenities_json: '["terrace","unrecognized_internal_field"]',
  }
  const apartmentModel = {
    async findMany({ where, select }) {
      assert.equal(where.user_id, 12)
      assert.deepEqual(Object.keys(select).sort(), ['area', 'created_at', 'id', 'title'])
      return [stored]
    },
    async findFirst({ where, select }) {
      assert.equal(where.user_id, 12)
      for (const field of ['address', 'description', 'photos', 'ownership_document', 'price']) assert.equal(select[field], undefined)
      return where.id === 44
        ? Object.fromEntries(Object.keys(select).map((field) => [field, stored[field]]))
        : null
    },
  }
  const app = express()
  registerSellerValuationRoutes(app, {
    resolveSession: async () => ({ user: { id: 12, role: 'seller' } }),
    getPrisma: () => ({
      properties_apartments: apartmentModel,
      properties_houses: { findMany: async () => [] },
      properties: { findMany: async () => [] },
    }),
    analyze: async ({ property }, { onProgress }) => {
      assert.deepEqual(property, {
        area: 77, property_type: 'apartment', country: 'Spain', city: 'Valencia', elevator: 1, amenities: ['terrace'],
      })
      onProgress({ phase: 'working', agents: [] })
      return { message: 'Research complete.', comparables: [] }
    },
  })
  const server = app.listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const endpoint = `http://127.0.0.1:${server.address().port}/api/seller/valuation`
  const listed = await fetch(`${endpoint}/properties`)
  assert.deepEqual(await listed.json(), {
    success: true,
    properties: [{ ref: 'properties_apartments:44', title: stored.title, area: 77 }],
    nextOffset: null,
  })

  const submit = (id) => fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/x-ndjson' },
    body: JSON.stringify({ locale: 'en', propertyRef: `properties_apartments:${id}`, messages: [{ role: 'user', content: 'Value this flat' }] }),
  })
  const inaccessible = await submit(23)
  assert.equal(inaccessible.status, 404)
  await inaccessible.body.cancel()
  const response = await submit(44)
  assert.match(response.headers.get('Content-Type'), /application\/x-ndjson/)
  const [progress, answer] = (await response.text()).trim().split('\n').map(JSON.parse)
  assert.equal(progress.progress.phase, 'working')
  assert.equal(answer.answer.message, 'Research complete.')
})
