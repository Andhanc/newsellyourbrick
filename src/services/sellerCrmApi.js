import { getApiBaseUrlSync } from '../utils/apiConfig'
import { getMobileAuthToken } from './authService'

let nativeRequest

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

  const send = (token) => fetch(`${getApiBaseUrlSync()}/seller/crm${path}`, {
    method, signal,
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
