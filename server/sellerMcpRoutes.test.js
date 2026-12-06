import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import express from 'express'
import pg from 'pg'
import { registerSellerMcpRoutes } from './sellerMcpRoutes.js'
import { getSellerMcpConfig, hashToken, randomToken, redirectProvider } from './services/sellerMcpOAuth.js'

const config = getSellerMcpConfig({ NODE_ENV: 'production', MCP_PUBLIC_ORIGIN: 'https://api.example.com', MCP_TOKEN_KEY: '42'.repeat(32) })
const cabinetPath = '/api/seller/plugins/mcp'

async function runServer(t, options) {
  const app = express()
  registerSellerMcpRoutes(app, { config, frontendBase: 'https://example.com', ...options })
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { server.closeAllConnections(); server.close() })
  return `http://127.0.0.1:${server.address().port}`
}

test('MCP publishes a resource-scoped OAuth challenge and accepts only supported callback URLs', async (t) => {
  const base = await runServer(t, {})
  const unauthorized = await fetch(`${base}/mcp`, { method: 'POST' })
  assert.equal(unauthorized.status, 401)
  assert.match(unauthorized.headers.get('www-authenticate'), /oauth-protected-resource\/mcp/)
  const resource = await (await fetch(`${base}/.well-known/oauth-protected-resource/mcp`)).json()
  assert.deepEqual(resource.scopes_supported, ['seller:read'])
  assert.equal(resource.resource, config.resource)
  const metadata = await (await fetch(`${base}/.well-known/oauth-authorization-server`)).json()
  assert.deepEqual(metadata.code_challenge_methods_supported, ['S256'])
  const foreignOrigin = await fetch(`${base}/mcp`, { method: 'POST', headers: { Origin: 'https://elsewhere.example' } })
  assert.equal(foreignOrigin.status, 403)
  assert.equal(redirectProvider('https://chatgpt.com/connector/oauth/some-id'), 'ChatGPT')
  assert.equal(redirectProvider('https://oauth-redirect.googleusercontent.com/r/example-123'), 'Gemini')
  assert.equal(redirectProvider('http://localhost:48128/oauth/callback'), 'Gemini CLI')
  assert.equal(redirectProvider('https://claude.ai@unrelated.example/api/mcp/auth_callback'), null)
  assert.equal(redirectProvider('https://claude.ai/api/mcp/auth_callback?next=https://unrelated.example'), null)
  assert.equal(redirectProvider('http://localhost:48128/arbitrary-path'), null)
  assert.equal(getSellerMcpConfig({ NODE_ENV: 'production', MCP_TOKEN_KEY: '42'.repeat(32) }).resource,
    'https://sellyourbrick.com/mcp')
  assert.equal(getSellerMcpConfig({ NODE_ENV: 'production' }), null)
  assert.equal(getSellerMcpConfig({
    NODE_ENV: 'production', MCP_PUBLIC_ORIGIN: 'http://localhost:3000', MCP_TOKEN_KEY: '42'.repeat(32),
  }), null)
})

const databaseUrl = process.env.SELLER_MCP_TEST_DATABASE_URL
test('OAuth consent and SDK tools enforce seller ownership and support refresh and revocation', {
  skip: !databaseUrl && 'Set SELLER_MCP_TEST_DATABASE_URL to run against PostgreSQL',
}, async (t) => {
  const schema = `mcp_test_${randomBytes(8).toString('hex')}`
  const admin = new pg.Pool({ connectionString: databaseUrl })
  await admin.query(`CREATE SCHEMA ${schema}`)
  const connect = { connectionString: databaseUrl, options: `-c search_path=${schema}` }
  const db = new pg.Pool(connect)
  const prisma = new PrismaClient({ adapter: new PrismaPg(connect, { schema }) })
  t.after(async () => {
    await prisma.$disconnect()
    await db.end()
    await admin.query(`DROP SCHEMA ${schema} CASCADE`)
    await admin.end()
  })
  await db.query(`
    CREATE TABLE users (id int PRIMARY KEY, role text, is_blocked int);
    CREATE TABLE properties_houses (id int, user_id int, title text, property_type text, price float, currency text,
      moderation_status text, is_auction int, auction_end_date text, test_timer_end_date text);
    CREATE TABLE properties_apartments (LIKE properties_houses);
    CREATE TABLE properties (LIKE properties_houses);
    CREATE TABLE test_drive_bookings (id int, property_id int, property_table text, status text, start_date text,
      end_date text, created_at timestamptz, buyer_contact_channel text);
    CREATE TABLE bids (id int, user_id int, property_id int, property_table text, bid_amount float, created_at timestamptz);
    INSERT INTO users VALUES (1, 'seller', 0), (2, 'buyer', 0), (3, 'owner', 0);
    INSERT INTO properties_houses VALUES (42, 1, 'Seller house', 'house', 50000, 'EUR', 'approved', 1, '2080-12-24', '2099-12-24');
    INSERT INTO properties_apartments VALUES (42, 3, 'Other apartment', 'apartment', 50000, 'USD', 'approved', 1, NULL, NULL);
    INSERT INTO properties VALUES (81, 1, 'Legacy listing', 'apartment', 25000, 'EUR', 'pending', 0, NULL, NULL);
    INSERT INTO bids VALUES (1, 2, 42, 'houses', 12000, '2099-12-02'), (2, 2, 42, NULL, 20000, '2099-12-03');
    INSERT INTO test_drive_bookings VALUES
      (1, 42, 'properties_houses', 'approved', '2099-12-11', '2099-12-12', now(), 'private'),
      (2, 42, 'apartments', 'pending', '2099-12-11', '2099-12-12', now(), 'private'),
      (3, 42, 'houses', 'approved', '2001-12-11', '2001-12-12', now(), 'private');
  `)
  await db.query(await readFile(new URL('../prisma/migrations/20261206120000_seller_mcp/migration.sql', import.meta.url), 'utf8'))
  await db.query(await readFile(new URL('../prisma/migrations/20261206123000_seller_mcp_personal_links/migration.sql', import.meta.url), 'utf8'))
  const base = await runServer(t, {
    getPrisma: () => prisma,
    resolveSession: async (req) => {
      const id = Number(req.get('authorization')?.replace('Bearer test-', ''))
      if (!id) return null
      return { user: await prisma.users.findUnique({ where: { id }, select: { id: true, role: true, is_blocked: true } }) }
    },
  })
  const callback = 'https://claude.ai/api/mcp/auth_callback'
  const register = await fetch(`${base}/mcp/oauth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ redirect_uris: [callback], token_endpoint_auth_method: 'none' }) })
  assert.equal(register.status, 201)
  const { client_id: clientId } = await register.json()
  const verifier = randomToken()
  const authQuery = new URLSearchParams({ client_id: clientId, response_type: 'code', code_challenge_method: 'S256',
    code_challenge: hashToken(verifier), redirect_uri: callback, state: 'test-state', resource: config.resource })
  const authorization = await fetch(`${base}/mcp/oauth/authorize?${authQuery}`, { redirect: 'manual' })
  assert.equal(authorization.status, 303)
  const { pathname, hash } = new URL(authorization.headers.get('location'))
  assert.equal(pathname, '/owner-test/plugins')
  const request = new URLSearchParams(hash.slice(1)).get('mcpConsent')
  const decide = (id, allow = true) => fetch(`${base}${cabinetPath}/consent`, { method: 'POST',
    headers: { Authorization: `Bearer test-${id}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ request, allow }) })
  assert.equal((await decide(2)).status, 403)
  const approved = await decide(1)
  assert.equal(approved.status, 200)
  const answer = new URL((await approved.json()).url)
  assert.equal(answer.searchParams.get('state'), 'test-state')
  assert.equal(answer.searchParams.get('iss'), config.origin)
  assert.equal((await decide(3)).status, 404)

  const token = (payload) => fetch(`${base}/mcp/oauth/token`, {
    method: 'POST', body: new URLSearchParams({ client_id: clientId, resource: config.resource, ...payload }),
  })
  const grant = { grant_type: 'authorization_code', code: answer.searchParams.get('code'), redirect_uri: callback, code_verifier: verifier }
  assert.equal((await token({ ...grant, code_verifier: randomToken() })).status, 400)
  assert.equal((await token({ ...grant, resource: 'https://somewhere-else.example/mcp' })).status, 400)
  const concurrent = await Promise.all([token(grant), token(grant)])
  assert.deepEqual(concurrent.map(({ status }) => status).sort(), [200, 400])
  const credentials = await concurrent.find(({ ok }) => ok).json()
  const client = new Client({ name: 'seller-mcp-test', version: '1.0.0' })
  t.after(() => client.close())
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
    requestInit: { headers: { Authorization: `Bearer ${credentials.access_token}` } },
  }))
  const { tools } = await client.listTools()
  assert.deepEqual(tools.map(({ name }) => name), ['list_seller_properties', 'list_seller_bids', 'get_seller_booking_summary'])
  assert.ok(tools.every(({ annotations }) => annotations.readOnlyHint && !annotations.destructiveHint))
  const call = async (name, args = {}) => {
    const result = await client.callTool({ name, arguments: args })
    assert.equal(result.isError, undefined, JSON.stringify(result.content))
    return result.structuredContent
  }
  const properties = await call('list_seller_properties', { limit: 1 })
  assert.equal(properties.total, 2)
  assert.equal(properties.next_offset, 1)
  assert.deepEqual(properties.by_status, { approved: 1, pending: 1 })
  const bids = await call('list_seller_bids')
  assert.equal(bids.total, 1)
  assert.equal(bids.items[0].amount, 12000)
  assert.equal(bids.items[0].user_id, undefined)
  const ownBookings = await call('get_seller_booking_summary', { property_id: 42, property_table: 'properties_houses' })
  assert.deepEqual(ownBookings.by_status, { approved: 2 })
  assert.equal(ownBookings.total, 2)
  assert.equal(ownBookings.active, 1)
  assert.equal(ownBookings.items[0].buyer_contact_channel, undefined)
  const foreignBookings = await call('get_seller_booking_summary', { property_id: 42, property_table: 'properties_apartments' })
  assert.deepEqual(foreignBookings, { total: 0, active: 0, by_status: {}, items: [], next_offset: null })
  assert.equal((await client.callTool({ name: 'list_seller_properties', arguments: { seller_id: 3 } })).isError, true)

  const manageLink = (provider, method, id) => fetch(`${base}${cabinetPath}/personal/${provider}`, {
    method, headers: id ? { Authorization: `Bearer test-${id}` } : {},
  })
  assert.equal((await manageLink('claude', 'PUT')).status, 401)
  assert.equal((await manageLink('claude', 'PUT', 2)).status, 403)
  assert.equal((await manageLink('unknown', 'PUT', 1)).status, 404)
  const issued = await Promise.all([
    manageLink('claude', 'PUT', 1).then((res) => res.json()),
    manageLink('claude', 'PUT', 1).then((res) => res.json()),
  ])
  assert.deepEqual(issued[0], issued[1])
  assert.deepEqual(await (await manageLink('claude', 'GET', 1)).json(), issued[0])
  assert.deepEqual(await (await manageLink('claude', 'GET', 3)).json(), { link: null })
  const personalPath = new URL(issued[0].link.url).pathname
  const privateClient = new Client({ name: 'personal-mcp-test', version: '1.0.0' })
  t.after(() => privateClient.close())
  await privateClient.connect(new StreamableHTTPClientTransport(new URL(personalPath, base)))
  const privateTools = (await privateClient.listTools()).tools
  assert.deepEqual(privateTools.map(({ name }) => name), tools.map(({ name }) => name))
  assert.deepEqual(privateTools[0]._meta.securitySchemes, [{ type: 'noauth' }])
  const personalBids = await privateClient.callTool({ name: 'list_seller_bids', arguments: {} })
  assert.deepEqual(personalBids.structuredContent, bids)
  const tampered = personalPath.slice(0, -1) + (personalPath.endsWith('A') ? 'B' : 'A')
  assert.equal((await fetch(`${base}${tampered}`)).status, 404)
  await manageLink('claude', 'DELETE', 3)
  assert.equal((await fetch(`${base}${personalPath}`)).status, 405)
  assert.deepEqual(await (await manageLink('claude', 'DELETE', 1)).json(), { link: null })
  assert.equal((await fetch(`${base}${personalPath}`)).status, 404)

  const another = await (await manageLink('gemini', 'PUT', 1)).json()
  const expiringPath = new URL(another.link.url).pathname
  await db.query("UPDATE seller_mcp_personal_links SET expires_at = '2001-01-01' WHERE seller_id = 1")
  assert.equal((await fetch(`${base}${expiringPath}`)).status, 404)
  const replacement = await (await manageLink('gemini', 'PUT', 1)).json()
  assert.notEqual(replacement.link.url, another.link.url)

  const refreshed = await token({ grant_type: 'refresh_token', refresh_token: credentials.refresh_token })
  assert.equal(refreshed.status, 200)
  assert.notEqual((await refreshed.json()).refresh_token, credentials.refresh_token)
  assert.equal((await token({ grant_type: 'refresh_token', refresh_token: credentials.refresh_token })).status, 400)
  await db.query('UPDATE users SET is_blocked = 1 WHERE id = 1')
  const mcp = () => fetch(`${base}/mcp`, { method: 'POST', headers: { Authorization: `Bearer ${credentials.access_token}` } })
  assert.equal((await mcp()).status, 401)
  const replacementPath = new URL(replacement.link.url).pathname
  assert.equal((await fetch(`${base}${replacementPath}`)).status, 404)
  await db.query('UPDATE users SET is_blocked = 0 WHERE id = 1')
  const disconnected = await fetch(`${base}${cabinetPath}`, { method: 'DELETE', headers: { Authorization: 'Bearer test-1' } })
  assert.deepEqual(await disconnected.json(), { connections: 0 })
  assert.equal((await mcp()).status, 401)
  assert.equal((await fetch(`${base}${replacementPath}`)).status, 404)
})
