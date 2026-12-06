import { createHmac, timingSafeEqual } from 'node:crypto'
import { afterSeconds, randomToken, tokenPattern } from './sellerMcpOAuth.js'

const PERSONAL_LINK_AGE_SECONDS = 30 * 86400
export const PERSONAL_LINK_PATH = '/mcp/personal/:credential'
export const personalLinkProviders = new Set(['claude', 'chatgpt', 'gemini'])

function signLink(config, id) {
  return createHmac('sha256', config.key)
    .update(`sellyourbrick:mcp:personal:v1:${config.resource}:${id}`)
    .digest('base64url')
}

export function personalLinkUrl(config, row) {
  return row ? { url: `${config.resource}/personal/${row.id}.${signLink(config, row.id)}`, expiresAt: row.expires_at } : null
}

export function readPersonalLinkId(config, credential) {
  const parts = credential.split('.')
  if (parts.length !== 2 || !parts.every((part) => tokenPattern.test(part))) return null
  const [id, signature] = parts
  return timingSafeEqual(Buffer.from(signature), Buffer.from(signLink(config, id))) ? id : null
}

export async function issuePersonalLink(db, sellerId, provider) {
  const [link] = await db.$queryRaw`
    INSERT INTO seller_mcp_personal_links (id, seller_id, provider, expires_at)
    VALUES (${randomToken()}, ${sellerId}, ${provider}, ${afterSeconds(PERSONAL_LINK_AGE_SECONDS)})
    ON CONFLICT (seller_id, provider) DO UPDATE SET
      id = CASE WHEN seller_mcp_personal_links.expires_at <= now() THEN EXCLUDED.id ELSE seller_mcp_personal_links.id END,
      expires_at = CASE WHEN seller_mcp_personal_links.expires_at <= now() THEN EXCLUDED.expires_at ELSE seller_mcp_personal_links.expires_at END
    RETURNING id, expires_at
  `
  return link
}
