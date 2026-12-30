import { getApiBaseUrlSync } from '../utils/apiConfig'
import { getMobileAuthToken } from './authService'

let nativeRequest
let cabinetTokenProvider

export function setCabinetTokenProvider(getToken) {
  cabinetTokenProvider = getToken
  return () => {
    if (cabinetTokenProvider === getToken) cabinetTokenProvider = undefined
  }
}

export function setNativeSellerCrmRequest(request) {
  nativeRequest = request
}

export async function requestSellerCrm(path = '', { getToken, method = 'GET', body, signal } = {}) {
  if (nativeRequest) {
    const response = await nativeRequest(path, method, body ?? null)
    signal?.throwIfAborted()
    if (response.status >= 200 && response.status < 300) return response.data
    throw Object.assign(new Error('CRM request failed'), { status: response.status })
  }

  const send = (token) =>
    fetch(`${getApiBaseUrlSync()}/seller/crm${path}`, {
      method,
      signal,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    })

  let response
  const mobileToken = getMobileAuthToken()
  if (mobileToken) response = await send(mobileToken)
  if (!response || response.status === 401 || response.status === 403) {
    const clerkToken = await getToken?.().catch(() => null)
    if (clerkToken) response = await send(clerkToken)
  }
  if (!response?.ok) {
    throw Object.assign(new Error('CRM request failed'), { status: response?.status ?? 401 })
  }
  return response.json()
}

// Preserve fetch's Response contract for existing booking and sales views.
// Rebuild the URL from a trusted API base before adding any credentials.
export async function sellerCabinetFetch(url, options = {}) {
  const match = String(url).match(
    /\/(?:test-drive-bookings\/(?:(?:owner|user)\/\d+|\d+\/(?:respond|cancel-by-owner|cancel-by-buyer|check-in-report|detail\?user_id=\d+))|properties\/[\w-]+\/test-drive\/bookings\?property_table=\w+(?:&user_id=\d+)?|owner\/\d+\/my-sales)$/,
  )
  if (!match) throw new TypeError('Invalid cabinet path')
  const suffix = match[0]
  const availability = suffix.includes('/test-drive/bookings?')
  if (nativeRequest) {
    const result = await nativeRequest(
      '@' + suffix,
      options.method || 'GET',
      options.body ? JSON.parse(options.body) : null,
    )
    if (availability && result.status === 401) return fetch(url)
    return new Response(JSON.stringify(result.data), {
      status: result.status,
      headers: { 'Content-Type': 'application/json' },
    })
  }
  const send = (token) =>
    fetch(getApiBaseUrlSync() + suffix, {
      ...options,
      headers: { ...options.headers, Authorization: 'Bearer ' + token },
    })
  const mobile = getMobileAuthToken()
  const response = mobile ? await send(mobile) : null
  if (response && ![401, 403].includes(response.status)) return response
  const token = cabinetTokenProvider
    ? await cabinetTokenProvider().catch(() => null)
    : await window.Clerk?.session?.getToken().catch(() => null)
  return token ? send(token) : availability ? fetch(url) : response || new Response('{}', { status: 401 })
}

export function isNativeSellerCrm() {
  return Boolean(nativeRequest)
}
