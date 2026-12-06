import { getApiBaseUrlSync } from '../utils/apiConfig'
import { getMobileAuthToken } from './authService'

let nativeRequest

export function setNativeSellerCalendarRequest(request) {
  nativeRequest = request
}

export async function requestSellerCalendar(action, { getToken, locale, grant, signal } = {}) {
  if (nativeRequest) {
    const result = await nativeRequest(action, action === 'complete' ? grant : { locale })
    signal?.throwIfAborted()
    if (result.error) throw new Error('Google Calendar request failed')
    return result
  }

  const base = `${getApiBaseUrlSync()}/seller/plugins/google-calendar`
  const payload = action === 'connect' ? { locale } : action === 'complete' ? grant : null
  const send = (token) => fetch(payload ? `${base}/${action}` : base, {
    method: payload ? 'POST' : action === 'disconnect' ? 'DELETE' : 'GET',
    signal,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(payload ? { 'Content-Type': 'application/json' } : {}),
    },
    body: payload ? JSON.stringify(payload) : undefined,
  })

  let response
  const mobileToken = getMobileAuthToken()
  if (mobileToken) response = await send(mobileToken)
  if (!response || response.status === 401 || response.status === 403) {
    const clerkToken = await getToken?.().catch(() => null)
    if (clerkToken) response = await send(clerkToken)
  }
  if (!response?.ok) throw new Error('Google Calendar request failed')
  const data = await response.json()
  if (action === 'connect') {
    const consent = new URL(data.url)
    if (consent.origin !== 'https://accounts.google.com') throw new Error('Invalid Google Calendar consent URL')
    window.location.assign(consent.href)
  }
  return data
}
