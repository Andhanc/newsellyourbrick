import { getApiBaseUrlSync } from '../utils/apiConfig'
import { getMobileAuthToken } from './authService'

let nativeActions

export function setNativeSellerMcpActions(actions) {
  nativeActions = actions
}

export function openNativeSellerMcpLink(event, url, onError) {
  if (!nativeActions?.open) return
  event.preventDefault()
  void nativeActions.open(url).catch(onError)
}

const personalActions = { personal: 'GET', createPersonal: 'PUT', revokePersonal: 'DELETE' }

export async function requestSellerMcp(action, { getToken, request, allow, provider, signal } = {}) {
  const base = `${getApiBaseUrlSync()}/seller/plugins/mcp`
  let result
  if (nativeActions && (personalActions[action] || ['status', 'connections', 'disconnect'].includes(action))) {
    result = await nativeActions.request(action, provider)
  } else {
    const path = {
      status: `${base}/status`,
      consent: `${base}/consent?${new URLSearchParams({ request })}`,
      decide: `${base}/consent`,
    }[action] ?? (personalActions[action] ? `${base}/personal/${encodeURIComponent(provider)}` : base)
    const token = action === 'status' ? null : getMobileAuthToken() || await getToken?.().catch(() => null)
    const send = (auth) => fetch(path, {
      method: personalActions[action] || (action === 'disconnect' ? 'DELETE' : action === 'decide' ? 'POST' : 'GET'),
      signal,
      headers: {
        ...(auth ? { Authorization: `Bearer ${auth}` } : {}),
        ...(action === 'decide' ? { 'Content-Type': 'application/json' } : {}),
      },
      body: action === 'decide' ? JSON.stringify({ request, allow }) : undefined,
    })
    let response = await send(token)
    if (token && response.status === 401 && getMobileAuthToken() === token) {
      const clerkToken = await getToken?.().catch(() => null)
      if (clerkToken) response = await send(clerkToken)
    }
    result = { status: response.status, data: response.ok ? await response.json() : null }
  }
  signal?.throwIfAborted()
  if (result.status < 200 || result.status >= 300) {
    throw Object.assign(new Error('Seller MCP request failed'), { status: result.status })
  }
  return result.data
}
