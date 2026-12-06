import express from 'express'
import { rateLimit } from 'express-rate-limit'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { z } from 'zod'
import { getSellerMcpData } from './services/sellerMcpData.js'
import { issuePersonalLink, PERSONAL_LINK_PATH, personalLinkProviders, personalLinkUrl, readPersonalLinkId } from './services/sellerMcpPersonalLinks.js'
import {
  afterSeconds, AUTH_METHODS, getOAuthClient, getSellerMcpConfig, GRANT_TYPES, hashToken, isSeller,
  issueTokens, OAUTH_PATH, OAUTH_SCOPES, randomToken, readAccessToken, redirectProvider,
  refreshExpiry, SCOPE, tokenPattern, validScope,
} from './services/sellerMcpOAuth.js'

const CABINET_API = '/api/seller/plugins/mcp'
const CABINET_PERSONAL = `${CABINET_API}/personal/:provider`
const parseJson = express.json({ limit: '12kb' })
const parseForm = express.urlencoded({ extended: false, limit: '8kb', parameterLimit: 20 })
const verifierPattern = /^[A-Za-z0-9._~-]{43,128}$/
const sellerIdentity = { seller: { select: { id: true, role: true, is_blocked: true } } }

const listInput = z.strictObject({
  property_id: z.number().int().positive().max(2147483647).optional(),
  property_table: z.enum(['properties_apartments', 'properties_houses', 'properties']).optional(),
  limit: z.number().int().min(1).max(50).optional().describe('Page size (default 20)'),
  offset: z.number().int().min(0).max(1000000).optional().describe('Use next_offset to fetch the next page'),
}).refine(({ property_id, property_table }) => Boolean(property_id) === Boolean(property_table), {
  message: 'Provide both property_id and property_table to filter by a listing',
})

const tools = [
  ['list_seller_properties', 'Seller properties', 'List your own properties with their table, price, moderation status and auction end date.', 'properties'],
  ['list_seller_bids', 'Bids on seller properties', 'List bids received on your own properties, with amount, currency and time. Optionally filter by property_id and property_table.', 'bids'],
  ['get_seller_booking_summary', 'Seller test-drive bookings', 'Count and list test-drive bookings for your own properties. Returns total, counts by status, active bookings and a page of dates and statuses. Active means pending, paid or approved and not already ended.', 'bookings'],
]

const errorResponse = (res, error, status = 400) => res.status(status).json({ error })
const isToken = (value) => typeof value === 'string' && tokenPattern.test(value)

function invalidClient(req, res) {
  if (req.get('authorization')) res.set('WWW-Authenticate', 'Basic realm="SellYourBrick MCP"')
  return errorResponse(res, 'invalid_client', 401)
}

function route(handler) {
  return (req, res) => {
    res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' })
    Promise.resolve().then(() => handler(req, res)).catch((error) => {
      console.error('[seller-mcp]', error.code || error.name)
      if (!res.headersSent) errorResponse(res, 'server_error', 500)
    })
  }
}

function publicLimiter(limit) {
  return rateLimit({ windowMs: 60_000, limit, standardHeaders: 'draft-8', legacyHeaders: false,
    handler: (_req, res) => errorResponse(res, 'rate_limited', 429) })
}

function matchesResource(resource, config) {
  return resource === undefined || resource === config.resource
}

export function registerSellerMcpRoutes(app, {
  getPrisma, resolveSession, frontendBase, config = getSellerMcpConfig(),
  identifyRedirect = redirectProvider, readData = getSellerMcpData,
}) {
  app.get(`${CABINET_API}/status`, route((_req, res) => res.json({ url: config?.resource ?? null })))
  if (!config) {
    app.all(['/mcp', PERSONAL_LINK_PATH, CABINET_PERSONAL], route((_req, res) => errorResponse(res, 'mcp_unavailable', 503)))
    return
  }

  const { origin, resource } = config
  const discoveryPath = '/.well-known/oauth-protected-resource/mcp'
  const protectedMetadata = { resource, authorization_servers: [origin], scopes_supported: [SCOPE], bearer_methods_supported: ['header'] }
  const registrationLimit = publicLimiter(30)
  const authorizationLimit = publicLimiter(90)
  const tokenLimit = publicLimiter(180)
  const personalLimit = publicLimiter(180)
  let nextCleanup = 0

  function expireOldRecords(db) {
    if (Date.now() < nextCleanup) return
    nextCleanup = Date.now() + 3600_000
    const expired = { expires_at: { lte: new Date() } }
    Promise.allSettled([
      db.seller_mcp_authorizations.deleteMany({ where: expired }),
      db.seller_mcp_grants.deleteMany({ where: expired }),
      db.seller_mcp_personal_links.deleteMany({ where: expired }),
    ]).then((results) => {
      if (results.some((item) => item.status === 'rejected')) nextCleanup = Date.now() + 60_000
    })
  }

  const cabinetOnly = (handler) => route(async (req, res) => {
    const session = await resolveSession(req)
    if (!session?.user) return errorResponse(res, 'sign_in_required', 401)
    if (!isSeller(session.user)) return errorResponse(res, 'seller_required', 403)
    return handler(req, res, Number(session.user.id))
  })

  const withPersonalLink = (handler) => cabinetOnly((req, res, sellerId) => {
    const provider = req.params.provider
    if (!personalLinkProviders.has(provider)) return errorResponse(res, 'invalid_provider', 404)
    return handler(req, res, sellerId, provider)
  })

  app.get([discoveryPath, '/.well-known/oauth-protected-resource'], (_req, res) => res.json(protectedMetadata))
  app.get('/.well-known/oauth-authorization-server', (_req, res) => res.json({
    issuer: origin,
    authorization_endpoint: `${origin}${OAUTH_PATH}/authorize`,
    token_endpoint: `${origin}${OAUTH_PATH}/token`,
    registration_endpoint: `${origin}${OAUTH_PATH}/register`,
    revocation_endpoint: `${origin}${OAUTH_PATH}/revoke`,
    scopes_supported: OAUTH_SCOPES,
    grant_types_supported: GRANT_TYPES,
    response_types_supported: ['code'],
    token_endpoint_auth_methods_supported: AUTH_METHODS,
    revocation_endpoint_auth_methods_supported: AUTH_METHODS,
    authorization_response_iss_parameter_supported: true,
    code_challenge_methods_supported: ['S256'],
  }))

  app.post(`${OAUTH_PATH}/register`, registrationLimit, parseJson, route(async (req, res) => {
    const { redirect_uris: redirects, token_endpoint_auth_method: method = 'client_secret_basic',
      grant_types: grants = GRANT_TYPES, response_types: responses = ['code'] } = req.body ?? {}
    if (!Array.isArray(redirects) || redirects.length === 0 || redirects.length > 4 ||
      redirects.some((uri) => typeof uri !== 'string' || uri.length > 512)) return errorResponse(res, 'invalid_redirect_uri')
    const providers = new Set(redirects.map(identifyRedirect))
    if (providers.size !== 1 || providers.has(null) || providers.has(undefined)) return errorResponse(res, 'invalid_redirect_uri')
    if (!AUTH_METHODS.includes(method) || !Array.isArray(grants) || !grants.includes('authorization_code') ||
      grants.some((grant) => !GRANT_TYPES.includes(grant)) || !Array.isArray(responses) || responses.length !== 1 || responses[0] !== 'code') {
      return errorResponse(res, 'invalid_client_metadata')
    }
    const db = getPrisma()
    const secret = method === 'none' ? null : randomToken()
    const client = await db.seller_mcp_clients.create({ data: {
      id: randomToken(), name: [...providers][0], redirect_uris: [...new Set(redirects)],
      auth_method: method, secret_hash: secret ? hashToken(secret) : null,
    } })
    return res.status(201).json({
      client_id: client.id, client_id_issued_at: Math.floor(client.created_at.getTime() / 1000),
      client_name: client.name, redirect_uris: client.redirect_uris,
      ...(secret ? { client_secret: secret, client_secret_expires_at: 0 } : {}),
      token_endpoint_auth_method: method, grant_types: GRANT_TYPES, response_types: ['code'],
    })
  }))

  app.get(`${OAUTH_PATH}/authorize`, authorizationLimit, route(async (req, res) => {
    const { client_id: id, redirect_uri: uri, state, code_challenge: challenge, code_challenge_method: method,
      response_type: responseType, scope, resource: target } = req.query
    if (!isToken(id) || typeof uri !== 'string' || uri.length > 512 ||
      (state !== undefined && (typeof state !== 'string' || state.length > 1024)) ||
      !isToken(challenge) || method !== 'S256' || responseType !== 'code') return errorResponse(res, 'invalid_request')
    const db = getPrisma()
    const client = await db.seller_mcp_clients.findUnique({ where: { id } })
    if (!client?.redirect_uris.includes(uri) || !identifyRedirect(uri)) return errorResponse(res, 'invalid_redirect_uri')
    const callback = new URL(uri)
    callback.searchParams.set('iss', origin)
    if (state !== undefined) callback.searchParams.set('state', state)
    if (!matchesResource(target, config) || !validScope(scope)) {
      callback.searchParams.set('error', matchesResource(target, config) ? 'invalid_scope' : 'invalid_target')
      return res.redirect(303, callback.href)
    }
    expireOldRecords(db)
    const request = randomToken()
    await db.seller_mcp_authorizations.create({ data: {
      id: hashToken(request), client_id: id, redirect_uri: uri, state,
      code_challenge: challenge, expires_at: afterSeconds(900),
    } })
    const consent = new URL('/owner-test/plugins', frontendBase || origin)
    consent.hash = new URLSearchParams({ mcpConsent: request }).toString()
    return res.redirect(303, consent.href)
  }))

  app.get(`${CABINET_API}/consent`, cabinetOnly(async (req, res) => {
    if (!isToken(req.query.request)) return errorResponse(res, 'invalid_request')
    const authorization = await getPrisma().seller_mcp_authorizations.findFirst({
      where: { id: hashToken(req.query.request), expires_at: { gt: new Date() }, code_hash: null },
      include: { client: { select: { name: true } } },
    })
    return authorization ? res.json({ provider: authorization.client.name }) : errorResponse(res, 'expired_request', 404)
  }))

  app.post(`${CABINET_API}/consent`, parseJson, cabinetOnly(async (req, res, sellerId) => {
    const { request, allow } = req.body ?? {}
    if (!isToken(request) || typeof allow !== 'boolean') return errorResponse(res, 'invalid_request')
    const db = getPrisma()
    const where = { id: hashToken(request), expires_at: { gt: new Date() }, code_hash: null }
    const authorization = await db.seller_mcp_authorizations.findFirst({ where })
    if (!authorization || !identifyRedirect(authorization.redirect_uri)) return errorResponse(res, 'expired_request', 404)
    const callback = new URL(authorization.redirect_uri)
    callback.searchParams.set('iss', origin)
    if (authorization.state !== null) callback.searchParams.set('state', authorization.state)
    if (!allow) {
      const removed = await db.seller_mcp_authorizations.deleteMany({ where })
      if (removed.count !== 1) return errorResponse(res, 'expired_request', 404)
      callback.searchParams.set('error', 'access_denied')
    } else {
      const code = randomToken()
      const updated = await db.seller_mcp_authorizations.updateMany({ where, data: {
        code_hash: hashToken(code), seller_id: sellerId, expires_at: afterSeconds(120),
      } })
      if (updated.count !== 1) return errorResponse(res, 'expired_request', 404)
      callback.searchParams.set('code', code)
    }
    return res.json({ url: callback.href })
  }))

  app.post(`${OAUTH_PATH}/token`, tokenLimit, parseForm, route(async (req, res) => {
    const { grant_type: grantType, code, code_verifier: verifier, redirect_uri: uri,
      refresh_token: refreshToken, scope, resource: target } = req.body ?? {}
    if (!GRANT_TYPES.includes(grantType)) return errorResponse(res, 'unsupported_grant_type')
    if (!matchesResource(target, config)) return errorResponse(res, 'invalid_target')
    if (!validScope(scope)) return errorResponse(res, 'invalid_scope')
    const db = getPrisma()
    const client = await getOAuthClient(db, req)
    if (!client) return invalidClient(req, res)
    const active = { client_id: client.id, expires_at: { gt: new Date() } }

    if (grantType === 'refresh_token') {
      if (!isToken(refreshToken)) return errorResponse(res, 'invalid_grant')
      const where = { ...active, refresh_hash: hashToken(refreshToken) }
      const grant = await db.seller_mcp_grants.findFirst({ where, include: sellerIdentity })
      if (!grant || !isSeller(grant.seller)) return errorResponse(res, 'invalid_grant')
      // Gemini persistent linking expects the same refresh token on each exchange.
      const nextToken = client.name === 'Gemini' ? refreshToken : randomToken()
      const updated = await db.seller_mcp_grants.updateMany({ where, data: {
        refresh_hash: hashToken(nextToken), expires_at: refreshExpiry(),
      } })
      if (updated.count !== 1) return errorResponse(res, 'invalid_grant')
      return res.json(await issueTokens(config, grant, nextToken))
    }

    if (!isToken(code) || typeof verifier !== 'string' || !verifierPattern.test(verifier) ||
      typeof uri !== 'string' || !client.redirect_uris.includes(uri)) return errorResponse(res, 'invalid_grant')
    const where = { ...active, code_hash: hashToken(code), code_challenge: hashToken(verifier), redirect_uri: uri }
    const newRefreshToken = randomToken()
    const grant = await db.$transaction(async (tx) => {
      const attempt = await tx.seller_mcp_authorizations.findFirst({ where, include: sellerIdentity })
      if (!attempt || !isSeller(attempt.seller)) return null
      const consumed = await tx.seller_mcp_authorizations.deleteMany({ where })
      if (consumed.count !== 1) return null
      return tx.seller_mcp_grants.create({ data: {
        id: randomToken(), refresh_hash: hashToken(newRefreshToken),
        client_id: client.id, seller_id: attempt.seller_id, expires_at: refreshExpiry(),
      } })
    })
    return grant ? res.json(await issueTokens(config, grant, newRefreshToken)) : errorResponse(res, 'invalid_grant')
  }))

  app.post(`${OAUTH_PATH}/revoke`, tokenLimit, parseForm, route(async (req, res) => {
    const db = getPrisma()
    const client = await getOAuthClient(db, req)
    if (!client) return invalidClient(req, res)
    const token = req.body?.token
    const match = isToken(token) ? { refresh_hash: hashToken(token) } : { id: (await readAccessToken(config, token))?.grant }
    if (match.refresh_hash || match.id) {
      await db.seller_mcp_grants.deleteMany({ where: { ...match, client_id: client.id } })
    }
    return res.status(200).end()
  }))

  app.get(CABINET_API, cabinetOnly(async (_req, res, sellerId) => {
    const db = getPrisma()
    const where = { seller_id: sellerId, expires_at: { gt: new Date() } }
    const [grants, links] = await Promise.all([
      db.seller_mcp_grants.count({ where }),
      db.seller_mcp_personal_links.count({ where }),
    ])
    res.json({ connections: grants + links })
  }))

  app.get(CABINET_PERSONAL, withPersonalLink(async (_req, res, sellerId, provider) => {
    const link = await getPrisma().seller_mcp_personal_links.findFirst({
      where: { seller_id: sellerId, provider, expires_at: { gt: new Date() } },
    })
    res.json({ link: personalLinkUrl(config, link) })
  }))

  app.put(CABINET_PERSONAL, withPersonalLink(async (_req, res, sellerId, provider) => {
    const db = getPrisma()
    expireOldRecords(db)
    const link = await issuePersonalLink(db, sellerId, provider)
    res.json({ link: personalLinkUrl(config, link) })
  }))

  app.delete(CABINET_PERSONAL, withPersonalLink(async (_req, res, sellerId, provider) => {
    await getPrisma().seller_mcp_personal_links.deleteMany({ where: { seller_id: sellerId, provider } })
    res.json({ link: null })
  }))

  app.delete(CABINET_API, cabinetOnly(async (_req, res, sellerId) => {
    const db = getPrisma()
    await db.$transaction([
      db.seller_mcp_authorizations.deleteMany({ where: { seller_id: sellerId } }),
      db.seller_mcp_grants.deleteMany({ where: { seller_id: sellerId } }),
      db.seller_mcp_personal_links.deleteMany({ where: { seller_id: sellerId } }),
    ])
    res.json({ connections: 0 })
  }))

  async function oauthSeller(req, res) {
    const bearer = /^Bearer ([^ ]+)$/i.exec(req.get('authorization') || '')?.[1]
    const claims = await readAccessToken(config, bearer)
    let grant
    if (claims) {
      grant = await getPrisma().seller_mcp_grants.findFirst({
        where: { id: claims.grant, client_id: claims.client_id, expires_at: { gt: new Date() } },
        include: sellerIdentity,
      })
    }
    if (!grant || String(grant.seller_id) !== claims.sub || !isSeller(grant.seller)) {
      res.set('WWW-Authenticate', `Bearer resource_metadata="${origin}${discoveryPath}", scope="${SCOPE}"`)
      errorResponse(res, 'unauthorized', 401)
      return null
    }
    return grant.seller_id
  }

  async function personalSeller(req, res) {
    const id = readPersonalLinkId(config, req.params.credential)
    const link = id && await getPrisma().seller_mcp_personal_links.findFirst({
      where: { id, expires_at: { gt: new Date() } }, include: sellerIdentity,
    })
    if (link && isSeller(link.seller)) return link.seller_id
    errorResponse(res, 'invalid_personal_link', 404)
    return null
  }

  const serveMcp = (resolveSeller, securityScheme) => route(async (req, res) => {
    if (req.get('origin') && req.get('origin') !== origin) return errorResponse(res, 'invalid_origin', 403)
    const sellerId = await resolveSeller(req, res)
    if (sellerId === null) return
    if (req.method !== 'POST') {
      res.set('Allow', 'POST')
      return errorResponse(res, 'method_not_allowed', 405)
    }

    const server = new McpServer({ name: 'SellYourBrick', version: '1.0.0' })
    for (const [name, title, description, kind] of tools) {
      server.registerTool(name, {
        title, description, inputSchema: listInput,
        annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
        _meta: { securitySchemes: [securityScheme] },
      }, async (input) => {
        try {
          const data = await readData(getPrisma(), sellerId, kind, input)
          return { structuredContent: data, content: [{ type: 'text', text: JSON.stringify(data) }] }
        } catch (error) {
          console.error('[seller-mcp] data', kind, error.code || error.name)
          return { isError: true, content: [{ type: 'text', text: 'SellYourBrick could not load this data. Try again.' }] }
        }
      })
    }
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
    res.once('close', () => { void server.close() })
    await server.connect(transport)
    await transport.handleRequest(req, res, req.body)
  })

  app.all('/mcp', tokenLimit, parseJson, serveMcp(oauthSeller, { type: 'oauth2', scopes: [SCOPE] }))
  app.all(PERSONAL_LINK_PATH, personalLimit, parseJson, serveMcp(personalSeller, { type: 'noauth' }))
}
