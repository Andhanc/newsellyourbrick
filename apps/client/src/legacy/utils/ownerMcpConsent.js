const STORAGE_KEY = 'syb_seller_mcp_consent'
const REQUEST_PATTERN = /^[A-Za-z0-9_-]{43}$/
const MAX_AGE = 15 * 60 * 1000

export function readSellerMcpConsent() {
  if (typeof window === 'undefined') return null
  const fragment = new URLSearchParams(window.location.hash.slice(1))
  const request = fragment.get('mcpConsent')
  try {
    if (request && REQUEST_PATTERN.test(request)) {
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ request, storedAt: Date.now() }))
      const { pathname, search } = window.location
      window.history.replaceState(window.history.state, '', pathname + search)
      return request
    }
    const saved = JSON.parse(window.sessionStorage.getItem(STORAGE_KEY))
    if (REQUEST_PATTERN.test(saved?.request ?? '') && Date.now() - saved.storedAt < MAX_AGE) return saved.request
    clearSellerMcpConsent()
  } catch {
    return request && REQUEST_PATTERN.test(request) ? request : null
  }
  return null
}

export function clearSellerMcpConsent() {
  try { window.sessionStorage.removeItem(STORAGE_KEY) } catch { /* Storage can be unavailable. */ }
}

export function resolveSellerMcpAfterLogin(path) {
  return path === '/owner-test' && readSellerMcpConsent() ? '/owner-test/plugins' : path
}
