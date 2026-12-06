import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { SignJWT, jwtVerify } from 'jose'

export const SCOPE = 'seller:read'
export const OAUTH_SCOPES = [SCOPE, 'offline_access']
export const GRANT_TYPES = ['authorization_code', 'refresh_token']
export const AUTH_METHODS = ['none', 'client_secret_basic', 'client_secret_post']
export const OAUTH_PATH = '/mcp/oauth'
export const ACCESS_SECONDS = 600
export const tokenPattern = /^[A-Za-z0-9_-]{43}$/
const REFRESH_DAYS = 90

export const randomToken = () => randomBytes(32).toString('base64url')
export const hashToken = (value) => createHash('sha256').update(value).digest('base64url')
export const afterSeconds = (seconds) => new Date(Date.now() + seconds * 1000)
export const isSeller = (user) =>
  Number(user?.id) > 0 && ['seller', 'owner'].includes(user.role) && Number(user.is_blocked) !== 1

export function getSellerMcpConfig(env = process.env) {
  const secret = String(env.MCP_TOKEN_KEY || '').trim()
  if (!/^[a-f0-9]{64}$/i.test(secret)) return null
  try {
    const origin = new URL(env.MCP_PUBLIC_ORIGIN || 'https://sellyourbrick.com')
    const localHttp = env.NODE_ENV !== 'production' && origin.protocol === 'http:' &&
      ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)
    if ((!localHttp && origin.protocol !== 'https:') || origin.username || origin.password ||
        origin.pathname !== '/' || origin.search || origin.hash) return null
    return {
      origin: origin.origin,
      resource: `${origin.origin}/mcp`,
      key: Buffer.from(secret, 'hex'),
    }
  } catch {
    return null
  }
}

const GOOGLE_REDIRECT_HOSTS = new Set([
  'oauth-redirect.googleusercontent.com',
  'oauth-redirect-sandbox.googleusercontent.com',
  'oauth-redirect-test.googleusercontent.com',
])

export function redirectProvider(uri) {
  try {
    const url = new URL(uri)
    if (url.href !== uri || url.username || url.password || url.hash || url.search) return null
    if (url.protocol === 'http:' && url.port && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) &&
      url.pathname === '/oauth/callback') return 'Gemini CLI'
    if (url.protocol !== 'https:' || url.port) return null
    if (GOOGLE_REDIRECT_HOSTS.has(url.hostname) && /^\/(r|a)\/[\w.-]+$/.test(url.pathname)) return 'Gemini'
    if (url.hostname === 'claude.ai' && url.pathname === '/api/mcp/auth_callback') return 'Claude'
    if (['chatgpt.com', 'chat.openai.com'].includes(url.hostname) &&
      (url.pathname === '/connector_platform_oauth_redirect' || /^\/connector\/oauth\/[\w-]+$/.test(url.pathname))) return 'ChatGPT'
  } catch {
    return null
  }
  return null
}

export function validScope(scope) {
  return scope === undefined || (typeof scope === 'string' && scope.trim().split(/ +/).every((item) => OAUTH_SCOPES.includes(item)))
}

export async function getOAuthClient(db, req) {
  const header = req.get('authorization')
  let { client_id: id, client_secret: secret } = req.body ?? {}
  if (header) {
    if (typeof id !== 'undefined' || typeof secret !== 'undefined' || !/^Basic [A-Za-z0-9+/=]+$/i.test(header)) return null
    try {
      const value = Buffer.from(header.slice(6), 'base64').toString()
      const separator = value.indexOf(':')
      if (separator < 0) return null
      id = decodeURIComponent(value.slice(0, separator))
      secret = decodeURIComponent(value.slice(separator + 1))
    } catch {
      return null
    }
  }
  if (typeof id !== 'string' || !tokenPattern.test(id)) return null
  const client = await db.seller_mcp_clients.findUnique({ where: { id } })
  if (!client) return null
  if (client.auth_method === 'none') return secret === undefined ? client : null
  const method = header ? 'client_secret_basic' : 'client_secret_post'
  if (client.auth_method !== method || typeof secret !== 'string' || !tokenPattern.test(secret)) return null
  return timingSafeEqual(Buffer.from(client.secret_hash), Buffer.from(hashToken(secret))) ? client : null
}

export function refreshExpiry() {
  return afterSeconds(REFRESH_DAYS * 86400)
}

export async function issueTokens(config, grant, refreshToken) {
  const accessToken = await new SignJWT({ scope: SCOPE, client_id: grant.client_id, grant: grant.id })
    .setProtectedHeader({ alg: 'HS256', typ: 'at+jwt' })
    .setIssuer(config.origin)
    .setAudience(config.resource)
    .setSubject(String(grant.seller_id))
    .setIssuedAt()
    .setJti(randomToken())
    .setExpirationTime(`${ACCESS_SECONDS}s`)
    .sign(config.key)
  return {
    access_token: accessToken, token_type: 'Bearer', expires_in: ACCESS_SECONDS,
    refresh_token: refreshToken, scope: SCOPE,
  }
}

export async function readAccessToken(config, token) {
  if (typeof token !== 'string' || token.length > 2048) return null
  try {
    const { payload } = await jwtVerify(token, config.key, {
      algorithms: ['HS256'], typ: 'at+jwt', issuer: config.origin, audience: config.resource,
      requiredClaims: ['sub', 'exp'],
    })
    return payload.scope === SCOPE && tokenPattern.test(payload.grant) ? payload : null
  } catch {
    return null
  }
}
